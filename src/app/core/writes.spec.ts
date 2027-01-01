import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import {
  entry,
  EXPIRES_AT,
  internship,
  managed,
  offer,
  pageOf,
  register,
  trainee,
  TEMPORARY,
  withTemporary,
} from '../../testing/fixtures';
import { TestPage } from '../../testing/page';
import { Role } from './models';
import { Session } from './session';
import { Writes } from './writes';

/** A window that has sent something stays until the answer: tried on every window that sends. */

const MINUTE = 60;
/** What is told when nobody knows whether a write has been done. */
const MAYBE = 'L’operazione potrebbe essere riuscita: ';
const CHECK = 'controlla prima di riprovare.';
const SILENT = 'Il server non risponde.';
const UNREACHABLE = 'Server non raggiungibile.';
const NO_ANSWER = `${SILENT} ${MAYBE}${CHECK}`;
/** A temporary password shown to nobody. */
const LOST = {
  user: 'se l’utente è nell’elenco, la password provvisoria è persa: generane una nuova da Utenti.',
  hostOrganization:
    'se il soggetto ospitante è nell’elenco, la password provvisoria è persa: genera una nuova ' +
    'password per il tutor da Utenti.',
  tutor:
    'se il tutor è nell’elenco, la password provvisoria è persa: generane una nuova da Utenti.',
  again: 'controlla l’elenco prima di generarne un’altra, perché vale solo l’ultima.',
  reactivated:
    'se l’utente risulta riattivato, la password provvisoria è persa: generane una nuova.',
};
const TOKENS = { access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 600 };
const REGISTER = '/api/internships/i-1/register';
const HOURS = '/api/settings/internship-hours';

const anna = managed('PROMOTER_TUTOR', { id: 'p-1', email: 'anna@example.test' });
const mario = managed('TRAINEE', {
  id: 's-1',
  email: 'demo-tirocinante-1@example.com',
  traineeCode: '0512100001',
});
const organization = {
  id: 'c-1',
  name: 'Tech Salerno',
  vatNumber: '01234567890',
  city: null,
  website: null,
  description: null,
  agreementStatus: 'ACTIVE',
};
const password = { temporaryPassword: TEMPORARY, expiresAt: EXPIRES_AT };

type Reading = [path: string, body: unknown];

const usersRead: Reading[] = [['/api/users', pageOf([anna, mario])]];
const organizationsRead: Reading[] = [['/api/host-organizations', pageOf([organization])]];
const registerRead: Reading[] = [
  [REGISTER, register([entry()])],
  ['/api/internships/i-1', internship()],
];
const offersRead: Reading[] = [
  ['/api/offers', pageOf([offer()])],
  [HOURS, { hours: 310 }],
];
const internshipsRead: Reading[] = [['/api/internships', pageOf([internship()])]];

interface Sending {
  name: string;
  url: string;
  role: Role;
  /** What the page reads when it opens, and again when it may no longer be up to date. */
  read: Reading[];
  /** From the page to the window, filled in. */
  prepare: (page: TestPage) => Promise<void>;
  submit: string;
  request: [method: string, path: string];
  answer: unknown;
  /** Something written in the window, which a failure must not lose. */
  written?: [label: string, value: string];
  /** What to do when the outcome is not known, if checking is not all. */
  advice?: string;
  /** What is read before it can be sent again, since it would be there twice. */
  recheck?: Reading;
}

const person = async (page: TestPage) => {
  await page.fill('Nome', 'Sara');
  await page.fill('Cognome', 'Verdi');
  await page.fill('Email', 'sara@example.test');
};
const day = async (page: TestPage) => {
  await page.fill('Data', '2026-03-10');
  await page.fill('Orario di ingresso', '09:00');
  await page.fill('Orario di uscita', '13:00');
  await page.fill('Attività svolta', 'Testo da non perdere');
};
const onUsers = { url: '/utenti', role: 'ADMIN' as const, read: usersRead };
const onOrganizations = {
  url: '/soggetti-ospitanti',
  role: 'ADMIN' as const,
  read: organizationsRead,
};
const onRegister = { url: '/tirocini/i-1/registro', role: 'TRAINEE' as const, read: registerRead };
const onOffers = { url: '/offerte', role: 'HOST_TUTOR' as const, read: offersRead };

