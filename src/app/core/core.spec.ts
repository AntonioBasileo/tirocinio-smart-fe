import { HttpErrorResponse } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { notification, pageOf } from '../../testing/fixtures';
import { configure, httpError } from '../../testing/page';
import { dayInItaly, formatMinutes, today } from '../shared/format';
import { errorMessage, query } from './http';
import { AppNotification, InternshipStatus, Page, Role } from './models';
import { Notifications } from './notifications';
import {
  canApproveDays,
  canDecide,
  canManageOffers,
  canWriteRegister,
  hasStarted,
  isWaiting,
} from './permissions';

describe('errorMessage', () => {
  const generic = 'Operazione non riuscita. Riprova.';

  it('has a message of its own for every code of the contract', () => {
    const codes = [
      'WRONG_PASSWORD',
      'EMAIL_ALREADY_USED',
      'VAT_NUMBER_ALREADY_USED',
      'TRAINEE_CODE_TAKEN',
      'TRAINEE_CODE_REQUIRED',
      'PASSWORD_CHANGE_REQUIRED',
      'TEMPORARY_PASSWORD_EXPIRED',
      'PASSWORD_ALREADY_CHOSEN',
      'CANNOT_RESET_SELF',
      'USER_DEACTIVATED',
      'USER_NOT_DEACTIVATED',
      'CANNOT_DEACTIVATE_SELF',
      'TRAINEE_MUST_BE_ERASED',
      'REPLACEMENT_PROMOTER_TUTOR_REQUIRED',
      'REPLACEMENT_HOST_TUTOR_REQUIRED',
      'HOST_TUTOR_REQUIRED',
      'CONFIRMATION_MISMATCH',
      'NOT_A_TRAINEE',
      'TRAINEE_HAS_ACTIVE_INTERNSHIP',
      'AGREEMENT_INACTIVE',
      'PROMOTER_TUTOR_REQUIRED',
      'PROMOTER_TUTOR_LOCKED',
      'INTERNSHIP_ALREADY_OPEN',
      'INTERNSHIP_STATE_INVALID',
      'OFFER_NOT_AVAILABLE',
      'ENTRY_OVERLAP',
      'ENTRY_IN_FUTURE',
      'ENTRY_BEFORE_START',
      'ENTRY_LOCKED',
      'ENTRY_ON_WEEKEND',
      'ENTRY_DEADLINE_EXPIRED',
      'ENTRY_DAILY_LIMIT_EXCEEDED',
      'INVALID_TIME_RANGE',
      'INTERNSHIP_NOT_ACTIVE',
      'REGISTER_NOT_APPROVABLE',
      'ENTRY_CHANGED',
      'REGISTER_CHANGED',
      'FEATURE_DISABLED',
      'SETTINGS_CHANGED',
      'SKILL_TOO_LONG',
      'TOO_MANY_SKILLS',
      'INVALID_CREDENTIALS',
      'UNAUTHENTICATED',
      'AUTHORIZATION_REFUSED',
      'CSRF_FAILED',
      'PAYLOAD_TOO_LARGE',
    ];
    const messages = codes.map((code) => errorMessage(httpError(409, code)));
    expect(messages).not.toContain(generic);
    expect(new Set(messages).size).toBe(codes.length);
  });

  it('counts one hour and one day in the singular', () => {
    const told = (code: string) =>
      errorMessage(new HttpErrorResponse({ status: 422, error: { code, limit: 1 } }));
    expect(told('ENTRY_DAILY_LIMIT_EXCEEDED')).toMatch(/ 1 ora al giorno\.$/);
    expect(told('ENTRY_DEADLINE_EXPIRED')).toMatch(/ entro 1 giorno dalla sua data\.$/);
  });

  it.each([
    ['ENTRY_DAILY_LIMIT_EXCEEDED', 1, 'Si può registrare al massimo 1 ora al giorno.'],
    ['ENTRY_DAILY_LIMIT_EXCEEDED', 8, 'Si possono registrare al massimo 8 ore al giorno.'],
    ['ENTRY_DAILY_LIMIT_EXCEEDED', null, 'La giornata supera il massimo di ore al giorno.'],
    [
      'ENTRY_DEADLINE_EXPIRED',
      7,
      'Il termine è scaduto: una giornata si inserisce entro 7 giorni dalla sua data.',
    ],
    ['ENTRY_DEADLINE_EXPIRED', 0, 'Si può inserire solo la giornata di oggi.'],
    ['ENTRY_DEADLINE_EXPIRED', '7', 'Il termine per inserire questa giornata è scaduto.'],
  ])('tells the number of the rule %s: %s', (code, limit, message) => {
    const errors = [{ field: 'date', code: 'VALUE_ERROR' }];
    const error = { code, limit, errors, detail: 'Altro' };
    expect(errorMessage(new HttpErrorResponse({ status: 422, error }))).toBe(message);
  });

  it('prefers the code to the status', () => {
    expect(errorMessage(httpError(422, 'ENTRY_IN_FUTURE'))).toBe(
      'Non puoi registrare giornate future.',
    );
  });

  it.each([
    [0, 'Server non raggiungibile. Riprova più tardi.'],
    [401, 'Accesso non riuscito: controlla le credenziali.'],
    [403, 'Non hai i permessi per questa operazione.'],
    [404, 'Elemento non trovato.'],
    [422, 'Controlla i dati inseriti.'],
    [429, 'Troppi tentativi. Riprova più tardi.'],
    [503, 'Server non raggiungibile. Riprova più tardi.'],
    [500, generic],
  ])('explains the status %i without a code', (status, message) => {
    expect(errorMessage(httpError(status))).toBe(message);
  });

  it.each(['toString', 'constructor', '__proto__'])(
    'does not take the code %s for a message',
    (code) => {
      expect(errorMessage(httpError(500, code))).toBe(generic);
    },
  );

  it.each([
    ['PASSWORD_TOO_SHORT', 'La password deve avere almeno 8 caratteri.'],
    ['PASSWORD_TOO_COMMON', 'La password è troppo comune: scegline un’altra.'],
    ['PASSWORD_TOO_LONG', 'La password può avere al massimo 128 caratteri.'],
    ['STRING_TOO_LONG', 'Un testo è troppo lungo.'],
    ['PASSWORD_UNCHANGED', 'Scegli una password diversa da quella provvisoria.'],
  ])('explains the refusal %s of a field', (code, message) => {
    const refused = (errors: unknown) =>
      new HttpErrorResponse({ status: 422, error: { code: 'VALIDATION_ERROR', errors } });
    expect(errorMessage(refused([{ code: 'ALTRO' }, { field: 'password', code }]))).toBe(message);
    expect(errorMessage(refused([null, { code: 'ALTRO' }]))).toBe('Controlla i dati inseriti.');
    expect(errorMessage(refused('x'))).toBe('Controlla i dati inseriti.');
  });

  it('uses the detail of the server only for an unknown code of a refused request', () => {
    const detail = 'Spiegazione del server';
    expect(errorMessage(httpError(409, 'CODICE_NUOVO', detail))).toBe(detail);
    expect(errorMessage(httpError(409, 'ENTRY_LOCKED', detail))).toBe(
      'La voce è stata approvata e non si può più modificare.',
    );
    expect(errorMessage(httpError(409, undefined, detail))).toBe(generic);
    expect(errorMessage(httpError(409, 'CODICE_NUOVO', ''))).toBe(generic);
    expect(errorMessage(httpError(500, 'CODICE_NUOVO', detail))).toBe(generic);
    expect(errorMessage(httpError(503, 'CODICE_NUOVO', detail))).toBe(
      'Server non raggiungibile. Riprova più tardi.',
    );
  });

  it('does not show the details of an unexpected error', () => {
    expect(errorMessage(new Error('internal'))).toBe(generic);
  });
});

