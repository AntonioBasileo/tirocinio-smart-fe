import { Location } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { HttpTestingController, TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { internship, pageOf } from '../../testing/fixtures';
import { configure, left, signIn, TestPage, userOf } from '../../testing/page';
import { OAuth } from './oauth';
import { Session } from './session';

const TOKEN = '/api/oauth/token';
const ISS = encodeURIComponent(location.origin);
const TOKENS = { access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 600 };
const unauthorized = { status: 401, statusText: 'Unauthorized' };
const invalidGrant = (request: TestRequest) =>
  request.flush(
    { error: 'invalid_grant', error_description: 'testo del server' },
    { status: 400, statusText: 'Bad Request' },
  );
const bearer = ({ request }: TestRequest) => request.headers.get('Authorization');
const formOf = ({ request }: TestRequest) =>
  Object.fromEntries(new URLSearchParams(request.body.toString()));
const queryOf = (url: string) => new URLSearchParams(url.slice(url.indexOf('?')));
/** Everything the browser keeps for this tab. */
const stored = () => JSON.stringify({ ...sessionStorage }) + JSON.stringify({ ...localStorage });

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

describe('authorization request', () => {
  it('follows the contract, with PKCE', async () => {
    await TestPage.open('/offerte', null);
    const query = queryOf(left[0]);
    const attempt = JSON.parse(sessionStorage.getItem('oauth.attempt')!);
    expect(Object.fromEntries(query)).toEqual({
      response_type: 'code',
      client_id: 'tirocinio-smart-fe',
      redirect_uri: `${location.origin}/auth/callback`,
      scope: 'api',
      state: attempt.state,
      code_challenge: await sha256(attempt.verifier),
      code_challenge_method: 'S256',
    });
    expect(query.get('code_challenge')).toHaveLength(43);
    expect(attempt.verifier).toMatch(/^[\w-]{43,128}$/);
    expect(left[0]).not.toContain(attempt.verifier);
  });

  it('is made once at a time, with a new state each time', async () => {
    configure();
    const oauth = TestBed.inject(OAuth);
    await Promise.all([oauth.authorize('/offerte'), oauth.authorize('/profilo')]);
    expect(left).toHaveLength(1);
    await oauth.resume(null);
    expect(left).toHaveLength(2);
    expect(queryOf(left[0]).get('state')).not.toBe(queryOf(left[1]).get('state'));
  });

  it.each(['//example.com', '/\\example.com', 'https://example.com', '/a//b'])(
    'does not remember the destination %s',
    async (destination) => {
      configure();
      await TestBed.inject(OAuth).authorize(destination);
      expect(sessionStorage.getItem('oauth.destination')).toBeNull();
    },
  );

  it('explains that it cannot start', async () => {
    configure();
    const digest = vi.spyOn(crypto.subtle, 'digest').mockRejectedValue(new Error('insecure'));
    try {
      const page = await TestPage.create();
      page.goTo('/offerte');
      await page.arrive('/accedi');
      await page.see('Impossibile avviare l’accesso');
    } finally {
      digest.mockRestore();
    }
  });
});

describe('after the password', () => {
  async function login(next: string | null) {
    const page = await TestPage.open('/offerte', null);
    page.goTo(`/accedi?next=${encodeURIComponent(next ?? left[0])}`);
    await page.see('Password dimenticata?');
    await page.settle();
    await page.fill('Email', 'studente@example.test');
    await page.fill('Password', 'prova-prova');
    await page.click('Accedi');
    await page.reply('POST', '/api/auth/login', userOf('STUDENT'));
    await vi.waitFor(() => expect(left).toHaveLength(2));
  }

  it('follows the request of this tab', async () => {
    await login(null);
    expect(left[1]).toBe(left[0]);
  });

  it.each([
    'https://example.com/api/oauth/authorize?state=x',
    '//example.com',
    '/api/oauth/authorize',
    '/api/oauth/authorize?state=di-un-altro',
    '/api/oauth/authorize?client_id=x',
    'javascript:alert(1)',
  ])('makes a new request instead of following %s', async (next) => {
    await login(next);
    expect(left[1]).toMatch(/^\/api\/oauth\/authorize\?response_type=code&/);
    expect(left[1]).not.toBe(left[0]);
    // The page to go back to is not lost.
    expect(sessionStorage.getItem('oauth.destination')).toBe('/offerte');
  });

  it('says that the request was refused, never with the text of the address', async () => {
    const page = await TestPage.open(
      '/accedi?error=AUTHORIZATION_REFUSED&error_description=testo-esterno',
      null,
    );
    expect(page.alerts()).toHaveLength(1);
    expect(page.alerts()[0]).toContain('Richiesta di accesso rifiutata');
    expect(page.text).not.toContain('testo-esterno');
  });

  it('ignores an unknown error in the address', async () => {
    const page = await TestPage.open('/accedi?error=testo-esterno', null);
    expect(page.alerts()).toEqual([]);
    expect(page.text).not.toContain('testo-esterno');
  });
});

describe('callback', () => {
  /** Comes back from the authorization: the query is made from the right state. */
  async function comeBack(query: (state: string) => string) {
    const page = await TestPage.open('/offerte', null);
    const attempt = JSON.parse(sessionStorage.getItem('oauth.attempt')!);
    page.goTo(`/auth/callback?${query(attempt.state)}`);
    await page.see(/Accesso (in corso|non riuscito)/);
    return { page, attempt };
  }

  it('exchanges the code, keeps the tokens in memory only and opens the page asked', async () => {
    const { page, attempt } = await comeBack((state) => `code=c-1&state=${state}&iss=${ISS}`);
    expect(TestBed.inject(Location).path(true)).toBe('/auth/callback');
    expect(sessionStorage.getItem('oauth.attempt')).toBeNull();
    const exchange = await page.request('POST', TOKEN);
    expect(formOf(exchange)).toEqual({
      client_id: 'tirocinio-smart-fe',
      grant_type: 'authorization_code',
      code: 'c-1',
      redirect_uri: `${location.origin}/auth/callback`,
      code_verifier: attempt.verifier,
    });
    expect(bearer(exchange)).toBeNull();
    exchange.flush(TOKENS);
    const me = await page.request('GET', '/api/me');
    expect(bearer(me)).toBe('Bearer access-2');
    me.flush(userOf('STUDENT'));
    await page.arrive('/offerte');
    expect(stored()).not.toMatch(/access-2|refresh-2/);
  });

  it.each([
    ['another state', () => `code=c&state=altro&iss=${ISS}`],
    ['no state', () => `code=c&iss=${ISS}`],
    ['another issuer', (state: string) => `code=c&state=${state}&iss=https%3A%2F%2Fexample.com`],
    ['no issuer', (state: string) => `code=c&state=${state}`],
    ['no code', (state: string) => `state=${state}&iss=${ISS}`],
    [
      'an error',
      (state: string) =>
        `error=access_denied&error_description=testo-esterno&code=c&state=${state}&iss=${ISS}`,
    ],
  ])('is refused with %s', async (_, query) => {
    const { page } = await comeBack(query);
    expect(page.alerts()).toEqual(['Non è stato possibile completare l’accesso.']);
    expect(page.text).not.toContain('testo-esterno');
    expect(page.pendingRequests()).toEqual([]);
    // The attempt cannot be used again, and nothing stays in the address.
    expect(sessionStorage.getItem('oauth.attempt')).toBeNull();
    expect(TestBed.inject(Location).path(true)).toBe('/auth/callback');
  });

  it('opened without anything to redeem starts one new sign-in', async () => {
    configure();
    // Left there by a request whose answer has been lost, such as by reloading the page.
    const before = { state: 'state-before', verifier: 'verifier-before' };
    sessionStorage.setItem('oauth.attempt', JSON.stringify(before));
    const page = await TestPage.create();
    page.goTo('/auth/callback');
    await vi.waitFor(() => expect(left).toHaveLength(1));
    await page.settle();
    // One, and the page does not go round in circles.
    expect(left).toHaveLength(1);
    expect(left[0]).toMatch(/^\/api\/oauth\/authorize\?/);
    expect(page.pendingRequests()).toEqual([]);
    expect(page.alerts()).toEqual([]);
    // The answer to the request of before is no longer good.
    const now = JSON.parse(sessionStorage.getItem('oauth.attempt')!);
    expect(now.state).not.toBe(before.state);
    page.goTo('/accedi');
    await page.arrive('/accedi');
    page.goTo(`/auth/callback?code=c&state=${before.state}&iss=${ISS}`);
    await page.see('Accesso non riuscito');
    expect(page.pendingRequests()).toEqual([]);
    expect(left).toHaveLength(1);
  });

  it('opened without anything to redeem brings home who is signed in', async () => {
    const page = await TestPage.open('/offerte', 'STUDENT');
    page.goTo('/auth/callback');
    await page.arrive('/tirocini');
    expect(left).toEqual([]);
    expect(page.pendingRequests()).not.toContain(`POST ${TOKEN}`);
  });

  it.each(['x=1', 'code=', 'state=s', `iss=${ISS}`])(
    'is refused, not started again, with only %s',
    async (query) => {
      const page = await TestPage.open(`/auth/callback?${query}`, null);
      expect(page.alerts()).toEqual(['Non è stato possibile completare l’accesso.']);
      expect(left).toEqual([]);
      expect(page.pendingRequests()).toEqual([]);
    },
  );

  it('is refused when this tab has not asked for it', async () => {
    const page = await TestPage.open(`/auth/callback?code=c&state=s&iss=${ISS}`, null);
    expect(page.text).toContain('Accesso non riuscito');
    expect(page.pendingRequests()).toEqual([]);
  });

  it('explains that the exchange failed, without the text of the server', async () => {
    const { page } = await comeBack((state) => `code=c&state=${state}&iss=${ISS}`);
    invalidGrant(await page.request('POST', TOKEN));
    await page.see('Accesso non riuscito');
    expect(page.text).not.toContain('testo del server');
    expect(TestBed.inject(OAuth).accessToken).toBeNull();
  });
});

describe('user of the token', () => {
  it('is asked again after the server was not reachable', async () => {
    configure();
    signIn();
    const page = await TestPage.create();
    page.goTo('/tirocini');
    await page.fail('GET', '/api/me', 503);
    await page.arrive('/accedi');
    await page.see('Server non raggiungibile. Riprova più tardi.');
    page.goTo('/tirocini');
    await page.reply('GET', '/api/me', userOf('STUDENT'));
    await page.arrive('/tirocini');
    expect(TestBed.inject(Session).notice()).toBe('');
    expect(page.text).not.toContain('Server non raggiungibile');
  });

  it('is not reported as an error when it only has to sign in', async () => {
    configure();
    const page = await TestPage.create();
    const answers: unknown[] = [];
    TestBed.inject(Session)
      .load()
      .subscribe((user) => answers.push(user));
    await page.fail('GET', '/api/me', 401, 'UNAUTHENTICATED');
    expect(answers).toEqual([null]);
    page.goTo('/accedi');
    await page.arrive('/accedi');
    await page.settle();
    expect(page.alerts()).toEqual([]);
    expect(page.text).not.toContain('La sessione è scaduta');
  });
});

describe('access token', () => {
  let http: HttpClient;
  let server: HttpTestingController;

  beforeEach(() => {
    configure();
    signIn();
    http = TestBed.inject(HttpClient);
    server = TestBed.inject(HttpTestingController);
  });

  it.each([
    'https://example.com/api/offers',
    '//example.com/api/offers',
    '/altro',
    '/apix/offers',
    '/api/oauth/token',
    '/api/auth/login',
    '/api/auth/first-password',
  ])('is not sent to %s', (url) => {
    http.get(url).subscribe();
    expect(bearer(server.expectOne(url))).toBeNull();
  });

  it('is sent to the API', () => {
    http.get('/api/offers').subscribe();
    expect(bearer(server.expectOne('/api/offers'))).toBe('Bearer access-1');
  });

  it('is renewed once for all the requests that find it expired', () => {
    const answers: unknown[] = [];
    for (const url of ['/api/offers', '/api/notifications', '/api/students']) {
      http.get(url).subscribe((answer) => answers.push(answer));
    }
    const late = server.expectOne('/api/students');
    server.expectOne('/api/offers').flush(null, unauthorized);
    server.expectOne('/api/notifications').flush(null, unauthorized);

    const renewal = server.expectOne(TOKEN);
    expect(formOf(renewal)).toEqual({
      client_id: 'tirocinio-smart-fe',
      grant_type: 'refresh_token',
      refresh_token: 'refresh-1',
    });
    renewal.flush(TOKENS);
    for (const url of ['/api/offers', '/api/notifications']) {
      const again = server.expectOne(url);
      expect(bearer(again)).toBe('Bearer access-2');
      again.flush(url);
    }
    // Refused with the old token after the renewal: the new one is enough.
    late.flush(null, unauthorized);
    server.expectNone(TOKEN);
    server.expectOne('/api/students').flush('/api/students');
    expect(answers).toEqual(['/api/offers', '/api/notifications', '/api/students']);
  });

  it('is renewed with the last refresh token', () => {
    for (const refresh of ['refresh-1', 'refresh-2']) {
      http.get('/api/offers').subscribe();
      server.expectOne('/api/offers').flush(null, unauthorized);
      const renewal = server.expectOne(TOKEN);
      expect(formOf(renewal)['refresh_token']).toBe(refresh);
      renewal.flush(TOKENS);
      server.expectOne('/api/offers').flush([]);
    }
  });

  it('is renewed even if who asked has left, since the refresh token is spent', () => {
    const subscription = http.get('/api/offers').subscribe();
    server.expectOne('/api/offers').flush(null, unauthorized);
    const renewal = server.expectOne(TOKEN);
    subscription.unsubscribe();
    expect(renewal.cancelled).toBe(false);
    renewal.flush(TOKENS);
    expect(TestBed.inject(OAuth).accessToken).toBe('access-2');
  });

  it.each([403, 404, 409, 500])('is not renewed after a %i', (status) => {
    http.get('/api/offers').subscribe({ error: () => undefined });
    server.expectOne('/api/offers').flush(null, { status, statusText: 'Error' });
    server.expectNone(TOKEN);
  });

  it('is not lost when the server does not answer to the renewal', () => {
    let failure: unknown;
    http.get('/api/offers').subscribe({ error: (error: unknown) => (failure = error) });
    server.expectOne('/api/offers').flush(null, unauthorized);
    server.expectOne(TOKEN).flush(null, { status: 503, statusText: 'Error' });
    expect((failure as HttpErrorResponse).status).toBe(503);
    expect(TestBed.inject(OAuth).accessToken).toBe('access-1');
    expect(left).toEqual([]);
  });

  it('does not come back from a renewal answered after the logout', () => {
    http.get('/api/offers').subscribe({ error: () => undefined });
    server.expectOne('/api/offers').flush(null, unauthorized);
    TestBed.inject(OAuth).forget();
    server.expectOne(TOKEN).flush(TOKENS);
    expect(TestBed.inject(OAuth).accessToken).toBeNull();
    server.expectNone('/api/offers');
  });
});

describe('end of the sign-in', () => {
  async function openExpired() {
    const page = await TestPage.open('/tirocini', 'STUDENT');
    await page.fail('GET', '/api/internships', 401);
    return page;
  }

  it('tries once more with the cookie, to come back to the same page', async () => {
    const page = await openExpired();
    invalidGrant(await page.request('POST', TOKEN));
    await vi.waitFor(() => expect(left).toHaveLength(1));
    expect(left[0]).toMatch(/^\/api\/oauth\/authorize\?/);
    expect(sessionStorage.getItem('oauth.destination')).toBe('/tirocini');
    expect(TestBed.inject(OAuth).accessToken).toBeNull();
  });

  it('asks for the password if it has just tried, and forgets the user', async () => {
    const page = await TestPage.open('/tirocini', 'STUDENT');
    sessionStorage.setItem('oauth.recovery', String(Date.now() - 30_000));
    await page.fail('GET', '/api/internships', 401);
    invalidGrant(await page.request('POST', TOKEN));
    await page.arrive('/accedi');
    expect(left).toEqual([]);
    page.goTo('/offerte');
    await vi.waitFor(() => expect(left).toHaveLength(1));
    expect(page.pendingRequests()).toEqual([]);
  });

  it('repeats a request only once', async () => {
    const page = await openExpired();
    await page.reply('POST', TOKEN, TOKENS);
    await page.fail('GET', '/api/internships', 401);
    await page.arrive('/accedi');
    expect(page.pendingRequests()).toEqual([]);
  });

  it('is not seen by the user when the token can be renewed', async () => {
    const page = await openExpired();
    await page.reply('POST', TOKEN, TOKENS);
    await page.reply('GET', '/api/internships', pageOf([internship()]));
    await page.see('Sviluppo web');
    expect(page.url).toBe('/tirocini');
    expect(left).toEqual([]);
  });
});

describe('logout on every device', () => {
  const LOGOUT = '/api/auth/logout';
  const WARNING = 'altri dispositivi potrebbero essere ancora collegati';

  async function logout() {
    const page = await TestPage.open('/offerte', 'STUDENT');
    await page.click('Esci');
    return page;
  }

  it('sends the token, then forgets it', async () => {
    const page = await logout();
    const request = await page.request('POST', LOGOUT);
    expect(bearer(request)).toBe('Bearer access-1');
    request.flush(null, { status: 204, statusText: 'No Content' });
    await page.arrive('/accedi');
    expect(TestBed.inject(OAuth).accessToken).toBeNull();
    expect(stored()).not.toContain('oauth.');
    expect(page.text).not.toContain(WARNING);
  });

  it('forgets also a new sign-in that had been started', async () => {
    const page = await TestPage.open('/offerte', 'STUDENT');
    await TestBed.inject(OAuth).authorize('/offerte');
    expect(stored()).toContain('oauth.attempt');
    expect(stored()).toContain('oauth.destination');
    await page.click('Esci');
    await page.reply('POST', LOGOUT, null);
    await page.arrive('/accedi');
    expect(stored()).not.toContain('oauth.');
    expect(TestBed.inject(OAuth).accessToken).toBeNull();
    expect(TestBed.inject(Session).user()).toBeNull();
  });

  it('is not followed by a new authorization when a renewal was under way', async () => {
    const page = await TestPage.open('/tirocini', 'STUDENT');
    await page.reply(
      'GET',
      '/api/internships',
      pageOf([internship({ status: 'PENDING_COMPANY' })]),
    );
    await page.settle();
    // Unlike a reading, an operation goes on when the page is left.
    await page.click('Annulla richiesta per Sviluppo web');
    await page.fail('POST', '/api/internships/i-1/cancel', 401);
    const renewal = await page.request('POST', TOKEN);
    await page.click('Esci');
    // The server accepts the cookie, even if the access token has expired.
    await page.reply('POST', LOGOUT, null);
    await page.arrive('/accedi');
    invalidGrant(renewal);
    await page.settle();
    expect(left).toEqual([]);
    expect(stored()).not.toContain('oauth.');
  });

  it('renews an expired token and tries again', async () => {
    const page = await logout();
    await page.fail('POST', LOGOUT, 401);
    await page.reply('POST', TOKEN, TOKENS);
    const again = await page.request('POST', LOGOUT);
    expect(bearer(again)).toBe('Bearer access-2');
    expect(page.url).toBe('/offerte');
    again.flush(null, { status: 204, statusText: 'No Content' });
    await page.arrive('/accedi');
    expect(page.text).not.toContain(WARNING);
  });

  it('warns about the other devices when the token cannot be renewed', async () => {
    const page = await logout();
    await page.fail('POST', LOGOUT, 401);
    invalidGrant(await page.request('POST', TOKEN));
    await page.arrive('/accedi');
    await page.see(WARNING);
    expect(TestBed.inject(OAuth).accessToken).toBeNull();
    expect(left).toEqual([]);
  });

  it('is not taken for done when the renewal has no answer', async () => {
    const page = await logout();
    await page.fail('POST', LOGOUT, 401);
    await page.fail('POST', TOKEN, 503);
    await page.see('Uscita non riuscita.');
    expect(page.url).toBe('/offerte');
  });

  it('is not taken for done when the second attempt is refused too', async () => {
    const page = await logout();
    await page.fail('POST', LOGOUT, 401);
    await page.reply('POST', TOKEN, TOKENS);
    await page.fail('POST', LOGOUT, 401);
    await page.see('Uscita non riuscita.');
    expect(page.url).toBe('/offerte');
  });
});