const WINDOWS: Sending[] = [
  {
    name: 'the refusal of a day',
    ...onRegister,
    role: 'HOST_TUTOR',
    prepare: async (page) => {
      await page.click(/^Respingi la giornata/);
      await page.fill('Motivazione', 'Orario errato');
    },
    submit: 'Conferma',
    request: ['POST', `${REGISTER}/entries/e-1/reject`],
    answer: null,
    written: ['Motivazione', 'Orario errato'],
  },
  {
    name: 'the refusal of a request',
    url: '/tirocini',
    role: 'PROMOTER_TUTOR',
    read: [['/api/internships', pageOf([internship({ status: 'PENDING_PROMOTER' })])]],
    prepare: async (page) => {
      await page.click(/^Rifiuta/);
      await page.fill('Motivazione', 'Non adatta');
    },
    submit: 'Conferma',
    request: ['POST', '/api/internships/i-1/reject'],
    answer: null,
    written: ['Motivazione', 'Non adatta'],
  },
  {
    name: 'a new user',
    ...onUsers,
    prepare: async (page) => {
      await page.click('Nuovo utente');
      await page.reply('GET', '/api/promoter-tutors', []);
      await page.pick('Ruolo', 'Tutor promotore');
      await person(page);
    },
    advice: LOST.user,
    submit: 'Crea utente',
    request: ['POST', '/api/users'],
    answer: { user: withTemporary(anna), ...password },
    written: ['Cognome', 'Verdi'],
  },
  {
    name: 'a deactivation',
    ...onUsers,
    prepare: async (page) => {
      await page.click('Disattiva anna@example.test');
      await page.reply('GET', '/api/promoter-tutors', [
        { id: 'p-2', firstName: 'Ugo', lastName: 'Verdi' },
      ]);
      await page.settle();
      await page.fill('Tutor promotore sostituto', 'p-2');
    },
    submit: 'Conferma disattivazione',
    request: ['POST', '/api/users/p-1/deactivate'],
    answer: anna,
    written: ['Tutor promotore sostituto', 'p-2'],
  },
  {
    name: 'an erasure',
    ...onUsers,
    prepare: async (page) => {
      await page.click(/^Elimina/);
      await page.fill(`Per confermare, scrivi l’email ${mario.email}`, mario.email);
    },
    submit: 'Elimina definitivamente',
    request: ['POST', '/api/users/s-1/erase'],
    answer: null,
    written: [`Per confermare, scrivi l’email ${mario.email}`, mario.email],
  },
  {
    name: 'the code of a trainee',
    ...onUsers,
    prepare: async (page) => {
      await page.click(/^Codice identificativo di/);
      await page.fill('Codice (facoltativo)', '0512100002');
    },
    submit: 'Salva',
    request: ['PUT', '/api/users/s-1/trainee-code'],
    answer: mario,
    written: ['Codice (facoltativo)', '0512100002'],
  },
  {
    name: 'a new host organization',
    ...onOrganizations,
    prepare: async (page) => {
      await page.click('Nuovo soggetto');
      await page.fill('Ragione sociale', 'Cloud Campania');
      await page.fill('Partita IVA', '01234567891');
      await person(page);
    },
    advice: LOST.hostOrganization,
    submit: 'Crea soggetto ospitante',
    request: ['POST', '/api/host-organizations'],
    answer: { hostOrganization: organization, ...password },
    written: ['Ragione sociale', 'Cloud Campania'],
  },
  {
    name: 'a tutor added to an organization',
    ...onOrganizations,
    prepare: async (page) => {
      await page.click('Tutor di Tech Salerno');
      await page.reply('GET', '/api/host-organizations/c-1/tutors', []);
      await person(page);
    },
    advice: LOST.tutor,
    submit: 'Aggiungi tutor',
    request: ['POST', '/api/host-organizations/c-1/tutors'],
    answer: { user: withTemporary(managed('HOST_TUTOR')), ...password },
    written: ['Email', 'sara@example.test'],
  },
  {
    name: 'a new day',
    ...onRegister,
    prepare: async (page) => {
      await page.click('Registra presenza');
      await day(page);
    },
    submit: 'Salva',
    request: ['POST', `${REGISTER}/entries`],
    answer: entry(),
    written: ['Attività svolta', 'Testo da non perdere'],
  },
  {
    name: 'a day changed',
    ...onRegister,
    prepare: async (page) => {
      await page.click(/^Modifica la giornata/);
      await day(page);
    },
    submit: 'Salva',
    request: ['PUT', `${REGISTER}/entries/e-1`],
    answer: entry(),
    written: ['Attività svolta', 'Testo da non perdere'],
  },
  {
    name: 'an interruption',
    url: '/tirocini',
    role: 'ADMIN',
    read: internshipsRead,
    prepare: async (page) => {
      await page.click('Interrompi il tirocinio di Rossi');
      await page.fill('Motivo dell’interruzione', 'Azienda chiusa');
    },
    submit: 'Conferma interruzione',
    request: ['POST', '/api/internships/i-1/interrupt'],
    answer: internship({ status: 'INTERRUPTED' }),
    written: ['Motivo dell’interruzione', 'Azienda chiusa'],
  },
  {
    name: 'a new offer',
    ...onOffers,
    prepare: async (page) => {
      await page.click('Nuova offerta');
      await page.fill('Titolo', 'Nuova');
      await page.fill('Descrizione', 'Testo da non perdere');
    },
    submit: 'Salva',
    request: ['POST', '/api/offers'],
    recheck: ['/api/offers', pageOf([offer()])],
    answer: offer(),
    written: ['Descrizione', 'Testo da non perdere'],
  },
  {
    name: 'an offer changed',
    ...onOffers,
    prepare: async (page) => {
      await page.click('Modifica Sviluppo web, Tech Salerno');
      await page.fill('Descrizione', 'Testo da non perdere');
    },
    submit: 'Salva',
    request: ['PUT', '/api/offers/o-1'],
    answer: offer(),
    written: ['Descrizione', 'Testo da non perdere'],
  },
  {
    // Sent by the window of the offer, once the one over it has been answered.
    name: 'an offer closed',
    ...onOffers,
    prepare: async (page) => {
      await page.click('Modifica Sviluppo web, Tech Salerno');
      await page.fill('Stato', 'CLOSED');
      await page.click('Salva');
      await page.reply('GET', '/api/offers/o-1/pending-requests', { count: 0 });
      await page.settle();
    },
    submit: 'Conferma chiusura',
    request: ['PUT', '/api/offers/o-1'],
    answer: offer({ status: 'CLOSED' }),
    written: ['Stato', 'CLOSED'],
  },
  {
    name: 'the default hours',
    ...onOffers,
    role: 'ADMIN',
    prepare: async (page) => {
      await page.click('Monte ore predefinito');
      await page.fill('Ore', '320');
    },
    submit: 'Salva',
    request: ['PUT', HOURS],
    answer: { hours: 320 },
    written: ['Ore', '320'],
  },
  {
    name: 'a proposal',
    ...onOffers,
    role: 'PROMOTER_TUTOR',
    prepare: async (page) => {
      await page.click(/^Proponi a un tirocinante/);
      await page.reply('GET', '/api/trainees', pageOf([trainee()]));
      await page.settle();
      await page.fill('Messaggio (facoltativo)', 'Fa per te');
    },
    submit: 'Invia proposta',
    request: ['POST', '/api/proposals'],
    recheck: ['/api/proposals', []],
    answer: {},
    written: ['Messaggio (facoltativo)', 'Fa per te'],
  },
  {
    name: 'a request',
    ...onOffers,
    role: 'TRAINEE',
    prepare: (page) => page.click('Scegli Sviluppo web, Tech Salerno'),
    submit: 'Invia richiesta',
    request: ['POST', '/api/internships'],
    answer: internship(),
  },
  {
    name: 'one’s own password',
    ...onUsers,
    prepare: async (page) => {
      await page.click('Cambia password');
      await page.fill('Password attuale', 'prova-prova');
      await page.fill('Nuova password (almeno 8 caratteri)', 'prova-nuova');
      await page.fill('Ripeti la nuova password', 'prova-nuova');
    },
    advice: 'la password potrebbe essere cambiata: prova ad accedere con quella nuova.',
    submit: 'Cambia',
    request: ['POST', '/api/me/password'],
    answer: null,
    written: ['Nuova password (almeno 8 caratteri)', 'prova-nuova'],
  },
];
const named = (name: string) => WINDOWS.find((item) => item.name === name)!;

