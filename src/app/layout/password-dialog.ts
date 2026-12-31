import { Component, inject, output, signal } from '@angular/core';
import {
  form,
  FormField,
  FormRoot,
  minLength,
  required,
  validate,
  maxLength,
} from '@angular/forms/signals';
import { tap } from 'rxjs';
import { Session } from '../core/session';
import { FieldError, submission } from '../shared/forms';
import { Dialog } from '../shared/ui';
import { Button } from '../shared/button';

@Component({
  selector: 'app-password-dialog',
  imports: [Button, Dialog, FieldError, FormField, FormRoot],
  template: `
    <app-dialog #dialog heading="Cambia password" (closed)="closed.emit()">
      @if (done()) {
        <p class="notice success" role="status">Password cambiata.</p>
      } @else {
        <form class="form" [formRoot]="form">
          <div class="field">
            <label for="current">Password attuale</label>
            <input
              id="current"
              class="input"
              type="password"
              autocomplete="current-password"
              [formField]="form.current"
            />
            <app-field-error [field]="form.current" />
          </div>
          <div class="field">
            <label for="new">Nuova password (almeno 8 caratteri)</label>
            <input
              id="new"
              class="input"
              type="password"
              autocomplete="new-password"
              [formField]="form.password"
            />
            <app-field-error [field]="form.password" />
          </div>
          <div class="field">
            <label for="repeat">Ripeti la nuova password</label>
            <input
              id="repeat"
              class="input"
              type="password"
              autocomplete="new-password"
              [formField]="form.repeat"
            />
            <app-field-error [field]="form.repeat" />
          </div>
          @if (error()) {
            <p class="error" role="alert">{{ error() }}</p>
          }
          <div class="window-foot">
            <button type="button" appButton [disabled]="dialog.locked()" (click)="dialog.close()">
              Annulla
            </button>
            <button
              type="submit"
              appButton="primary"
              icon="check"
              [busy]="form().submitting()"
              [disabled]="form().submitting()"
            >
              Cambia
            </button>
          </div>
        </form>
      }
    </app-dialog>
  `,
})
export class PasswordDialog {
  private readonly session = inject(Session);

  readonly closed = output<void>();

  protected readonly done = signal(false);
  protected readonly error = signal('');
  private readonly model = signal({ current: '', password: '', repeat: '' });
  protected readonly form = form(
    this.model,
    (path) => {
      required(path.current, { message: 'Inserisci la password attuale.' });
      maxLength(path.current, 128, { message: 'Al massimo 128 caratteri.' });
      required(path.password, { message: 'Inserisci la nuova password.' });
      maxLength(path.password, 128, { message: 'Al massimo 128 caratteri.' });
      minLength(path.password, 8, { message: 'Almeno 8 caratteri.' });
      required(path.repeat, { message: 'Ripeti la nuova password.' });
      validate(path.repeat, ({ value, valueOf }) =>
        value() && value() !== valueOf(path.password)
          ? { kind: 'match', message: 'Le password non coincidono.' }
          : undefined,
      );
    },
    {
      submission: submission(
        () =>
          this.session
            .changePassword(this.model().current, this.model().password)
            .pipe(tap(() => this.done.set(true))),
        this.error,
      ),
    },
  );
}
