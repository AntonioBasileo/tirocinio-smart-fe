import { HttpErrorResponse, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { CanActivateFn, Router, UrlTree } from '@angular/router';
import { catchError, map, of, switchMap, throwError } from 'rxjs';
import { API_URL } from './http';
import { Role } from './models';
import { OAuth, SessionEnded } from './oauth';
import { HOME_PAGE } from './permissions';
import { Session } from './session';
import { REFUSED } from './writes';

/** Without a token, the authorization endpoint tells whether the password is needed. */
function authorize(url: string): Promise<boolean | UrlTree> {
  const router = inject(Router);
  const session = inject(Session);
  return inject(OAuth)
    .authorize(url)
    .then(
      () => false,
      () => {
        session.notice.set('Impossibile avviare l’accesso: serve https oppure localhost.');
        return router.parseUrl('/accedi');
      },
    );
}

/** Pages for who is logged in, of the given roles (all if none). */
export function allow(...roles: Role[]): CanActivateFn {
  return (_, state) => {
    if (!inject(OAuth).accessToken) {
      return authorize(state.url);
    }
    const router = inject(Router);
    return inject(Session)
      .load()
      .pipe(
        map((user) => {
          if (!user) {
            return router.parseUrl('/accedi');
          }
          return !roles.length || roles.includes(user.role)
            ? true
            : router.parseUrl(HOME_PAGE[user.role]);
        }),
      );
  };
}

export const homeRedirect: CanActivateFn = () => {
  if (!inject(OAuth).accessToken) {
    return authorize('/');
  }
  const router = inject(Router);
  return inject(Session)
    .load()
    .pipe(map((user) => router.parseUrl(user ? HOME_PAGE[user.role] : '/accedi')));
};

/** Endpoints that take no access token. */
const PUBLIC = /^\/api\/(oauth\/|auth\/(login|first-password)|app-config$)/;

const withToken = (request: HttpRequest<unknown>, token: string | null) =>
  token ? request.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : request;

const isUnauthorized = (error: unknown) =>
  error instanceof HttpErrorResponse && error.status === 401;

/**
 * Adds the access token to the requests of the API, never to other addresses. On a 401 it renews the
 * token and repeats the request, once.
 */
export const sessionInterceptor: HttpInterceptorFn = (request, next) => {
  if (!request.url.startsWith(`${API_URL}/`) || PUBLIC.test(request.url)) {
    return next(request);
  }
  const oauth = inject(OAuth);
  const session = inject(Session);
  const router = inject(Router);
  const sent = oauth.accessToken;
  const first = next(withToken(request, sent));
  // The logout deals with its own 401: see Session.
  if (request.url === `${API_URL}/auth/logout`) {
    return first;
  }
  const end = () => {
    session.expire();
    router.navigateByUrl('/accedi');
  };
  return first.pipe(
    catchError((error: unknown) => {
      // Without a token now, the user has already left.
      if (!isUnauthorized(error) || !sent || !oauth.accessToken) {
        return throwError(() => error);
      }
      request.context.set(REFUSED, true);
      // Another request may have renewed it in the meantime.
      const renewed = oauth.accessToken === sent ? oauth.refresh() : of(undefined);
      return renewed.pipe(
        catchError((failure: unknown) => {
          if (!(failure instanceof SessionEnded)) {
            return throwError(() => failure);
          }
          // The user has left on purpose while the token was being renewed: nothing to recover.
          if (session.user() === null) {
            return throwError(() => error);
          }
          // The sign-in has reached its end: leaving now, maybe for a request made in the
          // background, would throw away what the user has written. The page says what to do.
          if (oauth.isOver()) {
            return throwError(() => error);
          }
          if (oauth.recover(router.url)) {
            // Also if the browser does not leave after all.
            session.revoke();
          } else {
            end();
          }
          return throwError(() => error);
        }),
        switchMap(() => {
          request.context.set(REFUSED, false);
          return next(withToken(request, oauth.accessToken)).pipe(
            catchError((again: unknown) => {
              if (isUnauthorized(again)) {
                end();
              }
              return throwError(() => again);
            }),
          );
        }),
      );
    }),
  );
};
