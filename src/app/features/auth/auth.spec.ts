import { TestBed } from '@angular/core/testing';
import { TEMPORARY } from '../../../testing/fixtures';
import { left, recordConsole, TestPage, tracesOf, userOf } from '../../../testing/page';
import { OAuth } from '../../core/oauth';
import { Session } from '../../core/session';

const LOGIN = '/api/auth/login';
const FIRST = '/api/auth/first-password';

describe('login', () => {
  it('goes on with the authorization, then opens the home page of the role', async () => {
    const page = await TestPage.open('/accedi', null);
    await page.fill('Email', 'admin@example.test');
    await page.fill('Password', 'prova-prova');
    await page.click('Accedi');
    const { request } = await page.reply('POST', '/api/auth/login', userOf('ADMIN'));
    expect(request.body).toEqual({ email: 'admin@example.test', password: 'prova-prova' });
    await vi.waitFor(() => expect(left).toHaveLength(1));
    const state = new URLSearchParams(left[0].split('?')[1]).get('state');

    page.goTo(`/auth/callback?code=c-1&state=${state}&iss=${encodeURIComponent(location.origin)}`);
    await page.reply('POST', '/api/oauth/token', { access_token: 'a', refresh_token: 'r' });
    await page.reply('GET', '/api/me', userOf('ADMIN'));
    await page.arrive('/soggetti-ospitanti');
  });

  it('explains wrong credentials and lets the user try again', async () => {
    const page = await TestPage.open('/accedi', null);
    await page.fill('Email', 'admin@example.test');
    await page.fill('Password', 'sbagliata');
    await page.click('Accedi');
    await page.fail('POST', '/api/auth/login', 401, 'INVALID_CREDENTIALS');
    await page.see('Email o password non corretti.');
    expect(left).toEqual([]);
    expect(page.url).toBe('/accedi');
    expect(page.button('Accedi').disabled).toBe(false);
  });

  it('does not send empty data and shows no demo accounts', async () => {
    const page = await TestPage.open('/accedi', null);
    await page.click('Accedi');
    expect(page.alerts()).toEqual(['Inserisci l’email.', 'Inserisci la password.']);
    expect(page.pendingRequests()).toEqual([]);
    expect(page.text).not.toContain('Modalità dimostrativa');
  });

  it('offers the first access, but neither a registration nor a link to recover', async () => {
    const page = await TestPage.open('/accedi', null);
    expect(page.text).toContain('Password dimenticata? Contatta l’amministratore.');
    expect(page.root.querySelectorAll('a')).toHaveLength(0);
    expect(page.buttons(/./).map((button) => button.textContent?.trim())).toEqual([
      'Accedi',
      'Primo accesso',
    ]);
    // Nothing of the demo is there.
    expect(page.text).not.toMatch(/dimostrativa|entra come/i);
    expect(page.root.querySelectorAll('select, [type=radio]')).toHaveLength(0);
    expect(page.field('Email').value + page.field('Password').value).toBe('');
  });

  it.each([
    [
      403,
      'TEMPORARY_PASSWORD_EXPIRED',
      'La password provvisoria è scaduta: chiedine una nuova all’amministratore.',
    ],
    [429, 'TOO_MANY_REQUESTS', 'Troppi tentativi. Riprova più tardi.'],
  ])('stays there after a %i %s', async (status, code, message) => {
    const page = await TestPage.open('/accedi', null);
    await page.fill('Email', 'demo-tirocinante-1@example.com');
    await page.fill('Password', TEMPORARY);
    await page.click('Accedi');
    await page.fail('POST', LOGIN, status, code);
    await page.settle();
    expect(page.alerts()).toEqual([message]);
    expect(page.url).toBe('/accedi');
    expect(TestBed.inject(Session).takeFirstAccess()).toBeNull();
    // It can be tried again.
    expect(page.button('Accedi').disabled).toBe(false);
    expect(page.field('Email').value).toBe('demo-tirocinante-1@example.com');
  });
});