describe('query', () => {
  it('leaves out only the empty values', () => {
    expect(query({ q: 'a&b c', page: 0, role: '', x: null, y: undefined }).toString()).toBe(
      'q=a%26b%20c&page=0',
    );
  });
});

describe('permissions', () => {
  const roles: Role[] = ['TRAINEE', 'PROMOTER_TUTOR', 'HOST_TUTOR', 'ADMIN'];

  it('lets trainees and promoter tutors write the register, and host tutors approve the days', () => {
    expect(roles.filter(canWriteRegister)).toEqual(['TRAINEE', 'PROMOTER_TUTOR']);
    expect(roles.filter(canApproveDays)).toEqual(['HOST_TUTOR']);
  });

  it('lets host tutors and admins manage the offers', () => {
    expect(roles.filter(canManageOffers)).toEqual(['HOST_TUTOR', 'ADMIN']);
  });

  const statuses: InternshipStatus[] = [
    'PENDING_HOST',
    'PENDING_PROMOTER',
    'ACTIVE',
    'REJECTED',
    'CANCELLED',
    'COMPLETED',
    'INTERRUPTED',
  ];

  it('opens the register once the internship has started, and a request can be withdrawn before', () => {
    expect(statuses.filter(isWaiting)).toEqual(['PENDING_HOST', 'PENDING_PROMOTER']);
    expect(statuses.filter(hasStarted)).toEqual(['ACTIVE', 'COMPLETED', 'INTERRUPTED']);
  });

  it('gives each step of a request to one role only', () => {
    const allowed = roles.flatMap((role) =>
      statuses.filter((status) => canDecide(role, status)).map((status) => [role, status]),
    );
    expect(allowed).toEqual([
      ['PROMOTER_TUTOR', 'PENDING_PROMOTER'],
      ['HOST_TUTOR', 'PENDING_HOST'],
    ]);
  });
});

