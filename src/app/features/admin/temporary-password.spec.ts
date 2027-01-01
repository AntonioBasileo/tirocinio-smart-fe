import { Location } from '@angular/common';
import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { EXPIRES_AT, managed, pageOf, TEMPORARY, withTemporary } from '../../../testing/fixtures';
import { recordConsole, TestPage, tracesOf } from '../../../testing/page';
import { HostOrganization } from '../../core/models';
import { Session } from '../../core/session';
import { HostOrganizations } from './host-organizations';
import { IssuedPassword } from './temporary-password-dialog';
import { Users } from './users';

const MINUTE = 60;
const USERS = '/api/users';
const ORGANIZATIONS = '/api/host-organizations';

const anna = managed('PROMOTER_TUTOR', {
  id: 'p-1',
  firstName: 'Anna',
  lastName: 'Bianchi',
  email: 'anna@example.test',
});
const paolo = managed('HOST_TUTOR', {
  id: 'd-1',
  firstName: 'Paolo',
  lastName: 'Esposito',
  email: 'hr@example.test',
});
const organization: HostOrganization = {
  id: 'c-1',
  name: 'Tech Salerno',
  vatNumber: '01234567890',
  city: null,
  website: null,
  description: null,
  agreementStatus: 'ACTIVE',
};

const password = { temporaryPassword: TEMPORARY, expiresAt: EXPIRES_AT };
const forUser = { user: withTemporary(anna), ...password };
const forTutor = { user: withTemporary(paolo), ...password };
const forOrganization = { hostOrganization: organization, ...password };

async function openUsers(user = anna, secondsLeft?: number) {
  const page = await TestPage.open('/utenti', 'ADMIN', secondsLeft);
  await page.reply('GET', USERS, pageOf([user]));
  await page.see(user.email);
  return page;
}

async function openOrganizations(secondsLeft?: number) {
  const page = await TestPage.open('/soggetti-ospitanti', 'ADMIN', secondsLeft);
  await page.reply('GET', ORGANIZATIONS, pageOf([organization]));
  await page.see('Tech Salerno');
  return page;
}

async function fillPerson(page: TestPage, { firstName, lastName, email } = paolo) {
  await page.fill('Nome', firstName);
  await page.fill('Cognome', lastName);
  await page.fill('Email', email);
}

interface Way {
  name: string;
  /** Up to the answer of the server, still to come. */
  ask: (secondsLeft?: number) => Promise<TestPage>;
  request: [string, string];
  answer: object;
  person: string;
  message: string;
  list: string;
  holder: Type<Users | HostOrganizations>;
}

/** Every way to a temporary password. */
const WAYS: Way[] = [
  {
    name: 'a new user',
    ask: async (secondsLeft) => {
      const page = await openUsers(managed('ADMIN'), secondsLeft);
      await page.click('Nuovo utente');
      await page.reply('GET', '/api/promoter-tutors', []);
      await page.pick('Ruolo', 'Tutor promotore');
      await fillPerson(page, anna);
      await page.click('Crea utente');
      return page;
    },
    request: ['POST', USERS],
    answer: forUser,
    person: 'Per Anna Bianchi (anna@example.test).',
    message: 'Utente creato: anna@example.test.',
    list: USERS,
    holder: Users,
  },
  {
    name: 'a password asked again',
    ask: async (secondsLeft) => {
      const page = await openUsers(anna, secondsLeft);
      await page.click(/^Nuova password/);
      await page.click('Genera password provvisoria');
      return page;
    },
    request: ['POST', `${USERS}/p-1/temporary-password`],
    answer: forUser,
    person: 'Per Anna Bianchi (anna@example.test).',
    message: 'Nuova password per anna@example.test.',
    list: USERS,
    holder: Users,
  },
  {
    name: 'a reactivation',
    ask: async (secondsLeft) => {
      const page = await openUsers({ ...anna, status: 'DISABLED' }, secondsLeft);
      await page.click(/^Riattiva/);
      return page;
    },
    request: ['POST', `${USERS}/p-1/reactivate`],
    answer: forUser,
    person: 'Per Anna Bianchi (anna@example.test).',
    message: 'Utente riattivato: anna@example.test.',
    list: USERS,
    holder: Users,
  },
  {
    name: 'a new host organization',
    ask: async (secondsLeft) => {
      const page = await openOrganizations(secondsLeft);
      await page.click('Nuovo soggetto');
      await page.fill('Ragione sociale', 'Tech Salerno');
      await page.fill('Partita IVA', '01234567890');
      await fillPerson(page);
      await page.click('Crea soggetto ospitante');
      return page;
    },
    request: ['POST', ORGANIZATIONS],
    answer: forOrganization,
    person: 'Per Paolo Esposito (hr@example.test).',
    message: 'Soggetto ospitante creato.',
    list: ORGANIZATIONS,
    holder: HostOrganizations,
  },
  {
    name: 'a new host tutor',
    ask: async (secondsLeft) => {
      const page = await openOrganizations(secondsLeft);
      await page.click('Tutor di Tech Salerno');
      await page.reply('GET', `${ORGANIZATIONS}/c-1/tutors`, []);
      await fillPerson(page);
      await page.click('Aggiungi tutor');
      return page;
    },
    request: ['POST', `${ORGANIZATIONS}/c-1/tutors`],
    answer: forTutor,
    person: 'Per Paolo Esposito (hr@example.test).',
    message: 'Tutor aggiunto.',
    list: ORGANIZATIONS,
    holder: HostOrganizations,
  },
];

