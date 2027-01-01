import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { DOCUMENT } from '@angular/common';
import { ApplicationConfig, inject, Injector } from '@angular/core';
import { Router } from '@angular/router';
import { DEMO_LOGIN } from '../app/app.config';
import { BROWSER_NAVIGATE } from '../app/core/oauth';
import { demoAuthorize, demoBackend } from './demo-backend';
import { DEMO_TEMPORARY_PASSWORD } from './demo-data';
import { DemoProfiles } from './demo-login';

/** Replaces the back end with fake data. The interceptor is added after those of the application. */
export const demoConfig: ApplicationConfig = {
  providers: [
    provideHttpClient(withInterceptors([demoBackend])),
    {
      // No page to leave: the redirects of the back end become navigations of the application.
      provide: BROWSER_NAVIGATE,
      useFactory: () => {
        const injector = inject(Injector);
        const { origin } = inject(DOCUMENT).location;
        return (url: string) => {
          // After the guard that asked for it has finished.
          setTimeout(() => injector.get(Router).navigateByUrl(demoAuthorize(url, origin)));
        };
      },
    },
    {
      provide: DEMO_LOGIN,
      useValue: {
        beforeForm: DemoProfiles,
        firstAccess: {
          email: 'demo-studente-4@studenti.unisa.it',
          temporaryPassword: DEMO_TEMPORARY_PASSWORD,
        },
      },
    },
  ],
};
