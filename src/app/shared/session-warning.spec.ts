import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { entry, internship, managed, notification, pageOf, register } from '../../testing/fixtures';
import { configure, left, TestPage, userOf } from '../../testing/page';
import { Notifications } from '../core/notifications';
import { OAuth } from '../core/oauth';
import { Session } from '../core/session';

const MINUTE = 60;
const TITLE = 'L’accesso scade alle';

describe('warning before the end of the sign-in', () => {
  beforeEach(() => {
    // The other timers stay real: the helpers of the page wait with them.
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date(2026, 0, 15, 16, 0));
  });
  afterEach(() => vi.useRealTimers());

  const open = (secondsLeft?: number) => TestPage.open('/tirocini', 'TRAINEE', secondsLeft);

  async function pass(page: TestPage, seconds: number) {
    await vi.advanceTimersByTimeAsync(seconds * 1000);
    await page.settle();
  }

  const warnings = (within: ParentNode) =>
    [...within.querySelectorAll('.notice.warning')].map((item) => item.textContent?.trim());

  it('is not given when the server does not tell the time left', async () => {
    const page = await open();
    await pass(page, 60 * MINUTE);
    expect(warnings(page.root)).toEqual([]);
  });

  it('tells the time of the end and to save the work', async () => {
    const page = await open(5 * MINUTE);
    await page.see(`${TITLE} 16:05. Salva il lavoro`);
    expect(warnings(page.root)).toHaveLength(1);
    expect(page.root.querySelector('.notice.warning')!.closest('[role=status]')).not.toBeNull();
  });

  it('appears ten minutes before, while the page is open', async () => {
    const page = await open(12 * MINUTE);
    await pass(page, MINUTE);
    expect(warnings(page.root)).toEqual([]);
    // The clock is read every 15 seconds.
    await pass(page, MINUTE + 15);
    expect(page.text).toContain(`${TITLE} 16:12.`);
  });

  it('appears at the first check after the computer has slept', async () => {
    const page = await open(8 * 60 * MINUTE);
    await pass(page, 15);
    expect(warnings(page.root)).toEqual([]);
    vi.setSystemTime(new Date(2026, 0, 15, 23, 55));
    await pass(page, 15);
    expect(page.text).toContain(`${TITLE} 00:00.`);
  });

  it.each([
    ['appears', 60 * MINUTE, 5 * MINUTE, ['16:05']],
    ['disappears', 5 * MINUTE, 60 * MINUTE, []],
    ['changes its time', 5 * MINUTE, 3 * MINUTE, ['16:03']],
  ])('%s with what a renewal of the token says', async (_, before, after, times) => {
    const page = await open(before);
    await page.fail('GET', '/api/internships', 401, 'UNAUTHENTICATED');
    await page.reply('POST', '/api/oauth/token', {
      access_token: 'access-2',
      refresh_token: 'refresh-2',
      expires_in: 600,
      login_expires_in: after,
    });
    await page.request('GET', '/api/internships');
    await page.settle();
    const shown = warnings(page.root).map((text) => /\d\d:\d\d/.exec(text!)?.[0]);
    expect(shown).toEqual(times);
  });

  it('is also in a modal window, which hides the rest of the page', async () => {
    const page = await open(12 * MINUTE);
    await page.click('Cambia password');
    expect(warnings(page.dialog!)).toEqual([]);
    await page.fill('Password attuale', 'prova-prova');
    await pass(page, 3 * MINUTE);
    expect(warnings(page.dialog!)).toHaveLength(1);
    expect(page.dialog!.textContent).toContain(`${TITLE} 16:12.`);
    // What has been written is still there.
    expect(page.field('Password attuale').value).toBe('prova-prova');
  });

  /** The page of an access that ends in a minute, with something written in a window. */
  async function writeUntilTheEnd() {
    const page = await open(MINUTE);
    await page.reply('GET', '/api/notifications', pageOf([]));
    await page.click('Cambia password');
    await page.fill('Password attuale', 'prova-prova');
    await pass(page, MINUTE);
    return page;
  }

  /** A request refused, as well as the renewal it causes. */
  async function refuse(page: TestPage, path: string) {
    await page.fail('GET', path, 401, 'UNAUTHENTICATED');
    const renewal = await page.request('POST', '/api/oauth/token');
    renewal.flush({ error: 'invalid_grant' }, { status: 400, statusText: 'Error' });
    await page.settle();
  }

  it('says that the access has ended, and how to go on', async () => {
    const page = await writeUntilTheEnd();
    for (const place of [page.root.querySelector('main')!, page.dialog!]) {
      expect(warnings(place)).toHaveLength(1);
      expect(warnings(place)[0]).toMatch(
        /L’accesso è scaduto alle 16:01\.\s+Non puoi\s+più salvare/,
      );
      expect(warnings(place)[0]).toMatch(/entro le 16:16:\s+poi i dati spariscono/);
    }
    expect(page.text).not.toContain(TITLE);
    await page.click('Accedi di nuovo', page.dialog!);
    await vi.waitFor(() => expect(left).toHaveLength(1));
    expect(left[0]).toMatch(/^\/api\/oauth\/authorize\?/);
    expect(sessionStorage.getItem('oauth.destination')).toBe('/tirocini');
  });

  it('leaves what is written on screen when a background request finds the access ended', async () => {
    const page = await writeUntilTheEnd();
    await refuse(page, '/api/notifications');
    expect(left).toEqual([]);
    expect(page.url).toBe('/tirocini');
    expect(page.field('Password attuale').value).toBe('prova-prova');
    expect(warnings(page.dialog!)[0]).toContain('L’accesso è scaduto alle 16:01.');

    // Nor does a later request leave the page.
    await pass(page, MINUTE);
    await page.fail('GET', '/api/notifications', 401, 'UNAUTHENTICATED');
    await page.settle();
    expect(left).toEqual([]);
    expect(page.url).toBe('/tirocini');
    expect(warnings(page.dialog!)).toHaveLength(1);
  });

  it('does not stop the return to the login when the access ends before its time', async () => {
    const page = await open(60 * MINUTE);
    await refuse(page, '/api/internships');
    await vi.waitFor(() => expect(left).toHaveLength(1));
    expect(left[0]).toMatch(/^\/api\/oauth\/authorize\?/);
  });

  describe('after the time to copy', () => {
    const COPY = 15 * MINUTE;
    const PERSONAL =
      /Mario|Rossi|example\.com|Sviluppo web|PROMOTER_TUTOR|Monte ore|Password attuale/;

    /** Personal data on every part of the page, and a text being written in a window. */
    async function openWithData(secondsLeft?: number) {
      const page = await TestPage.open('/tirocini', 'PROMOTER_TUTOR', secondsLeft);
      await page.reply('GET', '/api/notifications', pageOf([notification()]));
      await page.reply('GET', '/api/internships', pageOf([internship()]));
      await page.see('Sviluppo web');
      await page.click('Cambia password');
      await page.fill('Password attuale', 'prova-prova');
      return page;
    }

    function expectData(page: TestPage) {
      expect(page.text).toContain('Mario Rossi');
      expect(page.text).toContain('Monte ore raggiunto.');
      expect(page.field('Password attuale').value).toBe('prova-prova');
      expect(TestBed.inject(Session).user()).not.toBeNull();
    }

    function expectNothingLeft(page: TestPage) {
      expect(page.root.innerHTML).not.toMatch(PERSONAL);
      expect(page.dialog).toBeNull();
      expect(page.root.querySelector('input, textarea, nav, app-internships')).toBeNull();
      expect(page.text).toContain('L’accesso è scaduto');
      expect(page.text).toContain('I dati sono stati rimossi da questa pagina.');
      expect(TestBed.inject(Session).user()).toBeNull();
      expect(TestBed.inject(OAuth).accessToken).toBeNull();
    }

    it('nothing is left on screen, but not before', async () => {
      const page = await openWithData(MINUTE);
      await pass(page, MINUTE + COPY - 15);
      expectData(page);
      await pass(page, 30);
      expectNothingLeft(page);
      expect(document.activeElement).toBe(page.root.querySelector('h1'));
      // It is not taken for a request to leave the page.
      expect(page.url).toBe('/tirocini');
      expect(left).toEqual([]);
    });

    it('nothing is left also when a request had already found the access ended', async () => {
      const page = await openWithData(MINUTE);
      await pass(page, MINUTE);
      await refuse(page, '/api/notifications');
      expectData(page);
      await pass(page, COPY + 15);
      expectNothingLeft(page);
    });

    it.each([
      ['visibilitychange', () => document.dispatchEvent(new Event('visibilitychange'))],
      ['focus', () => window.dispatchEvent(new Event('focus'))],
      ['pageshow', () => window.dispatchEvent(new Event('pageshow'))],
    ])('the data goes at once on %s, after a sleep', async (_, wake) => {
      const page = await openWithData(MINUTE);
      vi.setSystemTime(new Date(2026, 0, 15, 16, 15, 50));
      wake();
      await page.settle();
      expectData(page);
      vi.setSystemTime(new Date(2026, 0, 15, 16, 16, 1));
      wake();
      await page.settle();
      expectNothingLeft(page);
    });

    it('the notifications are no longer asked for', async () => {
      const page = await openWithData(MINUTE);
      await pass(page, MINUTE + COPY + 15);
      expectNothingLeft(page);
      const server = TestBed.inject(HttpTestingController);
      // Those of the previous minutes.
      server.match((r) => r.url === '/api/notifications');
      await pass(page, 10 * MINUTE);
      window.dispatchEvent(new Event('focus'));
      expect(server.match(() => true)).toEqual([]);
    });

    it('a new sign-in comes back to the same page', async () => {
      const page = await TestPage.open('/offerte', 'HOST_TUTOR', MINUTE);
      await pass(page, MINUTE + COPY + 15);
      await page.click('Accedi di nuovo');
      await vi.waitFor(() => expect(left).toHaveLength(1));
      expect(left[0]).toMatch(/^\/api\/oauth\/authorize\?/);
      expect(sessionStorage.getItem('oauth.destination')).toBe('/offerte');
      expect(sessionStorage.getItem('oauth.attempt')).not.toBeNull();
    });

    it('a sign-in started just before the limit still comes back, to the same page', async () => {
      const page = await openWithData(MINUTE);
      await pass(page, MINUTE + COPY - 15);
      expectData(page);
      await page.click('Accedi di nuovo', page.dialog!);
      await vi.waitFor(() => expect(left).toHaveLength(1));
      const state = new URL(left[0], location.origin).searchParams.get('state')!;

      // The answer is slow: the limit comes first.
      await pass(page, 30);
      expectNothingLeft(page);
      await page.click('Accedi di nuovo');
      expect(left).toHaveLength(1);

      // The callback is a new page, which has only what this tab remembers.
      const remembered = { ...sessionStorage };
      TestBed.resetTestingModule();
      configure();
      Object.entries(remembered).forEach(([key, value]) => sessionStorage.setItem(key, value));
      const back = await TestPage.create();
      const query = new URLSearchParams({ code: 'c', state, iss: location.origin });
      back.goTo(`/auth/callback?${query}`);
      await back.reply('POST', '/api/oauth/token', {
        access_token: 'access-2',
        refresh_token: 'refresh-2',
        expires_in: 600,
        login_expires_in: 60 * MINUTE,
      });
      await back.reply('GET', '/api/me', userOf('PROMOTER_TUTOR'));
      await back.arrive('/tirocini');
      await back.reply('GET', '/api/internships', pageOf([internship()]));
      await back.see('Mario Rossi');
      expect(back.text).not.toContain('Accesso non riuscito');
    });

    it('nothing is left of the register opened from the menu, nor of the day being written', async () => {
      const page = await TestPage.open('/registro', 'TRAINEE', MINUTE);
      await page.reply('GET', '/api/internships', pageOf([internship()]));
      await page.reply('GET', '/api/internships/i-1', internship());
      await page.reply('GET', '/api/internships/i-1/register', register([entry()]));
      await page.see('Analisi dei requisiti');
      await page.click('Registra presenza');
      await page.fill('Attività svolta', 'Testo da copiare');
      await pass(page, MINUTE + COPY - 15);
      expect(page.field('Attività svolta').value).toBe('Testo da copiare');
      await pass(page, 30);
      expectNothingLeft(page);
      expect(page.root.innerHTML).not.toMatch(/Analisi|Testo da copiare|<table/);
      expect(page.url).toBe('/registro');
    });

    it('nothing is left of the notifications', async () => {
      const page = await TestPage.open('/notifiche', 'ADMIN', MINUTE);
      const carla = { id: 'a-1', firstName: 'Carla', lastName: 'Neri' };
      const news = notification({ type: 'ADMIN_DEACTIVATED', administrator: carla });
      // Asked by the frame, by the page, and by the page again for the one that is new to it.
      for (let turn = 0; turn < 3; turn++) {
        TestBed.inject(HttpTestingController)
          .match((r) => r.url === '/api/notifications')
          .filter(({ cancelled }) => !cancelled)
          .forEach((request) => request.flush(pageOf([news])));
        await page.settle();
      }
      await page.see('Carla Neri');
      await pass(page, MINUTE + COPY - 15);
      expect(page.text).toContain('Carla Neri');
      await pass(page, 30);
      expectNothingLeft(page);
      expect(page.root.innerHTML).not.toMatch(/Carla|Neri|da leggere|<li/i);
      expect(TestBed.inject(Notifications).count()).toBe(0);
      expect(TestBed.inject(Notifications).latest()).toBeUndefined();
      expect(page.url).toBe('/notifiche');
    });

    it('nothing is left of what was kept after a reading that failed', async () => {
      const page = await TestPage.open('/registro', 'TRAINEE', MINUTE);
      await page.reply('GET', '/api/internships', pageOf([internship()]));
      await page.reply('GET', '/api/internships/i-1', internship());
      await page.reply('GET', '/api/internships/i-1/register', register([entry()]));
      await page.see('Analisi dei requisiti');
      page.root.querySelector<HTMLAnchorElement>('nav a[href="/registro"]')!.click();
      await page.fail('GET', '/api/internships', 503);
      await page.fail('GET', '/api/internships/i-1', 503);
      await page.fail('GET', '/api/internships/i-1/register', 503);
      await pass(page, MINUTE + COPY - 15);
      expect(page.text).toContain('Mario Rossi');
      expect(page.text).toContain('Analisi dei requisiti');
      await pass(page, 30);
      expectNothingLeft(page);
      expect(page.root.innerHTML).not.toMatch(/Analisi|Tech Salerno|<table/);
    });

    it('the requests still on their way are cancelled, and bring nothing back', async () => {
      const page = await TestPage.open('/utenti', 'ADMIN', MINUTE);
      const promoterTutor = managed('PROMOTER_TUTOR');
      await page.reply('GET', '/api/users', pageOf([promoterTutor]));
      await page.see(promoterTutor.email);
      // One is waiting in a window, the other in the page below.
      await page.click(/^Disattiva/);
      const promoterTutors = await page.request('GET', '/api/promoter-tutors');
      await page.fill('Ruolo', 'TRAINEE');
      const users = await page.request('GET', '/api/users');
      await pass(page, MINUTE + COPY - 15);
      expect(page.dialog).not.toBeNull();
      expect([promoterTutors.cancelled, users.cancelled]).toEqual([false, false]);

      await pass(page, 30);
      expectNothingLeft(page);
      expect(page.root.innerHTML).not.toMatch(/example\.test|<table/);
      // The browser drops the answers, if they come.
      expect([promoterTutors.cancelled, users.cancelled]).toEqual([true, true]);
      expect(page.pendingRequests()).toEqual([]);
      expect(left).toEqual([]);
    });

    it('nothing is removed when the server does not tell the time left', async () => {
      const page = await openWithData();
      await pass(page, 24 * 60 * MINUTE);
      window.dispatchEvent(new Event('focus'));
      await page.settle();
      expectData(page);
    });
  });

  it('disappears with the logout', async () => {
    const page = await open(5 * MINUTE);
    await page.see(TITLE);
    await page.click('Esci');
    await page.reply('POST', '/api/auth/logout', null);
    await page.arrive('/accedi');
    await pass(page, MINUTE);
    expect(page.text).not.toContain(TITLE);
  });
});
