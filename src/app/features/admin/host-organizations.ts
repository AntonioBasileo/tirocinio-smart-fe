import { Component, inject, output, signal, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import {
  email,
  form,
  FormField,
  FormRoot,
  required,
  validate,
  maxLength,
} from '@angular/forms/signals';
import { tap } from 'rxjs';
import { Api } from '../../core/api';
import { errorMessage } from '../../core/http';
import {
  AgreementStatus,
  HostOrganization,
  HostOrganizationWithPassword,
  NewPerson,
  UserWithPassword,
} from '../../core/models';
import { FieldError, requiredText, submission } from '../../shared/forms';
import { ConfirmDialog, Dialog, Pager, State } from '../../shared/ui';
import { HostTutorsDialog } from './host-tutors-dialog';
import { PasswordHolder } from './keep-password';
import { IssuedPassword, TemporaryPasswordDialog } from './temporary-password-dialog';
import { Button } from '../../shared/button';
import { PageHeader } from '../../shared/page-header';
import { StatusBadge } from '../../shared/status-badge';
import { Writes } from '../../core/writes';
import { OAuth } from '../../core/oauth';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

/** New host organization with its first tutor, who gets a temporary password. */
@Component({
  selector: 'app-host-organization-dialog',
  imports: [Button, Dialog, FieldError, FormField, FormRoot],
  template: `
    <app-dialog #dialog heading="Nuovo soggetto ospitante" (closed)="closed.emit()">
      <form class="form" [formRoot]="form">
        <div class="field">
          <label for="name">Ragione sociale</label>
          <input id="name" class="input" autocomplete="off" [formField]="form.name" />
          <app-field-error [field]="form.name" />
        </div>
        <div class="columns">
          <div class="field">
            <label for="vat">Partita IVA</label>
            <input id="vat" class="input" inputmode="numeric" [formField]="form.vatNumber" />
            <app-field-error [field]="form.vatNumber" />
          </div>
          <div class="field">
            <label for="city">Città (facoltativa)</label>
            <input id="city" class="input" [formField]="form.city" />
          </div>
        </div>
        <div class="field">
          <label for="website">Sito web (facoltativo)</label>
          <input id="website" class="input" type="url" [formField]="form.website" />
          <app-field-error [field]="form.website" />
        </div>
        <h3>Primo tutor ospitante</h3>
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
            icon="plus"
            [busy]="form().submitting()"
            [disabled]="form().submitting()"
          >
            Crea soggetto ospitante
          </button>
        </div>
      </form>
    </app-dialog>
  `,
})
export class HostOrganizationDialog {
  private readonly api = inject(Api);

  readonly closed = output<void>();
  readonly saved = output<{ answer: HostOrganizationWithPassword; tutor: NewPerson }>();

  /** The answer, with the password, has not arrived yet. */
  readonly sending = () => this.form().submitting();
  protected readonly error = signal('');
  private readonly model = signal({
    name: '',
    vatNumber: '',
    city: '',
    website: '',
    firstName: '',
    lastName: '',
    email: '',
  });
  protected readonly form = form(
    this.model,
    (path) => {
      requiredText(path.name, 'Inserisci la ragione sociale.');
      maxLength(path.name, 200, { message: 'Al massimo 200 caratteri.' });
      required(path.vatNumber, { message: 'Inserisci la partita IVA.' });
      maxLength(path.vatNumber, 20, { message: 'Al massimo 20 caratteri.' });
      validate(path.vatNumber, ({ value }) =>
        !value() || /^\d{11}$/.test(value())
          ? undefined
          : { kind: 'vat', message: 'La partita IVA ha 11 cifre.' },
      );
      maxLength(path.city, 100, { message: 'Al massimo 100 caratteri.' });
      maxLength(path.website, 200, { message: 'Al massimo 200 caratteri.' });
      // Only web addresses.
      validate(path.website, ({ value }) =>
        !value() || /^https?:\/\//i.test(value())
          ? undefined
          : { kind: 'url', message: 'L’indirizzo deve iniziare con http:// o https://.' },
      );
      requiredText(path.firstName, 'Inserisci il nome.');
      maxLength(path.firstName, 100, { message: 'Al massimo 100 caratteri.' });
      requiredText(path.lastName, 'Inserisci il cognome.');
      maxLength(path.lastName, 100, { message: 'Al massimo 100 caratteri.' });
      required(path.email, { message: 'Inserisci l’email.' });
      maxLength(path.email, 254, { message: 'Al massimo 254 caratteri.' });
      email(path.email, { message: 'L’email non è valida.' });
    },
    { submission: submission(() => this.save(), this.error) },
  );

  private save() {
    const { name, vatNumber, city, website, firstName, lastName, email } = this.model();
    const tutor = { email, firstName, lastName };
    return this.api
      .createHostOrganization({
        name,
        vatNumber,
        city: city.trim() || null,
        website: website.trim() || null,
        description: null,
        tutor,
      })
      .pipe(tap((answer) => this.saved.emit({ answer, tutor })));
  }
}

@Component({
  selector: 'app-host-organizations',
  styles: `
    /* The two of a row have the same width; on the phone the theme makes them fill it. */
    .row-actions > [data-variant] {
      width: 200px;
    }
  `,
  host: { '(window:beforeunload)': 'warn($event)' },
  imports: [
    Button,
    HostOrganizationDialog,
    ConfirmDialog,
    HostTutorsDialog,
    PageHeader,
    Pager,
    State,
    StatusBadge,
    TemporaryPasswordDialog,
  ],
  template: `
    <app-page-header heading="Soggetti ospitanti" kicker="Convenzioni">
      <p subtitle>Le convenzioni attive e disattivate.</p>
      <button type="button" appButton="primary" icon="plus" (click)="creating.set(true)">
        Nuovo soggetto
      </button>
    </app-page-header>
    @if (message()) {
      <p class="notice success" role="status">{{ message() }}</p>
    }
    @if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
    }
    <div class="card flush">
      <div class="filters">
        <label class="visually-hidden" for="filter">Convenzione</label>
        <select #filter id="filter" class="input" (change)="choose($any(filter.value))">
          <option value="">Tutte le convenzioni</option>
          <option value="ACTIVE">Solo attive</option>
          <option value="INACTIVE">Solo disattivate</option>
        </select>
      </div>
      @if (hostOrganizations.hasValue() && hostOrganizations.value().total) {
        <table class="table" aria-label="Soggetti ospitanti">
          <thead>
            <tr>
              <th scope="col">Soggetto ospitante</th>
              <th scope="col">Convenzione</th>
              <th scope="col"><span class="visually-hidden">Azioni</span></th>
            </tr>
          </thead>
          <tbody>
            @for (hostOrganization of hostOrganizations.value().items; track hostOrganization.id) {
              <tr>
                <td class="wide">
                  <strong>{{ hostOrganization.name }}</strong>
                  <div class="muted">
                    P. IVA {{ hostOrganization.vatNumber }} {{ hostOrganization.city }}
                  </div>
                </td>
                <td data-label="Convenzione">
                  @if (hostOrganization.agreementStatus === 'ACTIVE') {
                    <app-badge tone="ok"> Attiva </app-badge>
                  } @else {
                    <app-badge tone="off"> Disattivata </app-badge>
                  }
                </td>
                <td class="row-actions">
                  <button
                    type="button"
                    [appButton]="
                      hostOrganization.agreementStatus === 'ACTIVE' ? 'danger' : 'secondary'
                    "
                    [icon]="hostOrganization.agreementStatus === 'ACTIVE' ? 'x' : 'check'"
                    [disabled]="busy()"
                    (click)="toggle(hostOrganization)"
                  >
                    {{ hostOrganization.agreementStatus === 'ACTIVE' ? 'Disattiva' : 'Attiva' }}
                    <span class="visually-hidden"
                      >la convenzione di {{ hostOrganization.name }}</span
                    >
                  </button>
                  <button
                    type="button"
                    appButton
                    icon="users"
                    (click)="managing.set(hostOrganization)"
                  >
                    Tutor <span class="visually-hidden">di {{ hostOrganization.name }}</span>
                  </button>
                </td>
              </tr>
            }
          </tbody>
        </table>
      }
    </div>
    <app-state
      [resource]="hostOrganizations"
      [empty]="hostOrganizations.hasValue() && !hostOrganizations.value().total"
      emptyText="Nessun soggetto ospitante."
      emptyIcon="building"
      (retry)="hostOrganizations.reload()"
    />
    @if (hostOrganizations.hasValue() && hostOrganizations.value().total) {
      <app-pager [(page)]="page" [total]="hostOrganizations.value().total" [size]="size" />
    }
    @if (creating()) {
      <app-host-organization-dialog (saved)="created($event)" (closed)="creating.set(false)" />
    }
    @if (managing(); as hostOrganization) {
      <app-host-tutors-dialog
        [hostOrganization]="hostOrganization"
        (saved)="tutorAdded($event)"
        (closed)="managing.set(null)"
      />
    }
    @if (issued(); as password) {
      <app-temporary-password-dialog [issued]="password" (closed)="issued.set(null)" />
    }
    @if (deactivating(); as hostOrganization) {
      <app-confirm-dialog
        heading="Disattivare la convenzione?"
        [message]="
          'Le richieste di tirocinio in attesa con ' +
          hostOrganization.name +
          ' verranno eliminate. I tirocini attivi continuano.'
        "
        action="Conferma disattivazione"
        [danger]="true"
        [detail]="
          pending.hasValue()
            ? 'Richieste in attesa in questo momento: ' + pending.value().count + '.'
            : ''
        "
        (answered)="deactivate(hostOrganization, $event)"
      />
    }
  `,
})
export class HostOrganizations implements PasswordHolder {
  private readonly api = inject(Api);
  private readonly newOrganization = viewChild(HostOrganizationDialog);
  private readonly newTutor = viewChild(HostTutorsDialog);
  protected readonly size = 20;
  protected readonly page = signal(0);
  private readonly status = signal<AgreementStatus | ''>('');
  protected readonly hostOrganizations = rxResource({
    params: () => ({ agreementStatus: this.status(), page: this.page(), size: this.size }),
    stream: ({ params }) => this.api.hostOrganizations(params),
  });
  protected readonly creating = signal(false);
  /** The one whose tutors are on screen. */
  protected readonly managing = signal<HostOrganization | null>(null);
  /** The password just generated, dropped when its window closes. */
  protected readonly issued = signal<IssuedPassword | null>(null);
  protected readonly deactivating = signal<HostOrganization | null>(null);
  protected readonly pending = rxResource({
    params: () => this.deactivating()?.id,
    stream: ({ params }) => this.api.hostOrganizationPendingRequests(params),
  });
  protected readonly busy = signal(false);
  constructor() {
    // A window closed after a failure: what was sent may have arrived all the same.
    inject(Writes)
      .stale.pipe(takeUntilDestroyed())
      .subscribe(() => this.hostOrganizations.reload());
  }

  holdsPassword(): boolean {
    return (
      this.issued() !== null || !!this.newOrganization()?.sending() || !!this.newTutor()?.sending()
    );
  }

  private readonly oauth = inject(OAuth);

  /** Reloading or closing the tab asks first, never once signed out. */
  protected warn(event: Event): void {
    if (this.oauth.accessToken && this.holdsPassword()) {
      event.preventDefault();
    }
  }

  protected readonly message = signal('');
  protected readonly error = signal('');

  protected choose(status: AgreementStatus | ''): void {
    this.status.set(status);
    this.page.set(0);
  }

  protected created({
    answer,
    tutor,
  }: {
    answer: HostOrganizationWithPassword;
    tutor: NewPerson;
  }): void {
    this.creating.set(false);
    const { temporaryPassword, expiresAt } = answer;
    this.issue({ user: tutor, temporaryPassword, expiresAt }, 'Soggetto ospitante creato.');
  }

  protected tutorAdded(answer: UserWithPassword): void {
    this.managing.set(null);
    this.issue(answer, 'Tutor aggiunto.');
  }

  private issue(password: IssuedPassword, message: string): void {
    this.error.set('');
    this.issued.set(password);
    this.message.set(message);
    this.hostOrganizations.reload();
  }

  protected toggle(hostOrganization: HostOrganization): void {
    if (hostOrganization.agreementStatus === 'ACTIVE') {
      this.deactivating.set(hostOrganization);
    } else {
      this.setAgreement(hostOrganization, 'ACTIVE');
    }
  }

  protected deactivate(hostOrganization: HostOrganization, confirmed: boolean): void {
    this.deactivating.set(null);
    if (confirmed) {
      this.setAgreement(hostOrganization, 'INACTIVE');
    }
  }

  private setAgreement(hostOrganization: HostOrganization, status: AgreementStatus): void {
    this.busy.set(true);
    this.message.set('');
    this.error.set('');
    this.api.setAgreement(hostOrganization.id, status).subscribe({
      next: () => {
        this.busy.set(false);
        this.message.set(
          `Convenzione di ${hostOrganization.name} ${status === 'ACTIVE' ? 'attivata' : 'disattivata'}.`,
        );
        this.hostOrganizations.reload();
      },
      error: (failure: unknown) => {
        this.busy.set(false);
        this.error.set(errorMessage(failure));
        this.hostOrganizations.reload();
      },
    });
  }
}
