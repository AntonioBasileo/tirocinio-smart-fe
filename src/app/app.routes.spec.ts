import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { internship, notification, pageOf } from '../testing/fixtures';
import { configure, left, nameOf, signIn, TestPage, userOf } from '../testing/page';
import { AppNotification, Role } from './core/models';
import { OAuth } from './core/oauth';

const HOME: Record<Role, string> = {
  TRAINEE: '/tirocini',
  PROMOTER_TUTOR: '/tirocini',
  HOST_TUTOR: '/tirocini',
  ADMIN: '/soggetti-ospitanti',
};

const ALLOWED: [string, Role[]][] = [
  ['/notifiche', ['TRAINEE', 'PROMOTER_TUTOR', 'HOST_TUTOR', 'ADMIN']],
  ['/tirocini', ['TRAINEE', 'PROMOTER_TUTOR', 'HOST_TUTOR', 'ADMIN']],
  ['/registro', ['TRAINEE']],
  ['/tirocini/i-1/registro', ['TRAINEE', 'PROMOTER_TUTOR', 'HOST_TUTOR']],
  ['/offerte', ['TRAINEE', 'PROMOTER_TUTOR', 'HOST_TUTOR', 'ADMIN']],
  ['/per-te', ['TRAINEE']],
  ['/proposte', ['TRAINEE', 'PROMOTER_TUTOR']],
  ['/profilo', ['TRAINEE']],
  ['/tirocinanti', ['PROMOTER_TUTOR']],
  ['/feedback', ['PROMOTER_TUTOR', 'HOST_TUTOR']],
  ['/soggetti-ospitanti', ['ADMIN']],
  ['/impostazioni', ['ADMIN']],
  ['/utenti', ['ADMIN']],
];

describe('access to the pages', () => {
  for (const [url, allowed] of ALLOWED) {
    for (const role of Object.keys(HOME) as Role[]) {
      const target = allowed.includes(role) ? url : HOME[role];
      it(`${role} opening ${url} arrives on ${target}`, async () => {
        const page = await TestPage.open(url, role);
        expect(page.url).toBe(target);
      });
    }

    it(`a visitor opening ${url} is sent to the authorization, to come back there`, async () => {
      const page = await TestPage.open(url, null);
      expect(left).toHaveLength(1);
      expect(left[0]).toMatch(/^\/api\/oauth\/authorize\?/);
      expect(sessionStorage.getItem('oauth.destination')).toBe(url);
      // Nothing is asked to the API, and nothing of the page is shown.
      expect(page.pendingRequests()).toEqual([]);
      expect(page.root.querySelector('app-shell')).toBeNull();
    });
  }

  for (const role of Object.keys(HOME) as Role[]) {
    it(`brings ${role} from the root and from unknown addresses to the home page`, async () => {
      const page = await TestPage.open('/', role);
      expect(page.url).toBe(HOME[role]);
      await TestBed.inject(Router).navigateByUrl('/non-esiste');
      expect(page.url).toBe(HOME[role]);
    });
  }

  it('/accedi needs no session', async () => {
    const page = await TestPage.open('/accedi', null);
    expect(page.url).toBe('/accedi');
    expect(left).toEqual([]);
  });

  it.each([
    '/registrati',
    '/verifica-email',
    '/invito',
    '/password-dimenticata',
    '/reimposta-password',
    // Names of an earlier version, which may still be among the bookmarks.
    '/aziende',
    '/studenti',
  ])('%s is no longer a page', async (url) => {
    const page = await TestPage.open(url, 'TRAINEE');
    expect(page.url).toBe(HOME.TRAINEE);
  });

  it('asks who the user is only once', async () => {
    const page = await TestPage.open('/tirocini', 'TRAINEE');
    await TestBed.inject(Router).navigateByUrl('/offerte');
    expect(page.pendingRequests()).not.toContain('GET /api/me');
  });

  it('names the page in the title of the tab', async () => {
    await TestPage.open('/tirocini', 'TRAINEE');
    expect(TestBed.inject(Title).getTitle()).toBe('Tirocini · TirocinioSmart');
  });
});

