import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Service, signal } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, map, Observable, of, switchMap, tap, throwError } from 'rxjs';
import { API_URL, errorMessage } from './http';
import { User } from './models';
import { Notifications } from './notifications';
import { ifUnknown } from './writes';
import { OAuth, SessionEnded } from './oauth';

const PASSWORD_CHANGED_KEY = 'password.changed';

/** What the login leaves to the choice of the first password. */
export interface FirstAccess {
  email: string;
  temporaryPassword: string;
  next: string | null;
}

/** Who is logged in. */
@Service()
export class Session {
  private readonly http = inject(HttpClient);
  private readonly oauth = inject(OAuth);
  private readonly router = inject(Router);
  private readonly notifications = inject(Notifications);
  /** Undefined until the server answers. */
  private readonly state = signal<User | null | undefined>(undefined);

  readonly user = this.state.asReadonly();
  private firstAccess: FirstAccess | null = null;

  /** Something the login page has to tell, such as an incomplete logout. */
  readonly notice = signal('');

  /** The user of the access token, or null. It asks the server only until it gets an answer. */
  load(): Observable<User | null> {
    const user = this.state();
    if (user) {
      return of(user);
    }
    return this.http.get<User>(`${API_URL}/me`).pipe(
      tap((found) => {
        this.notice.set('');
        this.state.set(found);
      }),
      catchError((error: unknown) => {
        // A 401 only means that the user has to sign in; anything else has to be told.
        if (!(error instanceof HttpErrorResponse && error.status === 401)) {
          this.notice.set(errorMessage(error));
        }
        return of(null);
      }),
    );
  }

  /**
   * Checks the password, which opens the sign-in cookie, then goes on with the authorization that
   * asked for it.
   */
  login(email: string, password: string, next: string | null): Observable<void> {
    this.notice.set('');
    return this.http.post<User>(`${API_URL}/auth/login`, { email, password }).pipe(
      tap(() => this.reset()),
      switchMap(() => this.oauth.resume(next)),
    );
  }

  keepFirstAccess(access: FirstAccess): void {
    this.firstAccess = access;
  }

  /** Once: the page that asks for it is the only one to hold it afterwards. */
  takeFirstAccess(): FirstAccess | null {
    const access = this.firstAccess;
    this.firstAccess = null;
    return access;
  }

  /** Replaces the temporary password, which opens the sign-in cookie, as a login does. */
  firstPassword(
    { email, temporaryPassword, next }: FirstAccess,
    newPassword: string,
  ): Observable<void> {
    const data = { email, temporaryPassword, newPassword };
    const context = ifUnknown('prova ad accedere con la nuova password.');
    return this.http.post<User>(`${API_URL}/auth/first-password`, data, { context }).pipe(
      tap(() => this.reset()),
      switchMap(() => this.oauth.resume(next)),
    );
  }

  /** Signs out on every device. */
  logout(): Observable<void> {
    const request = () => this.http.post(`${API_URL}/auth/logout`, null);
    return request().pipe(
      // A 401 is not a logout: with a new token the server can tell who is leaving.
      catchError((error: unknown) =>
        error instanceof HttpErrorResponse && error.status === 401
          ? this.oauth.refresh().pipe(
              switchMap(request),
              catchError((failure: unknown) => {
                if (!(failure instanceof SessionEnded)) {
                  return throwError(() => failure);
                }
                this.notice.set(
                  'Sei uscito da qui, ma altri dispositivi potrebbero essere ancora collegati.',
                );
                return of(null);
              }),
            )
          : throwError(() => error),
      ),
      map(() => this.expire()),
    );
  }

  /** Forgets the user, their data, the tokens and what was remembered for the redirects. */
  expire(): void {
    this.discard();
    this.oauth.forget();
  }

  /**
   * Forgets the user, their data and the tokens. A new sign-in already on its way keeps what it needs
   * to come back.
   */
  discard(): void {
    this.oauth.clear();
    this.notifications.set(null);
    this.state.set(null);
    this.firstAccess = null;
  }

  private readonly lost = signal(false);
  /** The server has ended the sign-in under the page: what is on screen has to go. */
  readonly revoked = this.lost.asReadonly();

  revoke(): void {
    this.discard();
    this.lost.set(true);
  }

  /** True once, when the page comes back after a change of password. */
  takePasswordChanged(): boolean {
    const changed = sessionStorage.getItem(PASSWORD_CHANGED_KEY) !== null;
    sessionStorage.removeItem(PASSWORD_CHANGED_KEY);
    return changed;
  }

  /** Before a new authorization: the pending one and the page to go back to are kept. */
  private reset(): void {
    this.lost.set(false);
    this.oauth.clear();
    this.state.set(undefined);
  }

  changePassword(currentPassword: string, newPassword: string): Observable<unknown> {
    const data = { currentPassword, newPassword };
    const context = ifUnknown(
      'la password potrebbe essere cambiata: prova ad accedere con quella nuova.',
    );
    return this.http.post(`${API_URL}/me/password`, data, { context }).pipe(
      // The change revokes every token and renews the cookie: new ones are asked at once.
      tap(() => {
        this.oauth.clear();
        sessionStorage.setItem(PASSWORD_CHANGED_KEY, '');
        this.oauth.authorize(this.router.url).catch(() => undefined);
      }),
    );
  }
}