async function answerReadings(page: TestPage, read: Reading[]) {
  for (const [path, body] of read) {
    await page.reply('GET', path, body);
  }
  await page.settle();
}

async function openPage({ url, role, read }: Sending, secondsLeft?: number) {
  const page = await TestPage.open(url, role, secondsLeft);
  await answerReadings(page, read);
  return page;
}

/** The window has just sent, and waits for the answer. */
async function send(sending: Sending) {
  const page = await openPage(sending);
  await sending.prepare(page);
  await page.click(sending.submit);
  const request = await page.request(...sending.request);
  return { page, request };
}

/** Whether each way out next to the title and to the action is disabled. */
const waysOut = (page: TestPage) =>
  page.buttons(/^(Chiudi|Annulla)$/, page.dialog!).map(({ disabled }) => disabled);

/** Whether the browser asks before the page is reloaded or closed. */
const asksToLeave = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

const readings = ({ read }: Sending) => read.map(([path]) => `GET ${path}`);

const controls = (page: TestPage) => [
  ...page.dialog!.querySelectorAll('input, textarea, select'),
  // The warning before the end of the sign-in has its own, which is always good.
  ...page
    .buttons(/^(?!Chiudi$)/, page.dialog!)
    .filter((button) => !button.closest('app-session-warning')),
];

