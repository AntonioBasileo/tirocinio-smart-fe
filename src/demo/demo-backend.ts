import {
  HttpErrorResponse,
  HttpInterceptorFn,
  HttpRequest,
  HttpResponse,
} from '@angular/common/http';
import { delay, Observable, of, switchMap, throwError, timer } from 'rxjs';
import {
  AppNotification,
  Internship,
  ManagedUser,
  NewUser,
  Offer,
  Page,
  Recommendations,
  Register,
  RegisterEntry,
} from '../app/core/models';
import { dayInItaly, today } from '../app/shared/format';
import { DEMO_TEMPORARY_PASSWORD, demoData } from './demo-data';

/**
 * Stands in for the back end in the demo: it answers the requests of the application from data in
 * memory. It accepts any password, apart from the temporary ones, and is not an example of how to
 * check permissions.
 */

const SESSION_KEY = 'demo-user';
const LOGIN_KEY = 'demo-login-at';
const LOGIN_SECONDS = 8 * 60 * 60;
/** Requests that stopped before reaching the company, which never sees them. */
const neverSent = new Set<string>();
const db = demoData();
let nextId = 1;

const newId = () => `n-${nextId++}`;
const now = () => new Date().toISOString();

const TEMPORARY_DAYS = 7;
/** The temporary passwords still to be replaced, by user. */
const temporary = new Map(
  db.users.filter((u) => u.mustChangePassword).map((u) => [u.id, DEMO_TEMPORARY_PASSWORD]),
);
/** Who has chosen a password at least once, and stays known even after getting a temporary one. */
const signedIn = new Set(db.users.filter((u) => !u.mustChangePassword).map((u) => u.id));

class Failure {
  constructor(
    readonly status: number,
    readonly code?: string,
    /** The field a validation refuses, if only one. */
    readonly field?: string,
  ) {}
}

function fail(status: number, code?: string, field?: string): never {
  throw new Failure(status, code, field);
}

function found<T>(value: T | undefined): T {
  return value ?? fail(404);
}

function page<T>(items: T[], request: HttpRequest<unknown>): Page<T> {
  const number = Number(request.params.get('page') ?? 0);
  const size = Number(request.params.get('size') ?? 20);
  return {
    items: items.slice(number * size, (number + 1) * size),
    page: number,
    size,
    total: items.length,
  };
}

