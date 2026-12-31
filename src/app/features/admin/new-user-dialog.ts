import { Component, computed, inject, output, signal, viewChildren } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import {
  email,
  form,
  FormField,
  FormRoot,
  maxLength,
  required,
  validate,
} from '@angular/forms/signals';
import { tap } from 'rxjs';
import { Api } from '../../core/api';
import { DegreeLevel, Role } from '../../core/models';
import { FieldError, requiredText, submission } from '../../shared/forms';
import { Dialog, Skills, State } from '../../shared/ui';
import { IssuedPassword } from './temporary-password-dialog';
import { Button } from '../../shared/button';
import { Icon } from '../../shared/icon';

const STUDENT_EMAIL = /^[^@\s]+@studenti\.unisa\.it$/i;

/** A new student, professor or administrator, who gets a temporary password. */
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
          @if (isStudent()) {
            <span class="muted">Solo indirizzi @studenti.unisa.it</span>
          }
          <app-field-error [field]="form.email" />
        </div>
        @if (isStudent()) {
          <div class="columns">
            <div class="field">
              <label for="studentNumber">Matricola</label>
              <input
                id="studentNumber"
                class="input"
                autocomplete="off"
                [formField]="form.studentNumber"
              />
              <app-field-error [field]="form.studentNumber" />
            </div>
            <div class="field">
              <label for="degreeLevel">Corso di laurea</label>
              <select id="degreeLevel" class="input" [formField]="form.degreeLevel">
                <option value="BACHELOR">Triennale</option>
                <option value="MASTER">Magistrale</option>
              </select>
            </div>
          </div>
          <app-state [resource]="professors" (retry)="professors.reload()" />
          <div class="field">
            <label for="professor">Professore (facoltativo)</label>
            <select id="professor" class="input" [formField]="form.professorId">
              <option value="">Non ancora scelto</option>
              @if (professors.hasValue()) {
                @for (professor of professors.value(); track professor.id) {
                  <option [value]="professor.id">
                    {{ professor.lastName }} {{ professor.firstName }}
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

  readonly closed = output<void>();
  readonly saved = output<IssuedPassword>();

  protected readonly roles = [
    { value: 'STUDENT', label: 'Studente', icon: 'cap' },
    { value: 'PROFESSOR', label: 'Professore', icon: 'user' },
    { value: 'ADMIN', label: 'Admin', icon: 'lock' },
  ] as const;
  /** The answer, with the password, has not arrived yet. */
  readonly sending = () => this.form().submitting();
  protected readonly error = signal('');
  private readonly model = signal({
    role: 'STUDENT' as Exclude<Role, 'COMPANY'>,
    firstName: '',
    lastName: '',
    email: '',
    studentNumber: '',
    degreeLevel: 'BACHELOR' as DegreeLevel,
    professorId: '',
  });
  protected readonly hardSkills = signal<string[]>([]);
  protected readonly softSkills = signal<string[]>([]);
  private readonly skillLists = viewChildren(Skills);
  protected readonly isStudent = computed(() => this.model().role === 'STUDENT');
  protected readonly professors = rxResource({
    params: () => (this.isStudent() ? {} : undefined),
    stream: () => this.api.professors(),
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
      validate(path.email, ({ value, valueOf }) =>
        valueOf(path.role) === 'STUDENT' && value() && !STUDENT_EMAIL.test(value())
          ? { kind: 'domain', message: 'Per uno studente serve l’email @studenti.unisa.it.' }
          : undefined,
      );
      validate(path.studentNumber, ({ value, valueOf }) =>
        valueOf(path.role) === 'STUDENT' && !value().trim()
          ? { kind: 'required', message: 'Inserisci la matricola.' }
          : undefined,
      );
      validate(path.studentNumber, ({ value, valueOf }) =>
        valueOf(path.role) === 'STUDENT' && value().length > 20
          ? { kind: 'maxLength', message: 'Al massimo 20 caratteri.' }
          : undefined,
      );
    },
    { submission: submission(() => this.save(), this.error) },
  );

  private save() {
    this.skillLists().forEach((list) => list.commit());
    const { role, firstName, lastName, email, studentNumber, degreeLevel, professorId } =
      this.model();
    const person = { email, firstName, lastName };
    return this.api
      .createUser(
        role === 'STUDENT'
          ? {
              ...person,
              role,
              studentNumber: studentNumber.trim(),
              degreeLevel,
              professorId: professorId || null,
              hardSkills: this.hardSkills(),
              softSkills: this.softSkills(),
            }
          : { ...person, role },
      )
      .pipe(tap((issued) => this.saved.emit(issued)));
  }
}
