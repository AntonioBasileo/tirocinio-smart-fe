import { Routes } from '@angular/router';
import { feature } from './core/app-config';
import { allow, homeRedirect } from './core/auth';
import { PAGES } from './core/permissions';
import { keepPassword } from './features/admin/keep-password';
import { keepWaiting } from './core/writes';

export const routes: Routes = [
  {
    path: 'accedi',
    title: 'Accedi',
    loadComponent: () => import('./features/auth/pages').then((m) => m.Login),
  },
  {
    path: 'cambia-password',
    title: 'Scegli la tua password',
    loadComponent: () => import('./features/auth/first-password').then((m) => m.FirstPassword),
  },
  {
    path: 'auth/callback',
    title: 'Accesso',
    loadComponent: () => import('./features/auth/callback').then((m) => m.Callback),
  },
  { path: '', pathMatch: 'full', canActivate: [homeRedirect], children: [] },
  {
    path: '',
    canActivate: [allow()],
    loadComponent: () => import('./layout/shell').then((m) => m.Shell),
    children: [
      {
        path: 'notifiche',
        canDeactivate: [keepWaiting],
        title: 'Notifiche',
        loadComponent: () =>
          import('./features/notifications/notifications').then((m) => m.NotificationsPage),
      },
      {
        path: 'tirocini',
        canDeactivate: [keepWaiting],
        title: 'Tirocini',
        loadComponent: () =>
          import('./features/internships/internships').then((m) => m.Internships),
      },
      {
        path: 'registro',
        canDeactivate: [keepWaiting],
        title: 'Registro presenze',
        canActivate: [allow(...PAGES.myRegister)],
        loadComponent: () => import('./features/register/my-register').then((m) => m.MyRegister),
      },
      {
        path: 'tirocini/:id/registro',
        canDeactivate: [keepWaiting],
        title: 'Registro presenze',
        canActivate: [allow(...PAGES.register)],
        loadComponent: () => import('./features/register/register').then((m) => m.RegisterPage),
      },
      {
        path: 'offerte',
        canDeactivate: [keepWaiting],
        title: 'Offerte formative',
        loadComponent: () => import('./features/offers/offers').then((m) => m.Offers),
      },
      {
        path: 'per-te',
        canDeactivate: [keepWaiting],
        title: 'Offerte per te',
        canActivate: [allow(...PAGES.forYou), feature('recommendations')],
        loadComponent: () =>
          import('./features/trainees/recommendations').then((m) => m.RecommendationsPage),
      },
      {
        path: 'proposte',
        canDeactivate: [keepWaiting],
        title: 'Proposte',
        canActivate: [allow(...PAGES.proposals), feature('proposals')],
        loadComponent: () => import('./features/trainees/proposals').then((m) => m.Proposals),
      },
      {
        path: 'profilo',
        canDeactivate: [keepWaiting],
        title: 'Profilo',
        canActivate: [allow(...PAGES.profile)],
        loadComponent: () => import('./features/trainees/profile').then((m) => m.Profile),
      },
      {
        path: 'tirocinanti',
        canDeactivate: [keepWaiting],
        title: 'Tirocinanti',
        canActivate: [allow(...PAGES.trainees)],
        loadComponent: () => import('./features/trainees/trainees').then((m) => m.Trainees),
      },
      {
        path: 'feedback',
        canDeactivate: [keepWaiting],
        title: 'Feedback',
        canActivate: [allow(...PAGES.feedback), feature('feedback')],
        loadComponent: () => import('./features/internships/feedback').then((m) => m.FeedbackPage),
      },
      {
        path: 'soggetti-ospitanti',
        title: 'Soggetti ospitanti',
        canActivate: [allow(...PAGES.hostOrganizations)],
        canDeactivate: [keepPassword, keepWaiting],
        loadComponent: () =>
          import('./features/admin/host-organizations').then((m) => m.HostOrganizations),
      },
      {
        path: 'impostazioni',
        title: 'Regole e funzioni',
        canActivate: [allow(...PAGES.settings)],
        canDeactivate: [keepWaiting],
        loadComponent: () => import('./features/admin/app-settings').then((m) => m.AppSettingsPage),
      },
      {
        path: 'utenti',
        title: 'Utenti',
        canActivate: [allow(...PAGES.users)],
        canDeactivate: [keepPassword, keepWaiting],
        loadComponent: () => import('./features/admin/users').then((m) => m.Users),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