describe('session', () => {
  it('stays on the page when an operation is only forbidden', async () => {
    const page = await TestPage.open('/tirocini', 'TRAINEE');
    await page.fail('GET', '/api/internships', 403);
    await page.see('Non hai i permessi per questa operazione.');
    expect(page.url).toBe('/tirocini');
  });
});

describe('frame of the pages', () => {
  const MENU: Record<Role, string[]> = {
    TRAINEE: ['Tirocini', 'Registro presenze', 'Offerte', 'Per te IA', 'Proposte', 'Profilo'],
    PROMOTER_TUTOR: ['Tirocini', 'Tirocinanti', 'Offerte', 'Proposte', 'Feedback'],
    HOST_TUTOR: ['Tirocini', 'Offerte', 'Feedback'],
    ADMIN: ['Soggetti ospitanti', 'Tirocini', 'Offerte', 'Utenti', 'Impostazioni'],
  };

  for (const role of Object.keys(MENU) as Role[]) {
    it(`shows ${role} only their own menu`, async () => {
      const page = await TestPage.open('/offerte', role);
      const links = [...page.root.querySelectorAll('nav[aria-label=Principale] a')];
      expect(links.map(nameOf)).toEqual(MENU[role]);
      // The notifications are for everyone, in a place of their own.
      const others = [...page.root.querySelectorAll('nav[aria-label=Notifiche] a')];
      expect(others.map(nameOf)).toEqual(['Notifiche']);
    });
  }

  it('logs out and forgets the user', async () => {
    const page = await TestPage.open('/offerte', 'TRAINEE');
    await page.click('Esci');
    await page.reply('POST', '/api/auth/logout', null);
    await page.arrive('/accedi');
    await TestBed.inject(Router).navigateByUrl('/offerte');
    expect(page.url).toBe('/accedi');
    expect(left).toHaveLength(1);
    expect(page.pendingRequests()).not.toContain('GET /api/me');
  });

  it('says that the session is still open when the logout fails', async () => {
    const page = await TestPage.open('/offerte', 'TRAINEE');
    await page.click('Esci');
    await page.fail('POST', '/api/auth/logout', 503);
    await page.see('Uscita non riuscita. Server non raggiungibile.');
    expect(page.url).toBe('/offerte');
  });

  const NOTIFICATIONS = '/api/notifications';
  /** The announcement that leads to the notifications, not the entry of the menu. */
  const notices = (page: TestPage) => [
    ...page.root.querySelectorAll<HTMLAnchorElement>('[role=status] a[href="/notifiche"]'),
  ];

  it('tells on every page the latest notification not read, and how many there are', async () => {
    const page = await TestPage.open('/tirocini', 'TRAINEE');
    const { request } = await page.reply(
      'GET',
      NOTIFICATIONS,
      pageOf([notification({ internshipId: 'i-1' })], 3),
    );
    expect(request.urlWithParams).toBe(`${NOTIFICATIONS}?read=false&page=0&size=1`);
    await page.see('Monte ore raggiunto. Hai registrato tutte le ore previste dal tuo tirocinio.');
    expect(notices(page)).toHaveLength(1);
    const [link] = notices(page);
    expect(link.textContent!.trim()).toBe('Vedi le notifiche (3 da leggere)');
    const item = page.root.querySelector('nav a[href="/notifiche"]')!;
    expect(nameOf(item)).toBe('Notifiche, 3 da leggere');

    // Their page says it already.
    link.click();
    await page.arrive('/notifiche');
    await page.settle();
    expect(notices(page)).toEqual([]);
    await TestBed.inject(Router).navigateByUrl('/offerte');
    await page.settle();
    expect(notices(page)).toHaveLength(1);
  });

  it('says nothing when all of them are read', async () => {
    const page = await TestPage.open('/tirocini', 'TRAINEE');
    await page.reply('GET', NOTIFICATIONS, pageOf([]));
    await page.settle();
    expect(notices(page)).toEqual([]);
    const item = page.root.querySelector('nav a[href="/notifiche"]')!;
    expect(item.textContent).not.toMatch(/\d|da leggere/);
  });

  it('does not take a notification of an unknown type for another one', async () => {
    const page = await TestPage.open('/tirocini', 'TRAINEE');
    const type = 'NOT_KNOWN_YET' as AppNotification['type'];
    await page.reply('GET', NOTIFICATIONS, pageOf([notification({ type, internshipId: 'i-1' })]));
    await page.see('Hai una nuova notifica.');
    expect(page.text).not.toContain('Monte ore raggiunto');
  });

  it('reads the internships again from the menu, also when they are already open', async () => {
    const page = await TestPage.open('/tirocini', 'TRAINEE');
    await page.reply('GET', '/api/internships', pageOf([internship()]));
    await page.see('Attivo');
    page.root.querySelector<HTMLAnchorElement>('nav a[href="/tirocini"]')!.click();
    await page.reply('GET', '/api/internships', pageOf([internship({ status: 'COMPLETED' })]));
    await page.see('Concluso');
  });

  it('keeps working when the notifications cannot be read', async () => {
    const page = await TestPage.open('/tirocini', 'TRAINEE');
    await page.fail('GET', NOTIFICATIONS, 500);
    await page.reply('GET', '/api/internships', pageOf([internship()]));
    await page.see('Sviluppo web');
    expect(page.alerts()).toEqual([]);
  });
});