/** Every word of `q` in at least one of the fields, in any order. */
function matches(request: HttpRequest<unknown>, fields: (string | null | undefined)[]): boolean {
  const words = (request.params.get('q') ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  return words.every((word) => fields.some((field) => field?.toLowerCase().includes(word)));
}

/** Seconds left before the sign-in ends, 8 hours after the password. */
function loginSecondsLeft(): number {
  const since = Number(sessionStorage.getItem(LOGIN_KEY) ?? Date.now());
  return Math.max(0, LOGIN_SECONDS - Math.round((Date.now() - since) / 1000));
}

function me(): ManagedUser {
  if (!loginSecondsLeft()) fail(401);
  const id = sessionStorage.getItem(SESSION_KEY);
  return db.users.find((user) => user.id === id && user.status !== 'DISABLED') ?? fail(401);
}

function myStudent(id = me().id) {
  return found(db.students.find((student) => student.id === id));
}

function visibleInternships(): Internship[] {
  const user = me();
  return db.internships.filter((item) => {
    switch (user.role) {
      case 'STUDENT':
        return item.student.id === user.id;
      case 'PROFESSOR':
        // The current professor of the student, not the one who followed the internship.
        return db.students.find((s) => s.id === item.student.id)?.professor?.id === user.id;
      case 'COMPANY':
        return (
          item.company.id === user.companyId &&
          item.status !== 'PENDING_PROFESSOR' &&
          item.rejectedBy !== 'PROFESSOR' &&
          !neverSent.has(item.id)
        );
      default:
        return true;
    }
  });
}

function internship(id: string): Internship {
  return found(visibleInternships().find((item) => item.id === id));
}

function register(id: string): Register {
  const item = internship(id);
  const entries = (db.entries[id] ??= []);
  entries.sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
  return {
    internshipId: id,
    requiredMinutes: item.requiredHours * 60,
    loggedMinutes: item.loggedMinutes,
    approvedMinutes: item.approvedMinutes,
    finalApproval: db.finalApprovals[id] ?? null,
    entries,
  };
}

type News = Pick<AppNotification, 'type'> & Partial<AppNotification>;

/** The latest come first. */
function notify(userId: string, news: News): void {
  db.notifications.unshift({
    internshipId: null,
    ...news,
    id: newId(),
    createdAt: now(),
    readAt: null,
    userId,
  });
}

/** The administrators who can be told, apart from those the news is about. */
const otherAdmins = (...apart: string[]) =>
  db.users.filter((u) => u.role === 'ADMIN' && u.status === 'ACTIVE' && !apart.includes(u.id));

const personOf = ({ id, firstName, lastName }: ManagedUser) => ({ id, firstName, lastName });

/** Recomputes the totals and, the first time the hours are reached, notifies the student. */
function count(id: string): void {
  const item = found(db.internships.find((other) => other.id === id));
  const sum = (entries: RegisterEntry[]) => entries.reduce((total, e) => total + e.minutes, 0);
  const entries = db.entries[id] ?? [];
  item.loggedMinutes = sum(entries.filter((e) => e.status !== 'REJECTED'));
  item.approvedMinutes = sum(entries.filter((e) => e.status === 'APPROVED'));
  const notified = db.notifications.some(
    (n) => n.internshipId === id && n.type === 'HOURS_REACHED',
  );
  if (item.loggedMinutes >= item.requiredHours * 60 && !notified) {
    notify(item.student.id, { type: 'HOURS_REACHED', internshipId: id });
  }
}

count('i-1');

/** Every write on the register needs an internship in progress. */
function requireActive(item: Internship): void {
  if (item.status !== 'ACTIVE') fail(409, 'INTERNSHIP_NOT_ACTIVE');
}

/** A request still waiting cannot be approved once its offer or agreement is gone: it is deleted. */
function dropPending(gone: (item: Internship) => boolean): void {
  const removed = db.internships.filter((item) => isPending(item) && gone(item));
  db.internships = db.internships.filter((item) => !removed.includes(item));
  for (const item of removed) {
    notify(item.student.id, {
      type: 'INTERNSHIP_REQUEST_REMOVED',
      offerTitle: item.offer.title,
      companyName: item.company.name,
    });
  }
}

const isPending = (item: Internship) => item.status.startsWith('PENDING_');
const isOpen = (item: Internship) => isPending(item) || item.status === 'ACTIVE';

function saveEntry(id: string, body: RegisterEntry, entryId?: string): RegisterEntry {
  const user = me();
  const item = internship(id);
  if (user.role !== 'STUDENT' && user.role !== 'PROFESSOR') fail(403);
  const entries = (db.entries[id] ??= []);
  const current = entryId ? found(entries.find((e) => e.id === entryId)) : undefined;
  requireActive(item);
  if (body.date > today()) fail(422, 'ENTRY_IN_FUTURE');
  if (item.startedAt && body.date < dayInItaly(item.startedAt)) fail(422, 'ENTRY_BEFORE_START');
  if (body.endTime <= body.startTime) fail(422, 'INVALID_TIME_RANGE');
  if (current?.status === 'APPROVED') fail(409, 'ENTRY_LOCKED');
  const overlaps = entries.some(
    (e) =>
      e.id !== entryId &&
      e.date === body.date &&
      body.startTime < e.endTime &&
      body.endTime > e.startTime,
  );
  if (overlaps) fail(409, 'ENTRY_OVERLAP');
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const entry: RegisterEntry = {
    ...body,
    id: entryId ?? newId(),
    version: (current?.version ?? 0) + 1,
    minutes: minutes(body.endTime) - minutes(body.startTime),
    status: 'PENDING',
    rejectionReason: null,
    createdBy: current?.createdBy ?? {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
    },
    approvedAt: null,
  };
  db.entries[id] = [...entries.filter((e) => e.id !== entry.id), entry];
  count(id);
  return entry;
}

function decide(id: string, action: string, reason: string | null): Internship {
  const { role } = me();
  const item = internship(id);
  const pending = item.status === 'PENDING_PROFESSOR' || item.status === 'PENDING_COMPANY';
  if (action === 'cancel') {
    if (role !== 'STUDENT' || !pending) fail(409, 'INTERNSHIP_STATE_INVALID');
    if (item.status === 'PENDING_PROFESSOR') neverSent.add(item.id);
    item.status = 'CANCELLED';
    return item;
  }
  const step = item.status === 'PENDING_PROFESSOR' ? 'PROFESSOR' : 'COMPANY';
  if (!pending || role !== step) fail(409, 'INTERNSHIP_STATE_INVALID');
  if (action === 'reject') {
    item.status = 'REJECTED';
    item.rejectedBy = step;
    item.rejectionReason = reason;
  } else if (step === 'PROFESSOR') {
    item.status = 'PENDING_COMPANY';
  } else {
    item.status = 'ACTIVE';
    item.startedAt = now();
  }
  return item;
}

function visibleOffers(): Offer[] {
  const user = me();
  const active = new Set(
    db.companies.filter((c) => c.agreementStatus === 'ACTIVE').map((c) => c.id),
  );
  return db.offers.filter((offer) => {
    if (user.role === 'ADMIN') return true;
    if (user.role === 'COMPANY') return offer.company.id === user.companyId;
    return offer.status === 'OPEN' && active.has(offer.company.id);
  });
}

/** A count of the skills in common: the real suggestions come from the AI of the back end. */
function recommend(studentId: string): Recommendations {
  const student = myStudent(studentId);
  const mine = [...student.hardSkills, ...student.softSkills].map((s) => s.toLowerCase());
  const items = visibleOffers()
    .filter((offer) => offer.degreeLevel === student.degreeLevel && mine.length)
    .map((offer) => {
      const wanted = [...offer.hardSkills, ...offer.softSkills];
      const matchedSkills = wanted.filter((s) => mine.includes(s.toLowerCase()));
      return {
        offer,
        score: Math.round((100 * matchedSkills.length) / Math.max(wanted.length, 1)),
        matchedSkills,
        missingSkills: wanted.filter((s) => !matchedSkills.includes(s)),
        explanation: matchedSkills.length
          ? `Esempio dimostrativo: in comune ${matchedSkills.join(', ')}.`
          : 'Esempio dimostrativo: nessuna competenza in comune.',
      };
    })
    .sort((a, b) => b.score - a.score);
  return { status: 'READY', generatedAt: now(), items };
}

type Body = Record<string, any>;
type Handler = (args: string[], body: Body, request: HttpRequest<unknown>) => unknown;

const routes: [string, RegExp, Handler][] = [];
const on = (method: string, path: string, handler: Handler) =>
  routes.push([method, new RegExp(`^/api${path.replace(/:\w+/g, '([^/]+)')}$`), handler]);

/** Stands in for the authorization endpoint, which in the demo cannot be navigated to. */
export function demoAuthorize(url: string, origin: string): string {
  if (!url.startsWith('/api/oauth/authorize?')) {
    return url;
  }
  if (!sessionStorage.getItem(SESSION_KEY) || !loginSecondsLeft()) {
    return `/accedi?next=${encodeURIComponent(url)}`;
  }
  const state = new URLSearchParams(url.slice(url.indexOf('?'))).get('state') ?? '';
  return `/auth/callback?${new URLSearchParams({ code: 'demo', state, iss: origin })}`;
}

on('POST', '/oauth/token', () => {
  const left = loginSecondsLeft();
  if (!left) fail(400, 'invalid_grant');
  me();
  return { access_token: 'demo', refresh_token: 'demo', expires_in: 600, login_expires_in: left };
});
on('GET', '/me', () => me());

function open(user: ManagedUser): ManagedUser {
  sessionStorage.setItem(SESSION_KEY, user.id);
  sessionStorage.setItem(LOGIN_KEY, String(Date.now()));
  return user;
}

function checkTemporary(user: ManagedUser, password: string): void {
  if (password !== temporary.get(user.id)) fail(401, 'INVALID_CREDENTIALS');
  if (Date.parse(user.temporaryPasswordExpiresAt!) <= Date.now()) {
    fail(403, 'TEMPORARY_PASSWORD_EXPIRED');
  }
}
on('POST', '/auth/login', (_, body) => {
  const user = db.users.find((u) => u.email.toLowerCase() === body['email'].toLowerCase());
  if (!user || user.status === 'DISABLED') fail(401, 'INVALID_CREDENTIALS');
  if (user.mustChangePassword) {
    checkTemporary(user, body['password']);
    fail(403, 'PASSWORD_CHANGE_REQUIRED');
  }
  return open(user);
});
on('POST', '/auth/first-password', (_, body) => {
  const user = db.users.find((u) => u.email.toLowerCase() === body['email'].toLowerCase());
  if (!user || user.status === 'DISABLED') fail(401, 'INVALID_CREDENTIALS');
  if (!user.mustChangePassword) fail(409, 'PASSWORD_ALREADY_CHOSEN');
  checkTemporary(user, body['temporaryPassword']);
  if (body['newPassword'] === body['temporaryPassword']) {
    fail(422, 'PASSWORD_UNCHANGED', 'newPassword');
  }
  temporary.delete(user.id);
  signedIn.add(user.id);
  user.mustChangePassword = false;
  user.temporaryPasswordExpiresAt = null;
  return open(user);
});
on('POST', '/auth/logout', () => sessionStorage.removeItem(SESSION_KEY));
on('POST', '/me/password', () => null);

const mine = () => db.notifications.filter((n) => n.userId === me().id);
on('GET', '/notifications', (_, __, request) => {
  const read = request.params.get('read');
  const items = mine().filter((n) => read === null || String(!!n.readAt) === read);
  return page(items, request);
});
on('GET', '/notifications/unread-count', () => ({ count: mine().filter((n) => !n.readAt).length }));
on('POST', '/notifications/:id/read', ([id]) => {
  found(mine().find((n) => n.id === id)).readAt ??= now();
});
on('POST', '/notifications/read-all', () => {
  for (const item of mine()) {
    item.readAt ??= now();
  }
});

/** A user as the admin sees it. */
function managed(user: ManagedUser): ManagedUser {
  const student = db.students.find((s) => s.id === user.id);
  return { ...user, studentNumber: student?.studentNumber ?? null };
}
const anyUser = (id: string) => found(db.users.find((u) => u.id === id));

/** A password that is shown in this answer only. */
function issue(user: ManagedUser) {
  const letters = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const temporaryPassword = [...crypto.getRandomValues(new Uint32Array(16))]
    .map((n) => letters[n % letters.length])
    .join('');
  const expiresAt = new Date(Date.now() + TEMPORARY_DAYS * 86_400_000).toISOString();
  temporary.set(user.id, temporaryPassword);
  user.mustChangePassword = true;
  user.temporaryPasswordExpiresAt = expiresAt;
  return { user: managed(user), temporaryPassword, expiresAt };
}

/** An account as it starts, before its password is issued. */
const account = (
  data: Pick<ManagedUser, 'email' | 'firstName' | 'lastName' | 'role' | 'companyId'>,
): ManagedUser => ({
  ...data,
  id: newId(),
  status: 'ACTIVE',
  mustChangePassword: true,
  temporaryPasswordExpiresAt: null,
});

const emailUsed = (email: string) =>
  db.users.some((u) => u.email.toLowerCase() === email.toLowerCase());

/** An administrator has a new password: the others are told. */
function tellPasswordReset(user: ManagedUser): void {
  if (user.role === 'ADMIN') {
    const actor = me();
    for (const admin of otherAdmins(actor.id, user.id)) {
      notify(admin.id, {
        type: 'ADMIN_PASSWORD_RESET',
        administrator: personOf(user),
        actor: personOf(actor),
      });
    }
  }
}

on('POST', '/users', (_, body) => {
  if (me().role !== 'ADMIN') fail(403);
  const data = body as NewUser;
  if (emailUsed(data.email)) fail(409, 'EMAIL_ALREADY_USED');
  const { email, firstName, lastName, role } = data;
  const user = account({ email, firstName, lastName, role, companyId: null });
  if (data.role === 'STUDENT') {
    if (!/@studenti\.unisa\.it$/i.test(email)) fail(422, 'VALIDATION_ERROR', 'email');
    if (db.students.some((s) => s.studentNumber === data.studentNumber)) {
      fail(409, 'STUDENT_NUMBER_TAKEN');
    }
    const professor = data.professorId ? personOf(anyUser(data.professorId)) : null;
    db.students.push({
      id: user.id,
      email,
      firstName,
      lastName,
      studentNumber: data.studentNumber,
      degreeLevel: data.degreeLevel,
      hardSkills: data.hardSkills,
      softSkills: data.softSkills,
      professor,
    });
  }
  db.users.push(user);
  return issue(user);
});
on('POST', '/users/:id/temporary-password', ([id]) => {
  if (me().role !== 'ADMIN') fail(403);
  const user = anyUser(id);
  if (user.id === me().id) fail(409, 'CANNOT_RESET_SELF');
  if (user.status === 'DISABLED') fail(409, 'USER_DEACTIVATED');
  notify(user.id, { type: 'PASSWORD_RESET_BY_ADMIN' });
  tellPasswordReset(user);
  return issue(user);
});
on('GET', '/users', (_, __, request) => {
  const role = request.params.get('role');
  const users = db.users.filter((u) => !role || u.role === role).map(managed);
  return page(
    users.filter((u) => matches(request, [u.firstName, u.lastName, u.email, u.studentNumber])),
    request,
  );
});
on('POST', '/users/:id/deactivate', ([id], body) => {
  const user = anyUser(id);
  if (user.id === me().id) fail(409, 'CANNOT_DEACTIVATE_SELF');
  if (user.role === 'STUDENT') fail(409, 'STUDENT_MUST_BE_ERASED');
  if (user.role === 'COMPANY') fail(409, 'DELEGATE_CANNOT_BE_DEACTIVATED');
  if (user.status === 'DISABLED') return managed(user);
  const students = db.students.filter((s) => s.professor?.id === id);
  const internships = db.internships.filter((i) => i.professor.id === id && isOpen(i));
  if (students.length || internships.length) {
    const replacementId = body['replacementProfessorId'];
    if (!replacementId) fail(409, 'REPLACEMENT_PROFESSOR_REQUIRED');
    const other = db.users.find(
      (u) =>
        u.id === replacementId && u.id !== id && u.role === 'PROFESSOR' && u.status === 'ACTIVE',
    );
    if (!other) fail(422, 'VALIDATION_ERROR');
    const professor = { id: other.id, firstName: other.firstName, lastName: other.lastName };
    students.forEach((s) => (s.professor = professor));
    internships.forEach((i) => (i.professor = professor));
    students.forEach((s) => notify(s.id, { type: 'PROFESSOR_CHANGED', professor }));
    notify(other.id, { type: 'STUDENTS_ASSIGNED', professor: personOf(user) });
  }
  user.status = 'DISABLED';
  const actor = me();
  for (const admin of otherAdmins(actor.id, user.id)) {
    notify(
      admin.id,
      user.role === 'PROFESSOR'
        ? { type: 'PROFESSOR_DEACTIVATED', professor: personOf(user) }
        : { type: 'ADMIN_DEACTIVATED', administrator: personOf(user), actor: personOf(actor) },
    );
  }
  return managed(user);
});
on('POST', '/users/:id/reactivate', ([id]) => {
  const user = anyUser(id);
  if (user.status !== 'DISABLED') fail(409, 'USER_NOT_DEACTIVATED');
  if (user.role === 'COMPANY' && !user.companyId) fail(409, 'DELEGATE_REPLACED');
  // The old password is no longer good.
  user.status = 'ACTIVE';
  if (user.role === 'PROFESSOR') notify(user.id, { type: 'ACCOUNT_DEACTIVATED' });
  tellPasswordReset(user);
  return issue(user);
});
on('POST', '/users/:id/erase', ([id], body) => {
  const user = anyUser(id);
  if (user.role !== 'STUDENT') fail(409, 'NOT_A_STUDENT');
  if (body['confirmEmail']?.toLowerCase() !== user.email.toLowerCase()) {
    fail(422, 'CONFIRMATION_MISMATCH');
  }
  const own = db.internships.filter((i) => i.student.id === id);
  if (own.some((i) => i.status === 'ACTIVE')) fail(409, 'STUDENT_HAS_ACTIVE_INTERNSHIP');
  for (const item of own) {
    delete db.entries[item.id];
    delete db.finalApprovals[item.id];
    delete db.feedback[item.id];
  }
  db.internships = db.internships.filter((i) => i.student.id !== id);
  db.proposals = db.proposals.filter((p) => p.student.id !== id);
  db.notifications = db.notifications.filter((n) => n.userId !== id);
  db.students = db.students.filter((s) => s.id !== id);
  db.users = db.users.filter((u) => u.id !== id);
});
on('PUT', '/users/:id/student-number', ([id], body) => {
  const student = found(db.students.find((s) => s.id === id));
  const number = body['studentNumber'];
  if (db.students.some((s) => s.id !== id && s.studentNumber === number)) {
    fail(409, 'STUDENT_NUMBER_TAKEN');
  }
  student.studentNumber = number;
  return managed(anyUser(id));
});
on('GET', '/offers/:id/pending-requests', ([id]) => {
  const { role } = me();
  if (role !== 'COMPANY' && role !== 'ADMIN') fail(403);
  found(visibleOffers().find((o) => o.id === id));
  // The company counts only the requests that have reached it.
  return { count: visibleInternships().filter((i) => i.offer.id === id && isPending(i)).length };
});
on('GET', '/companies/:id/pending-requests', ([id]) => {
  if (me().role !== 'ADMIN') fail(403);
  found(db.companies.find((c) => c.id === id));
  return { count: db.internships.filter((i) => i.company.id === id && isPending(i)).length };
});
on('GET', '/companies', (_, __, request) => {
  const status = request.params.get('agreementStatus');
  return page(
    db.companies.filter(
      (c) =>
        (!status || c.agreementStatus === status) &&
        matches(request, [c.name, c.city, c.vatNumber]),
    ),
    request,
  );
});
on('POST', '/companies', (_, body) => {
  if (emailUsed(body['delegate'].email)) fail(409, 'EMAIL_ALREADY_USED');
  if (db.companies.some((c) => c.vatNumber === body['vatNumber'])) {
    fail(409, 'VAT_NUMBER_ALREADY_USED');
  }
  const id = newId();
  const delegate = account({ ...body['delegate'], role: 'COMPANY', companyId: id });
  const company = { ...(body as any), id, agreementStatus: 'ACTIVE' as const, delegate };
  db.users.push(delegate);
  db.companies.push(company);
  const { user, ...password } = issue(delegate);
  return { company, ...password };
});
on('PUT', '/companies/:id/delegate', ([id], body) => {
  if (me().role !== 'ADMIN') fail(403);
  const company = found(db.companies.find((c) => c.id === id));
  if (emailUsed(body['email'])) fail(409, 'EMAIL_ALREADY_USED');
  const previous = anyUser(company.delegate.id);
  if (!signedIn.has(previous.id)) {
    // Never signed in: nothing to keep.
    db.users = db.users.filter((u) => u !== previous);
  } else {
    previous.status = 'DISABLED';
    previous.companyId = null;
  }
  const delegate = account({ ...(body as ManagedUser), role: 'COMPANY', companyId: id });
  db.users.push(delegate);
  company.delegate = delegate;
  const open = db.internships.filter((i) => i.company.id === id && isOpen(i));
  const told = new Set([
    ...open.flatMap((i) => [i.student.id, i.professor.id]),
    ...otherAdmins(me().id).map((u) => u.id),
  ]);
  for (const userId of told) {
    notify(userId, { type: 'DELEGATE_REPLACED', companyName: company.name });
  }
  const { user, ...password } = issue(delegate);
  return { company, ...password };
});
on('PUT', '/companies/:id/agreement', ([id], body) => {
  const company = found(db.companies.find((c) => c.id === id));
  company.agreementStatus = body['status'];
  if (company.agreementStatus === 'INACTIVE') dropPending((item) => item.company.id === id);
  return company;
});

on('GET', '/offers', (_, __, request) => {
  const level = request.params.get('degreeLevel');
  const items = visibleOffers().filter(
    (o) =>
      (!level || o.degreeLevel === level) &&
      matches(request, [o.title, o.company.name, ...o.hardSkills, ...o.softSkills]),
  );
  return page(items, request);
});

function saveOffer(body: Body, id?: string): Offer {
  const user = me();
  const current = id ? found(visibleOffers().find((o) => o.id === id)) : undefined;
  const companyId = current?.company.id ?? user.companyId ?? body['companyId'];
  const company = db.companies.find((c) => c.id === companyId) ?? fail(422, 'COMPANY_REQUIRED');
  if (!current && company.agreementStatus !== 'ACTIVE') fail(409, 'AGREEMENT_INACTIVE');
  const { companyId: _, ...data } = body;
  const offer = {
    ...(data as Offer),
    id: id ?? newId(),
    company: { id: company.id, name: company.name },
  };
  db.offers = [...db.offers.filter((o) => o.id !== offer.id), offer];
  if (offer.status === 'CLOSED') dropPending((item) => item.offer.id === offer.id);
  return offer;
}
on('POST', '/offers', (_, body) => saveOffer(body));
on('PUT', '/offers/:id', ([id], body) => saveOffer(body, id));

on('GET', '/settings/internship-hours', () => db.defaults);
on('PUT', '/settings/internship-hours', (_, body) => {
  const { bachelor, master } = body as typeof db.defaults;
  db.defaults = { bachelor, master };
  return db.defaults;
});

on('GET', '/professors', () => {
  const { role } = me();
  if (role !== 'STUDENT' && role !== 'ADMIN') fail(403);
  return db.users
    .filter((u) => u.role === 'PROFESSOR' && u.status === 'ACTIVE')
    .sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`))
    .map(({ id, firstName, lastName, email }) => ({
      id,
      firstName,
      lastName,
      email: role === 'ADMIN' ? email : null,
    }));
});
on('GET', '/me/student-profile', () => myStudent());
on('PUT', '/me/student-profile', (_, body) => {
  const student = myStudent();
  const professor = db.users.find((u) => u.id === body['professorId']);
  const open = ['PENDING_PROFESSOR', 'PENDING_COMPANY', 'ACTIVE'];
  if (
    (professor?.id ?? null) !== (student.professor?.id ?? null) &&
    db.internships.some((i) => i.student.id === student.id && open.includes(i.status))
  ) {
    fail(409, 'PROFESSOR_LOCKED');
  }
  student.professor = professor
    ? { id: professor.id, firstName: professor.firstName, lastName: professor.lastName }
    : null;
  student.hardSkills = body['hardSkills'];
  student.softSkills = body['softSkills'];
  return student;
});
on('GET', '/students', (_, __, request) => {
  const level = request.params.get('degreeLevel');
  if (level && level !== 'BACHELOR' && level !== 'MASTER') fail(422, 'VALIDATION_ERROR');
  return page(
    db.students.filter(
      (s) =>
        s.professor?.id === me().id &&
        (!level || s.degreeLevel === level) &&
        matches(request, [s.firstName, s.lastName, s.studentNumber]),
    ),
    request,
  );
});
on('GET', '/proposals', () => {
  const { id } = me();
  return db.proposals.filter((p) => p.student.id === id || p.professor.id === id);
});
on('POST', '/proposals', (_, body) => {
  const { id, firstName, lastName, role } = me();
  const student = myStudent(body['studentId']);
  if (role !== 'PROFESSOR' || student.professor?.id !== id) fail(404);
  const offer = visibleOffers().find((o) => o.id === body['offerId']);
  if (!offer) fail(409, 'OFFER_NOT_AVAILABLE');
  if (offer.degreeLevel !== student.degreeLevel) fail(409, 'DEGREE_LEVEL_MISMATCH');
  const proposal = {
    id: newId(),
    student,
    professor: { id, firstName, lastName },
    offer,
    message: body['message'],
    createdAt: now(),
  };
  db.proposals.unshift(proposal);
  return proposal;
});
on('GET', '/me/recommendations', () => recommend(me().id));
on('GET', '/students/:id/recommendations', ([id]) => recommend(id));

on('GET', '/internships', (_, __, request) => {
  const statuses = request.params.getAll('status') ?? [];
  // A company cannot search by student number.
  const numbers = me().role !== 'COMPANY';
  return page(
    visibleInternships().filter(
      (i) =>
        (!statuses.length || statuses.includes(i.status)) &&
        matches(request, [
          i.student.firstName,
          i.student.lastName,
          i.offer.title,
          i.company.name,
          numbers ? db.students.find((s) => s.id === i.student.id)?.studentNumber : null,
        ]),
    ),
    request,
  );
});
on('GET', '/internships/:id', ([id]) => internship(id));
on('POST', '/internships', (_, body) => {
  const student = myStudent();
  const offer = visibleOffers().find((o) => o.id === body['offerId']);
  if (!student.professor) fail(409, 'PROFESSOR_REQUIRED');
  if (!offer) fail(409, 'OFFER_NOT_AVAILABLE');
  if (offer.degreeLevel !== student.degreeLevel) fail(409, 'DEGREE_LEVEL_MISMATCH');
  const open = ['PENDING_PROFESSOR', 'PENDING_COMPANY', 'ACTIVE'];
  if (visibleInternships().some((i) => open.includes(i.status))) {
    fail(409, 'INTERNSHIP_ALREADY_OPEN');
  }
  const { id, firstName, lastName, email } = student;
  const item: Internship = {
    id: newId(),
    status: 'PENDING_PROFESSOR',
    student: { id, firstName, lastName, email },
    professor: student.professor,
    offer: { id: offer.id, title: offer.title, degreeLevel: offer.degreeLevel },
    company: offer.company,
    requiredHours: offer.requiredHours,
    loggedMinutes: 0,
    approvedMinutes: 0,
    requestedAt: now(),
    startedAt: null,
    completedAt: null,
    rejectionReason: null,
    rejectedBy: null,
  };
  db.internships.unshift(item);
  return item;
});
for (const action of ['approve', 'reject', 'cancel']) {
  on('POST', `/internships/:id/${action}`, ([id], body) =>
    decide(id, action, body?.['reason'] ?? null),
  );
}

on('POST', '/internships/:id/interrupt', ([id], body) => {
  if (me().role !== 'ADMIN') fail(403);
  const item = internship(id);
  const reason = body['reason']?.trim();
  if (!reason || reason.length > 1000) fail(422, 'VALIDATION_ERROR');
  if (item.status !== 'ACTIVE') fail(409, 'INTERNSHIP_NOT_ACTIVE');
  item.status = 'INTERRUPTED';
  item.interruptedAt = now();
  item.interruptionReason = reason;
  notify(item.student.id, {
    type: 'INTERNSHIP_INTERRUPTED',
    internshipId: item.id,
    offerTitle: item.offer.title,
    companyName: item.company.name,
  });
  return item;
});

on('GET', '/internships/:id/register', ([id]) => register(id));
on('POST', '/internships/:id/register/entries', ([id], body) =>
  saveEntry(id, body as RegisterEntry),
);
on('PUT', '/internships/:id/register/entries/:entry', ([id, entry], body) =>
  saveEntry(id, body as RegisterEntry, entry),
);
on('DELETE', '/internships/:id/register/entries/:entry', ([id, entryId]) => {
  if (!['STUDENT', 'PROFESSOR'].includes(me().role)) fail(403);
  const entry = found(register(id).entries.find((e) => e.id === entryId));
  requireActive(internship(id));
  if (entry.status === 'APPROVED') fail(409, 'ENTRY_LOCKED');
  db.entries[id] = db.entries[id].filter((e) => e.id !== entryId);
  count(id);
});
/** The entry the company has seen: changed or deleted in the meantime, nothing is done. */
function seen(id: string, entryId: string, version: number): RegisterEntry {
  const entry = register(id).entries.find((e) => e.id === entryId);
  if (!entry || entry.version !== version) fail(409, 'ENTRY_CHANGED');
  if (entry.status !== 'PENDING') fail(409, 'ENTRY_LOCKED');
  return entry;
}
on('POST', '/internships/:id/register/approvals', ([id], body) => {
  if (me().role !== 'COMPANY') fail(403);
  requireActive(internship(id));
  // All of them or none.
  const entries = (body['entries'] as { id: string; version: number }[]).map((e) =>
    seen(id, e.id, e.version),
  );
  for (const entry of entries) {
    entry.status = 'APPROVED';
    entry.approvedAt = now();
    entry.version++;
  }
  count(id);
});
on('POST', '/internships/:id/register/entries/:entry/reject', ([id, entryId], body) => {
  if (me().role !== 'COMPANY') fail(403);
  requireActive(internship(id));
  const entry = seen(id, entryId, body['version']);
  entry.status = 'REJECTED';
  entry.rejectionReason = body['reason'];
  entry.version++;
  count(id);
});
on('POST', '/internships/:id/register/final-approval', ([id], body) => {
  const user = me();
  if (user.role !== 'PROFESSOR') fail(403);
  const data = register(id);
  requireActive(internship(id));
  const ready =
    data.entries.every((e) => e.status === 'APPROVED') &&
    data.approvedMinutes >= data.requiredMinutes;
  if (!ready) fail(409, 'REGISTER_NOT_APPROVABLE');
  if (body['approvedMinutes'] !== data.approvedMinutes) fail(409, 'REGISTER_CHANGED');
  db.finalApprovals[id] = { approvedAt: now(), professorId: user.id };
  const item = internship(id);
  item.status = 'COMPLETED';
  item.completedAt = now();
});

on('GET', '/internships/:id/feedback', ([id]) => {
  if (!['PROFESSOR', 'COMPANY'].includes(me().role)) fail(403);
  return db.feedback[internship(id).id] ?? [];
});
on('POST', '/internships/:id/feedback', ([id], body) => {
  const { role, firstName, lastName } = me();
  if (role !== 'COMPANY') fail(403);
  const { status } = internship(id);
  if (status !== 'ACTIVE' && status !== 'COMPLETED') fail(409, 'INTERNSHIP_NOT_ACTIVE');
  const item = {
    id: newId(),
    text: body['text'],
    createdAt: now(),
    author: { firstName, lastName },
  };
  (db.feedback[internship(id).id] ??= []).unshift(item);
  return item;
});

function answer(request: HttpRequest<unknown>): Observable<HttpResponse<unknown>> {
  const path = request.url.split('?')[0];
  try {
    for (const [method, pattern, handler] of routes) {
      const match = method === request.method && pattern.exec(path);
      if (match) {
        const body = handler(match.slice(1), request.body as Body, request);
        // A copy, as from the network: the pages cannot change the data of the demo.
        return of(new HttpResponse({ status: 200, body: structuredClone(body ?? null) }));
      }
    }
    fail(404);
  } catch (failure) {
    if (!(failure instanceof Failure)) {
      return throwError(() => failure);
    }
    const { status, code, field } = failure;
    // The OAuth2 endpoints tell their errors in their own way.
    const error =
      code === 'invalid_grant'
        ? { error: code }
        : field
          ? { status, code: 'VALIDATION_ERROR', errors: [{ field, code }] }
          : { status, code };
    return throwError(() => new HttpErrorResponse({ status, error, url: path }));
  }
}

export const demoBackend: HttpInterceptorFn = (request) =>
  timer(150).pipe(switchMap(() => answer(request).pipe(delay(0))));
