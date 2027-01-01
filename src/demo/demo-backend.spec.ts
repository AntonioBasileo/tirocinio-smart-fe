import {
  HttpClient,
  HttpErrorResponse,
  HttpParams,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { EMPTY, firstValueFrom, Observable } from 'rxjs';
import { Api } from '../app/core/api';
import {
  AppNotification,
  AppSettings,
  Feedback,
  HostOrganization,
  HostOrganizationWithPassword,
  Internship,
  ManagedUser,
  Offer,
  Page,
  Proposal,
  Register,
  RegisterEntry,
  Role,
  TraineeProfile,
  UserWithPassword,
} from '../app/core/models';
import { dayInItaly, today } from '../app/shared/format';
import { demoAuthorize, demoBackend } from './demo-backend';
import { demoData } from './demo-data';

/**
 * The rules of the back end of the demo, called without the pages. Its data outlive a test, so each
 * one works with users, organizations and offers of its own.
 */
describe('back end of the demo', () => {
  const ADMIN = 'admin@ente.example';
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

  /** What the request is refused with, field by field. */
  async function reasons(method: string, path: string, body: unknown): Promise<unknown> {
    try {
      await send(method, path, body);
    } catch (error) {
      if (error instanceof HttpErrorResponse) {
        const { code, errors } = error.error;
        return [error.status, code, ...(errors ?? []).map((e: { field: string }) => e.field)];
      }
      throw error;
    }
    return 'accepted';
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
    email: `demo-${name}-${next++}@example.com`.toLowerCase(),
  });

  async function newPromoter(): Promise<ManagedUser> {
    await enter(ADMIN);
    const { user, temporaryPassword } = await send<UserWithPassword>('POST', '/users', {
      ...person('Promotore'),
      role: 'PROMOTER_TUTOR',
    });
    return start(user.email, temporaryPassword);
  }

  /** An organization with its first tutor, who has already signed in. */
  type Host = HostOrganization & { tutor: ManagedUser };

  const newOrganization = (tutor = person('Ospitante')) =>
    send<HostOrganizationWithPassword>('POST', '/host-organizations', {
      name: `Ente ${next}`,
      vatNumber: `9${String(next++).padStart(10, '0')}`,
      city: null,
      website: null,
      description: null,
      tutor,
    });

  async function newHost(): Promise<Host> {
    await enter(ADMIN);
    const data = person('Ospitante');
    const { hostOrganization, temporaryPassword } = await newOrganization(data);
    return { ...hostOrganization, tutor: await start(data.email, temporaryPassword) };
  }

  /** Another tutor of the same organization, who signs in only if asked to. */
  async function newTutor(host: HostOrganization, entered = true): Promise<ManagedUser> {
    await enter(ADMIN);
    const { user, temporaryPassword } = await send<UserWithPassword>(
      'POST',
      `/host-organizations/${host.id}/tutors`,
      person('Collega'),
    );
    return entered ? start(user.email, temporaryPassword) : user;
  }

  const offerData = () => ({
    title: `Offerta ${next++}`,
    description: 'Prova',
    requiredHours: 1,
    hardSkills: [],
    softSkills: [],
    location: null,
    status: 'OPEN',
  });

  async function newOffer(host: Host, tutor = host.tutor): Promise<Offer> {
    await enter(tutor.email);
    return send('POST', '/offers', { ...offerData(), hostTutorId: null });
  }

  const choose = (promoterTutor: ManagedUser) =>
    send('PUT', '/me/trainee-profile', {
      promoterTutorId: promoterTutor.id,
      hardSkills: [],
      softSkills: [],
    });

  const traineeOf = (data: ReturnType<typeof person>, traineeCode = `T${next++}`) => ({
    ...data,
    role: 'TRAINEE',
    traineeCode,
    hardSkills: [],
    softSkills: [],
  });

  async function newTrainee(
    promoterTutor: ManagedUser,
    data = person('Tirocinante'),
  ): Promise<string> {
    await enter(ADMIN);
    const { user, temporaryPassword } = await send<UserWithPassword>(
      'POST',
      '/users',
      traineeOf(data),
    );
    await start(user.email, temporaryPassword);
    await choose(promoterTutor);
    return user.email;
  }

  type Step = 'PENDING_HOST' | 'PENDING_PROMOTER' | 'ACTIVE';

  /** An internship of a new trainee, taken to the given status. */
  async function newInternship(
    status: Step,
    promoterTutor: ManagedUser,
    host: Host,
    offer: Offer,
  ): Promise<{ id: string; trainee: string }> {
    const trainee = await newTrainee(promoterTutor);
    const { id } = await send<Internship>('POST', '/internships', { offerId: offer.id });
    if (status !== 'PENDING_HOST') {
      await enter(host.tutor.email);
      await send('POST', `/internships/${id}/approve`);
    }
    if (status === 'ACTIVE') {
      await enter(promoterTutor.email);
      await send('POST', `/internships/${id}/approve`);
    }
    return { id, trainee };
  }

  const entry = (data: Partial<RegisterEntry> = {}) => ({
    date: today(),
    startTime: '09:00',
    endTime: '10:00',
    activity: 'Prova',
    ...data,
  });

  /** An internship with one approved hour, the only one it needs, and the whole register approved. */
  async function newCompleted(promoterTutor: ManagedUser, host: Host, offer: Offer) {
    const item = await newInternship('ACTIVE', promoterTutor, host, offer);
    const register = `/internships/${item.id}/register`;
    await enter(item.trainee);
    const day = await send<RegisterEntry>('POST', `${register}/entries`, entry());
    await enter(host.tutor.email);
    await send('POST', `${register}/approvals`, {
      entries: [{ id: day.id, version: day.version }],
    });
    await enter(promoterTutor.email);
    await send('POST', `${register}/final-approval`, { approvedMinutes: 60 });
    return { ...item, register, day };
  }

  it.each([
    [
      'the offer is closed',
      async (host: Host, offer: Offer) => {
        await enter(host.tutor.email);
        await send('PUT', `/offers/${offer.id}`, { ...offer, status: 'CLOSED' });
      },
    ],
    [
      'the agreement is deactivated',
      async (host: Host) => {
        await enter(ADMIN);
        await send('PUT', `/host-organizations/${host.id}/agreement`, { status: 'INACTIVE' });
      },
    ],
  ])('deletes the pending requests, not the internships in progress, when %s', async (_, stop) => {
    const promoterTutor = await newPromoter();
    const host = await newHost();
    const offer = await newOffer(host);
    const other = await newHost();
    const otherOffer = await newOffer(other);
    const first = await newInternship('PENDING_HOST', promoterTutor, host, offer);
    const second = await newInternship('PENDING_PROMOTER', promoterTutor, host, offer);
    const active = await newInternship('ACTIVE', promoterTutor, host, offer);
    const unrelated = await newInternship('PENDING_HOST', promoterTutor, other, otherOffer);

    await stop(host, offer);

    await enter(promoterTutor.email);
    expect(await refusal('POST', `/internships/${first.id}/approve`)).toBe('404');
    const { items } = await send<Page<Internship>>('GET', '/internships');
    expect(items.map(({ id, status }) => [id, status])).toEqual([
      [unrelated.id, 'PENDING_HOST'],
      [active.id, 'ACTIVE'],
    ]);
    await enter(host.tutor.email);
    expect(await refusal('POST', `/internships/${second.id}/approve`)).toBe('404');

    // The internship in progress goes on.
    await enter(active.trainee);
    await send('POST', `/internships/${active.id}/register/entries`, entry());

    // Who had a request deleted is free to send another one, but not for the same offer.
    for (const { trainee } of [first, second]) {
      await enter(trainee);
      expect(await refusal('POST', '/internships', { offerId: offer.id })).toBe(
        '409 OFFER_NOT_AVAILABLE',
      );
      const again = await send<Internship>('POST', '/internships', { offerId: otherOffer.id });
      expect(again.status).toBe('PENDING_HOST');
      expect(await latest()).toMatchObject({
        type: 'INTERNSHIP_REQUEST_REMOVED',
        internshipId: null,
        offerTitle: offer.title,
        hostOrganizationName: host.name,
      });
    }
  });

  it('refuses every write on the register of a completed internship', async () => {
    const promoterTutor = await newPromoter();
    const host = await newHost();
    const { register, day, trainee } = await newCompleted(
      promoterTutor,
      host,
      await newOffer(host),
    );
    const refused = '409 INTERNSHIP_NOT_ACTIVE';
    const path = `${register}/entries/${day.id}`;
    const later = entry({ startTime: '11:00', endTime: '12:00' });

    for (const email of [trainee, promoterTutor.email]) {
      await enter(email);
      expect(await refusal('POST', `${register}/entries`, later)).toBe(refused);
      expect(await refusal('PUT', path, { ...later, version: 2 })).toBe(refused);
      expect(await refusal('DELETE', path)).toBe(refused);
    }
    expect(await refusal('POST', `${register}/final-approval`, { approvedMinutes: 60 })).toBe(
      refused,
    );

    await enter(host.tutor.email);
    const entries = [{ id: day.id, version: 2 }];
    expect(await refusal('POST', `${register}/approvals`, { entries })).toBe(refused);
    expect(await refusal('POST', `${path}/reject`, { version: 2, reason: 'No' })).toBe(refused);
    // Who may not approve the register is told so before its status.
    expect(await refusal('POST', `${register}/final-approval`, { approvedMinutes: 60 })).toBe(
      '403 FORBIDDEN',
    );

    const { entries: left } = await send<Register>('GET', register);
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ id: day.id, status: 'APPROVED', startTime: '09:00' });
  });

  it('shows a concluded internship to the new promoter tutor and leaves the proposals to the previous one', async () => {
    const previous = await newPromoter();
    const current = await newPromoter();
    const host = await newHost();
    const offer = await newOffer(host);
    const { id, trainee, register } = await newCompleted(previous, host, offer);
    await enter(host.tutor.email);
    await send('POST', `/internships/${id}/feedback`, { text: 'Ottimo lavoro' });
    const { id: traineeId } = await enter(trainee);
    await enter(previous.email);
    const proposal = await send<Proposal>('POST', '/proposals', {
      traineeId,
      offerId: offer.id,
      message: 'Adatta a te',
    });

    await enter(trainee);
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
    expect((await send<Page<unknown>>('GET', '/trainees')).items).toEqual([]);
    for (const path of [`/internships/${id}`, register, `/internships/${id}/feedback`]) {
      expect(await refusal('GET', path)).toBe('404');
    }
    const sent = await send<Proposal[]>('GET', '/proposals');
    expect(sent.map((item) => item.id)).toEqual([proposal.id]);
  });

  it('refuses a second organization with the same VAT number', async () => {
    const { vatNumber } = await newHost();
    await enter(ADMIN);
    const again = { name: 'Altra', vatNumber, tutor: person('Ospitante') };
    expect(await refusal('POST', '/host-organizations', again)).toBe('409 VAT_NUMBER_ALREADY_USED');
  });

  it('asks for the promoter tutor before a request can be sent', async () => {
    const promoterTutor = await newPromoter();
    const offer = await newOffer(await newHost());
    await enter(ADMIN);
    const { user, temporaryPassword } = await send<UserWithPassword>(
      'POST',
      '/users',
      traineeOf(person('Tirocinante')),
    );
    await start(user.email, temporaryPassword);
    const request = { offerId: offer.id };
    expect(await refusal('POST', '/internships', request)).toBe('409 PROMOTER_TUTOR_REQUIRED');
    expect(await refusal('POST', '/internships', { offerId: 'no' })).toBe(
      '409 PROMOTER_TUTOR_REQUIRED',
    );
    await choose(promoterTutor);
    expect((await send<Internship>('POST', '/internships', request)).status).toBe('PENDING_HOST');
  });

  it('takes a request first to the host tutor, then to the promoter tutor', async () => {
    const promoterTutor = await newPromoter();
    const host = await newHost();
    const offer = await newOffer(host);
    const { id } = await newInternship('PENDING_HOST', promoterTutor, host, offer);
    const approve = `/internships/${id}/approve`;
    const invalid = '409 INTERNSHIP_STATE_INVALID';
    const at = async () => (await send<Internship>('GET', `/internships/${id}`)).status;

    // The promoter tutor sees it, but it is not their turn.
    await enter(promoterTutor.email);
    expect(await at()).toBe('PENDING_HOST');
    expect(await refusal('POST', approve)).toBe(invalid);
    expect(await refusal('POST', `/internships/${id}/reject`, { reason: 'No' })).toBe(invalid);
    await enter(host.tutor.email);
    expect((await send<Internship>('POST', approve)).status).toBe('PENDING_PROMOTER');
    expect(await refusal('POST', approve)).toBe(invalid);
    await enter(promoterTutor.email);
    expect(await send<Internship>('POST', approve)).toMatchObject({
      status: 'ACTIVE',
      startedAt: expect.any(String),
    });
  });

  it.each([
    ['PENDING_HOST', 'HOST'],
    ['PENDING_PROMOTER', 'PROMOTER'],
  ] as const)('tells who refused a request that was %s', async (step, rejectedBy) => {
    const promoterTutor = await newPromoter();
    const host = await newHost();
    const { id, trainee } = await newInternship(step, promoterTutor, host, await newOffer(host));
    await enter(step === 'PENDING_HOST' ? host.tutor.email : promoterTutor.email);
    await send('POST', `/internships/${id}/reject`, { reason: 'Motivo' });
    await enter(trainee);
    expect(await send<Internship>('GET', `/internships/${id}`)).toMatchObject({
      status: 'REJECTED',
      rejectedBy,
      rejectionReason: 'Motivo',
      startedAt: null,
    });
  });

  const status = async (path: string, id: string) =>
    (await send<Page<{ id: string; status: string }>>('GET', path, null)).items.find(
      (item) => item.id === id,
    )?.status;

  it('gives a code to one trainee only, whatever the case', async () => {
    await enter(ADMIN);
    const create = (number: string) =>
      refusal('POST', '/users', traineeOf(person('Tirocinante'), number));
    expect(await create('UNICA')).toBe('accepted');
    expect(await create('UNICA')).toBe('409 TRAINEE_CODE_TAKEN');
    expect(await create('unica')).toBe('409 TRAINEE_CODE_TAKEN');
    const { user } = await send<UserWithPassword>(
      'POST',
      '/users',
      traineeOf(person('Tirocinante'), 'ALTRA'),
    );
    expect(user.traineeCode).toBe('ALTRA');

    const path = `/users/${user.id}/trainee-code`;
    expect(await refusal('PUT', path, { traineeCode: 'UNICA' })).toBe('409 TRAINEE_CODE_TAKEN');
    const corrected = await send<ManagedUser>('PUT', path, { traineeCode: 'NUOVA' });
    expect(corrected.traineeCode).toBe('NUOVA');
    for (const none of [null, '', '  ']) {
      const without = await send<ManagedUser>('PUT', path, { traineeCode: none });
      expect(without.traineeCode).toBeNull();
    }
    // Any number of trainees may have none.
    expect(await create('')).toBe('accepted');
  });

  it('interrupts an internship for good, for all those involved', async () => {
    const promoterTutor = await newPromoter();
    const host = await newHost();
    const offer = await newOffer(host);
    const { id, trainee } = await newInternship('ACTIVE', promoterTutor, host, offer);
    const register = `/internships/${id}/register`;
    await enter(trainee);
    const day = await send<RegisterEntry>('POST', `${register}/entries`, entry());
    await enter(host.tutor.email);
    await send('POST', `/internships/${id}/feedback`, { text: 'Bene' });

    const interrupt = (reason: string) =>
      refusal('POST', `/internships/${id}/interrupt`, { reason });
    expect(await interrupt('Motivo')).toBe('403 FORBIDDEN');
    await enter(ADMIN);
    expect(await interrupt('  ')).toBe('422 VALIDATION_ERROR');
    expect(await interrupt('a'.repeat(1001))).toBe('422 VALIDATION_ERROR');
    expect(await interrupt('Motivo')).toBe('accepted');
    expect(await interrupt('Altro motivo')).toBe('409 INTERNSHIP_NOT_ACTIVE');

    for (const email of [trainee, promoterTutor.email, host.tutor.email]) {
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
    await enter(promoterTutor.email);
    expect(await refusal('POST', `${register}/final-approval`, { approvedMinutes: 0 })).toBe(
      refused,
    );

    // The trainee is told, and starts again from zero.
    await enter(trainee);
    expect(await refusal('DELETE', `${register}/entries/${day.id}`)).toBe(refused);
    expect(await latest()).toMatchObject({ type: 'INTERNSHIP_INTERRUPTED', internshipId: id });
    const next = await send<Internship>('POST', '/internships', { offerId: offer.id });
    expect(next).toMatchObject({ status: 'PENDING_HOST', loggedMinutes: 0 });
  });

  it('checks the status of the internship before the rules on dates and times', async () => {
    const promoterTutor = await newPromoter();
    const host = await newHost();
    const offer = await newOffer(host);
    const done = await newCompleted(promoterTutor, host, offer);
    const active = await newInternship('ACTIVE', promoterTutor, host, offer);
    const wrong = [
      ['422 ENTRY_IN_FUTURE', entry({ date: '2999-01-01' })],
      ['422 INVALID_TIME_RANGE', entry({ startTime: '10:00', endTime: '09:00' })],
    ] as const;
    for (const [code, body] of wrong) {
      await enter(done.trainee);
      expect(await refusal('POST', `${done.register}/entries`, body)).toBe(
        '409 INTERNSHIP_NOT_ACTIVE',
      );
      expect(await refusal('PUT', `${done.register}/entries/no`, body)).toBe('404');
      await enter(active.trainee);
      expect(await refusal('POST', `/internships/${active.id}/register/entries`, body)).toBe(code);
    }
  });

  it('takes days from the start of the internship, in Italy', async () => {
    const promoterTutor = await newPromoter();
    const host = await newHost();
    const offer = await newOffer(host);
    // Half past midnight in Italy, still the day before in UTC.
    vi.setSystemTime(new Date('2026-03-09T23:30:00Z'));
    const { id, trainee } = await newInternship('ACTIVE', promoterTutor, host, offer);
    await enter(trainee);
    const tomorrow = entry({ date: '2026-03-11' });
    const entries = `/internships/${id}/register/entries`;
    expect(await refusal('POST', entries, tomorrow)).toBe('422 ENTRY_IN_FUTURE');
    const early = await send<RegisterEntry>('POST', entries, entry({ date: '2026-03-10' }));
    await send('DELETE', `${entries}/${early.id}`);

    vi.setSystemTime(new Date('2026-03-12T12:00:00Z'));
    // The sign-in has ended meanwhile.
    await enter(trainee);
    const { startedAt } = await send<Internship>('GET', `/internships/${id}`);
    expect(dayInItaly(startedAt!)).toBe('2026-03-10');

    for (const email of [trainee, promoterTutor.email]) {
      await enter(email);
      const before = entry({ date: '2026-03-09' });
      expect(await refusal('POST', entries, before)).toBe('422 ENTRY_BEFORE_START');
      const day = await send<RegisterEntry>('POST', entries, entry({ date: '2026-03-10' }));
      expect(await refusal('PUT', `${entries}/${day.id}`, before)).toBe('422 ENTRY_BEFORE_START');
      expect(await refusal('DELETE', `${entries}/${day.id}`)).toBe('accepted');
    }
  });

  it('entrusts the trainees of a deactivated promoter tutor to another one', async () => {
    const promoterTutor = await newPromoter();
    const host = await newHost();
    const offer = await newOffer(host);
    const active = await newInternship('ACTIVE', promoterTutor, host, offer);
    const waiting = await newInternship('PENDING_PROMOTER', promoterTutor, host, offer);
    await enter(ADMIN);
    const { items } = await send<Page<ManagedUser>>('GET', '/users');
    const other = items.find((user) => user.role === 'PROMOTER_TUTOR' && user.status === 'ACTIVE')!;
    const path = `/users/${promoterTutor.id}/deactivate`;
    expect(await refusal('POST', path, {})).toBe('409 REPLACEMENT_PROMOTER_TUTOR_REQUIRED');
    for (const replacementPromoterTutorId of [promoterTutor.id, items[0].id, 'no']) {
      expect(await refusal('POST', path, { replacementPromoterTutorId })).toBe(
        '422 VALIDATION_ERROR',
      );
    }
    await send('POST', path, { replacementPromoterTutorId: other.id });
    expect(await refusal('POST', `/users/${promoterTutor.id}/temporary-password`)).toBe(
      '409 USER_DEACTIVATED',
    );
    expect(await refusal('POST', '/auth/login', { email: promoterTutor.email })).toBe(
      '401 INVALID_CREDENTIALS',
    );

    await enter(active.trainee);
    expect(await latest()).toMatchObject({
      type: 'PROMOTER_TUTOR_CHANGED',
      promoterTutor: { id: other.id, lastName: other.lastName },
    });
    await enter(other.email);
    expect(await latest()).toMatchObject({
      type: 'TRAINEES_ASSIGNED',
      promoterTutor: { id: promoterTutor.id },
    });
    expect(await status('/internships', active.id)).toBe('ACTIVE');
    await send('POST', `/internships/${waiting.id}/approve`);
    expect(await status('/internships', waiting.id)).toBe('ACTIVE');

    // The trainees stay with the other one.
    await enter(ADMIN);
    const back = await send<UserWithPassword>('POST', `/users/${promoterTutor.id}/reactivate`);
    expect(back.user.status).toBe('ACTIVE');
    await start(promoterTutor.email, back.temporaryPassword);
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
      const other = await newUser('PROMOTER_TUTOR');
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

      await enter('demo-tirocinante-1@example.com');
      expect(await refusal('POST', '/users', { ...person('Altro'), role: 'ADMIN' })).toBe(
        '403 FORBIDDEN',
      );
      expect(await refusal('POST', `/users/${one.user.id}/temporary-password`)).toBe(
        '403 FORBIDDEN',
      );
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
      const promoterTutor = await newPromoter();
      const { id } = await enter(ADMIN);
      const path = `/users/${promoterTutor.id}/temporary-password`;
      const one = await send<UserWithPassword>('POST', path);
      const two = await send<UserWithPassword>('POST', path);
      expect(await login(promoterTutor.email, OWN)).toBe('401 INVALID_CREDENTIALS');
      expect(await login(promoterTutor.email, one.temporaryPassword)).toBe(
        '401 INVALID_CREDENTIALS',
      );
      await start(promoterTutor.email, two.temporaryPassword);
      expect(await latest()).toMatchObject({ type: 'PASSWORD_RESET_BY_ADMIN' });
      await enter(ADMIN);
      expect(await refusal('POST', `/users/${id}/temporary-password`)).toBe(
        '409 CANNOT_RESET_SELF',
      );
    });

    it('is given to who comes back, whose old one is no longer good', async () => {
      const promoterTutor = await newPromoter();
      await enter(ADMIN);
      await send('POST', `/users/${promoterTutor.id}/deactivate`, {});
      const back = await send<UserWithPassword>('POST', `/users/${promoterTutor.id}/reactivate`);
      expect(back.user).toMatchObject({ status: 'ACTIVE', mustChangePassword: true });
      expect(await login(promoterTutor.email, OWN)).toBe('401 INVALID_CREDENTIALS');
      await start(promoterTutor.email, back.temporaryPassword);
    });

    it('is ready for the trainee of the first access', async () => {
      // As the demo starts: the test of the pages, which may have run before, uses that password.
      const email = 'demo-tirocinante-4@example.com';
      const seeded = demoData().users.find((user) => user.email === email);
      expect(seeded).toMatchObject({ role: 'TRAINEE', mustChangePassword: true });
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
      expect((await latest()).actor).toBeNull();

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
    const promoterTutor = await newPromoter();
    const stranger = await newPromoter();
    await enter(ADMIN);
    for (let n = 0; n < 3; n++) {
      await send('POST', `/users/${promoterTutor.id}/temporary-password`);
    }
    const { temporaryPassword } = await send<UserWithPassword>(
      'POST',
      `/users/${promoterTutor.id}/temporary-password`,
    );
    await start(promoterTutor.email, temporaryPassword);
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

    await enter(promoterTutor.email);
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
    const promoterTutor = await newPromoter();
    const { id } = await enter(await newTrainee(promoterTutor));
    const host = await newHost();
    await enter(ADMIN);
    const [other] = await send<{ id: string }[]>('GET', '/promoter-tutors');
    const deactivate = (body: object) =>
      send<ManagedUser>('POST', `/users/${promoterTutor.id}/deactivate`, body);
    await deactivate({ replacementPromoterTutorId: other.id });
    // Already done, maybe by another admin.
    expect((await deactivate({})).status).toBe('DISABLED');

    const { items } = await send<Page<ManagedUser>>('GET', '/users?role=TRAINEE&size=100');
    const { traineeCode } = items.find((trainee) => trainee.id === id)!;
    const path = `/users/${id}/trainee-code`;
    // The code is not taken by someone else.
    expect(await refusal('PUT', path, { traineeCode })).toBe('accepted');
    const kept = await send<HostOrganization>('PUT', `/host-organizations/${host.id}/agreement`, {
      status: 'ACTIVE',
    });
    expect(kept.agreementStatus).toBe('ACTIVE');
  });

  it('frees the address of a host tutor who never signed in, once deactivated', async () => {
    const promoterTutor = await newPromoter();
    const former = await newTutor(await newHost(), false);
    const create = () =>
      refusal('POST', '/users', {
        ...person('Altro'),
        email: former.email,
        role: 'PROMOTER_TUTOR',
      });
    await enter(ADMIN);
    expect(await create()).toBe('409 EMAIL_ALREADY_USED');
    // Nothing comes back: the account is gone.
    expect(await send('POST', `/users/${former.id}/deactivate`, {})).toBeNull();

    await newTrainee(promoterTutor, { ...person('Ex'), email: former.email });
    const trainee = await enter(former.email);
    expect(trainee.role).toBe('TRAINEE');
    // Free again also after the erasure of who took it.
    await enter(ADMIN);
    expect(await create()).toBe('409 EMAIL_ALREADY_USED');
    await send('POST', `/users/${trainee.id}/erase`, { confirmEmail: former.email });
    expect(await create()).toBe('accepted');
  });

  it('keeps a host tutor who had signed in, also with a new password unused', async () => {
    const host = await newHost();
    const former = await newTutor(host);
    await enter(ADMIN);
    await send('POST', `/users/${former.id}/temporary-password`);
    const answer = await send<ManagedUser>('POST', `/users/${former.id}/deactivate`, {});
    expect(answer).toMatchObject({
      id: former.id,
      status: 'DISABLED',
      hostOrganizationId: host.id,
    });
    const tutors = await send<ManagedUser[]>('GET', `/host-organizations/${host.id}/tutors`);
    expect(tutors.map(({ id, status }) => [id, status])).toEqual([
      [host.tutor.id, 'ACTIVE'],
      [former.id, 'DISABLED'],
    ]);
    const back = await send<UserWithPassword>('POST', `/users/${former.id}/reactivate`);
    expect(back.user.status).toBe('ACTIVE');
    await start(former.email, back.temporaryPassword);
  });

  it('gives the offers of a deactivated host tutor to another one of the organization', async () => {
    const promoterTutor = await newPromoter();
    const host = await newHost();
    const stranger = await newHost();
    const offer = await newOffer(host);
    const { id, trainee } = await newInternship('PENDING_HOST', promoterTutor, host, offer);
    await enter(ADMIN);
    const path = `/users/${host.tutor.id}/deactivate`;
    // The only one: another has to be added first.
    expect(await refusal('POST', path, {})).toBe('409 REPLACEMENT_HOST_TUTOR_REQUIRED');
    const colleague = await newTutor(host);
    await enter(ADMIN);
    for (const replacementHostTutorId of [host.tutor.id, stranger.tutor.id, promoterTutor.id]) {
      expect(await refusal('POST', path, { replacementHostTutorId })).toBe('422 VALIDATION_ERROR');
    }
    await send('POST', path, { replacementHostTutorId: colleague.id });
    expect(await refusal('POST', '/auth/login', { email: host.tutor.email })).toBe(
      '401 INVALID_CREDENTIALS',
    );

    // Who follows an internship still open is told, and who has the offers now.
    for (const told of [trainee, promoterTutor.email]) {
      await enter(told);
      expect(await latest()).toMatchObject({
        type: 'HOST_TUTOR_CHANGED',
        hostTutor: { id: colleague.id },
        hostOrganizationName: host.name,
      });
    }
    await enter(colleague.email);
    expect(await latest()).toMatchObject({
      type: 'OFFERS_ASSIGNED',
      hostOrganizationName: host.name,
    });
    expect((await send<Page<Offer>>('GET', '/offers')).items.map((item) => item.id)).toEqual([
      offer.id,
    ]);
    const accepted = await send<Internship>('POST', `/internships/${id}/approve`);
    expect(accepted).toMatchObject({ status: 'PENDING_PROMOTER', hostTutor: { id: colleague.id } });
  });

  it('shows a host tutor only their own offers and internships, not those of a colleague', async () => {
    const promoterTutor = await newPromoter();
    const host = await newHost();
    const colleague = await newTutor(host);
    const offer = await newOffer(host);
    const { id } = await newInternship('ACTIVE', promoterTutor, host, offer);
    await enter(colleague.email);
    expect((await send<Page<Offer>>('GET', '/offers')).items).toEqual([]);
    expect((await send<Page<Internship>>('GET', '/internships')).items).toEqual([]);
    expect(await refusal('PUT', `/offers/${offer.id}`, { ...offer, hostTutorId: null })).toBe(
      '404',
    );
    for (const path of ['', '/register', '/feedback']) {
      expect(await refusal('GET', `/internships/${id}${path}`), path).toBe('404');
    }

    // Until the admin gives them the offer.
    await enter(ADMIN);
    const moved = { ...offer, hostTutorId: colleague.id };
    expect(await send<Offer>('PUT', `/offers/${offer.id}`, moved)).toMatchObject({
      hostTutor: { id: colleague.id },
    });
    // Without a tutor the offer keeps the one it has.
    expect(
      await send<Offer>('PUT', `/offers/${offer.id}`, { ...offer, hostTutorId: null }),
    ).toMatchObject({ hostTutor: { id: colleague.id } });
    await enter(colleague.email);
    expect(await status('/internships', id)).toBe('ACTIVE');
    await enter(host.tutor.email);
    expect(await refusal('GET', `/internships/${id}`)).toBe('404');
  });

  it('finds the users by name, address or code, together with the role', async () => {
    const promoterTutor = await newPromoter();
    const email = await newTrainee(promoterTutor);
    await enter(ADMIN);
    const find = async (filter: Record<string, string>) =>
      (await send<Page<ManagedUser>>('GET', `/users?${new URLSearchParams(filter)}`)).items.map(
        (user) => user.email,
      );
    expect(await find({ q: email.toUpperCase() })).toEqual([email]);
    expect(await find({ q: email, role: 'PROMOTER_TUTOR' })).toEqual([]);
    expect(await find({ q: email, role: 'TRAINEE' })).toEqual([email]);
    expect(await find({ q: 'nessuno-con-questo-nome' })).toEqual([]);
  });

  it('shows an offer written by the admin or the host tutor to who can see it', async () => {
    const promoterTutor = await newPromoter();
    const host = await newHost();
    const other = await newHost();
    await enter(ADMIN);
    const title = `Offerta admin ${next++}`;
    const input = { ...offerData(), title, hostTutorId: host.tutor.id };
    expect(await refusal('POST', '/offers', { ...input, hostTutorId: null })).toBe(
      '422 HOST_TUTOR_REQUIRED',
    );
    const { id } = await send<Offer>('POST', '/offers', input);
    await enter(host.tutor.email);
    await send('PUT', `/offers/${id}`, { ...input, location: 'Salerno' });

    const seen = async (email: string) => {
      await enter(email);
      const { items } = await send<Page<Offer>>('GET', '/offers?size=100');
      return items.find((offer) => offer.id === id);
    };
    const trainee = await newTrainee(promoterTutor);
    const mine = {
      title,
      location: 'Salerno',
      hostOrganization: { id: host.id, name: host.name },
    };
    for (const email of [ADMIN, host.tutor.email, trainee]) {
      expect(await seen(email)).toMatchObject(mine);
    }
    expect(await seen(other.tutor.email)).toBeUndefined();
    await enter(ADMIN);
    await send('PUT', `/offers/${id}`, { ...input, status: 'CLOSED' });
    expect(await seen(trainee)).toBeUndefined();
    expect((await seen(host.tutor.email))?.status).toBe('CLOSED');
  });

  it('keeps the default hours that the admin sets', async () => {
    const path = '/settings/internship-hours';
    await enter(ADMIN);
    type Hours = { hours: number };
    const before = await send<Hours>('GET', path);
    const changed = { hours: before.hours + 1 };
    await send('PUT', path, changed);
    expect(await send('GET', path)).toEqual(changed);
    // As before, for the other tests.
    await send('PUT', path, before);
  });

  it('deactivates neither oneself, nor a trainee', async () => {
    const trainee = await newTrainee(await newPromoter());
    const { id: traineeId } = await enter(trainee);
    const { id: adminId } = await enter(ADMIN);
    const refused = (id: string) => refusal('POST', `/users/${id}/deactivate`, {});
    expect(await refused(adminId)).toBe('409 CANNOT_DEACTIVATE_SELF');
    expect(await refused(traineeId)).toBe('409 TRAINEE_MUST_BE_ERASED');
    expect(await refusal('POST', `/users/${traineeId}/reactivate`)).toBe(
      '409 USER_NOT_DEACTIVATED',
    );
  });

  it('erases a trainee without an active internship, with all that is theirs', async () => {
    const promoterTutor = await newPromoter();
    const host = await newHost();
    const offer = await newOffer(host);
    const active = await newInternship('ACTIVE', promoterTutor, host, offer);
    const { id } = await enter(active.trainee);
    await enter(ADMIN);
    const erase = (confirmEmail: string) => refusal('POST', `/users/${id}/erase`, { confirmEmail });
    expect(await refusal('POST', `/users/${promoterTutor.id}/erase`, {})).toBe('409 NOT_A_TRAINEE');
    expect(await erase('demo-tirocinante-9@example.com')).toBe('422 CONFIRMATION_MISMATCH');
    expect(await erase(active.trainee)).toBe('409 TRAINEE_HAS_ACTIVE_INTERNSHIP');
    await send('POST', `/internships/${active.id}/interrupt`, { reason: 'Motivo' });
    expect(await erase(active.trainee.toUpperCase())).toBe('accepted');

    expect(await refusal('GET', `/internships/${active.id}`)).toBe('404');
    expect(await refusal('POST', '/auth/login', { email: active.trainee })).toBe(
      '401 INVALID_CREDENTIALS',
    );
    await enter(promoterTutor.email);
    expect((await send<Page<unknown>>('GET', '/trainees')).items).toEqual([]);
  });

  it('counts the requests waiting for either tutor, for the host tutor and the admin', async () => {
    const promoterTutor = await newPromoter();
    const host = await newHost();
    const offer = await newOffer(host);
    await newInternship('PENDING_HOST', promoterTutor, host, offer);
    await newInternship('PENDING_PROMOTER', promoterTutor, host, offer);
    await newInternship('ACTIVE', promoterTutor, host, offer);
    const count = async (path: string) =>
      (await send<{ count: number }>('GET', `${path}/pending-requests`)).count;
    await enter(host.tutor.email);
    expect(await count(`/offers/${offer.id}`)).toBe(2);
    expect(await refusal('GET', `/host-organizations/${host.id}/pending-requests`)).toBe(
      '403 FORBIDDEN',
    );
    await enter(ADMIN);
    expect(await count(`/offers/${offer.id}`)).toBe(2);
    expect(await count(`/host-organizations/${host.id}`)).toBe(2);
  });

  it('leaves the agreements to the admin', async () => {
    const promoterTutor = await newPromoter();
    const host = await newHost();
    const trainee = await newTrainee(promoterTutor);
    for (const email of [host.tutor.email, promoterTutor.email, trainee]) {
      await enter(email);
      const change = { status: 'INACTIVE' };
      expect(await refusal('PUT', `/host-organizations/${host.id}/agreement`, change)).toBe(
        '403 FORBIDDEN',
      );
      expect(await refusal('GET', '/host-organizations')).toBe('403 FORBIDDEN');
      expect(await refusal('GET', `/host-organizations/${host.id}/tutors`)).toBe('403 FORBIDDEN');
    }
  });

  describe('rules and features of the admin', () => {
    const PATH = '/settings/app';
    const DEFAULTS: Omit<AppSettings, 'version'> = {
      features: { feedback: true, proposals: true, recommendations: true },
      rules: {
        traineeCodeRequired: false,
        registerMaxHoursPerDay: null,
        registerWeekendsAllowed: true,
        registerEntryDeadlineDays: null,
      },
    };

    type Change = {
      features?: Partial<AppSettings['features']>;
      rules?: Partial<AppSettings['rules']>;
    };

    async function set({ features, rules }: Change): Promise<AppSettings> {
      await enter(ADMIN);
      const { version } = await send<AppSettings>('GET', PATH);
      return send<AppSettings>('PUT', PATH, {
        version,
        features: { ...DEFAULTS.features, ...features },
        rules: { ...DEFAULTS.rules, ...rules },
      });
    }
    // As at the start, for the other tests.
    afterEach(() => set({}));

    it('are read by everyone and kept by the admin, one change at a time', async () => {
      const first = await set({ rules: { registerMaxHoursPerDay: 8 } });
      const last = await send<AppSettings>('PUT', PATH, { ...first, ...DEFAULTS });
      expect(last.version).toBe(first.version + 1);
      expect(await refusal('PUT', PATH, first)).toBe('409 SETTINGS_CHANGED');
      // Nothing to change: the same version.
      expect((await send<AppSettings>('PUT', PATH, last)).version).toBe(last.version);
      await enter('demo-tirocinante-1@example.com');
      expect(await refusal('GET', PATH)).toBe('403 FORBIDDEN');
      expect(await refusal('PUT', PATH, last)).toBe('403 FORBIDDEN');
      await send('POST', '/auth/logout');
      expect(await send('GET', '/app-config')).toEqual(DEFAULTS);
    });

    it('switch off feedback, proposals and suggestions, which come back as they were', async () => {
      const promoterTutor = await newPromoter();
      const host = await newHost();
      const offer = await newOffer(host);
      const { id, trainee } = await newInternship('ACTIVE', promoterTutor, host, offer);
      await enter(host.tutor.email);
      await send('POST', `/internships/${id}/feedback`, { text: 'Bene' });
      await set({ features: { feedback: false, proposals: false, recommendations: false } });
      const off = '403 FEATURE_DISABLED';
      await enter(host.tutor.email);
      expect(await refusal('GET', `/internships/${id}/feedback`)).toBe(off);
      expect(await refusal('POST', `/internships/${id}/feedback`, { text: 'Altro' })).toBe(off);
      await enter(trainee);
      expect(await refusal('GET', '/proposals')).toBe(off);
      expect(await refusal('GET', '/me/recommendations')).toBe(off);
      await set({});
      await enter(promoterTutor.email);
      const written = await send<Feedback[]>('GET', `/internships/${id}/feedback`);
      expect(written.map(({ text }) => text)).toEqual(['Bene']);
    });

    it('refuse first the role, then what is not valid, then what is off', async () => {
      const promoterTutor = await newPromoter();
      const host = await newHost();
      const offer = await newOffer(host);
      const { id, trainee } = await newInternship('ACTIVE', promoterTutor, host, offer);
      const feedback = `/internships/${id}/feedback`;
      await set({ features: { feedback: false, proposals: false, recommendations: false } });
      const forbidden = '403 FORBIDDEN';
      const off = '403 FEATURE_DISABLED';
      const { id: traineeId } = await enter(trainee);
      const proposal = { traineeId, offerId: offer.id, message: null };
      // The admin does not use any of them, whatever is sent.
      await enter(ADMIN);
      for (const body of [{}, proposal]) {
        expect(await refusal('POST', '/proposals', body)).toBe(forbidden);
      }
      expect(await refusal('GET', '/proposals')).toBe(forbidden);
      expect(await refusal('GET', feedback)).toBe(forbidden);
      await enter(trainee);
      expect(await refusal('POST', '/proposals', {})).toBe(forbidden);
      expect(await refusal('GET', feedback)).toBe(forbidden);
      expect(await refusal('POST', feedback, {})).toBe(forbidden);
      await enter(host.tutor.email);
      expect(await refusal('GET', '/me/recommendations')).toBe(forbidden);
      expect(await reasons('POST', feedback, { text: ' ' })).toEqual([
        422,
        'VALIDATION_ERROR',
        'text',
      ]);
      expect(await refusal('POST', feedback, { text: 'Bene' })).toBe(off);
      await enter(promoterTutor.email);
      for (const field of ['traineeId', 'offerId']) {
        const without = { ...proposal, [field]: undefined };
        expect(await reasons('POST', '/proposals', without)).toEqual([
          422,
          'VALIDATION_ERROR',
          field,
        ]);
      }
      expect(await refusal('POST', '/proposals', proposal)).toBe(off);
      expect(await refusal('GET', `/trainees/${traineeId}/recommendations`)).toBe(off);
    });

    it('make the code mandatory for new trainees and for changes, not for the others', async () => {
      const email = await newTrainee(await newPromoter(), person('Senza'));
      const { id } = await enter(email);
      await enter(ADMIN);
      const path = `/users/${id}/trainee-code`;
      await send('PUT', path, { traineeCode: null });
      await set({ rules: { traineeCodeRequired: true } });
      const required = '422 TRAINEE_CODE_REQUIRED';
      expect(await refusal('POST', '/users', traineeOf(person('Altro'), ' '))).toBe(required);
      expect(await refusal('PUT', path, { traineeCode: null })).toBe(required);
      await enter(email);
      expect((await send<TraineeProfile>('GET', '/me/trainee-profile')).traineeCode).toBeNull();
    });

    it('limit the days of the register', async () => {
      const promoterTutor = await newPromoter();
      const host = await newHost();
      const offer = await newOffer(host);
      // A Friday.
      vi.setSystemTime(new Date('2026-03-06T08:00:00Z'));
      const { id, trainee } = await newInternship('ACTIVE', promoterTutor, host, offer);
      const entries = `/internships/${id}/register/entries`;
      vi.setSystemTime(new Date('2026-03-16T08:00:00Z'));
      await enter(trainee);
      const saturday = await send<RegisterEntry>('POST', entries, entry({ date: '2026-03-07' }));

      await set({
        rules: {
          registerWeekendsAllowed: false,
          registerEntryDeadlineDays: 7,
          registerMaxHoursPerDay: 8,
        },
      });
      await enter(trainee);
      const write = (data: Partial<RegisterEntry>) => refusal('POST', entries, entry(data));
      expect(await write({ date: '2026-03-08' })).toBe('422 ENTRY_ON_WEEKEND');
      expect(await write({ date: '2026-03-06' })).toBe('422 ENTRY_DEADLINE_EXPIRED');
      // The last day of the term, then the maximum and one minute more.
      expect(await write({ date: '2026-03-09', startTime: '09:00', endTime: '17:01' })).toBe(
        '422 ENTRY_DAILY_LIMIT_EXCEEDED',
      );
      expect(await write({ date: '2026-03-09', startTime: '09:00', endTime: '17:00' })).toBe(
        'accepted',
      );
      expect(await write({ date: '2026-03-09', startTime: '18:00', endTime: '18:01' })).toBe(
        '422 ENTRY_DAILY_LIMIT_EXCEEDED',
      );
      // What is already there can be corrected, keeping its date.
      const path = `${entries}/${saturday.id}`;
      expect(await refusal('PUT', path, entry({ date: '2026-03-07', endTime: '11:00' }))).toBe(
        'accepted',
      );
      expect(await refusal('PUT', path, entry({ date: '2026-03-08' }))).toBe(
        '422 ENTRY_ON_WEEKEND',
      );
    });
  });

  it('searches by words, in any order, and by the given statuses', async () => {
    const promoterTutor = await newPromoter();
    const host = await newHost();
    const offer = await newOffer(host);
    const active = await newInternship('ACTIVE', promoterTutor, host, offer);
    const waiting = await newInternship('PENDING_PROMOTER', promoterTutor, host, offer);
    const find = async (path: string) =>
      (await send<Page<{ id: string }>>('GET', path)).items.map(({ id }) => id).sort();
    const both = [active.id, waiting.id].sort();

    await enter(promoterTutor.email);
    expect(await find('/internships?status=ACTIVE&status=COMPLETED')).toEqual([active.id]);
    expect(await find('/internships?status=ACTIVE&status=PENDING_PROMOTER')).toEqual(both);
    const words = encodeURIComponent(`${offer.title.toUpperCase()} prova tirocinante`);
    expect(await find(`/internships?q=${words}`)).toEqual(both);
    expect(await find(`/internships?q=${words}%20altro`)).toEqual([]);
    expect(await find('/trainees?q=prova%20tirocinante')).toHaveLength(2);
    expect(await find('/trainees?q=prova%20altro')).toEqual([]);

    // The code is not for the host tutor.
    const { items } = await send<Page<TraineeProfile>>('GET', '/trainees');
    const number = items[0].traineeCode;
    expect(await find(`/internships?q=${number}`)).toHaveLength(1);
    await enter(host.tutor.email);
    expect(await find(`/internships?q=${number}`)).toEqual([]);
  });

  describe('roles', () => {
    const ALL: Role[] = ['TRAINEE', 'PROMOTER_TUTOR', 'HOST_TUTOR', 'ADMIN'];
    const WHO: Record<Role, string> = {
      TRAINEE: 'demo-tirocinante-1@example.com',
      PROMOTER_TUTOR: 'a.bianchi@ente.example',
      HOST_TUTOR: 'p.esposito@techsalerno.example',
      ADMIN,
    };
    /** As in the contract: every request of the pages, and who may make it. */
    const CONTRACT: [string, Role[]][] = [
      ['GET /users', ['ADMIN']],
      ['POST /users', ['ADMIN']],
      ['POST /users/:id/temporary-password', ['ADMIN']],
      ['POST /users/:id/deactivate', ['ADMIN']],
      ['POST /users/:id/reactivate', ['ADMIN']],
      ['POST /users/:id/erase', ['ADMIN']],
      ['PUT /users/:id/trainee-code', ['ADMIN']],
      ['GET /host-organizations', ['ADMIN']],
      ['POST /host-organizations', ['ADMIN']],
      ['PUT /host-organizations/:id/agreement', ['ADMIN']],
      ['GET /host-organizations/:id/pending-requests', ['ADMIN']],
      ['GET /host-organizations/:id/tutors', ['ADMIN']],
      ['POST /host-organizations/:id/tutors', ['ADMIN']],
      ['GET /offers', ALL],
      ['GET /offers/:id/pending-requests', ['HOST_TUTOR', 'ADMIN']],
      ['POST /offers', ['HOST_TUTOR', 'ADMIN']],
      ['PUT /offers/:id', ['HOST_TUTOR', 'ADMIN']],
      ['GET /settings/internship-hours', ALL],
      ['PUT /settings/internship-hours', ['ADMIN']],
      ['GET /settings/app', ['ADMIN']],
      ['PUT /settings/app', ['ADMIN']],
      ['GET /promoter-tutors', ['TRAINEE', 'ADMIN']],
      ['GET /me/trainee-profile', ['TRAINEE']],
      ['PUT /me/trainee-profile', ['TRAINEE']],
      ['GET /me/recommendations', ['TRAINEE']],
      ['GET /trainees', ['PROMOTER_TUTOR']],
      ['GET /trainees/:id/recommendations', ['PROMOTER_TUTOR']],
      ['GET /proposals', ['TRAINEE', 'PROMOTER_TUTOR']],
      ['POST /proposals', ['PROMOTER_TUTOR']],
      ['GET /internships', ALL],
      ['GET /internships/:id', ALL],
      ['POST /internships', ['TRAINEE']],
      ['POST /internships/:id/cancel', ['TRAINEE']],
      ['POST /internships/:id/approve', ['HOST_TUTOR', 'PROMOTER_TUTOR']],
      ['POST /internships/:id/reject', ['HOST_TUTOR', 'PROMOTER_TUTOR']],
      ['POST /internships/:id/interrupt', ['ADMIN']],
      ['GET /internships/:id/register', ['TRAINEE', 'PROMOTER_TUTOR', 'HOST_TUTOR']],
      ['POST /internships/:id/register/entries', ['TRAINEE', 'PROMOTER_TUTOR']],
      ['PUT /internships/:id/register/entries/:id', ['TRAINEE', 'PROMOTER_TUTOR']],
      ['DELETE /internships/:id/register/entries/:id', ['TRAINEE', 'PROMOTER_TUTOR']],
      ['POST /internships/:id/register/approvals', ['HOST_TUTOR']],
      ['POST /internships/:id/register/entries/:id/reject', ['HOST_TUTOR']],
      ['POST /internships/:id/register/final-approval', ['PROMOTER_TUTOR']],
      ['GET /internships/:id/feedback', ['HOST_TUTOR', 'PROMOTER_TUTOR']],
      ['POST /internships/:id/feedback', ['HOST_TUTOR']],
    ];
    const reserved = CONTRACT.filter(([, roles]) => roles !== ALL);

    it.each(reserved)('%s is only for %j', async (request, roles) => {
      const [method, path] = request.replaceAll(':id', 'nessuno').split(' ');
      for (const role of ALL.filter((other) => !roles.includes(other))) {
        await enter(WHO[role]);
        expect(await refusal(method, path, {}), role).toBe('403 FORBIDDEN');
      }
      await send('POST', '/auth/logout');
      expect(await refusal(method, path, {}), 'signed out').toBe('401');
      // Who may is told something else. The writes without an id would leave their data behind.
      if (method === 'GET' || path.includes('nessuno')) {
        for (const role of roles) {
          await enter(WHO[role]);
          expect(await refusal(method, path, {}), role).not.toContain('FORBIDDEN');
        }
      }
    });

    it('are written above for every request of the pages', () => {
      const made = new Set<string>();
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          provideHttpClient(
            withInterceptors([
              ({ method, url }) => {
                made.add(`${method} ${url.replace('/api', '').replaceAll('nessuno', ':id')}`);
                return EMPTY;
              },
            ]),
          ),
        ],
      });
      const api = TestBed.inject(Api);
      const methods = api as unknown as Record<string, (...args: unknown[]) => Observable<unknown>>;
      const id = 'nessuno';
      // Those that do not make one request only, with an id first.
      const others: Record<string, unknown[][]> = {
        saveOffer: [[{}], [{}, id]],
        saveEntry: [
          [id, {}],
          [id, {}, id],
        ],
        recommendations: [[], [id]],
        rejectEntry: [[id, { id, version: 1 }, 'No']],
        decideInternship: ['approve', 'reject', 'cancel'].map((decision) => [id, decision]),
      };
      for (const name of Object.getOwnPropertyNames(Api.prototype)) {
        if (name !== 'constructor' && name !== 'get') {
          for (const args of others[name] ?? [[id, id, id]]) {
            methods[name].apply(api, args).subscribe();
          }
        }
      }
      expect([...made].sort()).toEqual(CONTRACT.map(([request]) => request).sort());
    });
  });

  it('tells who comes back of the new password, and the tutors of the deactivation', async () => {
    const host = await newHost();
    const tutor = await newTutor(host);
    const promoterTutor = await newPromoter();
    await enter(ADMIN);
    const created = await send<UserWithPassword>('POST', '/users', {
      ...person('Amministratore'),
      role: 'ADMIN',
    });
    const admin = await start(created.user.email, created.temporaryPassword);
    for (const [user, types] of [
      // First, before being told about the others.
      [admin, ['PASSWORD_RESET_BY_ADMIN']],
      [tutor, ['ACCOUNT_DEACTIVATED', 'PASSWORD_RESET_BY_ADMIN']],
      [promoterTutor, ['ACCOUNT_DEACTIVATED', 'PASSWORD_RESET_BY_ADMIN']],
    ] as const) {
      await enter(ADMIN);
      await send('POST', `/users/${user.id}/deactivate`, {});
      const back = await send<UserWithPassword>('POST', `/users/${user.id}/reactivate`);
      await start(user.email, back.temporaryPassword);
      const { items } = await send<Page<AppNotification>>('GET', '/notifications');
      expect(items.map(({ type }) => type).sort(), user.role).toEqual(types);
      // Nothing is left out, and it is not said whose they are.
      expect(items[0]).toEqual({
        id: expect.any(String),
        type: expect.any(String),
        createdAt: expect.any(String),
        readAt: null,
        internshipId: null,
        offerTitle: null,
        hostOrganizationName: null,
        promoterTutor: null,
        hostTutor: null,
        administrator: null,
        actor: null,
      });
    }
    // One admin less, for the other tests.
    await enter(ADMIN);
    await send('POST', `/users/${admin.id}/deactivate`, {});
  });

  it('needs an active host tutor for a new offer of the admin', async () => {
    const host = await newHost();
    const former = await newTutor(host);
    const promoterTutor = await newPromoter();
    const offer = await newOffer(host);
    await enter(ADMIN);
    await send('POST', `/users/${former.id}/deactivate`, {});
    for (const hostTutorId of [null, 'nessuno', former.id, promoterTutor.id]) {
      expect(await refusal('POST', '/offers', { ...offerData(), hostTutorId })).toBe(
        '422 HOST_TUTOR_REQUIRED',
      );
    }
    // A change says which field is wrong.
    const change = { ...offer, hostTutorId: former.id };
    expect(await reasons('PUT', `/offers/${offer.id}`, change)).toEqual([
      422,
      'VALIDATION_ERROR',
      'hostTutorId',
    ]);
  });

  it('accepts only an active promoter tutor for a trainee', async () => {
    const promoterTutor = await newPromoter();
    const former = await newPromoter();
    const host = await newHost();
    await enter(ADMIN);
    await send('POST', `/users/${former.id}/deactivate`, {});
    const refused = [422, 'VALIDATION_ERROR', 'promoterTutorId'];
    const wrong = ['nessuno', former.id, host.tutor.id];
    for (const promoterTutorId of wrong) {
      const data = { ...traineeOf(person('Tirocinante')), promoterTutorId };
      expect(await reasons('POST', '/users', data)).toEqual(refused);
    }
    await newTrainee(promoterTutor);
    for (const promoterTutorId of wrong) {
      const data = { promoterTutorId, hardSkills: [], softSkills: [] };
      expect(await reasons('PUT', '/me/trainee-profile', data)).toEqual(refused);
    }
    const mine = await send<TraineeProfile>('GET', '/me/trainee-profile');
    expect(mine.promoterTutor?.id).toBe(promoterTutor.id);
  });

  it('says which field is already taken, the VAT number before the address', async () => {
    const { vatNumber, tutor } = await newHost();
    const promoterTutor = await newPromoter();
    await newTrainee(promoterTutor);
    const { traineeCode } = await send<TraineeProfile>('GET', '/me/trainee-profile');
    await enter(ADMIN);
    const taken = { ...person('Altro'), email: tutor.email };
    const organization = { name: 'Altra', vatNumber, tutor: taken };
    expect(await reasons('POST', '/host-organizations', organization)).toEqual([
      409,
      'VAT_NUMBER_ALREADY_USED',
      'vatNumber',
    ]);
    const free = { ...organization, vatNumber: `8${vatNumber.slice(1)}` };
    expect(await refusal('POST', '/host-organizations', free)).toBe('409 EMAIL_ALREADY_USED');
    expect(await reasons('POST', '/users', { ...taken, role: 'ADMIN' })).toEqual([
      409,
      'EMAIL_ALREADY_USED',
      'email',
    ]);
    const data = traineeOf(person('Tirocinante'), traineeCode!);
    expect(await reasons('POST', '/users', data)).toEqual([
      409,
      'TRAINEE_CODE_TAKEN',
      'traineeCode',
    ]);
  });

  it('lists the offers by title, also after a change', async () => {
    const host = await newHost();
    await enter(host.tutor.email);
    const write = (title: string) =>
      send<Offer>('POST', '/offers', { ...offerData(), title, hostTutorId: null });
    const first = await write('Zeta');
    await write('alfa');
    await write('Èta');
    const titles = async () =>
      (await send<Page<Offer>>('GET', '/offers')).items.map(({ title }) => title);
    expect(await titles()).toEqual(['alfa', 'Èta', 'Zeta']);
    await send('PUT', `/offers/${first.id}`, { ...first, title: 'Beta', hostTutorId: null });
    expect(await titles()).toEqual(['alfa', 'Beta', 'Èta']);
  });

  it('does not say whether what one cannot see exists', async () => {
    const promoterTutor = await newPromoter();
    const stranger = await newPromoter();
    const host = await newHost();
    const offer = await newOffer(host);
    const { id, trainee } = await newInternship('ACTIVE', promoterTutor, host, offer);
    const { id: traineeId } = await enter(trainee);
    await enter(stranger.email);
    const proposal = { offerId: offer.id, message: null };
    for (const [internship, who] of [
      [id, traineeId],
      ['nessuno', 'nessuno'],
    ]) {
      expect(await refusal('GET', `/internships/${internship}`)).toBe('404');
      expect(await refusal('GET', `/internships/${internship}/register`)).toBe('404');
      expect(await refusal('GET', `/trainees/${who}/recommendations`)).toBe('404');
      expect(await refusal('POST', '/proposals', { ...proposal, traineeId: who })).toBe('404');
    }
    await enter(promoterTutor.email);
    const suggestions = await refusal('GET', `/trainees/${traineeId}/recommendations`);
    expect(suggestions).toBe('accepted');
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

  it('lists the active promoter tutors, with the address only for the admin', async () => {
    const promoterTutor = await newPromoter();
    await enter(ADMIN);
    type Choice = { id: string; email: string | null };
    const forAdmin = await send<Choice[]>('GET', '/promoter-tutors');
    expect(forAdmin.length).toBeGreaterThan(0);
    expect(forAdmin.map(({ id }) => id)).toContain(promoterTutor.id);
    expect(forAdmin.every(({ email }) => email)).toBe(true);
    await newTrainee(promoterTutor);
    const forTrainee = await send<Choice[]>('GET', '/promoter-tutors');
    expect(forTrainee.map(({ email }) => email)).toEqual(forAdmin.map(() => null));
    await enter(promoterTutor.email);
    expect(await refusal('GET', '/promoter-tutors')).toBe('403 FORBIDDEN');
  });
});
