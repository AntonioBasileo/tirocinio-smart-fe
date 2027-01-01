import {
  HttpClient,
  HttpErrorResponse,
  HttpParams,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import {
  AppNotification,
  Company,
  CompanyWithPassword,
  Feedback,
  Internship,
  ManagedUser,
  Offer,
  Page,
  Proposal,
  Register,
  RegisterEntry,
  StudentProfile,
  UserWithPassword,
} from '../app/core/models';
import { dayInItaly, today } from '../app/shared/format';
import { demoAuthorize, demoBackend } from './demo-backend';
import { demoData } from './demo-data';

/**
 * The rules of the back end of the demo, called without the pages. Its data outlive a test, so each
 * one works with users, companies and offers of its own.
 */
describe('back end of the demo', () => {
  const ADMIN = 'admin@unisa.example';
  let next = 1;

  beforeEach(() => {
    // The demo waits before each answer: the clock of the tests does not.
    vi.useFakeTimers();
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([demoBackend]))],
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    sessionStorage.clear();
  });

  async function send<T>(method: string, address: string, body: unknown = null): Promise<T> {
    const [path, query] = address.split('?');
    const params = new HttpParams({ fromString: query ?? '' });
    const [answer] = await Promise.all([
      firstValueFrom(
        TestBed.inject(HttpClient).request<T>(method, `/api${path}`, { body, params }),
      ),
      vi.advanceTimersByTimeAsync(200),
    ]);
    return answer;
  }

  /** The status and the code of a request that has to fail. */
  async function refusal(method: string, path: string, body: unknown = null): Promise<string> {
    try {
      await send(method, path, body);
    } catch (error) {
      if (error instanceof HttpErrorResponse) {
        return [error.status, error.error.code].filter(Boolean).join(' ');
      }
      throw error;
    }
    return 'accepted';
  }

  const OWN = 'prova-prova';
  const enter = (email: string) =>
    send<ManagedUser>('POST', '/auth/login', { email, password: OWN });

  /** The first access, with which the temporary password is replaced. */
  const start = (email: string, temporaryPassword: string) =>
    send<ManagedUser>('POST', '/auth/first-password', {
      email,
      temporaryPassword,
      newPassword: OWN,
    });

  const latest = async () => (await send<Page<AppNotification>>('GET', '/notifications')).items[0];

  const person = (name: string) => ({
    firstName: name,
    lastName: 'Prova',
    email: `demo-${name}-${next++}@studenti.unisa.it`.toLowerCase(),
  });

  async function newProfessor(): Promise<ManagedUser> {
    await enter(ADMIN);
    const { user, temporaryPassword } = await send<UserWithPassword>('POST', '/users', {
      ...person('Professore'),
      role: 'PROFESSOR',
    });
    return start(user.email, temporaryPassword);
  }

  async function newCompany(): Promise<Company> {
    await enter(ADMIN);
    const { company, temporaryPassword } = await send<CompanyWithPassword>('POST', '/companies', {
      name: `Azienda ${next}`,
      vatNumber: `9${String(next++).padStart(10, '0')}`,
      delegate: person('Delegato'),
    });
    await start(company.delegate.email, temporaryPassword);
    return company;
  }

  async function newOffer(company: Company): Promise<Offer> {
    await enter(company.delegate.email);
    return send('POST', '/offers', {
      title: `Offerta ${next++}`,
      description: 'Prova',
      degreeLevel: 'BACHELOR',
      requiredHours: 1,
      hardSkills: [],
      softSkills: [],
      status: 'OPEN',
    });
  }

  const choose = (professor: ManagedUser) =>
    send('PUT', '/me/student-profile', {
      professorId: professor.id,
      hardSkills: [],
      softSkills: [],
    });

  const studentOf = (data: ReturnType<typeof person>, studentNumber = `T${next++}`) => ({
    ...data,
    role: 'STUDENT',
    studentNumber,
    degreeLevel: 'BACHELOR',
    hardSkills: [],
    softSkills: [],
  });

  async function newStudent(professor: ManagedUser, data = person('Studente')): Promise<string> {
    await enter(ADMIN);
    const { user, temporaryPassword } = await send<UserWithPassword>(
      'POST',
      '/users',
      studentOf(data),
    );
    await start(user.email, temporaryPassword);
    await choose(professor);
    return user.email;
  }

  type Step = 'PENDING_PROFESSOR' | 'PENDING_COMPANY' | 'ACTIVE';

  /** An internship of a new student, taken to the given status. */
  async function newInternship(
    status: Step,
    professor: ManagedUser,
    company: Company,
    offer: Offer,
  ): Promise<{ id: string; student: string }> {
    const student = await newStudent(professor);
    const { id } = await send<Internship>('POST', '/internships', { offerId: offer.id });
    if (status !== 'PENDING_PROFESSOR') {
      await enter(professor.email);
      await send('POST', `/internships/${id}/approve`);
    }
    if (status === 'ACTIVE') {
      await enter(company.delegate.email);
      await send('POST', `/internships/${id}/approve`);
    }
    return { id, student };
  }

  const entry = (data: Partial<RegisterEntry> = {}) => ({
    date: today(),
    startTime: '09:00',
    endTime: '10:00',
    activity: 'Prova',
    ...data,
  });

  /** An internship with one approved hour, the only one it needs, and the whole register approved. */
  async function newCompleted(professor: ManagedUser, company: Company, offer: Offer) {
    const item = await newInternship('ACTIVE', professor, company, offer);
    const register = `/internships/${item.id}/register`;
    await enter(item.student);
    const day = await send<RegisterEntry>('POST', `${register}/entries`, entry());
    await enter(company.delegate.email);
    await send('POST', `${register}/approvals`, {
      entries: [{ id: day.id, version: day.version }],
    });
    await enter(professor.email);
    await send('POST', `${register}/final-approval`, { approvedMinutes: 60 });
    return { ...item, register, day };
  }

  it.each([
    [
      'the offer is closed',
      async (company: Company, offer: Offer) => {
        await enter(company.delegate.email);
        await send('PUT', `/offers/${offer.id}`, { ...offer, status: 'CLOSED' });
      },
    ],
    [
      'the agreement is deactivated',
      async (company: Company) => {
        await enter(ADMIN);
        await send('PUT', `/companies/${company.id}/agreement`, { status: 'INACTIVE' });
      },
    ],
  ])('deletes the pending requests, not the internships in progress, when %s', async (_, stop) => {
    const professor = await newProfessor();
    const company = await newCompany();
    const offer = await newOffer(company);
    const other = await newCompany();
    const otherOffer = await newOffer(other);
    const first = await newInternship('PENDING_PROFESSOR', professor, company, offer);
    const second = await newInternship('PENDING_COMPANY', professor, company, offer);
    const active = await newInternship('ACTIVE', professor, company, offer);
    const unrelated = await newInternship('PENDING_PROFESSOR', professor, other, otherOffer);

    await stop(company, offer);

    await enter(professor.email);
    expect(await refusal('POST', `/internships/${first.id}/approve`)).toBe('404');
    const { items } = await send<Page<Internship>>('GET', '/internships');
    expect(items.map(({ id, status }) => [id, status])).toEqual([
      [unrelated.id, 'PENDING_PROFESSOR'],
      [active.id, 'ACTIVE'],
    ]);
    await enter(company.delegate.email);
    expect(await refusal('POST', `/internships/${second.id}/approve`)).toBe('404');

    // The internship in progress goes on.
    await enter(active.student);
    await send('POST', `/internships/${active.id}/register/entries`, entry());

    // Who had a request deleted is free to send another one, but not for the same offer.
    for (const { student } of [first, second]) {
      await enter(student);
      expect(await refusal('POST', '/internships', { offerId: offer.id })).toBe(
        '409 OFFER_NOT_AVAILABLE',
      );
      const again = await send<Internship>('POST', '/internships', { offerId: otherOffer.id });
      expect(again.status).toBe('PENDING_PROFESSOR');
      expect(await latest()).toMatchObject({
        type: 'INTERNSHIP_REQUEST_REMOVED',
        internshipId: null,
        offerTitle: offer.title,
        companyName: company.name,
      });
    }
  });

  it('refuses every write on the register of a completed internship', async () => {
    const professor = await newProfessor();
    const company = await newCompany();
    const { register, day, student } = await newCompleted(
      professor,
      company,
      await newOffer(company),
    );
    const refused = '409 INTERNSHIP_NOT_ACTIVE';
    const path = `${register}/entries/${day.id}`;
    const later = entry({ startTime: '11:00', endTime: '12:00' });

    for (const email of [student, professor.email]) {
      await enter(email);
      expect(await refusal('POST', `${register}/entries`, later)).toBe(refused);
      expect(await refusal('PUT', path, { ...later, version: 2 })).toBe(refused);
      expect(await refusal('DELETE', path)).toBe(refused);
    }
    expect(await refusal('POST', `${register}/final-approval`, { approvedMinutes: 60 })).toBe(
      refused,
    );

    await enter(company.delegate.email);
    const entries = [{ id: day.id, version: 2 }];
    expect(await refusal('POST', `${register}/approvals`, { entries })).toBe(refused);
    expect(await refusal('POST', `${path}/reject`, { version: 2, reason: 'No' })).toBe(refused);
    // Who may not approve the register is told so before its status.
    expect(await refusal('POST', `${register}/final-approval`, { approvedMinutes: 60 })).toBe(
      '403',
    );

    const { entries: left } = await send<Register>('GET', register);
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ id: day.id, status: 'APPROVED', startTime: '09:00' });
  });

  it('shows a concluded internship to the new professor and leaves the proposals to the previous one', async () => {
    const previous = await newProfessor();
    const current = await newProfessor();
    const company = await newCompany();
    const offer = await newOffer(company);
    const { id, student, register } = await newCompleted(previous, company, offer);
    await enter(company.delegate.email);
    await send('POST', `/internships/${id}/feedback`, { text: 'Ottimo lavoro' });
    const { id: studentId } = await enter(student);
    await enter(previous.email);
    const proposal = await send<Proposal>('POST', '/proposals', {
      studentId,
      offerId: offer.id,
      message: 'Adatta a te',
    });

    await enter(student);
    await choose(current);

    await enter(current.email);
    const seen = await send<Page<Internship>>('GET', '/internships');
    expect(seen.items.map((item) => [item.id, item.status])).toEqual([[id, 'COMPLETED']]);
    expect((await send<Register>('GET', register)).entries).toHaveLength(1);
    const feedback = await send<Feedback[]>('GET', `/internships/${id}/feedback`);
    expect(feedback.map(({ text }) => text)).toEqual(['Ottimo lavoro']);
    expect(await send('GET', '/proposals')).toEqual([]);

    await enter(previous.email);
    expect((await send<Page<Internship>>('GET', '/internships')).items).toEqual([]);
    expect((await send<Page<unknown>>('GET', '/students')).items).toEqual([]);
    for (const path of [`/internships/${id}`, register, `/internships/${id}/feedback`]) {
      expect(await refusal('GET', path)).toBe('404');
    }
    const sent = await send<Proposal[]>('GET', '/proposals');
    expect(sent.map((item) => item.id)).toEqual([proposal.id]);
  });

  it('refuses a second company with the same VAT number', async () => {
    const { vatNumber } = await newCompany();
    const company = { name: 'Altra', vatNumber, delegate: person('Delegato') };
    expect(await refusal('POST', '/companies', company)).toBe('409 VAT_NUMBER_ALREADY_USED');
  });

  const status = async (path: string, id: string) =>
    (await send<Page<{ id: string; status: string }>>('GET', path, null)).items.find(
      (item) => item.id === id,
    )?.status;

  it('gives a student number to one student only', async () => {
    await enter(ADMIN);
    const create = (number: string) =>
      refusal('POST', '/users', studentOf(person('Studente'), number));
    expect(await create('UNICA')).toBe('accepted');
    expect(await create('UNICA')).toBe('409 STUDENT_NUMBER_TAKEN');
    const { user } = await send<UserWithPassword>(
      'POST',
      '/users',
      studentOf(person('Studente'), 'ALTRA'),
    );
    expect(user.studentNumber).toBe('ALTRA');

    const path = `/users/${user.id}/student-number`;
    expect(await refusal('PUT', path, { studentNumber: 'UNICA' })).toBe('409 STUDENT_NUMBER_TAKEN');
    const corrected = await send<ManagedUser>('PUT', path, { studentNumber: 'NUOVA' });
    expect(corrected.studentNumber).toBe('NUOVA');
  });

  it('interrupts an internship for good, for all those involved', async () => {
    const professor = await newProfessor();
    const company = await newCompany();
    const offer = await newOffer(company);
    const { id, student } = await newInternship('ACTIVE', professor, company, offer);
    const register = `/internships/${id}/register`;
    await enter(student);
    const day = await send<RegisterEntry>('POST', `${register}/entries`, entry());
    await enter(company.delegate.email);
    await send('POST', `/internships/${id}/feedback`, { text: 'Bene' });

    const interrupt = (reason: string) =>
      refusal('POST', `/internships/${id}/interrupt`, { reason });
    expect(await interrupt('Motivo')).toBe('403');
    await enter(ADMIN);
    expect(await interrupt('  ')).toBe('422 VALIDATION_ERROR');
    expect(await interrupt('a'.repeat(1001))).toBe('422 VALIDATION_ERROR');
    expect(await interrupt('Motivo')).toBe('accepted');
    expect(await interrupt('Altro motivo')).toBe('409 INTERNSHIP_NOT_ACTIVE');

    for (const email of [student, professor.email, company.delegate.email]) {
      await enter(email);
      const seen = await send<Internship>('GET', `/internships/${id}`);
      expect(seen).toMatchObject({ status: 'INTERRUPTED', interruptionReason: 'Motivo' });
      expect((await send<Register>('GET', register)).entries).toHaveLength(1);
    }
    const refused = '409 INTERNSHIP_NOT_ACTIVE';
    const entries = [{ id: day.id, version: day.version }];
    expect(await refusal('POST', `${register}/approvals`, { entries })).toBe(refused);
    expect(await refusal('POST', `/internships/${id}/feedback`, { text: 'Altro' })).toBe(refused);
    const written = await send<Feedback[]>('GET', `/internships/${id}/feedback`);
    expect(written.map(({ text }) => text)).toEqual(['Bene']);
    await enter(professor.email);
    expect(await refusal('POST', `${register}/final-approval`, { approvedMinutes: 0 })).toBe(
      refused,
    );

    // The student is told, and starts again from zero.
    await enter(student);
    expect(await refusal('DELETE', `${register}/entries/${day.id}`)).toBe(refused);
    expect(await latest()).toMatchObject({ type: 'INTERNSHIP_INTERRUPTED', internshipId: id });
    const next = await send<Internship>('POST', '/internships', { offerId: offer.id });
    expect(next).toMatchObject({ status: 'PENDING_PROFESSOR', loggedMinutes: 0 });
  });

  it('checks the status of the internship before the rules on dates and times', async () => {
    const professor = await newProfessor();
    const company = await newCompany();
    const offer = await newOffer(company);
    const done = await newCompleted(professor, company, offer);
    const active = await newInternship('ACTIVE', professor, company, offer);
    const wrong = [
      ['422 ENTRY_IN_FUTURE', entry({ date: '2999-01-01' })],
      ['422 INVALID_TIME_RANGE', entry({ startTime: '10:00', endTime: '09:00' })],
    ] as const;
    for (const [code, body] of wrong) {
      await enter(done.student);
      expect(await refusal('POST', `${done.register}/entries`, body)).toBe(
        '409 INTERNSHIP_NOT_ACTIVE',
      );
      expect(await refusal('PUT', `${done.register}/entries/no`, body)).toBe('404');
      await enter(active.student);
      expect(await refusal('POST', `/internships/${active.id}/register/entries`, body)).toBe(code);
    }
  });

  it('takes days from the start of the internship, in Italy', async () => {
    const professor = await newProfessor();
    const company = await newCompany();
    const offer = await newOffer(company);
    // Half past midnight in Italy, still the day before in UTC.
    vi.setSystemTime(new Date('2026-03-09T23:30:00Z'));
    const { id, student } = await newInternship('ACTIVE', professor, company, offer);
    await enter(student);
    const tomorrow = entry({ date: '2026-03-11' });
    const entries = `/internships/${id}/register/entries`;
    expect(await refusal('POST', entries, tomorrow)).toBe('422 ENTRY_IN_FUTURE');
    const early = await send<RegisterEntry>('POST', entries, entry({ date: '2026-03-10' }));
    await send('DELETE', `${entries}/${early.id}`);

    vi.setSystemTime(new Date('2026-03-12T12:00:00Z'));
    // The sign-in has ended meanwhile.
    await enter(student);
    const { startedAt } = await send<Internship>('GET', `/internships/${id}`);
    expect(dayInItaly(startedAt!)).toBe('2026-03-10');

    for (const email of [student, professor.email]) {
      await enter(email);
      const before = entry({ date: '2026-03-09' });
      expect(await refusal('POST', entries, before)).toBe('422 ENTRY_BEFORE_START');
      const day = await send<RegisterEntry>('POST', entries, entry({ date: '2026-03-10' }));
      expect(await refusal('PUT', `${entries}/${day.id}`, before)).toBe('422 ENTRY_BEFORE_START');
      expect(await refusal('DELETE', `${entries}/${day.id}`)).toBe('accepted');
    }
  });

  it('entrusts the students of a deactivated professor to another one', async () => {
    const professor = await newProfessor();
    const company = await newCompany();
    const offer = await newOffer(company);
    const active = await newInternship('ACTIVE', professor, company, offer);
    const waiting = await newInternship('PENDING_PROFESSOR', professor, company, offer);
    await enter(ADMIN);
    const { items } = await send<Page<ManagedUser>>('GET', '/users');
    const other = items.find((user) => user.role === 'PROFESSOR' && user.status === 'ACTIVE')!;
    const path = `/users/${professor.id}/deactivate`;
    expect(await refusal('POST', path, {})).toBe('409 REPLACEMENT_PROFESSOR_REQUIRED');
    for (const replacementProfessorId of [professor.id, items[0].id, 'no']) {
      expect(await refusal('POST', path, { replacementProfessorId })).toBe('422 VALIDATION_ERROR');
    }
    await send('POST', path, { replacementProfessorId: other.id });
    expect(await refusal('POST', `/users/${professor.id}/temporary-password`)).toBe(
      '409 USER_DEACTIVATED',
    );
    expect(await refusal('POST', '/auth/login', { email: professor.email })).toBe(
      '401 INVALID_CREDENTIALS',
    );

    await enter(active.student);
    expect(await latest()).toMatchObject({
      type: 'PROFESSOR_CHANGED',
      professor: { id: other.id, lastName: other.lastName },
    });
    await enter(other.email);
    expect(await latest()).toMatchObject({
      type: 'STUDENTS_ASSIGNED',
      professor: { id: professor.id },
    });
    expect(await status('/internships', active.id)).toBe('ACTIVE');
    await send('POST', `/internships/${waiting.id}/approve`);
    expect(await status('/internships', waiting.id)).toBe('PENDING_COMPANY');

    // The students stay with the other one.
    await enter(ADMIN);
    const back = await send<UserWithPassword>('POST', `/users/${professor.id}/reactivate`);
    expect(back.user.status).toBe('ACTIVE');
    await start(professor.email, back.temporaryPassword);
    expect(await latest()).toMatchObject({ type: 'ACCOUNT_DEACTIVATED' });
    expect((await send<Page<Internship>>('GET', '/internships')).items).toEqual([]);
  });

  describe('temporary password', () => {
    const login = (email: string, password: string) =>
      refusal('POST', '/auth/login', { email, password });
    const first = (email: string, temporaryPassword: string, newPassword = OWN) =>
      refusal('POST', '/auth/first-password', { email, temporaryPassword, newPassword });

    async function newUser(role = 'ADMIN') {
      await enter(ADMIN);
      return send<UserWithPassword>('POST', '/users', { ...person('Utente'), role });
    }

    it('is generated for each account, only by an admin', async () => {
      const one = await newUser();
      const other = await newUser('PROFESSOR');
      expect(one.temporaryPassword).toMatch(/^[A-Za-z0-9]{16}$/);
      expect(other.temporaryPassword).not.toBe(one.temporaryPassword);
      expect(one.user).toMatchObject({
        status: 'ACTIVE',
        mustChangePassword: true,
        temporaryPasswordExpiresAt: one.expiresAt,
      });
      expect(Date.parse(one.expiresAt) - Date.now()).toBeGreaterThan(6.9 * 86_400_000);
      expect(Date.parse(one.expiresAt) - Date.now()).toBeLessThanOrEqual(7 * 86_400_000);
      // It is in that answer only.
      const users = await send<Page<ManagedUser>>('GET', '/users?size=100');
      expect(JSON.stringify(users)).not.toContain(one.temporaryPassword);

      await enter('demo-studente-1@studenti.unisa.it');
      expect(await refusal('POST', '/users', { ...person('Altro'), role: 'ADMIN' })).toBe('403');
      expect(await refusal('POST', `/users/${one.user.id}/temporary-password`)).toBe('403');
    });

    it('opens nothing by itself, until it is replaced', async () => {
      const { user, temporaryPassword } = await newUser();
      await send('POST', '/auth/logout');
      const change = '403 PASSWORD_CHANGE_REQUIRED';
      expect(await login(user.email, 'sbagliata')).toBe('401 INVALID_CREDENTIALS');
      expect(await login(user.email.toUpperCase(), temporaryPassword)).toBe(change);
      expect(await refusal('GET', '/me')).toBe('401');
      expect(await first(user.email, 'sbagliata')).toBe('401 INVALID_CREDENTIALS');
      expect(await first('nessuno@example.test', temporaryPassword)).toBe(
        '401 INVALID_CREDENTIALS',
      );
      expect(await first(user.email, temporaryPassword, temporaryPassword)).toBe(
        '422 VALIDATION_ERROR',
      );
      expect(await first(user.email, temporaryPassword)).toBe('accepted');
      expect((await send<ManagedUser>('GET', '/me')).email).toBe(user.email);
      // Once.
      expect(await first(user.email, temporaryPassword)).toBe('409 PASSWORD_ALREADY_CHOSEN');
      expect(await login(user.email, OWN)).toBe('accepted');
    });

    it('is good for seven days', async () => {
      const { user, temporaryPassword, expiresAt } = await newUser();
      vi.setSystemTime(Date.parse(expiresAt) - 60_000);
      expect(await login(user.email, temporaryPassword)).toBe('403 PASSWORD_CHANGE_REQUIRED');
      vi.setSystemTime(Date.parse(expiresAt));
      const expired = '403 TEMPORARY_PASSWORD_EXPIRED';
      expect(await login(user.email, temporaryPassword)).toBe(expired);
      expect(await first(user.email, temporaryPassword)).toBe(expired);
      // Who does not know it is not told that it has expired.
      expect(await login(user.email, 'sbagliata')).toBe('401 INVALID_CREDENTIALS');
    });

    it('takes the place of the one before, of whoever has forgotten theirs', async () => {
      const professor = await newProfessor();
      const { id } = await enter(ADMIN);
      const path = `/users/${professor.id}/temporary-password`;
      const one = await send<UserWithPassword>('POST', path);
      const two = await send<UserWithPassword>('POST', path);
      expect(await login(professor.email, OWN)).toBe('401 INVALID_CREDENTIALS');
      expect(await login(professor.email, one.temporaryPassword)).toBe('401 INVALID_CREDENTIALS');
      await start(professor.email, two.temporaryPassword);
      expect(await latest()).toMatchObject({ type: 'PASSWORD_RESET_BY_ADMIN' });
      await enter(ADMIN);
      expect(await refusal('POST', `/users/${id}/temporary-password`)).toBe(
        '409 CANNOT_RESET_SELF',
      );
    });

    it('is given to who comes back, whose old one is no longer good', async () => {
      const professor = await newProfessor();
      await enter(ADMIN);
      await send('POST', `/users/${professor.id}/deactivate`, {});
      const back = await send<UserWithPassword>('POST', `/users/${professor.id}/reactivate`);
      expect(back.user).toMatchObject({ status: 'ACTIVE', mustChangePassword: true });
      expect(await login(professor.email, OWN)).toBe('401 INVALID_CREDENTIALS');
      await start(professor.email, back.temporaryPassword);
    });

    it('is ready for the student of the first access', async () => {
      // As the demo starts: the test of the pages, which may have run before, uses that password.
      const email = 'demo-studente-4@studenti.unisa.it';
      const seeded = demoData().users.find((user) => user.email === email);
      expect(seeded).toMatchObject({ role: 'STUDENT', mustChangePassword: true });
      expect(Date.parse(seeded!.temporaryPasswordExpiresAt!)).toBeGreaterThan(Date.now());
    });

    it('tells the other admins about one of them, neither who acted nor who it is about', async () => {
      const { user, temporaryPassword } = await newUser();
      const target = await start(user.email, temporaryPassword);
      const other = await newUser();
      await start(other.user.email, other.temporaryPassword);
      const count = async (email: string) => {
        await enter(email);
        return (await send<{ count: number }>('GET', '/notifications/unread-count')).count;
      };
      const before = await count(ADMIN);

      await enter(ADMIN);
      const again = await send<UserWithPassword>('POST', `/users/${target.id}/temporary-password`);
      expect(await count(ADMIN)).toBe(before);
      await enter(other.user.email);
      const told = { administrator: { id: target.id }, actor: { lastName: 'Greco' } };
      expect(await latest()).toMatchObject({ type: 'ADMIN_PASSWORD_RESET', ...told });
      await start(target.email, again.temporaryPassword);
      expect(await latest()).toMatchObject({ type: 'PASSWORD_RESET_BY_ADMIN' });
      expect((await latest()).actor).toBeUndefined();

      await enter(ADMIN);
      await send('POST', `/users/${target.id}/deactivate`, {});
      expect(await count(ADMIN)).toBe(before);
      await enter(other.user.email);
      expect(await latest()).toMatchObject({ type: 'ADMIN_DEACTIVATED', ...told });
      // One admin less, for the other tests.
      await enter(ADMIN);
      await send('POST', `/users/${other.user.id}/deactivate`, {});
    });
  });

  it('gives the notifications in pages, and marks as read only one’s own', async () => {
    const professor = await newProfessor();
    const stranger = await newProfessor();
    await enter(ADMIN);
    for (let n = 0; n < 3; n++) {
      await send('POST', `/users/${professor.id}/temporary-password`);
    }
    const { temporaryPassword } = await send<UserWithPassword>(
      'POST',
      `/users/${professor.id}/temporary-password`,
    );
    await start(professor.email, temporaryPassword);
    type List = Page<AppNotification>;
    const list = (query: string) => send<List>('GET', `/notifications${query}`);
    const unread = async () =>
      (await send<{ count: number }>('GET', '/notifications/unread-count')).count;

    const { items, total } = await list('?read=false&page=0&size=1');
    expect([items.length, total, await unread()]).toEqual([1, 4, 4]);
    expect((await list('?page=1&size=3')).items).toHaveLength(1);
    await enter(stranger.email);
    expect(await refusal('POST', `/notifications/${items[0].id}/read`)).toBe('404');
    await send('POST', '/notifications/read-all');

    await enter(professor.email);
    expect(await unread()).toBe(4);
    await send('POST', `/notifications/${items[0].id}/read`);
    expect((await list('?read=true')).items.map(({ id }) => id)).toEqual([items[0].id]);
    expect((await list('?read=false')).total).toBe(3);
    const { readAt } = (await list('?read=true')).items[0];
    vi.setSystemTime(Date.now() + 60_000);
    await send('POST', '/notifications/read-all');
    expect(await unread()).toBe(0);
    // What was read already keeps its moment.
    const after = await list('');
    expect(after.items.find(({ id }) => id === items[0].id)!.readAt).toBe(readAt);
  });

  it('accepts a change that changes nothing', async () => {
    const professor = await newProfessor();
    const { id } = await enter(await newStudent(professor));
    const company = await newCompany();
    await enter(ADMIN);
    const [other] = await send<{ id: string }[]>('GET', '/professors');
    const deactivate = (body: object) =>
      send<ManagedUser>('POST', `/users/${professor.id}/deactivate`, body);
    await deactivate({ replacementProfessorId: other.id });
    // Already done, maybe by another admin.
    expect((await deactivate({})).status).toBe('DISABLED');

    const { items } = await send<Page<ManagedUser>>('GET', '/users?role=STUDENT&size=100');
    const { studentNumber } = items.find((student) => student.id === id)!;
    const path = `/users/${id}/student-number`;
    // The student number is not taken by someone else.
    expect(await refusal('PUT', path, { studentNumber })).toBe('accepted');
    const kept = await send<Company>('PUT', `/companies/${company.id}/agreement`, {
      status: 'ACTIVE',
    });
    expect(kept.agreementStatus).toBe('ACTIVE');
  });

  it('frees the address of a delegate who never signed in, once replaced', async () => {
    const professor = await newProfessor();
    await enter(ADMIN);
    const { company } = await send<CompanyWithPassword>('POST', '/companies', {
      name: `Azienda ${next}`,
      vatNumber: `9${String(next++).padStart(10, '0')}`,
      delegate: person('Delegato'),
    });
    const former = company.delegate.email;
    const create = () =>
      refusal('POST', '/users', {
        ...person('Altro'),
        email: former,
        role: 'PROFESSOR',
      });
    expect(await create()).toBe('409 EMAIL_ALREADY_USED');
    await send('PUT', `/companies/${company.id}/delegate`, person('Nuovo'));

    await newStudent(professor, { ...person('Ex'), email: former });
    const student = await enter(former);
    expect(student.role).toBe('STUDENT');
    // Free again also after the erasure of who took it.
    await enter(ADMIN);
    expect(await create()).toBe('409 EMAIL_ALREADY_USED');
    await send('POST', `/users/${student.id}/erase`, { confirmEmail: former });
    expect(await create()).toBe('accepted');
  });

  it('keeps a delegate who had signed in, once replaced, even with a new password unused', async () => {
    const company = await newCompany();
    const { delegate } = company;
    await enter(ADMIN);
    await send('POST', `/users/${delegate.id}/temporary-password`);
    await send('PUT', `/companies/${company.id}/delegate`, person('Nuovo'));
    const query = `/users?q=${encodeURIComponent(delegate.email)}`;
    const { items } = await send<Page<ManagedUser>>('GET', query);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: delegate.id, status: 'DISABLED', companyId: null });
    expect(await refusal('POST', `/users/${delegate.id}/reactivate`)).toBe('409 DELEGATE_REPLACED');
    expect(
      await refusal('POST', '/users', {
        ...person('Altro'),
        email: delegate.email,
        role: 'PROFESSOR',
      }),
    ).toBe('409 EMAIL_ALREADY_USED');
  });

  it('finds the users by name, address or student number, together with the role', async () => {
    const professor = await newProfessor();
    const email = await newStudent(professor);
    await enter(ADMIN);
    const find = async (filter: Record<string, string>) =>
      (await send<Page<ManagedUser>>('GET', `/users?${new URLSearchParams(filter)}`)).items.map(
        (user) => user.email,
      );
    expect(await find({ q: email.toUpperCase() })).toEqual([email]);
    expect(await find({ q: email, role: 'PROFESSOR' })).toEqual([]);
    expect(await find({ q: email, role: 'STUDENT' })).toEqual([email]);
    expect(await find({ q: 'nessuno-con-questo-nome' })).toEqual([]);
  });

  it('shows an offer written by the admin or the company to who can see it', async () => {
    const professor = await newProfessor();
    const company = await newCompany();
    const other = await newCompany();
    const { id: _, company: __, ...data } = await newOffer(company);
    await enter(ADMIN);
    const title = `Offerta admin ${next++}`;
    const input = { ...data, title, companyId: company.id };
    const { id } = await send<Offer>('POST', '/offers', input);
    await enter(company.delegate.email);
    await send('PUT', `/offers/${id}`, { ...input, location: 'Salerno' });

    const seen = async (email: string) => {
      await enter(email);
      const { items } = await send<Page<Offer>>('GET', '/offers?size=100');
      return items.find((offer) => offer.id === id);
    };
    const student = await newStudent(professor);
    const mine = { title, location: 'Salerno', company: { id: company.id, name: company.name } };
    for (const email of [ADMIN, company.delegate.email, student]) {
      expect(await seen(email)).toMatchObject(mine);
    }
    expect(await seen(other.delegate.email)).toBeUndefined();
    await enter(ADMIN);
    await send('PUT', `/offers/${id}`, { ...input, status: 'CLOSED' });
    expect(await seen(student)).toBeUndefined();
    expect((await seen(company.delegate.email))?.status).toBe('CLOSED');
  });

  it('keeps the default hours that the admin sets', async () => {
    const path = '/settings/internship-hours';
    await enter(ADMIN);
    type Hours = { bachelor: number; master: number };
    const before = await send<Hours>('GET', path);
    const changed = { ...before, master: before.master + 1 };
    await send('PUT', path, changed);
    expect(await send('GET', path)).toEqual(changed);
    // As before, for the other tests.
    await send('PUT', path, before);
  });

  it('deactivates neither oneself, nor a student, nor a delegate', async () => {
    const student = await newStudent(await newProfessor());
    const { id: studentId } = await enter(student);
    const { delegate } = await newCompany();
    const { id: adminId } = await enter(ADMIN);
    const refused = (id: string) => refusal('POST', `/users/${id}/deactivate`, {});
    expect(await refused(adminId)).toBe('409 CANNOT_DEACTIVATE_SELF');
    expect(await refused(studentId)).toBe('409 STUDENT_MUST_BE_ERASED');
    expect(await refused(delegate.id)).toBe('409 DELEGATE_CANNOT_BE_DEACTIVATED');
    expect(await refusal('POST', `/users/${studentId}/reactivate`)).toBe(
      '409 USER_NOT_DEACTIVATED',
    );
  });

  it('erases a student without an active internship, with all that is theirs', async () => {
    const professor = await newProfessor();
    const company = await newCompany();
    const offer = await newOffer(company);
    const active = await newInternship('ACTIVE', professor, company, offer);
    const { id } = await enter(active.student);
    await enter(ADMIN);
    const erase = (confirmEmail: string) => refusal('POST', `/users/${id}/erase`, { confirmEmail });
    expect(await refusal('POST', `/users/${professor.id}/erase`, {})).toBe('409 NOT_A_STUDENT');
    expect(await erase('demo-studente-9@studenti.unisa.it')).toBe('422 CONFIRMATION_MISMATCH');
    expect(await erase(active.student)).toBe('409 STUDENT_HAS_ACTIVE_INTERNSHIP');
    await send('POST', `/internships/${active.id}/interrupt`, { reason: 'Motivo' });
    expect(await erase(active.student.toUpperCase())).toBe('accepted');

    expect(await refusal('GET', `/internships/${active.id}`)).toBe('404');
    expect(await refusal('POST', '/auth/login', { email: active.student })).toBe(
      '401 INVALID_CREDENTIALS',
    );
    await enter(professor.email);
    expect((await send<Page<unknown>>('GET', '/students')).items).toEqual([]);
  });

  it('replaces the delegate, whose access ends while the company keeps its internships', async () => {
    const professor = await newProfessor();
    const other = await newCompany();
    const waiting = await newCompany();
    const offer = await newOffer(waiting);
    const { id, student } = await newInternship('PENDING_COMPANY', professor, waiting, offer);
    await enter(ADMIN);
    const path = `/companies/${waiting.id}/delegate`;
    const used = { ...person('Nuovo'), email: other.delegate.email.toUpperCase() };
    expect(await refusal('PUT', path, used)).toBe('409 EMAIL_ALREADY_USED');
    const { email, ...name } = person('Nuovo');
    const answer = await send<CompanyWithPassword>('PUT', path, { ...name, email });
    expect(answer.company.delegate).toMatchObject({ email, mustChangePassword: true });
    expect(await refusal('POST', '/auth/login', { email: waiting.delegate.email })).toBe(
      '401 INVALID_CREDENTIALS',
    );
    expect(await refusal('POST', `/users/${waiting.delegate.id}/reactivate`)).toBe(
      '409 DELEGATE_REPLACED',
    );
    await start(email, answer.temporaryPassword);
    expect(await status('/internships', id)).toBe('PENDING_COMPANY');
    // Who follows an internship still open is told.
    for (const told of [student, professor.email]) {
      await enter(told);
      expect(await latest()).toMatchObject({
        type: 'DELEGATE_REPLACED',
        companyName: waiting.name,
      });
    }
  });

  it('goes on with a request whose offer has changed degree level', async () => {
    const professor = await newProfessor();
    const company = await newCompany();
    const offer = await newOffer(company);
    const { id } = await newInternship('PENDING_PROFESSOR', professor, company, offer);
    await enter(company.delegate.email);
    await send('PUT', `/offers/${offer.id}`, { ...offer, degreeLevel: 'MASTER' });
    await enter(professor.email);
    await send('POST', `/internships/${id}/approve`);
    await enter(company.delegate.email);
    const accepted = await send<Internship>('POST', `/internships/${id}/approve`);
    expect(accepted.status).toBe('ACTIVE');
  });

  it('counts for the company only the requests it has received', async () => {
    const professor = await newProfessor();
    const company = await newCompany();
    const offer = await newOffer(company);
    await newInternship('PENDING_PROFESSOR', professor, company, offer);
    await newInternship('PENDING_COMPANY', professor, company, offer);
    await newInternship('ACTIVE', professor, company, offer);
    const count = async (path: string) =>
      (await send<{ count: number }>('GET', `${path}/pending-requests`)).count;
    await enter(company.delegate.email);
    expect(await count(`/offers/${offer.id}`)).toBe(1);
    expect(await refusal('GET', `/companies/${company.id}/pending-requests`)).toBe('403');
    await enter(ADMIN);
    expect(await count(`/offers/${offer.id}`)).toBe(2);
    expect(await count(`/companies/${company.id}`)).toBe(2);
  });

  it('searches by words, in any order, and by the given statuses and degree level', async () => {
    const professor = await newProfessor();
    const company = await newCompany();
    const offer = await newOffer(company);
    const active = await newInternship('ACTIVE', professor, company, offer);
    const waiting = await newInternship('PENDING_COMPANY', professor, company, offer);
    const find = async (path: string) =>
      (await send<Page<{ id: string }>>('GET', path)).items.map(({ id }) => id).sort();
    const both = [active.id, waiting.id].sort();

    await enter(professor.email);
    expect(await find('/internships?status=ACTIVE&status=COMPLETED')).toEqual([active.id]);
    expect(await find('/internships?status=ACTIVE&status=PENDING_COMPANY')).toEqual(both);
    const words = encodeURIComponent(`${offer.title.toUpperCase()} prova studente`);
    expect(await find(`/internships?q=${words}`)).toEqual(both);
    expect(await find(`/internships?q=${words}%20altro`)).toEqual([]);
    expect(await find('/students?degreeLevel=BACHELOR&q=prova%20studente')).toHaveLength(2);
    expect(await find('/students?degreeLevel=MASTER')).toEqual([]);

    // The student number is not for the company.
    const { items } = await send<Page<StudentProfile>>('GET', '/students');
    const number = items[0].studentNumber;
    expect(await find(`/internships?q=${number}`)).toHaveLength(1);
    await enter(company.delegate.email);
    expect(await find(`/internships?q=${number}`)).toEqual([]);
  });

  it('ends the sign-in after eight hours, then asks for the password', async () => {
    const request = '/api/oauth/authorize?state=s';
    await enter(ADMIN);
    vi.setSystemTime(Date.now() + (8 * 60 - 1) * 60_000);
    expect(await refusal('GET', '/me')).toBe('accepted');
    const { login_expires_in: left } = await send<{ login_expires_in: number }>(
      'POST',
      '/oauth/token',
    );
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThanOrEqual(60);
    expect(demoAuthorize(request, 'http://localhost')).toMatch(/^\/auth\/callback\?/);

    vi.setSystemTime(Date.now() + 60_000);
    expect(await refusal('GET', '/me')).toBe('401');
    expect(await refusal('POST', '/oauth/token')).toMatch(/^40[01]/);
    expect(demoAuthorize(request, 'http://localhost')).toMatch(/^\/accedi\?next=/);
    await enter(ADMIN);
    expect(await refusal('GET', '/me')).toBe('accepted');
  });

  it('lists the active professors, with the address only for the admin', async () => {
    const professor = await newProfessor();
    await enter(ADMIN);
    type Choice = { id: string; email: string | null };
    const forAdmin = await send<Choice[]>('GET', '/professors');
    expect(forAdmin.length).toBeGreaterThan(0);
    expect(forAdmin.map(({ id }) => id)).toContain(professor.id);
    expect(forAdmin.every(({ email }) => email)).toBe(true);
    await newStudent(professor);
    const forStudent = await send<Choice[]>('GET', '/professors');
    expect(forStudent.map(({ email }) => email)).toEqual(forAdmin.map(() => null));
    await enter(professor.email);
    expect(await refusal('GET', '/professors')).toBe('403');
  });
});
