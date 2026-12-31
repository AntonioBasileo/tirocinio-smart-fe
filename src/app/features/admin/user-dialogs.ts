import { Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { form, FormField, FormRoot, maxLength, required, validate } from '@angular/forms/signals';
import { tap } from 'rxjs';
import { Api } from '../../core/api';
import { ManagedUser } from '../../core/models';
import { FieldError, requiredText, submission } from '../../shared/forms';
import { Dialog, State } from '../../shared/ui';
import { Button } from '../../shared/button';

/**
 * Takes the access away from a user. The students of a professor, with their open internships, go to
 * another one: the back end says when it is needed.
 */
@Component({
  selector: 'app-deactivate-dialog',
  imports: [Button, Dialog, FieldError, FormField, FormRoot, State],
  template: `
    <app-dialog #dialog heading="Disattivare l’utente?" (closed)="closed.emit()">
      <form class="form" [formRoot]="form">
        <p>
          {{ user().firstName }} {{ user().lastName }} non potrà più accedere e le sue sessioni si
          chiudono. Potrai riattivare l’utente, che dovrà scegliere una nuova password.
        </p>
        @if (isProfessor()) {
          <p>
            Studenti e tirocini aperti passano al sostituto. La riattivazione non li restituisce.
          </p>
          <app-state [resource]="professors" (retry)="professors.reload()" />
          <div class="field">
            <label for="replacement">Professore sostituto</label>
            <select id="replacement" class="input" [formField]="form.replacement">
              <option value="">Nessuno (se non ha studenti né tirocini aperti)</option>
              @for (professor of others(); track professor.id) {
                <option [value]="professor.id">
                  {{ professor.lastName }} {{ professor.firstName }}
                  @if (professor.email) {
                    ({{ professor.email }})
                  }
                </option>
              }
            </select>
            <app-field-error [field]="form.replacement" />
          </div>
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
            appButton="danger"
            icon="x"
            [busy]="form().submitting()"
            [disabled]="form().submitting()"
          >
            Conferma disattivazione
          </button>
        </div>
      </form>
    </app-dialog>
  `,
})
export class DeactivateDialog {
  private readonly api = inject(Api);

  readonly user = input.required<ManagedUser>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly isProfessor = computed(() => this.user().role === 'PROFESSOR');
  protected readonly error = signal('');
  protected readonly professors = rxResource({
    params: () => (this.isProfessor() ? {} : undefined),
    stream: () => this.api.professors(),
  });
  protected readonly others = computed(() =>
    this.professors.hasValue()
      ? this.professors.value().filter((item) => item.id !== this.user().id)
      : [],
  );

  private readonly model = signal({ replacement: '' });
  protected readonly form = form(this.model, {
    submission: submission(
      () =>
        this.api
          .deactivateUser(this.user().id, this.model().replacement || undefined)
          .pipe(tap(() => this.saved.emit())),
      this.error,
    ),
  });
}

/** Deletes a student for good, after the admin has typed their address. */
@Component({
  selector: 'app-erase-dialog',
  imports: [Button, Dialog, FieldError, FormField, FormRoot],
  template: `
    <app-dialog #dialog heading="Eliminare lo studente?" (closed)="closed.emit()">
      <form class="form" [formRoot]="form">
        <p>
          <strong>L’operazione è irreversibile.</strong> Di {{ user().firstName }}
          {{ user().lastName }} si cancellano account, profilo e matricola, tutti i tirocini (anche
          conclusi) con registro, ore approvate e feedback, le proposte e le notifiche.
        </p>
        <div class="field">
          <label for="confirmEmail">Per confermare, scrivi l’email {{ user().email }}</label>
          <input
            id="confirmEmail"
            class="input"
            type="email"
            autocomplete="off"
            [formField]="form.confirmEmail"
          />
          <app-field-error [field]="form.confirmEmail" />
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
            appButton="danger"
            icon="trash"
            [busy]="form().submitting()"
            [disabled]="form().submitting()"
          >
            Elimina definitivamente
          </button>
        </div>
      </form>
    </app-dialog>
  `,
})
export class EraseDialog {
  private readonly api = inject(Api);

  readonly user = input.required<ManagedUser>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly error = signal('');
  private readonly model = signal({ confirmEmail: '' });
  protected readonly form = form(
    this.model,
    (path) => {
      required(path.confirmEmail, { message: 'Scrivi l’email dello studente.' });
      validate(path.confirmEmail, ({ value }) =>
        !value() || value().trim().toLowerCase() === this.user().email.toLowerCase()
          ? undefined
          : { kind: 'mismatch', message: 'L’email non coincide.' },
      );
    },
    {
      submission: submission(
        () =>
          this.api
            .eraseUser(this.user().id, this.model().confirmEmail.trim())
            .pipe(tap(() => this.saved.emit())),
        this.error,
      ),
    },
  );
}

/** Corrects the student number, for example when another student has taken it. */
@Component({
  selector: 'app-student-number-dialog',
  imports: [Button, Dialog, FieldError, FormField, FormRoot],
  template: `
    <app-dialog #dialog heading="Correggi la matricola" (closed)="closed.emit()">
      <form class="form" [formRoot]="form">
        <p class="muted">{{ user().firstName }} {{ user().lastName }} · {{ user().email }}</p>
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
            Salva
          </button>
        </div>
      </form>
    </app-dialog>
  `,
})
export class StudentNumberDialog implements OnInit {
  private readonly api = inject(Api);

  readonly user = input.required<ManagedUser>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly error = signal('');
  private readonly model = signal({ studentNumber: '' });
  protected readonly form = form(
    this.model,
    (path) => {
      requiredText(path.studentNumber, 'Inserisci la matricola.');
      maxLength(path.studentNumber, 20, { message: 'Al massimo 20 caratteri.' });
    },
    {
      submission: submission(
        () =>
          this.api
            .setStudentNumber(this.user().id, this.model().studentNumber.trim())
            .pipe(tap(() => this.saved.emit())),
        this.error,
      ),
    },
  );

  ngOnInit(): void {
    this.model.set({ studentNumber: this.user().studentNumber ?? '' });
  }
}
