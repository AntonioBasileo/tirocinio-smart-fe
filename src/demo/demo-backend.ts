import {
  HttpErrorResponse,
  HttpInterceptorFn,
  HttpRequest,
  HttpResponse,
} from '@angular/common/http';
import { delay, Observable, of, switchMap, throwError, timer } from 'rxjs';
import { DEFAULT_CONFIG } from '../app/core/app-config';
import {
  AppFeatures,
  AppNotification,
  AppSettings,
  HostOrganizationInput,
  Internship,
  ManagedUser,
  NewPerson,
  NewUser,
  Offer,
  Page,
  Recommendations,
  Register,
  RegisterEntry,
  Role,
  User,
} from '../app/core/models';
import { canDecide } from '../app/core/permissions';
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
    /** The number of a rule. */
    readonly limit?: number,
  ) {}
}

function fail(status: number, code?: string, field?: string, limit?: number): never {
  throw new Failure(status, code, field, limit);
}

/** What the admin has chosen. Everything is on, and there are no limits, until they save. */
let settings: AppSettings = { version: 1, ...structuredClone(DEFAULT_CONFIG) };

function requireFeature(name: keyof AppFeatures): void {
  if (!settings.features[name]) fail(403, 'FEATURE_DISABLED');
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

function myTrainee(id = me().id) {
  return found(db.trainees.find((trainee) => trainee.id === id));
}

const offerOf = (id: string) => db.offers.find((offer) => offer.id === id);

function visibleInternships(): Internship[] {
  const user = me();
  return db.internships.filter((item) => {
    switch (user.role) {
      case 'TRAINEE':
        return item.trainee.id === user.id;
      case 'PROMOTER_TUTOR':
        // The current promoter tutor of the trainee, not the one who followed the internship.
        return db.trainees.find((s) => s.id === item.trainee.id)?.promoterTutor?.id === user.id;
      case 'HOST_TUTOR':
        // Those of the offers that are theirs now.
        return offerOf(item.offer.id)?.hostTutor.id === user.id;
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

/** What a notification says when it does not say otherwise. */
const EMPTY_NEWS = {
  internshipId: null,
  offerTitle: null,
  hostOrganizationName: null,
  promoterTutor: null,
  hostTutor: null,
  administrator: null,
  actor: null,
};

type News = Pick<AppNotification, 'type'> & Partial<AppNotification>;

/** The latest come first. */
function notify(userId: string, news: News): void {
  db.notifications.unshift({
    ...EMPTY_NEWS,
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

/** Recomputes the totals and, the first time the hours are reached, notifies the trainee. */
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
    notify(item.trainee.id, { type: 'HOURS_REACHED', internshipId: id });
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
    notify(item.trainee.id, {
      type: 'INTERNSHIP_REQUEST_REMOVED',
      offerTitle: item.offer.title,
      hostOrganizationName: item.hostOrganization.name,
    });
  }
}

const isPending = (item: Internship) => item.status.startsWith('PENDING_');
const isOpen = (item: Internship) => isPending(item) || item.status === 'ACTIVE';

function saveEntry(id: string, body: RegisterEntry, entryId?: string): RegisterEntry {
  const user = me();
  const item = internship(id);
  const entries = (db.entries[id] ??= []);
  const current = entryId ? found(entries.find((e) => e.id === entryId)) : undefined;
  requireActive(item);
  if (body.date > today()) fail(422, 'ENTRY_IN_FUTURE');
  if (item.startedAt && body.date < dayInItaly(item.startedAt)) fail(422, 'ENTRY_BEFORE_START');
  const { rules } = settings;
  // Weekends and the term are for a new entry and for a change of date.
  if (body.date !== current?.date) {
    const day = new Date(body.date).getUTCDay();
    if (!rules.registerWeekendsAllowed && (day === 0 || day === 6))
      fail(422, 'ENTRY_ON_WEEKEND', 'date');
    const term = rules.registerEntryDeadlineDays;
    if (term !== null && Date.parse(today()) - Date.parse(body.date) > term * 86_400_000) {
      fail(422, 'ENTRY_DEADLINE_EXPIRED', 'date', term);
    }
  }
  if (body.endTime <= body.startTime) fail(422, 'INVALID_TIME_RANGE');
  if (current?.status === 'APPROVED') fail(409, 'ENTRY_LOCKED');
  const overlaps = entries.some(
    (e) =>
      e.id !== entryId &&
      e.date === body.date &&
      body.startTime < e.endTime &&
      body.endTime > e.startTime,
  );
  if (overlaps) fail(409, 'ENTRY_OVERLAP', 'startTime');
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const max = rules.registerMaxHoursPerDay;
  if (max !== null) {
    const counted = (list: RegisterEntry[]) =>
      list
        .filter((e) => e.date === body.date && e.status !== 'REJECTED')
        .reduce((total, e) => total + e.minutes, 0);
    const after =
      counted(entries.filter((e) => e.id !== entryId)) +
      minutes(body.endTime) -
      minutes(body.startTime);
    // Refused only if the day ends up over the maximum and longer than it was.
    if (after > max * 60 && after > counted(entries)) {
      fail(422, 'ENTRY_DAILY_LIMIT_EXCEEDED', 'endTime', max);
    }
  }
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
      // The table of access lets no one else write.
      role: user.role as RegisterEntry['createdBy']['role'],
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
  if (action === 'cancel') {
    if (!isPending(item)) fail(409, 'INTERNSHIP_STATE_INVALID');
    item.status = 'CANCELLED';
    return item;
  }
  if (!canDecide(role, item.status)) fail(409, 'INTERNSHIP_STATE_INVALID');
  if (action === 'reject') {
    item.status = 'REJECTED';
    item.rejectedBy = role === 'HOST_TUTOR' ? 'HOST' : 'PROMOTER';
    item.rejectionReason = reason;
  } else if (role === 'HOST_TUTOR') {
    item.status = 'PENDING_PROMOTER';
  } else {
    item.status = 'ACTIVE';
    item.startedAt = now();
  }
  return item;
}

function visibleOffers(): Offer[] {
  const user = me();
  const active = new Set(
    db.hostOrganizations.filter((o) => o.agreementStatus === 'ACTIVE').map((o) => o.id),
  );
  return db.offers.filter((offer) => {
    if (user.role === 'ADMIN') return true;
    if (user.role === 'HOST_TUTOR') return offer.hostTutor.id === user.id;
    return offer.status === 'OPEN' && active.has(offer.hostOrganization.id);
  });
}

/** A count of the skills in common: the real suggestions come from the AI of the back end. */
function recommend(traineeId: string): Recommendations {
  const trainee = myTrainee(traineeId);
  const mine = [...trainee.hardSkills, ...trainee.softSkills].map((s) => s.toLowerCase());
  const items = visibleOffers()
    .filter(() => mine.length)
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

const ADMIN: Role[] = ['ADMIN'];
const TRAINEE: Role[] = ['TRAINEE'];
const PROMOTER: Role[] = ['PROMOTER_TUTOR'];
const HOST: Role[] = ['HOST_TUTOR'];
const WRITERS: Role[] = ['TRAINEE', 'PROMOTER_TUTOR'];
const TUTORS: Role[] = ['PROMOTER_TUTOR', 'HOST_TUTOR'];
const OFFER_EDITORS: Role[] = ['HOST_TUTOR', 'ADMIN'];
const REGISTER = '/internships/:id/register';

/** Who may call what, in one place: the others get 403. What is not here is for everyone. */
const ACCESS: Record<string, Role[]> = {
  'GET /settings/app': ADMIN,
  'PUT /settings/app': ADMIN,
  'PUT /settings/internship-hours': ADMIN,
  'GET /users': ADMIN,
  'POST /users': ADMIN,
  'POST /users/:id/temporary-password': ADMIN,
  'POST /users/:id/deactivate': ADMIN,
  'POST /users/:id/reactivate': ADMIN,
  'POST /users/:id/erase': ADMIN,
  'PUT /users/:id/trainee-code': ADMIN,
  'GET /host-organizations': ADMIN,
  'POST /host-organizations': ADMIN,
  'PUT /host-organizations/:id/agreement': ADMIN,
  'GET /host-organizations/:id/pending-requests': ADMIN,
  'GET /host-organizations/:id/tutors': ADMIN,
  'POST /host-organizations/:id/tutors': ADMIN,
  'GET /offers/:id/pending-requests': OFFER_EDITORS,
  'POST /offers': OFFER_EDITORS,
  'PUT /offers/:id': OFFER_EDITORS,
  'GET /promoter-tutors': ['TRAINEE', 'ADMIN'],
  'GET /me/trainee-profile': TRAINEE,
  'PUT /me/trainee-profile': TRAINEE,
  'GET /me/recommendations': TRAINEE,
  'GET /trainees': PROMOTER,
  'GET /trainees/:id/recommendations': PROMOTER,
  'GET /proposals': WRITERS,
  'POST /proposals': PROMOTER,
  'POST /internships': TRAINEE,
  'POST /internships/:id/cancel': TRAINEE,
  'POST /internships/:id/approve': TUTORS,
  'POST /internships/:id/reject': TUTORS,
  'POST /internships/:id/interrupt': ADMIN,
  [`GET ${REGISTER}`]: ['TRAINEE', 'PROMOTER_TUTOR', 'HOST_TUTOR'],
  [`POST ${REGISTER}/entries`]: WRITERS,
  [`PUT ${REGISTER}/entries/:entry`]: WRITERS,
  [`DELETE ${REGISTER}/entries/:entry`]: WRITERS,
  [`POST ${REGISTER}/approvals`]: HOST,
  [`POST ${REGISTER}/entries/:entry/reject`]: HOST,
  [`POST ${REGISTER}/final-approval`]: PROMOTER,
  'GET /internships/:id/feedback': TUTORS,
  'POST /internships/:id/feedback': HOST,
};

type Body = Record<string, any>;
type Handler = (args: string[], body: Body, request: HttpRequest<unknown>) => unknown;

const routes: [string, RegExp, Handler, Role[] | undefined][] = [];
const on = (method: string, path: string, handler: Handler) =>
  routes.push([
    method,
    new RegExp(`^/api${path.replace(/:\w+/g, '([^/]+)')}$`),
    handler,
    ACCESS[`${method} ${path}`],
  ]);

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
on('GET', '/app-config', () => ({ features: settings.features, rules: settings.rules }));
on('GET', '/settings/app', () => {
  return settings;
});
on('PUT', '/settings/app', (_, body) => {
  const next = body as AppSettings;
  if (next.version !== settings.version) fail(409, 'SETTINGS_CHANGED');
  const same =
    JSON.stringify([next.features, next.rules]) ===
    JSON.stringify([settings.features, settings.rules]);
  if (!same) {
    settings = { ...structuredClone(next), version: settings.version + 1 };
  }
  return settings;
});

on('GET', '/me', () => userOf(me()));

const userOf = ({ id, firstName, lastName, email, role, hostOrganizationId }: User): User => ({
  id,
  firstName,
  lastName,
  email,
  role,
  hostOrganizationId,
});

function open(user: ManagedUser): User {
  sessionStorage.setItem(SESSION_KEY, user.id);
  sessionStorage.setItem(LOGIN_KEY, String(Date.now()));
  return userOf(user);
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
  return page(
    items.map(({ userId, ...news }) => news),
    request,
  );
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
  const trainee = db.trainees.find((s) => s.id === user.id);
  const organization = db.hostOrganizations.find((o) => o.id === user.hostOrganizationId);
  return {
    ...user,
    traineeCode: trainee?.traineeCode ?? null,
    hostOrganizationName: organization?.name ?? null,
  };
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
  data: Pick<ManagedUser, 'email' | 'firstName' | 'lastName' | 'role' | 'hostOrganizationId'>,
): ManagedUser => ({
  ...data,
  id: newId(),
  status: 'ACTIVE',
  mustChangePassword: true,
  temporaryPasswordExpiresAt: null,
});

/** Codes are unique, whatever the case. */
const codeUsed = (code: string, apart = '') =>
  db.trainees.some((t) => t.id !== apart && t.traineeCode?.toLowerCase() === code.toLowerCase());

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

/** Only an active promoter tutor can be chosen. */
function requirePromoter(id: string | null | undefined): void {
  const chosen = db.users.find((u) => u.id === id);
  if (id && !(chosen?.role === 'PROMOTER_TUTOR' && chosen.status === 'ACTIVE')) {
    fail(422, 'VALIDATION_ERROR', 'promoterTutorId');
  }
}

on('POST', '/users', (_, body) => {
  const data = body as NewUser;
  if (data.role === 'TRAINEE') requirePromoter(data.promoterTutorId);
  const { email, firstName, lastName, role } = data;
  if (data.role === 'TRAINEE' && !data.traineeCode?.trim() && settings.rules.traineeCodeRequired) {
    fail(422, 'TRAINEE_CODE_REQUIRED', 'traineeCode');
  }
  if (emailUsed(email)) fail(409, 'EMAIL_ALREADY_USED', 'email');
  const user = account({ email, firstName, lastName, role, hostOrganizationId: null });
  if (data.role === 'TRAINEE') {
    const traineeCode = data.traineeCode?.trim() || null;
    if (traineeCode && codeUsed(traineeCode)) fail(409, 'TRAINEE_CODE_TAKEN', 'traineeCode');
    db.trainees.push({
      id: user.id,
      email,
      firstName,
      lastName,
      traineeCode,
      hardSkills: data.hardSkills,
      softSkills: data.softSkills,
      promoterTutor: data.promoterTutorId ? personOf(anyUser(data.promoterTutorId)) : null,
    });
  }
  db.users.push(user);
  return issue(user);
});
on('POST', '/users/:id/temporary-password', ([id]) => {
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
    users.filter((u) => matches(request, [u.firstName, u.lastName, u.email, u.traineeCode])),
    request,
  );
});
/** The trainees and open internships of a promoter tutor go to another one. */
function replacePromoter(user: ManagedUser, replacementId: string | undefined): void {
  const trainees = db.trainees.filter((t) => t.promoterTutor?.id === user.id);
  const internships = db.internships.filter((i) => i.promoterTutor.id === user.id && isOpen(i));
  if (!trainees.length && !internships.length) return;
  if (!replacementId) fail(409, 'REPLACEMENT_PROMOTER_TUTOR_REQUIRED');
  const other = db.users.find(
    (u) =>
      u.id === replacementId &&
      u.id !== user.id &&
      u.role === 'PROMOTER_TUTOR' &&
      u.status === 'ACTIVE',
  );
  if (!other) fail(422, 'VALIDATION_ERROR', 'replacementPromoterTutorId');
  const promoterTutor = personOf(other);
  trainees.forEach((t) => (t.promoterTutor = promoterTutor));
  internships.forEach((i) => (i.promoterTutor = promoterTutor));
  trainees.forEach((t) => notify(t.id, { type: 'PROMOTER_TUTOR_CHANGED', promoterTutor }));
  notify(other.id, { type: 'TRAINEES_ASSIGNED', promoterTutor: personOf(user) });
}

const isTutorOf = (user: ManagedUser | undefined, organizationId: string | null) =>
  user?.role === 'HOST_TUTOR' &&
  user.status === 'ACTIVE' &&
  user.hostOrganizationId === organizationId;

/** The offers go to another tutor, and with them their internships, ended ones too. */
function passOffers(offers: Offer[], other: ManagedUser): void {
  const hostTutor = personOf(other);
  const ids = new Set(offers.map((o) => o.id));
  offers.forEach((o) => (o.hostTutor = hostTutor));
  const moved = db.internships.filter((i) => ids.has(i.offer.id));
  moved.forEach((i) => (i.hostTutor = hostTutor));
  const hostOrganizationName = offers[0].hostOrganization.name;
  const told = moved.filter(isOpen).flatMap((i) => [i.trainee.id, i.promoterTutor.id]);
  for (const userId of new Set(told)) {
    notify(userId, { type: 'HOST_TUTOR_CHANGED', hostTutor, hostOrganizationName });
  }
  notify(other.id, { type: 'OFFERS_ASSIGNED', hostOrganizationName });
}

function replaceHost(user: ManagedUser, replacementId: string | undefined): void {
  const offers = db.offers.filter((o) => o.hostTutor.id === user.id);
  if (!offers.length) return;
  if (!replacementId) fail(409, 'REPLACEMENT_HOST_TUTOR_REQUIRED');
  const other = db.users.find((u) => u.id === replacementId && u.id !== user.id);
  if (!isTutorOf(other, user.hostOrganizationId)) {
    fail(422, 'VALIDATION_ERROR', 'replacementHostTutorId');
  }
  passOffers(offers, other!);
}

/** The other administrators are told who has been deactivated. */
function tellDeactivation(user: ManagedUser): void {
  const actor = me();
  const news: News =
    user.role === 'PROMOTER_TUTOR'
      ? { type: 'PROMOTER_TUTOR_DEACTIVATED', promoterTutor: personOf(user) }
      : user.role === 'HOST_TUTOR'
        ? {
            type: 'HOST_TUTOR_DEACTIVATED',
            hostTutor: personOf(user),
            hostOrganizationName: managed(user).hostOrganizationName,
          }
        : { type: 'ADMIN_DEACTIVATED', administrator: personOf(user), actor: personOf(actor) };
  for (const admin of otherAdmins(actor.id, user.id)) {
    notify(admin.id, news);
  }
}

on('POST', '/users/:id/deactivate', ([id], body) => {
  const user = anyUser(id);
  if (user.id === me().id) fail(409, 'CANNOT_DEACTIVATE_SELF');
  if (user.role === 'TRAINEE') fail(409, 'TRAINEE_MUST_BE_ERASED');
  if (user.status === 'DISABLED') return managed(user);
  if (user.role === 'PROMOTER_TUTOR') replacePromoter(user, body['replacementPromoterTutorId']);
  if (user.role === 'HOST_TUTOR') {
    replaceHost(user, body['replacementHostTutorId']);
    // Never signed in: nothing to keep, and the email is free again.
    if (!signedIn.has(user.id)) {
      db.users = db.users.filter((u) => u !== user);
      db.notifications = db.notifications.filter((n) => n.userId !== user.id);
      return null;
    }
  }
  user.status = 'DISABLED';
  tellDeactivation(user);
  return managed(user);
});
on('POST', '/users/:id/reactivate', ([id]) => {
  const user = anyUser(id);
  if (user.status !== 'DISABLED') fail(409, 'USER_NOT_DEACTIVATED');
  // The old password is no longer good.
  user.status = 'ACTIVE';
  notify(user.id, { type: 'PASSWORD_RESET_BY_ADMIN' });
  if (TUTORS.includes(user.role)) notify(user.id, { type: 'ACCOUNT_DEACTIVATED' });
  tellPasswordReset(user);
  return issue(user);
});
on('POST', '/users/:id/erase', ([id], body) => {
  const user = anyUser(id);
  if (user.role !== 'TRAINEE') fail(409, 'NOT_A_TRAINEE');
  if (body['confirmEmail']?.toLowerCase() !== user.email.toLowerCase()) {
    fail(422, 'CONFIRMATION_MISMATCH');
  }
  const own = db.internships.filter((i) => i.trainee.id === id);
  if (own.some((i) => i.status === 'ACTIVE')) fail(409, 'TRAINEE_HAS_ACTIVE_INTERNSHIP');
  for (const item of own) {
    delete db.entries[item.id];
    delete db.finalApprovals[item.id];
    delete db.feedback[item.id];
  }
  db.internships = db.internships.filter((i) => i.trainee.id !== id);
  db.proposals = db.proposals.filter((p) => p.trainee.id !== id);
  db.notifications = db.notifications.filter((n) => n.userId !== id);
  db.trainees = db.trainees.filter((s) => s.id !== id);
  db.users = db.users.filter((u) => u.id !== id);
});
on('PUT', '/users/:id/trainee-code', ([id], body) => {
  const trainee = found(db.trainees.find((s) => s.id === id));
  const code = body['traineeCode']?.trim() || null;
  if (code && code.length > 20) fail(422, 'STRING_TOO_LONG', 'traineeCode');
  if (!code && settings.rules.traineeCodeRequired) {
    fail(422, 'TRAINEE_CODE_REQUIRED', 'traineeCode');
  }
  if (code && codeUsed(code, id)) fail(409, 'TRAINEE_CODE_TAKEN', 'traineeCode');
  trainee.traineeCode = code;
  return managed(anyUser(id));
});
on('GET', '/offers/:id/pending-requests', ([id]) => {
  found(visibleOffers().find((o) => o.id === id));
  return { count: db.internships.filter((i) => i.offer.id === id && isPending(i)).length };
});

const organization = (id: string) => found(db.hostOrganizations.find((o) => o.id === id));

on('GET', '/host-organizations/:id/pending-requests', ([id]) => {
  organization(id);
  const count = db.internships.filter((i) => i.hostOrganization.id === id && isPending(i)).length;
  return { count };
});
on('GET', '/host-organizations', (_, __, request) => {
  const status = request.params.get('agreementStatus');
  return page(
    db.hostOrganizations.filter(
      (o) =>
        (!status || o.agreementStatus === status) &&
        matches(request, [o.name, o.city, o.vatNumber]),
    ),
    request,
  );
});

/** A tutor added to an organization, with the password that is shown once. */
function addTutor(person: NewPerson, hostOrganizationId: string) {
  const { email, firstName, lastName } = person;
  const user = account({ email, firstName, lastName, role: 'HOST_TUTOR', hostOrganizationId });
  db.users.push(user);
  return issue(user);
}

on('POST', '/host-organizations', (_, body) => {
  const { tutor, ...data } = body as HostOrganizationInput;
  if (db.hostOrganizations.some((o) => o.vatNumber === data.vatNumber)) {
    fail(409, 'VAT_NUMBER_ALREADY_USED', 'vatNumber');
  }
  if (emailUsed(tutor.email)) fail(409, 'EMAIL_ALREADY_USED', 'tutor.email');
  const hostOrganization = { ...data, id: newId(), agreementStatus: 'ACTIVE' as const };
  db.hostOrganizations.push(hostOrganization);
  const { temporaryPassword, expiresAt } = addTutor(tutor, hostOrganization.id);
  return { hostOrganization, temporaryPassword, expiresAt };
});
on('GET', '/host-organizations/:id/tutors', ([id]) => {
  organization(id);
  return db.users.filter((u) => u.hostOrganizationId === id).map(managed);
});
on('POST', '/host-organizations/:id/tutors', ([id], body) => {
  organization(id);
  if (emailUsed(body['email'])) fail(409, 'EMAIL_ALREADY_USED', 'email');
  return addTutor(body as NewPerson, id);
});
on('PUT', '/host-organizations/:id/agreement', ([id], body) => {
  const hostOrganization = organization(id);
  hostOrganization.agreementStatus = body['status'];
  if (hostOrganization.agreementStatus === 'INACTIVE') {
    dropPending((item) => item.hostOrganization.id === id);
  }
  return hostOrganization;
});

on('GET', '/offers', (_, __, request) => {
  const of = request.params.get('hostOrganizationId');
  const items = visibleOffers().filter(
    (o) =>
      (!of || o.hostOrganization.id === of) &&
      matches(request, [o.title, o.hostOrganization.name, ...o.hardSkills, ...o.softSkills]),
  );
  items.sort((a, b) => a.title.localeCompare(b.title, 'it'));
  return page(items, request);
});

function saveOffer(body: Body, id?: string): Offer {
  const user = me();
  const current = id ? found(visibleOffers().find((o) => o.id === id)) : undefined;
  const { hostTutorId, ...data } = body;
  // A host tutor has their own offers; without a tutor, a change leaves the one it has.
  const tutorId = user.role === 'HOST_TUTOR' ? user.id : (hostTutorId ?? current?.hostTutor.id);
  const tutor = db.users.find((u) => u.id === tutorId) ?? fail(422, 'HOST_TUTOR_REQUIRED');
  // A new offer needs an active host tutor.
  if (!current && !(tutor.role === 'HOST_TUTOR' && tutor.status === 'ACTIVE')) {
    fail(422, 'HOST_TUTOR_REQUIRED');
  }
  const of = current?.hostOrganization.id ?? tutor.hostOrganizationId;
  const changes = tutor.id !== current?.hostTutor.id;
  if (changes && !isTutorOf(tutor, of)) fail(422, 'VALIDATION_ERROR', 'hostTutorId');
  const hostOrganization = organization(of!);
  if (!current && hostOrganization.agreementStatus !== 'ACTIVE') fail(409, 'AGREEMENT_INACTIVE');
  const offer: Offer = {
    ...(data as Offer),
    id: id ?? newId(),
    hostOrganization: { id: hostOrganization.id, name: hostOrganization.name },
    hostTutor: current?.hostTutor ?? personOf(tutor),
  };
  db.offers = [...db.offers.filter((o) => o.id !== offer.id), offer];
  if (current && changes) passOffers([offer], tutor);
  if (offer.status === 'CLOSED') dropPending((item) => item.offer.id === offer.id);
  return offer;
}
on('POST', '/offers', (_, body) => saveOffer(body));
on('PUT', '/offers/:id', ([id], body) => saveOffer(body, id));

on('GET', '/settings/internship-hours', () => db.defaults);
on('PUT', '/settings/internship-hours', (_, body) => {
  db.defaults = { hours: body['hours'] };
  return db.defaults;
});

on('GET', '/promoter-tutors', () => {
  const { role } = me();
  return db.users
    .filter((u) => u.role === 'PROMOTER_TUTOR' && u.status === 'ACTIVE')
    .sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`))
    .map(({ id, firstName, lastName, email }) => ({
      id,
      firstName,
      lastName,
      email: role === 'ADMIN' ? email : null,
    }));
});
on('GET', '/me/trainee-profile', () => myTrainee());
on('PUT', '/me/trainee-profile', (_, body) => {
  const trainee = myTrainee();
  requirePromoter(body['promoterTutorId']);
  const promoterTutor = db.users.find((u) => u.id === body['promoterTutorId']);
  if (
    (promoterTutor?.id ?? null) !== (trainee.promoterTutor?.id ?? null) &&
    db.internships.some((i) => i.trainee.id === trainee.id && isOpen(i))
  ) {
    fail(409, 'PROMOTER_TUTOR_LOCKED');
  }
  trainee.promoterTutor = promoterTutor
    ? { id: promoterTutor.id, firstName: promoterTutor.firstName, lastName: promoterTutor.lastName }
    : null;
  trainee.hardSkills = body['hardSkills'];
  trainee.softSkills = body['softSkills'];
  return trainee;
});
on('GET', '/trainees', (_, __, request) =>
  page(
    db.trainees.filter(
      (s) =>
        s.promoterTutor?.id === me().id &&
        matches(request, [s.firstName, s.lastName, s.traineeCode]),
    ),
    request,
  ),
);
on('GET', '/proposals', () => {
  requireFeature('proposals');
  const { id } = me();
  return db.proposals.filter((p) => p.trainee.id === id || p.promoterTutor.id === id);
});
on('POST', '/proposals', (_, body) => {
  if (!body['traineeId']) fail(422, 'VALIDATION_ERROR', 'traineeId');
  if (!body['offerId']) fail(422, 'VALIDATION_ERROR', 'offerId');
  if ((body['message']?.length ?? 0) > 500) fail(422, 'STRING_TOO_LONG', 'message');
  requireFeature('proposals');
  const { id, firstName, lastName } = me();
  const trainee = myTrainee(body['traineeId']);
  if (trainee.promoterTutor?.id !== id) fail(404);
  const offer = visibleOffers().find((o) => o.id === body['offerId']);
  if (!offer) fail(409, 'OFFER_NOT_AVAILABLE');
  const proposal = {
    id: newId(),
    trainee: { id: trainee.id, firstName: trainee.firstName, lastName: trainee.lastName },
    promoterTutor: { id, firstName, lastName },
    offer,
    message: body['message'],
    createdAt: now(),
  };
  db.proposals.unshift(proposal);
  return proposal;
});
on('GET', '/me/recommendations', () => {
  requireFeature('recommendations');
  return recommend(me().id);
});
on('GET', '/trainees/:id/recommendations', ([id]) => {
  requireFeature('recommendations');
  if (myTrainee(id).promoterTutor?.id !== me().id) fail(404);
  return recommend(id);
});

on('GET', '/internships', (_, __, request) => {
  const statuses = request.params.getAll('status') ?? [];
  // A host tutor cannot search by the code of a trainee.
  const numbers = me().role !== 'HOST_TUTOR';
  return page(
    visibleInternships().filter(
      (i) =>
        (!statuses.length || statuses.includes(i.status)) &&
        matches(request, [
          i.trainee.firstName,
          i.trainee.lastName,
          i.offer.title,
          i.hostOrganization.name,
          numbers ? db.trainees.find((s) => s.id === i.trainee.id)?.traineeCode : null,
        ]),
    ),
    request,
  );
});
on('GET', '/internships/:id', ([id]) => internship(id));
on('POST', '/internships', (_, body) => {
  const trainee = myTrainee();
  const offer = visibleOffers().find((o) => o.id === body['offerId']);
  if (!trainee.promoterTutor) fail(409, 'PROMOTER_TUTOR_REQUIRED');
  if (!offer) fail(409, 'OFFER_NOT_AVAILABLE');
  if (visibleInternships().some(isOpen)) {
    fail(409, 'INTERNSHIP_ALREADY_OPEN');
  }
  const { id, firstName, lastName, email } = trainee;
  const item: Internship = {
    id: newId(),
    status: 'PENDING_HOST',
    trainee: { id, firstName, lastName, email },
    promoterTutor: trainee.promoterTutor,
    hostTutor: offer.hostTutor,
    offer: { id: offer.id, title: offer.title },
    hostOrganization: offer.hostOrganization,
    requiredHours: offer.requiredHours,
    loggedMinutes: 0,
    approvedMinutes: 0,
    requestedAt: now(),
    startedAt: null,
    completedAt: null,
    rejectionReason: null,
    rejectedBy: null,
    interruptedAt: null,
    interruptionReason: null,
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
  const item = internship(id);
  const reason = body['reason']?.trim();
  if (!reason || reason.length > 1000) fail(422, 'VALIDATION_ERROR');
  if (item.status !== 'ACTIVE') fail(409, 'INTERNSHIP_NOT_ACTIVE');
  item.status = 'INTERRUPTED';
  item.interruptedAt = now();
  item.interruptionReason = reason;
  notify(item.trainee.id, {
    type: 'INTERNSHIP_INTERRUPTED',
    internshipId: item.id,
    offerTitle: item.offer.title,
    hostOrganizationName: item.hostOrganization.name,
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
  const entry = found(register(id).entries.find((e) => e.id === entryId));
  requireActive(internship(id));
  if (entry.status === 'APPROVED') fail(409, 'ENTRY_LOCKED');
  db.entries[id] = db.entries[id].filter((e) => e.id !== entryId);
  count(id);
});
/** The entry the host organization has seen: changed or deleted in the meantime, nothing is done. */
function seen(id: string, entryId: string, version: number): RegisterEntry {
  const entry = register(id).entries.find((e) => e.id === entryId);
  if (!entry || entry.version !== version) fail(409, 'ENTRY_CHANGED');
  if (entry.status !== 'PENDING') fail(409, 'ENTRY_LOCKED');
  return entry;
}
on('POST', '/internships/:id/register/approvals', ([id], body) => {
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
  requireActive(internship(id));
  const entry = seen(id, entryId, body['version']);
  entry.status = 'REJECTED';
  entry.rejectionReason = body['reason'];
  entry.version++;
  count(id);
});
on('POST', '/internships/:id/register/final-approval', ([id], body) => {
  const user = me();
  const data = register(id);
  requireActive(internship(id));
  const ready =
    data.entries.every((e) => e.status === 'APPROVED') &&
    data.approvedMinutes >= data.requiredMinutes;
  if (!ready) fail(409, 'REGISTER_NOT_APPROVABLE');
  if (body['approvedMinutes'] !== data.approvedMinutes) fail(409, 'REGISTER_CHANGED');
  db.finalApprovals[id] = { approvedAt: now(), promoterTutorId: user.id };
  const item = internship(id);
  item.status = 'COMPLETED';
  item.completedAt = now();
});

on('GET', '/internships/:id/feedback', ([id]) => {
  requireFeature('feedback');
  return db.feedback[internship(id).id] ?? [];
});
on('POST', '/internships/:id/feedback', ([id], body) => {
  if (!body['text']?.trim()) fail(422, 'VALIDATION_ERROR', 'text');
  if (body['text'].length > 2000) fail(422, 'STRING_TOO_LONG', 'text');
  requireFeature('feedback');
  const { firstName, lastName } = me();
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

/** A 422 on the form of a field is a validation error; a rule or a conflict keeps its code. */
function refusedField(status: number, code: string, field: string, limit?: number) {
  const ofForm = ['VALIDATION_ERROR', 'STRING_TOO_LONG', 'PASSWORD_UNCHANGED'].includes(code);
  const why =
    code === 'VALIDATION_ERROR' || !ofForm
      ? code === 'ENTRY_OVERLAP'
        ? 'OVERLAP'
        : 'VALUE_ERROR'
      : code;
  return {
    status,
    code: ofForm ? 'VALIDATION_ERROR' : code,
    limit,
    errors: [{ field, code: why }],
  };
}

function answer(request: HttpRequest<unknown>): Observable<HttpResponse<unknown>> {
  const path = request.url.split('?')[0];
  try {
    for (const [method, pattern, handler, roles] of routes) {
      const match = method === request.method && pattern.exec(path);
      if (match) {
        // The role comes before anything said about the request.
        if (roles && !roles.includes(me().role)) fail(403, 'FORBIDDEN');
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
    const { status, code, field, limit } = failure;
    // The OAuth2 endpoints tell their errors in their own way.
    const error =
      code === 'invalid_grant'
        ? { error: code }
        : field
          ? refusedField(status, code!, field, limit)
          : { status, code };
    return throwError(() => new HttpErrorResponse({ status, error, url: path }));
  }
}

export const demoBackend: HttpInterceptorFn = (request, next) =>
  // The files of the application are served as they are.
  request.url.startsWith('/api/')
    ? timer(150).pipe(switchMap(() => answer(request).pipe(delay(0))))
    : next(request);