describe('first access with a temporary password', () => {
  const EMAIL = 'demo-tirocinante-1@example.com';
  const OWN = 'una-mia-password';
  const NEW = 'Nuova password';
  const REPEAT = 'Ripeti la nuova password';

  afterEach(() => vi.restoreAllMocks());

  /** From the login, whose address may tell where to go afterwards. */
  async function open(address = '/accedi') {
    const page = await TestPage.open('/offerte', null);
    page.goTo(address.replace('NEXT', encodeURIComponent(left[0])));
    await page.see('Password dimenticata?');
    await page.settle();
    await page.fill('Email', EMAIL);
    await page.fill('Password', TEMPORARY);
    await page.click('Accedi');
    const { request } = await page.fail('POST', LOGIN, 403, 'PASSWORD_CHANGE_REQUIRED');
    expect(request.body).toEqual({ email: EMAIL, password: TEMPORARY });
    await page.arrive('/cambia-password');
    await page.see('Scegli la tua password');
    await page.settle();
    return page;
  }

  async function choose(page: TestPage, password: string, repeated = password) {
    await page.fill(NEW, password);
    await page.fill(REPEAT, repeated);
    await page.click('Salva e accedi');
  }

  it('asks for a password of one’s own, then goes on with the authorization', async () => {
    const page = await open('/accedi?next=NEXT');
    // Nothing has been opened yet.
    expect(left).toHaveLength(1);
    await choose(page, OWN);
    const { request } = await page.reply('POST', FIRST, userOf('TRAINEE'));
    expect(request.body).toEqual({
      email: EMAIL,
      temporaryPassword: TEMPORARY,
      newPassword: OWN,
    });
    // No access token for who has none.
    expect(request.headers.has('Authorization')).toBe(false);
    await vi.waitFor(() => expect(left).toHaveLength(2));
    // The request that had asked for the password, which comes back to the page.
    expect(left[1]).toBe(left[0]);
    expect(sessionStorage.getItem('oauth.destination')).toBe('/offerte');

    const state = new URLSearchParams(left[1].split('?')[1]).get('state');
    page.goTo(`/auth/callback?code=c-1&state=${state}&iss=${encodeURIComponent(location.origin)}`);
    await page.reply('POST', '/api/oauth/token', { access_token: 'a', refresh_token: 'r' });
    await page.reply('GET', '/api/me', userOf('TRAINEE'));
    await page.arrive('/offerte');
  });

  it.each(['https://example.com/', '//example.com', '/api/oauth/authorize?state=di-un-altro'])(
    'does not follow %s afterwards',
    async (next) => {
      const page = await open(`/accedi?next=${encodeURIComponent(next)}`);
      await choose(page, OWN);
      await page.reply('POST', FIRST, userOf('TRAINEE'));
      await vi.waitFor(() => expect(left).toHaveLength(2));
      expect(left[1]).toMatch(/^\/api\/oauth\/authorize\?response_type=code&/);
    },
  );

  it('keeps both passwords only in memory', async () => {
    const written = recordConsole();
    const page = await open('/accedi?next=NEXT');
    expect(tracesOf(TEMPORARY, written)).toEqual([]);
    expect(TestBed.inject(Session).takeFirstAccess()).toBeNull();
    expect(page.field(NEW).type).toBe('password');
    expect(page.field(REPEAT).type).toBe('password');
    await choose(page, OWN);
    // The controls hold what is being written, and nothing else does.
    expect(tracesOf(OWN, written)).toEqual(['controls']);
    await page.reply('POST', FIRST, userOf('TRAINEE'));
    await vi.waitFor(() => expect(left).toHaveLength(2));
    expect(tracesOf(TEMPORARY, written)).toEqual([]);
    expect(tracesOf(OWN, written)).toEqual(['controls']);
    // Leaving the page takes them away too.
    page.goTo('/accedi');
    await page.arrive('/accedi');
    await page.settle();
    expect(tracesOf(OWN, written)).toEqual([]);
  });

  it('tells a password manager whose the password is, out of the way of the keyboard', async () => {
    const page = await open();
    const user = page.root.querySelector<HTMLInputElement>('input[autocomplete=username]')!;
    expect([user.value, user.readOnly, user.tabIndex]).toEqual([EMAIL, true, -1]);
    expect(page.field(NEW).autocomplete).toBe('new-password');
  });

  it.each<[string, string, string, string[]]>([
    ['empty', '', '', ['Inserisci la nuova password.', 'Ripeti la nuova password.']],
    ['too short', '1234567', '1234567', ['Almeno 8 caratteri.']],
    ['too long', 'a'.repeat(129), 'a'.repeat(129), ['Al massimo 128 caratteri.']],
    [
      'the temporary one',
      TEMPORARY,
      TEMPORARY,
      ['Scegli una password diversa da quella provvisoria.'],
    ],
    ['repeated in another way', OWN, 'altra-password', ['Le password non coincidono.']],
  ])('does not send a password that is %s', async (_, password, repeated, messages) => {
    const page = await open();
    await choose(page, password, repeated);
    expect(page.alerts()).toEqual(messages);
    expect(document.activeElement).toBe(
      page.field(messages[0].includes('coincidono') ? REPEAT : NEW),
    );
    expect(page.pendingRequests()).toEqual([]);
  });

  it.each(['a'.repeat(8), 'a'.repeat(128)])('accepts a password as long as %s', async (value) => {
    const page = await open();
    await choose(page, value);
    expect((await page.request('POST', FIRST)).request.body).toMatchObject({ newPassword: value });
  });

  it.each([
    [401, 'INVALID_CREDENTIALS', 'Email o password non corretti.'],
    [
      403,
      'TEMPORARY_PASSWORD_EXPIRED',
      'La password provvisoria è scaduta: chiedine una nuova all’amministratore.',
    ],
    [409, 'PASSWORD_ALREADY_CHOSEN', 'Hai già scelto la tua password: accedi con quella.'],
    [429, 'TOO_MANY_REQUESTS', 'Troppi tentativi. Riprova più tardi.'],
    [
      503,
      undefined,
      'Server non raggiungibile. L’operazione potrebbe essere riuscita: ' +
        'prova ad accedere con la nuova password.',
    ],
  ])('explains a refusal, %i %s, and leaves a way back', async (status, code, message) => {
    const page = await open();
    await choose(page, OWN);
    await page.fail('POST', FIRST, status, code);
    await page.settle();
    expect(page.alerts()).toEqual([message]);
    expect(page.url).toBe('/cambia-password');
    expect(left).toHaveLength(1);
    // What was typed is kept, to try again with the same temporary password.
    await page.click('Salva e accedi');
    expect((await page.request('POST', FIRST)).request.body).toMatchObject({
      temporaryPassword: TEMPORARY,
      newPassword: OWN,
    });
    page.root.querySelector<HTMLAnchorElement>('a[href="/accedi"]')!.click();
    await page.arrive('/accedi');
    await page.settle();
    expect(page.field('Email').value).toBe('');
  });

  it.each([
    ['PASSWORD_UNCHANGED', 'Scegli una password diversa da quella provvisoria.'],
    ['PASSWORD_TOO_COMMON', 'La password è troppo comune: scegline un’altra.'],
    ['PASSWORD_TOO_SHORT', 'La password deve avere almeno 8 caratteri.'],
  ])('explains why the server refuses the new password: %s', async (code, message) => {
    const page = await open();
    await choose(page, OWN);
    await page.refuseValue('POST', FIRST, 'newPassword', code);
    await page.settle();
    expect(page.alerts()).toEqual([message]);
    await choose(page, 'un-altra-ancora');
    await page.reply('POST', FIRST, userOf('TRAINEE'));
    await vi.waitFor(() => expect(left).toHaveLength(2));
  });

  it('is sent once, however many times the button is pressed', async () => {
    const page = await open();
    await choose(page, OWN);
    expect(page.button('Salva e accedi').disabled).toBe(true);
    expect(page.pendingRequests()).toEqual([`POST ${FIRST}`]);
  });

  describe('from its own button', () => {
    const USED = 'Password provvisoria';
    const LABELS = ['Email', USED, NEW, REPEAT];
    const values = (page: TestPage) => LABELS.map((label) => page.field(label).value);

    async function openForm(address = '/accedi') {
      const page = await TestPage.open('/offerte', null);
      page.goTo(address.replace('NEXT', encodeURIComponent(left[0])));
      await page.see('Password dimenticata?');
      await page.settle();
      await page.click('Primo accesso');
      await page.see('Scegli la tua password');
      await page.settle();
      return page;
    }

    async function send(page: TestPage, texts = [EMAIL, TEMPORARY, OWN, OWN]) {
      for (const [index, label] of LABELS.entries()) {
        await page.fill(label, texts[index]);
      }
      await page.click('Salva e accedi');
    }

    it('asks for everything, then goes on where the user was going', async () => {
      const page = await openForm('/accedi?next=NEXT');
      expect(values(page)).toEqual(['', '', '', '']);
      expect(page.pendingRequests()).toEqual([]);
      await send(page);
      const { request } = await page.reply('POST', FIRST, userOf('TRAINEE'));
      expect(request.body).toEqual({
        email: EMAIL,
        temporaryPassword: TEMPORARY,
        newPassword: OWN,
      });
      expect(request.headers.has('Authorization')).toBe(false);
      await vi.waitFor(() => expect(left).toHaveLength(2));
      expect(left[1]).toBe(left[0]);
      expect(sessionStorage.getItem('oauth.destination')).toBe('/offerte');
    });

    it('keeps where the user was going on the way back to the login too', async () => {
      const page = await openForm('/accedi?next=NEXT');
      page.root.querySelector<HTMLAnchorElement>('a[href^="/accedi"]')!.click();
      await page.see('Password dimenticata?');
      await page.settle();
      await page.fill('Email', EMAIL);
      await page.fill('Password', OWN);
      await page.click('Accedi');
      await page.reply('POST', LOGIN, userOf('TRAINEE'));
      await vi.waitFor(() => expect(left).toHaveLength(2));
      expect(left[1]).toBe(left[0]);
    });

    it.each(['https://example.com/', '//example.com', '/api/oauth/authorize?state=di-un-altro'])(
      'does not follow %s afterwards',
      async (next) => {
        const page = await openForm(`/accedi?next=${encodeURIComponent(next)}`);
        await send(page);
        await page.reply('POST', FIRST, userOf('TRAINEE'));
        await vi.waitFor(() => expect(left).toHaveLength(2));
        expect(left[1]).toMatch(/^\/api\/oauth\/authorize\?response_type=code&/);
      },
    );

    it.each<[string, string[], string[]]>([
      [
        'nothing',
        ['', '', '', ''],
        [
          'Inserisci l’email.',
          'Inserisci la password provvisoria.',
          'Inserisci la nuova password.',
          'Ripeti la nuova password.',
        ],
      ],
      ['a wrong email', ['rossi', TEMPORARY, OWN, OWN], ['L’email non è valida.']],
      [
        'too long a temporary password',
        [EMAIL, 'a'.repeat(129), OWN, OWN],
        ['Al massimo 128 caratteri.'],
      ],
      [
        'the temporary password again',
        [EMAIL, TEMPORARY, TEMPORARY, TEMPORARY],
        ['Scegli una password diversa da quella provvisoria.'],
      ],
      ['two passwords', [EMAIL, TEMPORARY, OWN, 'altra-password'], ['Le password non coincidono.']],
    ])('does not send %s', async (_, texts, messages) => {
      const page = await openForm();
      await send(page, texts);
      expect(page.alerts()).toEqual(messages);
      expect(page.pendingRequests()).toEqual([]);
    });

    it.each([
      [401, 'INVALID_CREDENTIALS', 'Email o password non corretti.'],
      [403, 'TEMPORARY_PASSWORD_EXPIRED', 'La password provvisoria è scaduta'],
      [409, 'PASSWORD_ALREADY_CHOSEN', 'Hai già scelto la tua password: accedi con quella.'],
      [429, 'TOO_MANY_REQUESTS', 'Troppi tentativi. Riprova più tardi.'],
      [500, undefined, 'potrebbe essere riuscita: prova ad accedere con la nuova password.'],
    ])('keeps what is written after a %i %s, to correct it', async (status, code, message) => {
      const page = await openForm();
      await send(page);
      await page.fail('POST', FIRST, status, code);
      await page.settle();
      expect(page.alerts()).toHaveLength(1);
      expect(page.alerts()[0]).toContain(message);
      expect(values(page)).toEqual([EMAIL, TEMPORARY, OWN, OWN]);
      expect(left).toHaveLength(1);
      await page.fill(USED, 'un-altra-provvisoria');
      await page.click('Salva e accedi');
      expect((await page.request('POST', FIRST)).request.body).toMatchObject({
        temporaryPassword: 'un-altra-provvisoria',
      });
    });

    it('explains why the server refuses the new password', async () => {
      const page = await openForm();
      await send(page);
      await page.refuseValue('POST', FIRST, 'newPassword', 'PASSWORD_TOO_COMMON');
      await page.settle();
      expect(page.alerts()).toEqual(['La password è troppo comune: scegline un’altra.']);
    });

    it('holds the passwords only in its fields, until it is left', async () => {
      const written = recordConsole();
      const page = await openForm('/accedi?next=NEXT');
      expect([USED, NEW, REPEAT].map((label) => page.field(label).type)).toEqual(
        Array(3).fill('password'),
      );
      await send(page);
      await page.fail('POST', FIRST, 401, 'INVALID_CREDENTIALS');
      await page.settle();
      expect(tracesOf(TEMPORARY, written)).toEqual(['controls']);
      expect(tracesOf(OWN, written)).toEqual(['controls']);
      page.goTo('/accedi');
      await page.arrive('/accedi');
      await page.settle();
      expect(tracesOf(TEMPORARY, written)).toEqual([]);
      expect(tracesOf(OWN, written)).toEqual([]);
      await page.click('Primo accesso');
      await page.see('Scegli la tua password');
      expect(values(page)).toEqual(['', '', '', '']);
    });

    it('is empty when the page is opened by itself', async () => {
      const page = await TestPage.open('/cambia-password', null);
      await page.settle();
      expect(page.url).toBe('/cambia-password');
      expect(values(page)).toEqual(['', '', '', '']);
      expect(page.pendingRequests()).toEqual([]);
      expect(left).toEqual([]);
    });

    it('is empty when the page is opened a second time, as by a reload', async () => {
      const page = await open();
      page.goTo('/accedi');
      await page.arrive('/accedi');
      await page.settle();
      page.goTo('/cambia-password');
      await page.arrive('/cambia-password');
      await page.settle();
      expect(values(page)).toEqual(['', '', '', '']);
    });

    it('takes the place of the account that is signed in, only once it is accepted', async () => {
      const page = await TestPage.open('/profilo', 'TRAINEE');
      const session = TestBed.inject(Session);
      const oauth = TestBed.inject(OAuth);
      const before = oauth.accessToken;
      page.goTo('/cambia-password');
      await page.arrive('/cambia-password');
      await page.settle();
      await send(page, ['altra@example.test', TEMPORARY, OWN, OWN]);
      const refused = await page.fail('POST', FIRST, 401, 'INVALID_CREDENTIALS');
      await page.settle();
      expect(refused.request.headers.has('Authorization')).toBe(false);
      expect(page.alerts()).toEqual(['Email o password non corretti.']);
      expect(session.user()?.role).toBe('TRAINEE');
      expect(oauth.accessToken).toBe(before);
      await page.click('Salva e accedi');
      await page.reply('POST', FIRST, userOf('PROMOTER_TUTOR'));
      await vi.waitFor(() => expect(left).toHaveLength(1));
      expect(oauth.accessToken).toBeNull();
      expect(session.user()).toBeFalsy();
    });
  });
});

describe('focus on the pages outside', () => {
  const title = (page: TestPage) => page.root.querySelector('h1');

  it('is left where the browser has it when the application opens on the login', async () => {
    const page = await TestPage.open('/accedi', null);
    await page.settle();
    expect(title(page)!.contains(document.activeElement)).toBe(false);
  });

  it('is on the title of the first access, also opened by itself', async () => {
    const page = await TestPage.open('/cambia-password', null);
    await page.settle();
    expect(document.activeElement).toBe(title(page));
    // Read, but not among the stops of the keyboard.
    expect(title(page)!.tabIndex).toBe(-1);
  });

  it('follows from the login to the first access and back', async () => {
    const page = await TestPage.open('/accedi', null);
    await page.click('Primo accesso');
    await page.see('Scegli la tua password');
    await page.settle();
    expect(document.activeElement).toBe(title(page));
    page.root.querySelector<HTMLAnchorElement>('a[href="/accedi"]')!.click();
    await page.see('Password dimenticata?');
    await page.settle();
    expect(title(page)!.textContent).toContain('Accedi');
    expect(document.activeElement).toBe(title(page));
  });
});
