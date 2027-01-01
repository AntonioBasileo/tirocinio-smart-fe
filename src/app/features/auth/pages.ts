import { NgComponentOutlet } from '@angular/common';
import { afterNextRender, Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { email, form, FormField, FormRoot, maxLength, required } from '@angular/forms/signals';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, from, throwError } from 'rxjs';
import { DEMO_LOGIN, DemoLoginForm } from '../../app.config';
import { errorCode } from '../../core/http';
import { Session } from '../../core/session';
import { FieldError, submission } from '../../shared/forms';
import { Button } from '../../shared/button';
import { Icon } from '../../shared/icon';
import { Logo } from '../../shared/logo';
import { OrganizationMark } from '../../shared/organization-mark';

@Component({
  selector: 'app-login',
  imports: [
    Button,
    FieldError,
    FormField,
    FormRoot,
    Icon,
    Logo,
    OrganizationMark,
    NgComponentOutlet,
  ],
  template: `
    <main class="auth">
      <div class="card">
        <app-logo [size]="48" />
        <app-organization />
        <div>
          <p class="kicker">Gestione dei tirocini</p>
          <h1 #title tabindex="-1">Accedi ai tuoi tirocini</h1>
        </div>
        @if (refused) {
          <p class="error" role="alert">
            Richiesta di accesso rifiutata: l’applicazione non è configurata correttamente.
          </p>
        }
        @if (session.notice()) {
          <p class="notice" role="status">{{ session.notice() }}</p>
        }
        @if (demo) {
          <ng-container *ngComponentOutlet="demo.beforeForm; inputs: { login: demoForm }" />
        }
        <form class="form" [formRoot]="form">
          <div class="field">
            <label for="email">Email</label>
            <div class="control">
              <app-icon name="mail" />
              <input
                id="email"
                class="input"
                type="email"
                autocomplete="username"
                placeholder="nome@example.com"
                [formField]="form.email"
              />
            </div>
            <app-field-error [field]="form.email" />
          </div>
          <div class="field">
            <label for="password">Password</label>
            <div class="control">
              <app-icon name="lock" />
              <input
                id="password"
                class="input"
                type="password"
                autocomplete="current-password"
                [formField]="form.password"
              />
            </div>
            <app-field-error [field]="form.password" />
          </div>
          @if (error()) {
            <p class="error" role="alert">{{ error() }}</p>
          }
          <button
            type="submit"
            appButton="primary"
            [busy]="form().submitting()"
            [disabled]="form().submitting()"
          >
            Accedi
          </button>
        </form>
        <p class="muted">Password dimenticata? Contatta l’amministratore.</p>
        <section aria-labelledby="first-title">
          <h2 id="first-title">
            Non hai ancora effettuato il primo accesso? Clicca su <span>«Primo accesso»</span>
          </h2>
          <p class="muted" id="first-about">
            Entri con la password provvisoria e ne scegli una tua.
          </p>
          <button
            type="button"
            appButton="ghost"
            icon="key"
            aria-describedby="first-about"
            (click)="firstAccess()"
          >
            Primo accesso
          </button>
        </section>
      </div>
    </main>
  `,
  styles: `
    section {
      display: grid;
      gap: 8px;
      padding-top: 14px;
      border-top: 1px solid var(--line-strong);
      text-align: center;
    }
    h2 {
      margin: 0;
      font-size: 15px;
      text-wrap: balance;
    }
    h2 span {
      white-space: nowrap;
    }
    section p {
      margin: 0;
    }
    section button {
      border: 1px dashed var(--accent-ink);
    }
  `,
})
export class Login {
  protected readonly session = inject(Session);
  private readonly router = inject(Router);
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');
  private readonly query = inject(ActivatedRoute).snapshot.queryParamMap;
  protected readonly refused = this.query.get('error') === 'AUTHORIZATION_REFUSED';
  protected readonly demo = inject(DEMO_LOGIN, { optional: true });
  protected readonly demoForm: DemoLoginForm = {
    email: () => this.model().email,
    fill: (address, password) => {
      this.error.set('');
      this.model.set({ email: address, password });
    },
  };
  protected readonly error = signal('');

  private readonly model = signal({ email: '', password: '' });
  protected readonly form = form(
    this.model,
    (path) => {
      required(path.email, { message: 'Inserisci l’email.' });
      maxLength(path.email, 254, { message: 'Al massimo 254 caratteri.' });
      email(path.email, { message: 'L’email non è valida.' });
      required(path.password, { message: 'Inserisci la password.' });
      maxLength(path.password, 128, { message: 'Al massimo 128 caratteri.' });
    },
    {
      submission: submission(
        () => this.login(this.model().email, this.model().password),
        this.error,
      ),
    },
  );

  constructor() {
    // Coming from another page, not opening the application, the focus goes to the title.
    if (this.router.navigated) {
      afterNextRender(() => this.title().nativeElement.focus());
    }
  }

  /** The `next` of the address is kept, to go on afterwards where the user was going. */
  protected firstAccess(): void {
    this.router.navigate(['/cambia-password'], { queryParams: { next: this.query.get('next') } });
  }

  private login(address: string, password: string) {
    const next = this.query.get('next');
    return this.session.login(address, password, next).pipe(
      catchError((failure: unknown) => {
        if (errorCode(failure) !== 'PASSWORD_CHANGE_REQUIRED') {
          return throwError(() => failure);
        }
        // Only in memory: never in the address or in the storage.
        this.session.keepFirstAccess({ email: address, temporaryPassword: password, next });
        return from(this.router.navigateByUrl('/cambia-password'));
      }),
    );
  }
}
