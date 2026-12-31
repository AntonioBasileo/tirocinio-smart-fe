import {
  HttpContext,
  HttpContextToken,
  HttpErrorResponse,
  HttpEventType,
  HttpInterceptorFn,
  HttpRequest,
} from '@angular/common/http';
import { inject, Service, signal } from '@angular/core';
import { CanDeactivateFn } from '@angular/router';
import { catchError, finalize, Subject, tap, throwError, timeout, TimeoutError } from 'rxjs';
import { API_URL, errorMessage, Refusal, UnknownOutcome } from './http';
import { Session } from './session';

/** A write without an answer for this long is given up, so that no window stays locked. */
export const WRITE_TIMEOUT_MS = 30_000;

/**
 * Which open window is waiting for the answer to what it has sent. One rule for every window: it
 * stays, locked, until the answer. A window has nothing to declare: what is written while it is the
 * one on top is its own.
 */
@Service()
export class Writes {
  private readonly open = signal<readonly object[]>([]);
  private readonly pending = signal<readonly { window: object }[]>([]);
  private readonly failures = new WeakSet<object>();
  /** A window closed after a failed write: what the page shows may no longer be true. */
  readonly stale = new Subject<void>();

  opened(window: object): void {
    this.open.update((all) => [...all, window]);
  }

  /** Also when a window goes away without being closed. */
  gone(window: object): void {
    this.open.update((all) => all.filter((other) => other !== window));
  }

  closed(window: object): void {
    this.gone(window);
    if (this.failures.delete(window)) {
      this.stale.next();
    }
  }

  holds(window: object): boolean {
    return this.pending().some((write) => write.window === window);
  }

  /** Some window that is still there is waiting. */
  waiting(): boolean {
    return this.open().some((window) => this.holds(window));
  }

  /** To be called when a request leaves; what it returns, when the answer arrives. */
  begin(): (failed: boolean) => void {
    const window = this.open().at(-1);
    if (!window) {
      return () => undefined;
    }
    const write = { window };
    this.failures.delete(window);
    this.pending.update((all) => [...all, write]);
    return (failed) => {
      if (failed) {
        this.failures.add(window);
      }
      this.pending.update((all) => all.filter((other) => other !== write));
    };
  }
}

/** What the user can do when a write may or may not have been done. */
const CHECK_FIRST = new HttpContextToken(() => 'controlla prima di riprovare.');

/** For a write where checking is not all there is to do. */
export const ifUnknown = (advice: string) => new HttpContext().set(CHECK_FIRST, advice);

/**
 * The server has refused the request (401) and it has not been sent again: whatever happens
 * afterwards, such as a renewal of the token that fails, nothing has been done.
 */
export const REFUSED = new HttpContextToken(() => false);

const refusedAnyway = (error: unknown) =>
  error instanceof TimeoutError ? new Refusal('Il server non risponde. Riprova più tardi.') : error;

function unknown(error: unknown, advice: string): unknown {
  const lost = error instanceof HttpErrorResponse && (error.status === 0 || error.status >= 500);
  if (!lost && !(error instanceof TimeoutError)) {
    return error;
  }
  // One advice only: what to check, not also to try again later.
  let what = lost
    ? errorMessage(error).replace(/ Riprova( più tardi)?\.$/, '')
    : 'Il server non risponde.';
  if (what === 'Operazione non riuscita.') {
    what = 'Errore del server.';
  }
  return new UnknownOutcome(`${what} L’operazione potrebbe essere riuscita: ${advice}`);
}

/**
 * The sign-in goes on by itself: its requests are not what a user has sent. The first password is.
 */
const isWrite = ({ method, url }: HttpRequest<unknown>) =>
  method !== 'GET' &&
  url.startsWith(`${API_URL}/`) &&
  !/^\/api\/(oauth\/|auth\/(?!first-password$))/.test(url);

export const writeInterceptor: HttpInterceptorFn = (request, next) => {
  if (!isWrite(request)) {
    return next(request);
  }
  const end = inject(Writes).begin();
  return next(request).pipe(
    timeout({ each: WRITE_TIMEOUT_MS }),
    catchError((error: unknown) =>
      throwError(() =>
        request.context.get(REFUSED)
          ? refusedAnyway(error)
          : unknown(error, request.context.get(CHECK_FIRST)),
      ),
    ),
    // Before the page reacts to the answer: it may close the window or leave at once.
    tap({
      next: (event) => event.type === HttpEventType.Response && end(false),
      error: () => end(true),
    }),
    finalize(() => end(false)),
  );
};

/** Keeps the page while a window is waiting, such as against «Back». A session that ends wins. */
export const keepWaiting: CanDeactivateFn<unknown> = () =>
  inject(Session).user() === null || !inject(Writes).waiting();
