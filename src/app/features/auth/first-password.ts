import { afterNextRender, Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import {
  email,
  form,
  FormField,
  FormRoot,
  maxLength,
  minLength,
  required,
  validate,
} from '@angular/forms/signals';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DEMO_LOGIN } from '../../app.config';
import { Session } from '../../core/session';
import { FieldError, submission } from '../../shared/forms';
import { Button } from '../../shared/button';
import { Icon } from '../../shared/icon';
import { Logo } from '../../shared/logo';
import { OrganizationMark } from '../../shared/organization-mark';

/**
 * Who has a temporary password chooses their own. After «Accedi» the email and the temporary password
 * are already known, only in memory; otherwise, as from «Primo accesso» or after a reload, they are
 * asked here.
 */
@Component({
  selector: 'app-first-password',
  imports: [Button, FieldError, FormField, FormRoot, Icon, Logo, OrganizationMark, RouterLink],
  template: `
    <main class="auth">
      <div class="card">
        <app-logo [size]="48" />
        <app-organization />
        <h1 #title tabindex="-1">Scegli la tua password</h1>
        <p class="muted">
          @if (access) {
            Quella che hai usato è provvisoria: per continuare scegline una tua, di almeno 8
            caratteri.
          } @else {
            Scrivi la tua email e la password provvisoria che ti ha dato l’amministratore, poi
            scegline una tua, di almeno 8 caratteri.
          }
        </p>
        <form class="form" [formRoot]="form">
          @if (access) {
            <!-- So that a password manager knows whose the new password is. -->
            <input
              class="visually-hidden"
              autocomplete="username"
              readonly
              tabindex="-1"
              aria-hidden="true"
              [value]="access.email"
            />
          } @else {
            <div class="field">
              <label for="email">Email</label>
              <div class="control">
                <app-icon name="mail" />
                <input
                  id="email"
                  class="input"
                  type="email"
                  autocomplete="username"
                  [formField]="form.email"
                />
              </div>
              <app-field-error [field]="form.email" />
            </div>
            <div class="field">
              <label for="temporary">Password provvisoria</label>
              <div class="control">
                <app-icon name="key" />
                <input
                  id="temporary"
                  class="input"
                  type="password"
                  autocomplete="current-password"
                  [formField]="form.temporaryPassword"
                />
              </div>
              <app-field-error [field]="form.temporaryPassword" />
            </div>
          }
          <div class="field">
            <label for="password">Nuova password</label>
            <div class="control">
              <app-icon name="lock" />
              <input
                id="password"
                class="input"
                type="password"
                autocomplete="new-password"
                [formField]="form.password"
              />
            </div>
            <app-field-error [field]="form.password" />
          </div>
          <div class="field">
            <label for="repeat">Ripeti la nuova password</label>
            <div class="control">
              <app-icon name="lock" />
              <input
                id="repeat"
                class="input"
                type="password"
                autocomplete="new-password"
                [formField]="form.repeat"
              />
            </div>
            <app-field-error [field]="form.repeat" />
          </div>
          @if (error()) {
            <p class="error" role="alert">{{ error() }}</p>
          }
          <button
            type="submit"
            appButton="primary"
            icon="check"
            [busy]="form().submitting()"
            [disabled]="form().submitting()"
          >
            Salva e accedi
          </button>
        </form>
        <a
          appButton="ghost"
          icon="arrow-left"
          routerLink="/accedi"
          [queryParams]="{ next: access ? null : next }"
        >
          Torna all’accesso
        </a>
      </div>
    </main>
  `,
})
export class FirstPassword {
  private readonly session = inject(Session);
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');
  protected readonly access = this.session.takeFirstAccess();
  protected readonly next = inject(ActivatedRoute).snapshot.queryParamMap.get('next');
  protected readonly error = signal('');
  /** The demo fills the form in with one of its accounts. */
  private readonly sample = inject(DEMO_LOGIN, { optional: true })?.firstAccess;

  private readonly model = signal({
    email: this.access?.email ?? this.sample?.email ?? '',
    temporaryPassword: this.access?.temporaryPassword ?? this.sample?.temporaryPassword ?? '',
    password: '',
    repeat: '',
  });
  protected readonly form = form(
    this.model,
    (path) => {
      required(path.email, { message: 'Inserisci l’email.' });
      maxLength(path.email, 254, { message: 'Al massimo 254 caratteri.' });
      email(path.email, { message: 'L’email non è valida.' });
      required(path.temporaryPassword, { message: 'Inserisci la password provvisoria.' });
      maxLength(path.temporaryPassword, 128, { message: 'Al massimo 128 caratteri.' });
      required(path.password, { message: 'Inserisci la nuova password.' });
      minLength(path.password, 8, { message: 'Almeno 8 caratteri.' });
      maxLength(path.password, 128, { message: 'Al massimo 128 caratteri.' });
      validate(path.password, ({ value, valueOf }) =>
        value() && value() === valueOf(path.temporaryPassword)
          ? { kind: 'same', message: 'Scegli una password diversa da quella provvisoria.' }
          : undefined,
      );
      required(path.repeat, { message: 'Ripeti la nuova password.' });
      validate(path.repeat, ({ value, valueOf }) =>
        value() && value() !== valueOf(path.password)
          ? { kind: 'match', message: 'Le password non coincidono.' }
          : undefined,
      );
    },
    {
      submission: submission(() => {
        const { email, temporaryPassword, password } = this.model();
        const next = this.access ? this.access.next : this.next;
        return this.session.firstPassword({ email, temporaryPassword, next }, password);
      }, this.error),
    },
  );

  constructor() {
    // The button that led here is gone: the focus goes to the title, as on the inner pages.
    afterNextRender(() => this.title().nativeElement.focus());
  }
}