describe('change of the password', () => {
  async function openDialog() {
    const page = await TestPage.open('/offerte', 'PROMOTER_TUTOR');
    await page.click('Cambia password');
    return page;
  }

  it('is sent with the current one', async () => {
    const page = await openDialog();
    await page.fill('Password attuale', 'vecchia-prova');
    await page.fill('Nuova password (almeno 8 caratteri)', 'nuova-prova');
    await page.fill('Ripeti la nuova password', 'nuova-prova');
    await page.click('Cambia');
    const { request } = await page.reply('POST', '/api/me/password', null);
    expect(request.body).toEqual({
      currentPassword: 'vecchia-prova',
      newPassword: 'nuova-prova',
    });
    await page.see('Password cambiata.');
    // The change has revoked the tokens: new ones are asked at once, coming back to this page.
    await vi.waitFor(() => expect(left).toHaveLength(1));
    expect(left[0]).toMatch(/^\/api\/oauth\/authorize\?/);
    expect(sessionStorage.getItem('oauth.destination')).toBe('/offerte');
    expect(TestBed.inject(OAuth).accessToken).toBeNull();
  });

  it('is confirmed once, when the page has come back', async () => {
    configure();
    sessionStorage.setItem('password.changed', '');
    signIn();
    const page = await TestPage.create();
    page.goTo('/offerte');
    await page.reply('GET', '/api/me', userOf('PROMOTER_TUTOR'));
    await page.see('Password cambiata.');
    expect(sessionStorage.getItem('password.changed')).toBeNull();
  });

  it('is not sent when it is too short or the two copies differ', async () => {
    const page = await openDialog();
    await page.fill('Password attuale', 'vecchia-prova');
    await page.fill('Nuova password (almeno 8 caratteri)', 'corta12');
    await page.fill('Ripeti la nuova password', 'diversa');
    await page.click('Cambia');
    expect(page.alerts()).toEqual(['Almeno 8 caratteri.', 'Le password non coincidono.']);
    expect(page.pendingRequests()).not.toContain('POST /api/me/password');
  });

  it('explains that the current password is wrong, without closing the session', async () => {
    const page = await openDialog();
    await page.fill('Password attuale', 'sbagliata');
    await page.fill('Nuova password (almeno 8 caratteri)', 'nuova-prova');
    await page.fill('Ripeti la nuova password', 'nuova-prova');
    await page.click('Cambia');
    await page.fail('POST', '/api/me/password', 422, 'WRONG_PASSWORD');
    await page.see('La password attuale non è corretta.');
    expect(page.url).toBe('/offerte');
  });
});