async function expectLocked(page: TestPage) {
  expect(waysOut(page)).toEqual([true, true]);
  // What is typed now would not be sent.
  expect(controls(page).filter((control) => !control.matches(':disabled'))).toEqual([]);
  expect(await page.pressEsc()).toBe(false);
  // Some browsers close at the second Esc, whatever the page says.
  page.dialog!.close();
  await page.settle();
  expect(page.dialog!.open).toBe(true);
  expect(waysOut(page)).toEqual([true, true]);
  expect(asksToLeave()).toBe(true);
}

function expectUsable(page: TestPage, { submit, written }: Sending) {
  expect(page.root.querySelectorAll('dialog')).toHaveLength(1);
  expect(page.dialog!.open).toBe(true);
  expect(waysOut(page)).toEqual([false, false]);
  expect(asksToLeave()).toBe(false);
  // The confirmation of the closing of an offer is gone: it is the offer that is sent again.
  const again = page.button(submit === 'Conferma chiusura' ? 'Salva' : submit, page.dialog!);
  expect(again.matches(':disabled')).toBe(false);
  expect(controls(page).filter((control) => control.matches(':disabled'))).toEqual([]);
  expect(controls(page)).toContain(document.activeElement ?? undefined);
  if (written) {
    expect(page.field(written[0]).value).toBe(written[1]);
  }
}

/** The list is read again before the window can send once more. */
async function answerRecheck(page: TestPage, { submit, recheck }: Sending) {
  if (recheck) {
    expect(page.button(submit, page.dialog!).disabled).toBe(true);
    await page.reply('GET', ...recheck);
    await page.settle();
  }
}

const freezeTime = () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date('2026-05-15T12:00:00Z'));
};

async function pass(page: TestPage, seconds: number) {
  await vi.advanceTimersByTimeAsync(seconds * 1000);
  await page.settle();
}

const UNAVAILABLE = [{ status: 503 }, { status: 503, statusText: 'Error' }] as const;
const REFUSED = [{ status: 400 }, { status: 400, statusText: 'Error' }] as const;
const EXPIRED = [{ status: 401 }, { status: 401, statusText: 'Error' }] as const;

afterEach(() => vi.useRealTimers());

