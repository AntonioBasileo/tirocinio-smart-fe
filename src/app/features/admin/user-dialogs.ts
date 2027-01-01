import { Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { form, FormField, FormRoot, required, validate } from '@angular/forms/signals';
import { Observable, map, tap } from 'rxjs';
import { Api } from '../../core/api';
import { AppConfig } from '../../core/app-config';
import { traineeCodeRules } from '../../core/input-rules';
import { ManagedUser, PromoterTutorChoice } from '../../core/models';
import { FieldError, submission } from '../../shared/forms';
import { Dialog, State } from '../../shared/ui';
import { Button } from '../../shared/button';

/**
 * Takes the access away from a user. The trainees of a promoter tutor, and the offers of a host
 * tutor, go to another one: the back end says when it is needed.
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
        @if (needsReplacement()) {
          @if (isPromoter()) {
            <p>
              Tirocinanti e tirocini aperti passano al sostituto. La riattivazione non li
              restituisce.
            </p>
          } @else {
            <p>
              Le sue offerte, con richieste e tirocini, passano al sostituto. La riattivazione non
              le restituisce.
            </p>
            <p class="notice warning">Se non è mai entrato, l’account viene cancellato.</p>
          }
          <app-state [resource]="candidates" (retry)="candidates.reload()" />
          <div class="field">
            <label for="replacement">{{
              isPromoter() ? 'Tutor promotore sostituto' : 'Tutor ospitante sostituto'
            }}</label>
            <select id="replacement" class="input" [formField]="form.replacement">
              <option value="">
                {{
                  isPromoter()
                    ? 'Nessuno (se non ha tirocinanti né tirocini aperti)'
                    : 'Nessuno (se non ha offerte)'
                }}
              </option>
              @for (other of others(); track other.id) {
                <option [value]="other.id">
                  {{ other.lastName }} {{ other.firstName }}
                  @if (other.email) {
                    ({{ other.email }})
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
  /** True if the account has been deleted instead of deactivated. */
  readonly saved = output<boolean>();

  protected readonly isPromoter = computed(() => this.user().role === 'PROMOTER_TUTOR');
  protected readonly needsReplacement = computed(
    () => this.isPromoter() || (this.user().role === 'HOST_TUTOR' && !!this.organizationId()),
  );
  private readonly organizationId = computed(() => this.user().hostOrganizationId);
  protected readonly error = signal('');
  /** The active tutors of the same kind, and for a host tutor of the same organization. */
  protected readonly candidates = rxResource({
    params: () =>
      this.needsReplacement()
        ? { organization: this.isPromoter() ? null : this.organizationId() }
        : undefined,
    stream: ({ params }): Observable<PromoterTutorChoice[]> =>
      params.organization
        ? this.api
            .hostTutors(params.organization)
            .pipe(map((all) => all.filter(({ status }) => status === 'ACTIVE')))
        : this.api.promoterTutors(),
  });
  protected readonly others = computed(() =>
    this.candidates.hasValue()
      ? this.candidates.value().filter((item) => item.id !== this.user().id)
      : [],
  );

  private readonly model = signal({ replacement: '' });
  protected readonly form = form(this.model, {
    submission: submission(() => {
      const { replacement } = this.model();
      const key = this.isPromoter() ? 'replacementPromoterTutorId' : 'replacementHostTutorId';
      return this.api
        .deactivateUser(this.user().id, replacement ? { [key]: replacement } : {})
        .pipe(tap((user) => this.saved.emit(!user)));
    }, this.error),
  });
}

/** Deletes a trainee for good, after the admin has typed their address. */
@Component({
  selector: 'app-erase-dialog',
  imports: [Button, Dialog, FieldError, FormField, FormRoot],
  template: `
    <app-dialog #dialog heading="Eliminare il tirocinante?" (closed)="closed.emit()">
      <form class="form" [formRoot]="form">
        <p>
          <strong>L’operazione è irreversibile.</strong> Di {{ user().firstName }}
          {{ user().lastName }} si cancellano account, profilo e codice identificativo, tutti i
          tirocini (anche conclusi) con registro, ore approvate e feedback, le proposte e le
          notifiche.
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
      required(path.confirmEmail, { message: 'Scrivi l’email del tirocinante.' });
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

/** Gives, changes or takes away the code of a trainee. */
@Component({
  selector: 'app-trainee-code-dialog',
  imports: [Button, Dialog, FieldError, FormField, FormRoot],
  template: `
    <app-dialog #dialog heading="Codice identificativo" (closed)="closed.emit()">
      <form class="form" [formRoot]="form">
        <p class="muted">{{ user().firstName }} {{ user().lastName }} · {{ user().email }}</p>
        <div class="field">
          <label for="traineeCode">
            Codice
            @if (!config.rules().traineeCodeRequired) {
              (facoltativo)
            }
          </label>
          <input
            id="traineeCode"
            class="input"
            autocomplete="off"
            aria-describedby="traineeCode-hint"
            [formField]="form.traineeCode"
          />
          <p id="traineeCode-hint" class="hint">
            {{
              config.rules().traineeCodeRequired
                ? 'Il codice è obbligatorio.'
                : 'Lascialo vuoto per toglierlo.'
            }}
          </p>
          <app-field-error [field]="form.traineeCode" />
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
export class TraineeCodeDialog implements OnInit {
  private readonly api = inject(Api);
  protected readonly config = inject(AppConfig);

  readonly user = input.required<ManagedUser>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly error = signal('');
  private readonly model = signal({ traineeCode: '' });
  protected readonly form = form(
    this.model,
    (path) => traineeCodeRules(path.traineeCode, () => this.config.rules().traineeCodeRequired),
    {
      submission: submission(
        () =>
          this.api
            .setTraineeCode(this.user().id, this.model().traineeCode.trim() || null)
            .pipe(tap(() => this.saved.emit())),
        this.error,
      ),
    },
  );

  ngOnInit(): void {
    this.config.reload();
    this.model.set({ traineeCode: this.user().traineeCode ?? '' });
  }
}
