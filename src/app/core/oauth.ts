import { DOCUMENT } from '@angular/common';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { computed, inject, InjectionToken, Service, signal } from '@angular/core';
import { ParamMap } from '@angular/router';
import { catchError, finalize, map, Observable, shareReplay, throwError } from 'rxjs';
import { API_URL } from './http';

/** A full page navigation: the authorization endpoint answers with redirects, not with data. */
export const BROWSER_NAVIGATE = new InjectionToken<(url: string) => void>('browser navigate', {
  providedIn: 'root',
  factory: () => {
    const document = inject(DOCUMENT);
    return (url: string) => document.location.assign(url);
  },
});

export const AUTHORIZE_URL = `${API_URL}/oauth/authorize`;

const TOKEN_URL = `${API_URL}/oauth/token`;
const CLIENT_ID = 'tirocinio-smart-fe';
const CALLBACK_PATH = '/auth/callback';
/** `sessionStorage` holds only what survives the redirects: never a token. */
const ATTEMPT_KEY = 'oauth.attempt';
const DESTINATION_KEY = 'oauth.destination';
const RECOVERY_KEY = 'oauth.recovery';
const RECOVERY_PAUSE_MS = 60_000;
/** The end is counted from the arrival of an answer, a little after the server counts it. */
const END_MARGIN_MS = 30_000;
/** After the end, the data stays this long on screen, so that what was being written can be copied. */
const COPY_MS = 15 * 60_000;

/** The sign-in is over: there is nothing left to renew. */
export class SessionEnded extends Error {}

interface Attempt {
  state: string;
  verifier: string;
}

interface TokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  /** Seconds left before the sign-in ends. An older back end does not send it. */
  login_expires_in?: number;
}

/** A path of this application: one leading slash, no other host. */
function isLocalPath(path: string): boolean {
  return path.startsWith('/') && !path.includes('//') && !path.includes('\\');
}

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

const random = () => base64Url(crypto.getRandomValues(new Uint8Array(32)));

/**
 * OAuth2 Authorization Code with PKCE. The tokens live in memory only: a reload asks for new ones,
 * without the password while the sign-in cookie of the back end is valid.
 */
@Service()
export class OAuth {
  private readonly http = inject(HttpClient);
  private readonly document = inject(DOCUMENT);
  private readonly navigate = inject(BROWSER_NAVIGATE);

  private tokens: { access: string; refresh: string } | null = null;
  /** Grows when the tokens are dropped, so that a late answer cannot bring them back. */
  private generation = 0;
  private renewal: Observable<void> | null = null;
  private leaving = false;
  private readonly endsAt = signal<number | null>(null);

  /** When the sign-in ends, as milliseconds since the epoch; null if unknown. */
  readonly loginEndsAt = this.endsAt.asReadonly();
  /** Until when the data can be copied, after that end. */
  readonly copyEndsAt = computed(() => {
    const end = this.endsAt();
    return end === null ? null : end + COPY_MS;
  });

  constructor() {
    // A page restored by the back button has not left after all.
    this.document.defaultView?.addEventListener('pageshow', (event) => {
      if (event.persisted) {
        this.leaving = false;
      }
    });
  }

  /** Whether the sign-in has reached its end, as far as it is known. */
  isOver(now = Date.now()): boolean {
    const end = this.endsAt();
    return end !== null && end - now <= END_MARGIN_MS;
  }

  /** Whether the time to copy is over too: the data has to go. */
  isCopyOver(now = Date.now()): boolean {
    const end = this.copyEndsAt();
    return end !== null && now >= end;
  }

  get accessToken(): string | null {
    return this.tokens?.access ?? null;
  }

