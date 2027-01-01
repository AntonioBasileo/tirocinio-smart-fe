import { Component, inject, input, output, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { email, form, FormField, FormRoot, maxLength, required } from '@angular/forms/signals';
import { tap } from 'rxjs';
import { Api } from '../../core/api';
import { HostOrganization, ManagedUser, UserWithPassword } from '../../core/models';
import { Writes } from '../../core/writes';
import { Button } from '../../shared/button';
import { FieldError, requiredText, submission } from '../../shared/forms';
import { StatusBadge } from '../../shared/status-badge';
import { Dialog, State } from '../../shared/ui';

/**
 * The tutors of a host organization, and a new one, who gets a temporary password. Deactivating one
 * and giving out a new password are done from the page of the users.
 */
@Component({
  selector: 'app-host-tutors-dialog',
  imports: [Button, Dialog, FieldError, FormField, FormRoot, State, StatusBadge],
  styles: `
    ul {
      display: flex;
      flex-direction: column;
      gap: 10px;
      margin: 0 0 16px;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      overflow-wrap: anywhere;
    }
  `,
  template: `
    <app-dialog
      #dialog
      heading="Tutor ospitanti"
      [subtitle]="hostOrganization().name"
      (closed)="closed.emit()"
    >
      <app-state
        [resource]="tutors"
        [empty]="tutors.hasValue() && !tutors.value().length"
        emptyText="Nessun tutor: aggiungine uno."
        emptyIcon="user"
        (retry)="tutors.reload()"
      />
      @if (tutors.hasValue() && tutors.value().length) {
        <ul aria-label="Tutor del soggetto ospitante">
          @for (tutor of tutors.value(); track tutor.id) {
            <li>
              <div>
                <strong>{{ tutor.firstName }} {{ tutor.lastName }}</strong>
                <div class="muted">{{ tutor.email }}</div>
              </div>
              @if (tutor.status === 'DISABLED') {
                <app-badge tone="off">Disattivato</app-badge>
              } @else if (!tutor.mustChangePassword) {
                <app-badge tone="ok">Attivo</app-badge>
              } @else if (isExpired(tutor)) {
                <app-badge tone="no">Password provvisoria scaduta</app-badge>
              } @else {
                <app-badge tone="wait">Password provvisoria</app-badge>
              }
            </li>
          }
        </ul>
        <p class="hint">Per disattivare un tutor o dargli una nuova password vai a «Utenti».</p>
      }
      <form class="form" [formRoot]="form">
        <h3>Aggiungi un tutor</h3>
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
            Chiudi
          </button>
          <button
            type="submit"
            appButton="primary"
            icon="plus"
            [busy]="form().submitting()"
            [disabled]="form().submitting()"
          >
            Aggiungi tutor
          </button>
        </div>
      </form>
    </app-dialog>
  `,
})
export class HostTutorsDialog {
  private readonly api = inject(Api);

  readonly hostOrganization = input.required<HostOrganization>();
  readonly closed = output<void>();
  readonly saved = output<UserWithPassword>();

  /** The answer, with the password, has not arrived yet. */
  readonly sending = () => this.form().submitting();
  protected readonly error = signal('');
  protected readonly tutors = rxResource({
    params: () => this.hostOrganization().id,
    stream: ({ params }) => this.api.hostTutors(params),
  });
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
          this.api
            .addHostTutor(this.hostOrganization().id, this.model())
            .pipe(tap((answer) => this.saved.emit(answer))),
        this.error,
      ),
    },
  );

  constructor() {
    // An addition whose answer was lost may have arrived: the list tells.
    inject(Writes)
      .stale.pipe(takeUntilDestroyed())
      .subscribe(() => this.tutors.reload());
  }

  protected isExpired({ temporaryPasswordExpiresAt: end }: ManagedUser): boolean {
    return !!end && Date.parse(end) <= Date.now();
  }
}
