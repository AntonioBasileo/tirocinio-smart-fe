import { HttpClient, HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject, Service, signal } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import {
  catchError,
  defer,
  EMPTY,
  map,
  merge,
  Observable,
  of,
  ReplaySubject,
  skip,
  Subject,
  switchMap,
  take,
  tap,
  timeout,
} from 'rxjs';
import { API_URL } from './http';
import { AppFeatures, AppRules } from './models';

/** Features and rules of this installation, chosen by the admin. The back end applies them. */

export interface PublicConfig {
  features: AppFeatures;
  rules: AppRules;
}

export const DEFAULT_CONFIG: PublicConfig = {
  features: { feedback: true, proposals: true, recommendations: true },
  rules: {
    traineeCodeRequired: false,
    registerMaxHoursPerDay: null,
    registerWeekendsAllowed: true,
    registerEntryDeadlineDays: null,
  },
};

const URL = `${API_URL}/app-config`;
const WAIT_MS = 4000;

/** The refusals that say that what this page knows is old. */
const OUTDATED = new Set([
  'FEATURE_DISABLED',
  'TRAINEE_CODE_REQUIRED',
  'ENTRY_DAILY_LIMIT_EXCEEDED',
  'ENTRY_ON_WEEKEND',
  'ENTRY_DEADLINE_EXPIRED',
]);

const within = (value: unknown, min: number, max: number): number | null =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max
    ? (value as number)
    : null;

/** What is unknown is left out, what is missing or wrong takes its default. */
function read(data: unknown): PublicConfig {
  const { features, rules } = (data ?? {}) as {
    features?: Record<string, unknown>;
    rules?: Record<string, unknown>;
  };
  const on = (value: unknown, otherwise: boolean) =>
    typeof value === 'boolean' ? value : otherwise;
  return {
    features: {
      feedback: on(features?.['feedback'], true),
      proposals: on(features?.['proposals'], true),
      recommendations: on(features?.['recommendations'], true),
    },
    rules: {
      traineeCodeRequired: on(rules?.['traineeCodeRequired'], false),
      registerMaxHoursPerDay: within(rules?.['registerMaxHoursPerDay'], 1, 24),
      registerWeekendsAllowed: on(rules?.['registerWeekendsAllowed'], true),
      registerEntryDeadlineDays: within(rules?.['registerEntryDeadlineDays'], 0, 365),
    },
  };
}

/** The application starts with the defaults, and follows the answer when it comes. */
@Service()
export class AppConfig {
  private readonly http = inject(HttpClient);

  private readonly current = signal(DEFAULT_CONFIG);
  readonly features = () => this.current().features;
  readonly rules = () => this.current().rules;

  private readonly requests = new Subject<void>();
  /** Emits at every answer, and at once to who asks after the first one. */
  private readonly answers = new ReplaySubject<void>(1);
  private answered = false;
  private settled = false;

  constructor() {
    this.requests
      .pipe(
        switchMap(() =>
          this.http.get<unknown>(URL).pipe(
            timeout(WAIT_MS),
            // Without an answer what was known stays.
            catchError(() => of(undefined)),
          ),
        ),
      )
      .subscribe((data) => {
        if (data !== undefined) {
          this.current.set(read(data));
          this.answered = true;
        }
        this.settled = true;
        this.answers.next();
      });
    this.reload();
  }

  reload(): void {
    this.requests.next();
  }

  /** Whether a feature is on, asking again if the last answer said it was not. */
  enabled(feature: keyof AppFeatures): Observable<boolean> {
    return defer(() => {
      if (this.answered && this.features()[feature]) {
        return of(true);
      }
      // After a first answer, which is replayed, only a new one counts.
      const old = this.settled;
      const next = this.answers.pipe(
        skip(old ? 1 : 0),
        take(1),
        map(() => this.features()[feature]),
      );
      return old
        ? merge(
            next,
            defer(() => (this.reload(), EMPTY)),
          )
        : next;
    });
  }
}

/** The route of a feature that can be switched off. */
export function feature(name: keyof AppFeatures): CanActivateFn {
  return () => {
    const router = inject(Router);
    return inject(AppConfig)
      .enabled(name)
      .pipe(map((on) => on || router.parseUrl('/')));
  };
}

/** Reads the configuration again after a refusal that depends on it. */
export const configInterceptor: HttpInterceptorFn = (request, next) => {
  // Its own request is left alone: the service is still being made.
  if (request.url === URL) {
    return next(request);
  }
  const config = inject(AppConfig);
  return next(request).pipe(
    tap({
      error: (failure: unknown) => {
        if (failure instanceof HttpErrorResponse && OUTDATED.has(failure.error?.code)) {
          config.reload();
        }
      },
    }),
  );
};
