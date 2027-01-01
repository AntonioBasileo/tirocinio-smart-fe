import { Component, computed, inject, output, signal, viewChildren } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { email, form, FormField, FormRoot, maxLength, required } from '@angular/forms/signals';
import { tap } from 'rxjs';
import { Api } from '../../core/api';
import { AppConfig } from '../../core/app-config';
import { traineeCodeRules } from '../../core/input-rules';
import { Role } from '../../core/models';
import { FieldError, requiredText, submission } from '../../shared/forms';
import { Dialog, Skills, State } from '../../shared/ui';
import { IssuedPassword } from './temporary-password-dialog';
import { Button } from '../../shared/button';
import { Icon } from '../../shared/icon';

/** A new trainee, promoter tutor or administrator, who gets a temporary password. */
@Component({
  selector: 'app-new-user-dialog',
  imports: [Button, Dialog, FieldError, FormField, FormRoot, Icon, Skills, State],
  template: `
    <app-dialog
      #dialog
      heading="Nuovo utente"
      subtitle="Riceve una password provvisoria, che vedrai una sola volta."
      (closed)="closed.emit()"
    >
      <form class="form" [formRoot]="form">
        <fieldset id="role" class="segmented">
          <legend>Ruolo</legend>
          @for (role of roles; track role.value) {
            <label>
              <input type="radio" [value]="role.value" [formField]="form.role" />
              <span><app-icon [name]="role.icon" />{{ role.label }}</span>
            </label>
          }
        </fieldset>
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
        @if (isTrainee()) {
          <div class="field">
            <label for="traineeCode">
              Codice identificativo
              @if (!config.rules().traineeCodeRequired) {
                (facoltativo)
              }
            </label>
            <input
              id="traineeCode"
              class="input"
              autocomplete="off"
              [formField]="form.traineeCode"
            />
            <app-field-error [field]="form.traineeCode" />
          </div>
          <app-state [resource]="promoterTutors" (retry)="promoterTutors.reload()" />
          <div class="field">
            <label for="promoterTutor">Tutor promotore (facoltativo)</label>
            <select id="promoterTutor" class="input" [formField]="form.promoterTutorId">
              <option value="">Non ancora scelto</option>
              @if (promoterTutors.hasValue()) {
                @for (promoterTutor of promoterTutors.value(); track promoterTutor.id) {
                  <option [value]="promoterTutor.id">
                    {{ promoterTutor.lastName }} {{ promoterTutor.firstName }}
                  </option>
                }
              }
            </select>
          </div>
          <app-skills label="Hard skill" inputId="hard" [(skills)]="hardSkills" />
          <app-skills label="Soft skill" inputId="soft" [(skills)]="softSkills" />
        }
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
            icon="plus"
            [busy]="form().submitting()"
            [disabled]="form().submitting()"
          >
            Crea utente
          </button>
        </div>
      </form>
    </app-dialog>
  `,
})
export class NewUserDialog {
  private readonly api = inject(Api);
  protected readonly config = inject(AppConfig);

  readonly closed = output<void>();
  readonly saved = output<IssuedPassword>();

  protected readonly roles = [
    { value: 'TRAINEE', label: 'Tirocinante', icon: 'cap' },
    { value: 'PROMOTER_TUTOR', label: 'Tutor promotore', icon: 'user' },
    { value: 'ADMIN', label: 'Admin', icon: 'lock' },
  ] as const;
  /** The answer, with the password, has not arrived yet. */
  readonly sending = () => this.form().submitting();
  protected readonly error = signal('');
  private readonly model = signal({
    role: 'TRAINEE' as Exclude<Role, 'HOST_TUTOR'>,
    firstName: '',
    lastName: '',
    email: '',
    traineeCode: '',
    promoterTutorId: '',
  });
  protected readonly hardSkills = signal<string[]>([]);
  protected readonly softSkills = signal<string[]>([]);
  private readonly skillLists = viewChildren(Skills);
  protected readonly isTrainee = computed(() => this.model().role === 'TRAINEE');
  protected readonly promoterTutors = rxResource({
    params: () => (this.isTrainee() ? {} : undefined),
    stream: () => this.api.promoterTutors(),
  });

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
      traineeCodeRules(
        path.traineeCode,
        () => this.config.rules().traineeCodeRequired,
        () => this.isTrainee(),
      );
    },
    { submission: submission(() => this.save(), this.error) },
  );

  private save() {
    this.skillLists().forEach((list) => list.commit());
    const { role, firstName, lastName, email, traineeCode, promoterTutorId } = this.model();
    const person = { email, firstName, lastName };
    return this.api
      .createUser(
        role === 'TRAINEE'
          ? {
              ...person,
              role,
              traineeCode: traineeCode.trim() || null,
              promoterTutorId: promoterTutorId || null,
              hardSkills: this.hardSkills(),
              softSkills: this.softSkills(),
            }
          : { ...person, role },
      )
      .pipe(tap((issued) => this.saved.emit(issued)));
  }
}
