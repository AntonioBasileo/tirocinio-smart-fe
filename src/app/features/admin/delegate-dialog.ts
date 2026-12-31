import { Component, inject, input, output, signal } from '@angular/core';
import { email, form, FormField, FormRoot, maxLength, required } from '@angular/forms/signals';
import { catchError, tap, throwError } from 'rxjs';
import { Api } from '../../core/api';
import { errorCode, Refusal } from '../../core/http';
import { Company, CompanyWithPassword } from '../../core/models';
import { FieldError, requiredText, submission } from '../../shared/forms';
import { Dialog } from '../../shared/ui';
import { Button } from '../../shared/button';

/** Another person takes the place of the delegate of a company, and gets a temporary password. */
@Component({
  selector: 'app-delegate-dialog',
  imports: [Button, Dialog, FieldError, FormField, FormRoot],
  template: `
    <app-dialog #dialog heading="Sostituisci il delegato" (closed)="closed.emit()">
      <form class="form" [formRoot]="form">
        <p>
          {{ company().delegate.firstName }} {{ company().delegate.lastName }}, delegato di
          {{ company().name }}, perde subito l’accesso. Finché la nuova persona non entra e sceglie
          la sua password, nessuno può agire per l’azienda.
        </p>
        <div class="columns">
          <div class="field">
            <label for="firstName">Nome</label>
            <input id="firstName" class="input" autocomplete="off" [formField]="form.firstName" />
            <app-field-error [field]="form.firstName" />
          </div>
          <div class="field">
            <label for="lastName">Cognome</label>
            <input id="lastName" class="input" autocomplete="off" [formField]="form.lastName" />
            <app-field-error [field]="form.lastName" />
          </div>
        </div>
        <div class="field">
          <label for="email">Email</label>
          <input
            id="email"
            class="input"
            type="email"
            autocomplete="off"
            [formField]="form.email"
          />
          <app-field-error [field]="form.email" />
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
            icon="swap"
            [busy]="form().submitting()"
            [disabled]="form().submitting()"
          >
            Conferma sostituzione
          </button>
        </div>
      </form>
    </app-dialog>
  `,
})
export class DelegateDialog {
  private readonly api = inject(Api);

  readonly company = input.required<Company>();
  readonly closed = output<void>();
  readonly saved = output<CompanyWithPassword>();
  /** What is on screen is no longer true. */
  readonly outdated = output<void>();

  /** The answer, with the password, has not arrived yet. */
  readonly sending = () => this.form().submitting();
  protected readonly error = signal('');
  private readonly model = signal({ firstName: '', lastName: '', email: '' });
  protected readonly form = form(
    this.model,
    (path) => {
      requiredText(path.firstName, 'Inserisci il nome.');
      maxLength(path.firstName, 100, { message: 'Al massimo 100 caratteri.' });
      requiredText(path.lastName, 'Inserisci il cognome.');
      maxLength(path.lastName, 100, { message: 'Al massimo 100 caratteri.' });
      required(path.email, { message: 'Inserisci l’email.' });
      maxLength(path.email, 254, { message: 'Al massimo 254 caratteri.' });
      email(path.email, { message: 'L’email non è valida.' });
    },
    {
      submission: submission(
        () =>
          this.api.replaceDelegate(this.company().id, this.model()).pipe(
            tap((answer) => this.saved.emit(answer)),
            catchError((failure: unknown) => {
              if (errorCode(failure) !== 'DELEGATE_REPLACED') {
                return throwError(() => failure);
              }
              this.outdated.emit();
              return throwError(
                () =>
                  new Refusal(
                    'Il delegato è appena stato sostituito da un’altra richiesta. ' +
                      'Chiudi e controlla chi è ora.',
                  ),
              );
            }),
          ),
        this.error,
      ),
    },
  );
}