describe.each(WINDOWS)('window that sends $name', (sending) => {
  const advice = sending.advice ?? CHECK;

  it('is locked until the answer, then goes away', async () => {
    const { page, request } = await send(sending);
    await expectLocked(page);
    expect(await TestBed.inject(Router).navigateByUrl('/notifiche')).toBe(false);
    expect(page.url).toBe(sending.url);
    if (sending.written) {
      expect(page.field(sending.written[0]).value).toBe(sending.written[1]);
    }
    // Sent once, and nothing read meanwhile.
    expect(page.pendingRequests()).toEqual([]);

    request.flush(sending.answer as object);
    await page.settle();
    expect(page.buttons(sending.submit)).toEqual([]);
    if (page.dialog) {
      // The result, or the password to hand over.
      expect(page.dialog.textContent).toMatch(/Password cambiata\.|La vedi solo ora/);
      expect(page.button('Chiudi', page.dialog).disabled).toBe(false);
    }
    expect(TestBed.inject(Writes).waiting()).toBe(false);
  });

  it('can be used again after a failure, and the page is read again once it is closed', async () => {
    const { page, request } = await send(sending);
    request.flush(...UNAVAILABLE);
    await page.settle();
    expect(page.alerts()).toEqual([`${UNREACHABLE} ${MAYBE}${advice}`]);
    await answerRecheck(page, sending);
    expectUsable(page, sending);
    expect(page.pendingRequests()).toEqual([]);

    // The one at the foot of the window.
    page
      .buttons(/^(Annulla|Chiudi)$/, page.dialog!)
      .at(-1)!
      .click();
    await page.settle();
    expect(page.dialog).toBeNull();
    expect(page.pendingRequests()).toEqual(expect.arrayContaining(readings(sending)));
  });

  it('can be used again at once after a refusal, which is certain', async () => {
    const { page, request } = await send(sending);
    request.flush(...REFUSED);
    await page.settle();
    expect(page.alerts()).toEqual(['Controlla i dati inseriti.']);
    expect(page.text).not.toContain('potrebbe essere');
    expectUsable(page, sending);
    // Nothing to read again before sending once more.
    expect(page.pendingRequests()).toEqual([]);
  });

  it('can send again what had failed, and the first attempt leaves nothing behind', async () => {
    const { page, request } = await send(sending);
    request.flush(...UNAVAILABLE);
    await page.settle();
    await answerRecheck(page, sending);
    if (sending.submit === 'Conferma chiusura') {
      await page.click('Salva');
      await page.reply('GET', '/api/offers/o-1/pending-requests', { count: 0 });
      await page.settle();
    }
    await page.click(sending.submit);
    const again = await page.request(...sending.request);
    expect(again.request.body).toEqual(request.request.body);
    await expectLocked(page);
    again.flush(sending.answer as object);
    await page.settle();
    // Read again for the change at most, not once more as after a failure.
    const [list] = readings(sending);
    const asked = page.pendingRequests().filter((item) => item === list);
    expect(asked.length).toBeLessThanOrEqual(1);
  });

  it('gives up after 30 seconds, and says that it may have been done', async () => {
    freezeTime();
    const { page, request } = await send(sending);
    await pass(page, 29);
    await expectLocked(page);
    expect(page.alerts()).toEqual([]);
    await pass(page, 1);
    expect(page.alerts()).toEqual([`${SILENT} ${MAYBE}${advice}`]);
    await answerRecheck(page, sending);
    expectUsable(page, sending);
    // An answer that arrives now reaches nobody.
    expect(request.cancelled).toBe(true);
    await pass(page, MINUTE);
    expectUsable(page, sending);

    page.pendingRequests();
    await page.click('Chiudi', page.dialog!);
    expect(page.dialog).toBeNull();
    expect(page.pendingRequests()).toEqual(expect.arrayContaining(readings(sending)));
  });

  it('goes with the data 15 minutes after the end of the sign-in, even while it waits', async () => {
    freezeTime();
    const page = await openPage(sending, MINUTE);
    await sending.prepare(page);
    await pass(page, 15 * MINUTE + 50);
    await page.click(sending.submit);
    const request = await page.request(...sending.request);
    await expectLocked(page);
    await pass(page, 25);
    expect(page.text).toContain('I dati sono stati rimossi da questa pagina.');
    expect(page.dialog).toBeNull();
    expect(asksToLeave()).toBe(false);
    if (!request.cancelled) {
      request.flush(sending.answer as object);
    }
    await pass(page, MINUTE);
    expect(page.dialog).toBeNull();
    expect(page.text).toContain('I dati sono stati rimossi da questa pagina.');
    expect(await TestBed.inject(Router).navigateByUrl('/accedi')).toBe(true);
  });
});

