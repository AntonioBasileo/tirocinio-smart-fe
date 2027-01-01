import { registerLocaleData } from '@angular/common';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import localeIt from '@angular/common/locales/it';
import {
  ApplicationConfig,
  InjectionToken,
  LOCALE_ID,
  provideBrowserGlobalErrorListeners,
  Type,
} from '@angular/core';
import {
  provideRouter,
  TitleStrategy,
  withComponentInputBinding,
  withRouterConfig,
} from '@angular/router';
import { routes } from './app.routes';
import { configInterceptor } from './core/app-config';
import { sessionInterceptor } from './core/auth';
import { PageTitle } from './core/page-title';
import { writeInterceptor } from './core/writes';

registerLocaleData(localeIt);

/** What the parts that the demo adds to the login page can do with it. */
export interface DemoLoginForm {
  /** What is in the field now. */
  email(): string;
  fill(email: string, password: string): void;
}

/** What only the demo gives to the pages of the access: it is not in the build of the application. */
export const DEMO_LOGIN = new InjectionToken<{
  beforeForm: Type<unknown>;
  /** An account that has never entered, to fill in the form of the first access. */
  firstAccess: { email: string; temporaryPassword: string };
}>('demo');

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(withInterceptors([configInterceptor, writeInterceptor, sessionInterceptor])),
    provideRouter(
      routes,
      withComponentInputBinding(),
      // A «Back» that is refused leaves the history as it was.
      withRouterConfig({ canceledNavigationResolution: 'computed' }),
    ),
    { provide: TitleStrategy, useClass: PageTitle },
    { provide: LOCALE_ID, useValue: 'it' },
  ],
};
