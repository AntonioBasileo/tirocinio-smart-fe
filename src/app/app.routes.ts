import { Routes } from '@angular/router';
import { allow, homeRedirect } from './core/auth';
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
        canActivate: [allow('STUDENT')],
        loadComponent: () => import('./features/register/my-register').then((m) => m.MyRegister),
      },
      {
        path: 'tirocini/:id/registro',
        canDeactivate: [keepWaiting],
        title: 'Registro presenze',
        canActivate: [allow('STUDENT', 'PROFESSOR', 'COMPANY')],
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
        canActivate: [allow('STUDENT')],
        loadComponent: () =>
          import('./features/students/recommendations').then((m) => m.RecommendationsPage),
      },
      {
        path: 'proposte',
        canDeactivate: [keepWaiting],
        title: 'Proposte',
        canActivate: [allow('STUDENT', 'PROFESSOR')],
        loadComponent: () => import('./features/students/proposals').then((m) => m.Proposals),
      },
      {
        path: 'profilo',
        canDeactivate: [keepWaiting],
        title: 'Profilo',
        canActivate: [allow('STUDENT')],
        loadComponent: () => import('./features/students/profile').then((m) => m.Profile),
      },
      {
        path: 'studenti',
        canDeactivate: [keepWaiting],
        title: 'Studenti',
        canActivate: [allow('PROFESSOR')],
        loadComponent: () => import('./features/students/students').then((m) => m.Students),
      },
      {
        path: 'feedback',
        canDeactivate: [keepWaiting],
        title: 'Feedback',
        canActivate: [allow('PROFESSOR', 'COMPANY')],
        loadComponent: () => import('./features/internships/feedback').then((m) => m.FeedbackPage),
      },
      {
        path: 'aziende',
        title: 'Aziende',
        canActivate: [allow('ADMIN')],
        canDeactivate: [keepPassword, keepWaiting],
        loadComponent: () => import('./features/admin/companies').then((m) => m.Companies),
      },
      {
        path: 'utenti',
        title: 'Utenti',
        canActivate: [allow('ADMIN')],
        canDeactivate: [keepPassword, keepWaiting],
        loadComponent: () => import('./features/admin/users').then((m) => m.Users),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