describe('window that waits', () => {
  const newDay = named('a new day');

  /** The page has sent the deletion of a day, and the window for a new one is open. */
  async function deleteThenWrite() {
    const page = await openPage(newDay);
    await page.click(/^Elimina la giornata/);
    await page.click('Elimina', page.dialog!);
    const deletion = await page.request('DELETE', `${REGISTER}/entries/e-1`);
    await newDay.prepare(page);
    return { page, deletion };
  }

  it('is not left with «Back», which leaves the history as it was', async () => {
    const page = await TestPage.open('/notifiche', 'TRAINEE');
    const router = TestBed.inject(Router);
    const history = TestBed.inject(Location);
    router.setUpLocationChangeListener();
    await router.navigateByUrl(newDay.url);
    await answerReadings(page, newDay.read);
    await newDay.prepare(page);
    await page.click(newDay.submit);
    const request = await page.request(...newDay.request);
    for (let press = 0; press < 2; press++) {
      history.back();
      await page.settle();
      expect(page.url).toBe(newDay.url);
      expect(history.path()).toBe(newDay.url);
      expect(page.field('Attività svolta').value).toBe('Testo da non perdere');
    }
    request.flush(entry());
    await page.settle();
    history.back();
    await page.arrive('/notifiche');
  });

  it('does not stop the logout', async () => {
    const { page, request } = await send(newDay);
    await page.click('Esci');
    await page.reply('POST', '/api/auth/logout', null);
    await page.arrive('/accedi');
    expect(TestBed.inject(Session).user()).toBeNull();
    expect(page.dialog).toBeNull();
    expect(asksToLeave()).toBe(false);
    if (!request.cancelled) {
      request.flush(entry());
    }
    await page.settle();
    expect(page.url).toBe('/accedi');
  });

  it('does not take a logout for something it has sent', async () => {
    const page = await openPage(newDay);
    await newDay.prepare(page);
    await page.click('Esci');
    const logout = await page.request('POST', '/api/auth/logout');
    expect(waysOut(page)).toEqual([false, false]);
    logout.flush(...UNAVAILABLE);
    await page.settle();
    await page.click('Annulla', page.dialog!);
    expect(page.pendingRequests()).toEqual([]);
  });

  it('stays locked while its request renews the token, and until the second answer', async () => {
    const { page, request } = await send(newDay);
    request.flush(...EXPIRED);
    const renewal = await page.request('POST', '/api/oauth/token');
    await expectLocked(page);
    renewal.flush(TOKENS);
    const again = await page.request(...newDay.request);
    await expectLocked(page);
    again.flush(entry());
    await page.settle();
    expect(page.dialog).toBeNull();
    // Read again for the day that has been saved, not also for a failure.
    expect(page.pendingRequests().sort()).toEqual(readings(newDay).sort());
  });

  it('is freed also when the renewal of the token has no answer', async () => {
    freezeTime();
    const { page, request } = await send(newDay);
    await pass(page, 20);
    request.flush(...EXPIRED);
    await page.request('POST', '/api/oauth/token');
    await pass(page, 9);
    await expectLocked(page);
    await pass(page, 1);
    // The server has refused it: the renewal is what has no answer.
    expect(page.alerts()).toEqual(['Il server non risponde. Riprova più tardi.']);
    expectUsable(page, newDay);
  });

  it('is not locked by a renewal of the token that it has not caused', async () => {
    const page = await openPage(newDay);
    await newDay.prepare(page);
    // The notifications are read again when the window of the browser gets the focus.
    window.dispatchEvent(new Event('focus'));
    await page.fail('GET', '/api/notifications', 401);
    const renewal = await page.request('POST', '/api/oauth/token');
    await page.settle();
    expect(waysOut(page)).toEqual([false, false]);
    renewal.flush(TOKENS);
    await page.settle();
    expect(waysOut(page)).toEqual([false, false]);
  });

  it('is not the one opened while the page waits for an answer of its own', async () => {
    const { page, deletion } = await deleteThenWrite();
    expect(waysOut(page)).toEqual([false, false]);
    expect(asksToLeave()).toBe(false);
    expect(await page.pressEsc()).toBe(true);
    expect(page.dialog).toBeNull();
    expect(page.pendingRequests()).toEqual([]);

    await newDay.prepare(page);
    deletion.flush(...UNAVAILABLE);
    await page.reply('GET', REGISTER, register([entry()]));
    await page.settle();
    expect(page.field('Attività svolta').value).toBe('Testo da non perdere');
    // The failure is not of this window: nothing to read again when it closes.
    await page.click('Annulla', page.dialog!);
    expect(page.pendingRequests()).toEqual([]);
  });

  it('waits for its own answer, not for that of the page', async () => {
    const { page, deletion } = await deleteThenWrite();
    await page.click(newDay.submit);
    const saving = await page.request(...newDay.request);
    deletion.flush(null);
    await answerReadings(page, newDay.read);
    await expectLocked(page);
    saving.flush(entry());
    await page.settle();
    expect(page.dialog).toBeNull();
  });

  it('is never left without a way out when Esc closes it just before a failure', async () => {
    const { page, request } = await send(newDay);
    // The browser tells that it has closed only after the answer.
    page.dialog!.close();
    request.flush(...UNAVAILABLE);
    await page.settle();
    // Closed after a failure, so the page is read again.
    expect(page.dialog).toBeNull();
    expect(page.pendingRequests().sort()).toEqual(readings(newDay).sort());
  });

  it('sends one attempt at a time', async () => {
    const { page } = await send(newDay);
    expect(page.button(newDay.submit, page.dialog!).disabled).toBe(true);
    page.pressEnter('Data');
    await page.settle();
    expect(page.pendingRequests()).toEqual([]);
  });
});