describe('format', () => {
  it.each([
    [0, '0 h'],
    [45, '0 h 45 min'],
    [60, '1 h'],
    [18_000, '300 h'],
    [18_061, '301 h 1 min'],
  ])('writes %i minutes as %s', (minutes, text) => {
    expect(formatMinutes(minutes)).toBe(text);
  });

  it.each([
    ['2026-01-10T22:59:00Z', '2026-01-10'],
    ['2026-01-10T23:00:00Z', '2026-01-11'],
    ['2026-07-10T21:59:00Z', '2026-07-10'],
    ['2026-07-10T22:00:00Z', '2026-07-11'],
    // The nights in which the clocks change.
    ['2026-03-28T23:30:00Z', '2026-03-29'],
    ['2026-03-29T22:30:00Z', '2026-03-30'],
    ['2026-10-24T22:30:00Z', '2026-10-25'],
    ['2026-10-25T22:30:00Z', '2026-10-25'],
    ['2026-12-31T23:30:00Z', '2027-01-01'],
  ])('takes from %s the day in Italy, %s, wherever the computer is', (instant, day) => {
    expect(dayInItaly(instant)).toBe(day);
  });

  it.each([
    ['2026-03-09T22:59:00Z', '2026-03-09'],
    ['2026-03-09T23:30:00Z', '2026-03-10'],
    ['2026-07-10T21:59:00Z', '2026-07-10'],
    ['2026-07-10T22:30:00Z', '2026-07-11'],
  ])('takes today from Italy, at %s, wherever the computer is', (instant, day) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(instant));
      // New York, London and Auckland.
      for (const offset of [300, 0, -780]) {
        vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(offset);
        expect(today()).toBe(day);
      }
    } finally {
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });
});

describe('Notifications', () => {
  let server: HttpTestingController;
  let received: Page<AppNotification>[];
  let visibility: string;

  beforeEach(() => {
    vi.useFakeTimers();
    configure();
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(
      () => visibility as DocumentVisibilityState,
    );
    server = TestBed.inject(HttpTestingController);
    received = [];
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const URL = '/api/notifications';
  const poll = () => server.expectOne((r) => r.url === URL);
  const expectNoPoll = () => server.expectNone((r) => r.url === URL);

  const listen = () =>
    TestBed.inject(Notifications).listen.subscribe((list) => received.push(list));

  it('are read at once, every minute and after a change, also after a failure', () => {
    const subscription = listen();
    poll().flush({}, { status: 500, statusText: 'Error' });
    vi.advanceTimersByTime(59_000);
    expectNoPoll();
    vi.advanceTimersByTime(1_000);
    poll().flush(pageOf([]));
    TestBed.inject(Notifications).refresh();
    poll().flush(pageOf([]));
    expect(received).toEqual([pageOf([]), pageOf([])]);

    subscription.unsubscribe();
    vi.advanceTimersByTime(120_000);
    expectNoPoll();
  });

  it('are not read every minute while the page is hidden', () => {
    const subscription = listen();
    poll().flush(pageOf([]));
    visibility = 'hidden';
    vi.advanceTimersByTime(180_000);
    expectNoPoll();
    visibility = 'visible';
    vi.advanceTimersByTime(60_000);
    poll().flush(pageOf([]));
    subscription.unsubscribe();
  });

  it('are asked only for how many are not read and for the latest one', () => {
    const subscription = listen();
    const { request } = poll();
    expect(request.urlWithParams).toBe(`${URL}?read=false&page=0&size=1`);
    subscription.unsubscribe();
  });

  it('count those not read on every page, not only the one received', () => {
    const service = TestBed.inject(Notifications);
    expect([service.count(), service.latest()]).toEqual([0, undefined]);
    service.set(pageOf([notification({ id: 'n-9' })], 7));
    expect([service.count(), service.latest()?.id]).toEqual([7, 'n-9']);
    service.set(null);
    expect([service.count(), service.latest()]).toEqual([0, undefined]);
  });

  it('take only the last answer when they are asked again', () => {
    const subscription = listen();
    const late = poll();
    TestBed.inject(Notifications).refresh();
    expect(late.cancelled).toBe(true);
    poll().flush(pageOf([], 0));
    expect(received).toHaveLength(1);
    subscription.unsubscribe();
  });
});