  /** Leaves the page to ask for a code, remembering where to come back. Once at a time. */
  async authorize(destination?: string): Promise<void> {
    if (this.leaving) {
      return;
    }
    this.leaving = true;
    try {
      if (destination && isLocalPath(destination)) {
        sessionStorage.setItem(DESTINATION_KEY, destination);
      }
      const attempt: Attempt = { state: random(), verifier: random() };
      sessionStorage.setItem(ATTEMPT_KEY, JSON.stringify(attempt));
      const challenge = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(attempt.verifier),
      );
      const query = new URLSearchParams({
        response_type: 'code',
        client_id: CLIENT_ID,
        redirect_uri: this.redirectUri(),
        scope: 'api',
        state: attempt.state,
        code_challenge: base64Url(new Uint8Array(challenge)),
        code_challenge_method: 'S256',
      });
      this.navigate(`${AUTHORIZE_URL}?${query}`);
    } catch (error) {
      this.leaving = false;
      throw error;
    }
  }

  /**
   * After the password. `next` is followed only if it is the authorization request this tab has
   * started; otherwise a new one is made.
   */
  resume(next: string | null): Promise<void> {
    this.leaving = false;
    if (
      next?.startsWith(`${AUTHORIZE_URL}?`) &&
      new URLSearchParams(next.slice(next.indexOf('?'))).get('state') === this.attempt()?.state
    ) {
      this.navigate(next);
      return Promise.resolve();
    }
    return this.authorize();
  }

  /** Exchanges the code of the callback for the tokens, and tells where to go. */
  redeem(params: ParamMap): Observable<string> {
    const attempt = this.attempt();
    sessionStorage.removeItem(ATTEMPT_KEY);
    this.leaving = false;
    const code = params.get('code');
    if (
      !attempt ||
      !code ||
      params.has('error') ||
      params.get('state') !== attempt.state ||
      params.get('iss') !== this.document.location.origin
    ) {
      return throwError(() => new Error('Authorization refused'));
    }
    return this.token({
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.redirectUri(),
      code_verifier: attempt.verifier,
    }).pipe(
      map((response) => {
        this.keep(response);
        const destination = sessionStorage.getItem(DESTINATION_KEY);
        sessionStorage.removeItem(DESTINATION_KEY);
        return destination && isLocalPath(destination) ? destination : '/';
      }),
    );
  }

  /**
   * Renews the tokens. One request at a time, shared by who asks meanwhile: the refresh token can be
   * used only once.
   */
  refresh(): Observable<void> {
    if (!this.tokens) {
      return throwError(() => new SessionEnded());
    }
    const generation = this.generation;
    this.renewal ??= this.token({
      grant_type: 'refresh_token',
      refresh_token: this.tokens.refresh,
    }).pipe(
      map((response) => {
        if (generation !== this.generation) {
          throw new SessionEnded();
        }
        this.keep(response);
      }),
      catchError((error: unknown) => {
        if (error instanceof HttpErrorResponse && error.error?.error === 'invalid_grant') {
          // The end that has come is still to be told to the user.
          const over = this.isOver() ? this.endsAt() : null;
          this.clear();
          this.endsAt.set(over);
          return throwError(() => new SessionEnded());
        }
        return throwError(() => error);
      }),
      finalize(() => (this.renewal = null)),
      // The answer is kept even if nobody waits for it any more: the old token is spent.
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    return this.renewal;
  }

  /**
   * After the end of a sign-in, one silent attempt: the cookie may still be valid. False if one has
   * just been made, so that it cannot loop.
   */
  recover(destination: string): boolean {
    if (this.leaving) {
      return true;
    }
    if (Date.now() - Number(sessionStorage.getItem(RECOVERY_KEY)) < RECOVERY_PAUSE_MS) {
      return false;
    }
    sessionStorage.setItem(RECOVERY_KEY, String(Date.now()));
    this.authorize(destination).catch(() => undefined);
    return true;
  }

  /** The browser has not left: another authorization may be asked. */
  stayed(): void {
    this.leaving = false;
  }

  /** Drops the tokens. */
  clear(): void {
    this.tokens = null;
    this.renewal = null;
    this.generation++;
    this.endsAt.set(null);
  }

  /** Drops the tokens and what was remembered for the redirects. */
  forget(): void {
    this.clear();
    sessionStorage.removeItem(ATTEMPT_KEY);
    sessionStorage.removeItem(DESTINATION_KEY);
  }

  private keep(response: TokenResponse): void {
    this.tokens = { access: response.access_token, refresh: response.refresh_token };
    const left = response.login_expires_in;
    this.endsAt.set(Number.isFinite(left) ? Date.now() + left! * 1000 : null);
  }

  private token(grant: Record<string, string>): Observable<TokenResponse> {
    return this.http.post<TokenResponse>(
      TOKEN_URL,
      new HttpParams({ fromObject: { client_id: CLIENT_ID, ...grant } }),
    );
  }

  private redirectUri(): string {
    return `${this.document.location.origin}${CALLBACK_PATH}`;
  }

  private attempt(): Attempt | null {
    try {
      return JSON.parse(sessionStorage.getItem(ATTEMPT_KEY) ?? 'null') as Attempt | null;
    } catch {
      return null;
    }
  }
}