describe('whose a write is', () => {
  function twoWindows() {
    const writes = TestBed.inject(Writes);
    const [below, above] = [{}, {}];
    writes.opened(below);
    writes.opened(above);
    const reread = vi.fn();
    writes.stale.subscribe(reread);
    return { writes, below, above, reread };
  }

  it('of the window on top, not of the one below', () => {
    const { writes, below, above, reread } = twoWindows();
    const end = writes.begin();
    expect([writes.holds(below), writes.holds(above)]).toEqual([false, true]);
    end(true);
    expect(writes.waiting()).toBe(false);
    writes.closed(below);
    expect(reread).not.toHaveBeenCalled();
    writes.closed(above);
    expect(reread).toHaveBeenCalledTimes(1);
  });

  it('of the window below, once the one on top has closed', () => {
    const { writes, below, above } = twoWindows();
    writes.closed(above);
    writes.begin();
    expect([writes.holds(below), writes.holds(above)]).toEqual([true, false]);
  });

  it('of nobody when the window goes away before the answer', () => {
    const { writes, below, above, reread } = twoWindows();
    const end = writes.begin();
    writes.gone(above);
    expect(writes.waiting()).toBe(false);
    end(true);
    writes.closed(below);
    expect(reread).not.toHaveBeenCalled();
  });

  it('waits for all that a window has sent', () => {
    const { writes, above } = twoWindows();
    const [first, second] = [writes.begin(), writes.begin()];
    first(false);
    expect(writes.holds(above)).toBe(true);
    second(false);
    expect(writes.holds(above)).toBe(false);
  });
});

it('a window that stays open after a success is not closed as after a failure', async () => {
  const sending = named('one’s own password');
  const { page, request } = await send(sending);
  request.flush(...UNAVAILABLE);
  await page.settle();
  await page.click(sending.submit);
  await page.reply(...sending.request, null);
  await page.see('Password cambiata.');
  page.pendingRequests();
  await page.click('Chiudi', page.dialog!);
  expect(page.dialog).toBeNull();
  expect(page.pendingRequests()).toEqual([]);
});

describe('writes of a page without a window', () => {
  it('are given up too after 30 seconds, and the page is read again', async () => {
    freezeTime();
    const page = await openPage(named('a new day'));
    await page.click(/^Elimina la giornata/);
    await page.click('Elimina', page.dialog!);
    const deletion = await page.request('DELETE', `${REGISTER}/entries/e-1`);
    // Nothing written would be lost.
    expect(asksToLeave()).toBe(false);
    await pass(page, 30);
    expect(deletion.cancelled).toBe(true);
    expect(page.alerts()).toEqual([NO_ANSWER]);
    await page.request('GET', REGISTER);
  });

  it('are not the readings, which may take longer', async () => {
    freezeTime();
    const page = await TestPage.open('/utenti', 'ADMIN');
    const reading = await page.request('GET', '/api/users');
    await pass(page, 45);
    expect(reading.cancelled).toBe(false);
    reading.flush(pageOf([anna]));
    await page.see(anna.email);
  });
});