const LABEL = 'Password provvisoria';

async function receive(way: Way, secondsLeft?: number) {
  const page = await way.ask(secondsLeft);
  await page.reply(...way.request, way.answer);
  await page.see('La vedi solo ora');
  await page.settle();
  return page;
}

/** What the page still keeps of the password: it is the only one that does. */
function heldBy(page: TestPage, { holder }: Way): IssuedPassword | null {
  return (page.component(holder) as unknown as { issued: () => IssuedPassword | null }).issued();
}

/** Whether the browser asks before the page is reloaded or closed. */
function asksToLeave(): boolean {
  return !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
}

/** «Back» of the browser, from a page opened after another one. */
async function goBack(page: TestPage): Promise<void> {
  TestBed.inject(Location).back();
  await page.settle();
}

describe('temporary password', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const freezeTime = () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-01-15T12:00:00Z'));
  };

  describe.each(WAYS)('of $name', (way) => {
    it('is shown once with whose it is, until when it is good and how to hand it over', async () => {
      const page = await receive(way);
      expect(page.root.querySelectorAll('dialog')).toHaveLength(1);
      const text = page.dialog!.textContent!.replace(/\s+/g, ' ');
      expect(text).toContain(way.person);
      expect(text).toContain('chiusa la finestra non si potrà rileggere');
      expect(text).toContain('Consegnala di persona o su un canale sicuro.');
      expect(text).toMatch(/Vale fino al (20|21) gennaio 2026, \d\d:\d\d/);
      expect(page.field(LABEL).value).toBe(TEMPORARY);
      expect(page.field(LABEL).readOnly).toBe(true);
      expect(page.text).toContain(way.message);
    });

    it.each(['Ho finito', 'Chiudi', 'Esc'])('is thrown away with %s', async (button) => {
      const written = recordConsole();
      const page = await receive(way);
      // On screen, and nowhere else.
      expect(tracesOf(TEMPORARY, written)).toEqual(['controls']);
      expect(heldBy(page, way)?.temporaryPassword).toBe(TEMPORARY);
      if (button === 'Esc') {
        await page.pressEsc();
      } else {
        await page.click(button, page.dialog!);
      }
      expect(page.dialog).toBeNull();
      expect(heldBy(page, way)).toBeNull();
      expect(tracesOf(TEMPORARY, written)).toEqual([]);

      // The list that is read again does not bring it back.
      const items = way.list === USERS ? [forUser.user] : [organization];
      await page.reply('GET', way.list, pageOf<unknown>(items));
      await page.settle();
      expect(page.dialog).toBeNull();
      expect(tracesOf(TEMPORARY, written)).toEqual([]);
      expect(page.text).toContain(way.message);
    });

    it('is not shown when the request fails', async () => {
      const page = await way.ask();
      await page.fail(...way.request, 503);
      await page.see('Server non raggiungibile.');
      expect(page.root.querySelector('app-temporary-password-dialog')).toBeNull();
      expect(page.text).not.toContain(way.message);
    });

    it('goes with the page at the limit after the end of the sign-in', async () => {
      const written = recordConsole();
      freezeTime();
      const page = await receive(way, MINUTE);
      await vi.advanceTimersByTimeAsync(15 * MINUTE * 1000);
      await page.settle();
      expect(page.field(LABEL).value).toBe(TEMPORARY);
      await vi.advanceTimersByTimeAsync(75 * 1000);
      await page.settle();
      expect(page.text).toContain('I dati sono stati rimossi da questa pagina.');
      expect(page.dialog).toBeNull();
      expect(page.component<Users | HostOrganizations>(way.holder)).toBeNull();
      expect(TestBed.inject(Session).user()).toBeNull();
      expect(tracesOf(TEMPORARY, written)).toEqual([]);
      expect(page.root.innerHTML).not.toMatch(/example\.test|Tech Salerno/);
    });

    it('that arrives after that limit is not shown', async () => {
      const written = recordConsole();
      freezeTime();
      const page = await way.ask(MINUTE);
      const request = await page.request(...way.request);
      await vi.advanceTimersByTimeAsync(16.5 * MINUTE * 1000);
      await page.settle();
      expect(page.text).toContain('I dati sono stati rimossi da questa pagina.');
      if (!request.cancelled) {
        request.flush(way.answer);
      }
      await page.settle();
      expect(page.dialog).toBeNull();
      expect(tracesOf(TEMPORARY, written)).toEqual([]);
    });
  });

  describe.each(WAYS)('page of $name', (way) => {
    const HERE = way.list === USERS ? '/utenti' : '/soggetti-ospitanti';

    /** The page is not the first one of the tab. */
    async function ask() {
      const page = await way.ask();
      TestBed.inject(Router).setUpLocationChangeListener();
      return page;
    }

    async function expectKept(page: TestPage) {
      const history = TestBed.inject(Location);
      expect(await TestBed.inject(Router).navigateByUrl('/offerte')).toBe(false);
      expect(page.url).toBe(HERE);
      expect(history.path()).toBe(HERE);
      expect(asksToLeave()).toBe(true);
    }

    it('is not left while the password is on its way or on screen', async () => {
      const page = await ask();
      await expectKept(page);
      await page.reply(...way.request, way.answer);
      await page.see('La vedi solo ora');
      await expectKept(page);
      expect(page.field(LABEL).value).toBe(TEMPORARY);
      await page.click('Ho finito');
      expect(asksToLeave()).toBe(false);
      expect(await TestBed.inject(Router).navigateByUrl('/offerte')).toBe(true);
      expect(page.url).toBe('/offerte');
    });

    it('can be left after a failure', async () => {
      const page = await ask();
      await page.fail(...way.request, 503);
      await page.see('Server non raggiungibile.');
      expect(asksToLeave()).toBe(false);
      expect(await TestBed.inject(Router).navigateByUrl('/offerte')).toBe(true);
    });

    it.each(['on its way', 'on screen'])(
      'is left at the end of the session, with the password %s',
      async (when) => {
        const written = recordConsole();
        const page = await ask();
        const request = await page.request(...way.request);
        if (when === 'on screen') {
          request.flush(way.answer);
          await page.see('La vedi solo ora');
        }
        await page.click('Esci');
        await page.reply('POST', '/api/auth/logout', null);
        await page.arrive('/accedi');
        if (when === 'on its way' && !request.cancelled) {
          request.flush(way.answer);
        }
        await page.settle();
        expect(page.dialog).toBeNull();
        expect(asksToLeave()).toBe(false);
        expect(tracesOf(TEMPORARY, written)).toEqual([]);
      },
    );
  });

  it('is not lost with «Back», which leaves the history as it was', async () => {
    const page = await TestPage.open('/offerte', 'ADMIN');
    const router = TestBed.inject(Router);
    router.setUpLocationChangeListener();
    await router.navigateByUrl('/utenti');
    await page.reply('GET', USERS, pageOf([anna]));
    await page.see(anna.email);
    await page.click(/^Nuova password/);
    await page.click('Genera password provvisoria');
    await page.reply(...WAYS[1].request, forUser);
    await page.see('La vedi solo ora');
    for (let press = 0; press < 2; press++) {
      await goBack(page);
      expect(page.url).toBe('/utenti');
      expect(TestBed.inject(Location).path()).toBe('/utenti');
      expect(page.field(LABEL).value).toBe(TEMPORARY);
    }
    await page.click('Ho finito');
    await goBack(page);
    await page.arrive('/offerte');
  });

  describe.each(WAYS.filter(({ name }) => name.startsWith('a new')))(
    'window that asks for $name',
    (way) => {
      const locked = (page: TestPage) =>
        page.buttons(/^(Chiudi|Annulla)$/, page.dialog!).map(({ disabled }) => disabled);

      it('stays until the answer, whatever is pressed', async () => {
        const page = await way.ask();
        expect(locked(page)).toEqual([true, true]);
        expect(await page.pressEsc()).toBe(false);
        expect(page.dialog!.open).toBe(true);
        // Some browsers close at the second Esc, whatever the page says.
        page.dialog!.close();
        await page.settle();
        expect(page.dialog!.open).toBe(true);
        await page.reply(...way.request, way.answer);
        await page.see('La vedi solo ora');
        await page.settle();
        expect(page.root.querySelectorAll('dialog')).toHaveLength(1);
        expect(page.field(LABEL).value).toBe(TEMPORARY);
      });

      it('can be closed after a failure', async () => {
        const page = await way.ask();
        await page.fail(...way.request, 503);
        await page.see('Server non raggiungibile.');
        await page.settle();
        expect(locked(page)).toEqual([false, false]);
        await page.pressEsc();
        expect(page.dialog).toBeNull();
      });
    },
  );

  it.each(['the new user', 'the other one'])(
    'waits for the one on screen, when that of %s arrives first',
    async (first) => {
      const OTHER = 'Zz9yXx8wVv7uTt6s';
      const written = recordConsole();
      const page = await openUsers();
      await page.click(/^Nuova password/);
      await page.click('Genera password provvisoria');
      const reset = await page.request(...WAYS[1].request);
      await page.click('Nuovo utente');
      await page.reply('GET', '/api/promoter-tutors', []);
      await page.pick('Ruolo', 'Tutor promotore');
      const sara = { ...anna, id: 'p-9', firstName: 'Sara', email: 'sara@example.test' };
      await fillPerson(page, sara);
      await page.click('Crea utente');
      const creation = await page.request('POST', USERS);

      const answers = [
        () => creation.flush({ user: sara, ...password, temporaryPassword: OTHER }),
        () => reset.flush(forUser),
      ];
      const expected = [OTHER, TEMPORARY];
      if (first === 'the other one') {
        answers.reverse();
        expected.reverse();
      }
      for (const answer of answers) {
        answer();
        await page.settle();
      }
      const windows = () => page.root.querySelectorAll('app-temporary-password-dialog');
      expect(windows()).toHaveLength(1);
      expect(page.field(LABEL).value).toBe(expected[0]);
      expect(page.text).toContain('Chiusa questa finestra ne vedrai un’altra');
      expect(tracesOf(expected[1], written)).toEqual([]);

      await page.click('Ho finito');
      expect(windows()).toHaveLength(1);
      expect(page.field(LABEL).value).toBe(expected[1]);
      expect(page.text).toContain(expected[1] === OTHER ? 'Per Sara Bianchi' : 'Per Anna Bianchi');
      expect(page.text).not.toContain('ne vedrai un’altra');
      expect(tracesOf(expected[0], written)).toEqual([]);
      expect(asksToLeave()).toBe(true);
      await page.click('Ho finito');
      expect(windows()).toHaveLength(0);
      expect(asksToLeave()).toBe(false);
      expect(tracesOf(expected[1], written)).toEqual([]);
    },
  );

  describe('copy', () => {
    const FAILED = 'Copia non riuscita: selezionala e copiala a mano.';

    function clipboard(value: unknown) {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value });
    }
    afterEach(() => Reflect.deleteProperty(navigator, 'clipboard'));

    const said = (page: TestPage) =>
      [...page.dialog!.querySelectorAll('[role=status]')]
        .map((item) => item.textContent!.trim())
        .filter(Boolean);

    it.each(WAYS)('takes only the password, for $name', async (way) => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      clipboard({ writeText });
      const page = await receive(way);
      expect(said(page)).toEqual([]);
      await page.click('Copia');
      expect(writeText.mock.calls).toEqual([[TEMPORARY]]);
      expect(said(page)).toEqual(['Password copiata.']);
      // The window stays, to be closed on purpose.
      expect(page.field(LABEL).value).toBe(TEMPORARY);
    });

    it('says that it has failed, then that it has succeeded', async () => {
      const writeText = vi.fn().mockRejectedValueOnce(new Error('denied'));
      writeText.mockResolvedValue(undefined);
      clipboard({ writeText });
      const written = recordConsole();
      const page = await receive(WAYS[1]);
      await page.click('Copia');
      expect(said(page)).toEqual([FAILED]);
      expect(page.field(LABEL).value).toBe(TEMPORARY);
      expect(tracesOf(TEMPORARY, written)).toEqual(['controls']);
      await page.click('Copia');
      expect(said(page)).toEqual(['Password copiata.']);
    });

    it('says from the start that the copy stays, and how to replace it', async () => {
      const page = await receive(WAYS[0]);
      expect(page.dialog!.textContent).toMatch(/resta negli appunti: [^]*copia altro/);
    });

    it('says that it has failed where the browser has no clipboard', async () => {
      clipboard(undefined);
      const page = await receive(WAYS[1]);
      await page.click('Copia');
      expect(said(page)).toEqual([FAILED]);
    });
  });

  it('gives way to the next one, asked later', async () => {
    const page = await receive(WAYS[1]);
    await page.click('Ho finito');
    await page.reply('GET', USERS, pageOf([forUser.user]));
    await page.settle();
    await page.click(/^Nuova password/);
    await page.click('Genera password provvisoria');
    await page.reply('POST', `${USERS}/p-1/temporary-password`, {
      ...forUser,
      temporaryPassword: 'Zz9yXx8wVv7uTt6s',
    });
    await page.see('La vedi solo ora');
    await page.settle();
    expect(page.field(LABEL).value).toBe('Zz9yXx8wVv7uTt6s');
    expect(tracesOf(TEMPORARY)).toEqual([]);
  });
});