/** Those that only confirm go away before the page sends: the outcome is told by the page. */
interface Confirming {
  name: string;
  url: string;
  role: Role;
  read: Reading[];
  prepare: (page: TestPage) => Promise<void>;
  submit?: string;
  request: [method: string, path: string];
  advice?: string;
}

const complete = register([entry({ status: 'APPROVED', approvedAt: '2026-03-20T10:00:00Z' })], {
  requiredMinutes: 240,
});
const CONFIRMATIONS: Confirming[] = [
  {
    name: 'the deletion of a day',
    ...onRegister,
    prepare: (page) => page.click(/^Elimina la giornata/),
    submit: 'Elimina',
    request: ['DELETE', `${REGISTER}/entries/e-1`],
  },
  {
    name: 'the approval of the register',
    ...onRegister,
    role: 'PROMOTER_TUTOR',
    read: [[REGISTER, complete], registerRead[1]],
    prepare: (page) => page.click('Approva il registro'),
    submit: 'Approva',
    request: ['POST', `${REGISTER}/final-approval`],
  },
  {
    name: 'a password asked again',
    ...onUsers,
    prepare: (page) => page.click('Nuova password per anna@example.test'),
    submit: 'Genera password provvisoria',
    request: ['POST', '/api/users/p-1/temporary-password'],
    advice: LOST.again,
  },
  {
    name: 'the end of an agreement',
    ...onOrganizations,
    prepare: async (page) => {
      await page.click(/^Disattiva la convenzione/);
      await page.reply('GET', '/api/host-organizations/c-1/pending-requests', { count: 0 });
      await page.settle();
    },
    submit: 'Conferma disattivazione',
    request: ['PUT', '/api/host-organizations/c-1/agreement'],
  },
  {
    name: 'a new agreement, which is not asked for',
    ...onOrganizations,
    read: [['/api/host-organizations', pageOf([{ ...organization, agreementStatus: 'INACTIVE' }])]],
    prepare: (page) => page.click(/^Attiva la convenzione/),
    request: ['PUT', '/api/host-organizations/c-1/agreement'],
  },
  {
    name: 'a reactivation, which is not asked for',
    ...onUsers,
    read: [['/api/users', pageOf([{ ...anna, status: 'DISABLED' }])]],
    prepare: (page) => page.click('Riattiva anna@example.test'),
    request: ['POST', '/api/users/p-1/reactivate'],
    advice: LOST.reactivated,
  },
];

describe.each(CONFIRMATIONS)('confirmation of $name', (sending) => {
  const maybe = MAYBE + (sending.advice ?? CHECK);

  it.each([
    ['refused', 'Controlla i dati inseriti.'],
    ['failed', `${UNREACHABLE} ${maybe}`],
    ['without an answer', `${SILENT} ${maybe}`],
  ])('has gone when the request is %s: the page says it and is read again', async (how, text) => {
    freezeTime();
    const page = await openPage(sending as Sending);
    await sending.prepare(page);
    if (sending.submit) {
      await page.click(sending.submit, page.dialog!);
    }
    const request = await page.request(...sending.request);
    expect(page.dialog).toBeNull();
    expect(page.pendingRequests()).toEqual([]);
    if (how !== 'without an answer') {
      const [body, options] = how === 'refused' ? REFUSED : UNAVAILABLE;
      request.flush(body, options);
      await page.settle();
    } else {
      await pass(page, 30);
    }
    expect(page.alerts()).toEqual([text]);
    expect(page.pendingRequests()).toContain(readings(sending as Sending)[0]);
  });
});

describe('a temporary password whose answer never comes', () => {
  it('leaves a new user in the list, from which another one can be asked', async () => {
    freezeTime();
    const { page } = await send(named('a new user'));
    await pass(page, 30);
    expect(page.alerts()).toEqual([`${SILENT} ${MAYBE}${LOST.user}`]);
    page.pendingRequests();
    await page.click('Chiudi', page.dialog!);
    const sara = withTemporary(
      managed('PROMOTER_TUTOR', { id: 'p-9', email: 'sara@example.test' }),
    );
    await page.reply('GET', '/api/users', pageOf([anna, sara]));
    await page.see('sara@example.test');
    await page.settle();
    await page.click('Nuova password per sara@example.test');
    await page.click('Genera password provvisoria');
    await page.reply('POST', '/api/users/p-9/temporary-password', { user: sara, ...password });
    await page.see('La vedi solo ora');
  });
});
