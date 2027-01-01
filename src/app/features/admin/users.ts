import { DatePipe } from '@angular/common';
import { Component, computed, inject, linkedSignal, signal, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Observable } from 'rxjs';
import { Api } from '../../core/api';
import { errorMessage } from '../../core/http';
import { ManagedUser, Role, UserWithPassword } from '../../core/models';
import { Session } from '../../core/session';
import { ROLES } from '../../shared/format';
import { keepFocus } from '../../shared/keep-focus';
import { ConfirmDialog, Pager, State } from '../../shared/ui';
import { PasswordHolder } from './keep-password';
import { NewUserDialog } from './new-user-dialog';
import { IssuedPassword, TemporaryPasswordDialog } from './temporary-password-dialog';
import { DeactivateDialog, EraseDialog, TraineeCodeDialog } from './user-dialogs';
import { Avatar } from '../../shared/avatar';
import { Button, IconButton } from '../../shared/button';
import { Icon } from '../../shared/icon';
import { PageHeader } from '../../shared/page-header';
import { StatusBadge } from '../../shared/status-badge';
import { Writes } from '../../core/writes';
import { OAuth } from '../../core/oauth';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

@Component({
  selector: 'app-users',
  host: { '(window:beforeunload)': 'warn($event)' },
  styles: `
    .filters select {
      max-width: 220px;
    }
  `,
  imports: [
    Avatar,
    Button,
    ConfirmDialog,
    DatePipe,
    DeactivateDialog,
    EraseDialog,
    Icon,
    IconButton,
    NewUserDialog,
    PageHeader,
    Pager,
    State,
    StatusBadge,
    TraineeCodeDialog,
    TemporaryPasswordDialog,
  ],
  template: `
    <app-page-header heading="Utenti" kicker="Amministrazione">
      <p subtitle>Gli account si creano solo qui, con una password provvisoria.</p>
      <button type="button" appButton="primary" icon="plus" (click)="creating.set(true)">
        Nuovo utente
      </button>
    </app-page-header>
    @if (message()) {
      <p class="notice success" role="status">{{ message() }}</p>
    }
    @if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
    }
    <div class="card flush">
      <div class="filters" role="search">
        <div class="control search">
          <label class="visually-hidden" for="user-search">Cerca utenti</label>
          <app-icon name="search" />
          <input
            #query
            id="user-search"
            class="input"
            type="search"
            maxlength="100"
            placeholder="Nome, cognome, email o codice"
            (input)="search.set(query.value)"
          />
        </div>
        <label class="visually-hidden" for="role-filter">Ruolo</label>
        <select #filter id="role-filter" class="input" (change)="choose($any(filter.value))">
          <option value="">Tutti i ruoli</option>
          @for (item of roleList; track item[0]) {
            <option [value]="item[0]">{{ item[1] }}</option>
          }
        </select>
      </div>
      @if (users.hasValue() && users.value().total) {
        <table class="table" aria-label="Utenti">
          <thead>
            <tr>
              <th scope="col">Utente</th>
              <th scope="col">Ruolo</th>
              <th scope="col">Stato</th>
              <th scope="col"><span class="visually-hidden">Azioni</span></th>
            </tr>
          </thead>
          <tbody>
            @for (user of users.value().items; track user.id) {
              <tr>
                <td class="wide">
                  <div class="who">
                    <app-avatar [person]="user" />
                    <div>
                      <strong>{{ user.firstName }} {{ user.lastName }}</strong>
                      <span class="muted">{{ user.email }}</span>
                      @if (user.traineeCode) {
                        <span class="muted">Codice {{ user.traineeCode }}</span>
                      }
                      @if (user.hostOrganizationName) {
                        <span class="muted">{{ user.hostOrganizationName }}</span>
                      }
                    </div>
                  </div>
                </td>
                <td data-label="Ruolo">{{ roles[user.role] }}</td>
                <td data-label="Stato">
                  @if (user.status === 'DISABLED') {
                    <app-badge tone="off">Disattivato</app-badge>
                  } @else if (!user.mustChangePassword) {
                    <app-badge tone="ok">Attivo</app-badge>
                  } @else if (isExpired(user)) {
                    <app-badge tone="no">Password provvisoria scaduta</app-badge>
                  } @else {
                    <div>
                      <app-badge tone="wait">Password provvisoria</app-badge>
                      <div class="muted">
                        Fino al {{ user.temporaryPasswordExpiresAt | date: 'd MMM y' }}
                      </div>
                    </div>
                  }
                </td>
                <td class="row-actions">
                  @if (user.role === 'TRAINEE') {
                    <button
                      type="button"
                      appIconButton
                      icon="pencil"
                      [label]="'Codice identificativo di ' + user.email"
                      (click)="numbering.set(user)"
                    ></button>
                  }
                  @if (withoutOrganization(user)) {
                    <span class="muted">Senza soggetto ospitante</span>
                  } @else if (user.status === 'DISABLED') {
                    <button
                      type="button"
                      appButton
                      icon="refresh"
                      [disabled]="busy()"
                      (click)="reactivate(user)"
                    >
                      Riattiva <span class="visually-hidden">{{ user.email }}</span>
                    </button>
                  } @else if (canDeactivate(user)) {
                    <button
                      type="button"
                      appIconButton="danger"
                      icon="x"
                      [label]="'Disattiva ' + user.email"
                      (click)="deactivating.set(user)"
                    ></button>
                  }
                  @if (user.status !== 'DISABLED' && user.id !== me) {
                    <button
                      type="button"
                      appIconButton
                      icon="key"
                      [label]="'Nuova password per ' + user.email"
                      [disabled]="busy()"
                      (click)="resetting.set(user)"
                    ></button>
                  }
                  @if (user.role === 'TRAINEE') {
                    <button
                      type="button"
                      appIconButton="danger"
                      icon="trash"
                      [label]="'Elimina ' + user.email"
                      (click)="erasing.set(user)"
                    ></button>
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
      }
    </div>
    <app-state
      [resource]="users"
      [empty]="users.hasValue() && !users.value().total"
      emptyText="Nessun utente."
      [emptyHint]="search() ? 'Controlla come hai scritto la ricerca.' : ''"
      emptyIcon="users"
      (retry)="users.reload()"
    />
    @if (users.hasValue() && users.value().total) {
      <app-pager [(page)]="page" [total]="users.value().total" [size]="size" />
    }
    @if (creating()) {
      <app-new-user-dialog (saved)="created($event)" (closed)="creating.set(false)" />
    }
    @if (resetting(); as user) {
      <app-confirm-dialog
        heading="Generare una nuova password?"
        [message]="
          'La password attuale di ' +
          user.firstName +
          ' ' +
          user.lastName +
          ' smette di valere e la persona viene disconnessa ovunque.'
        "
        action="Genera password provvisoria"
        (answered)="reset(user, $event)"
      />
    }
    <!-- One window for each password: the next one opens when this one is closed. -->
    @for (password of shown(); track password) {
      <app-temporary-password-dialog
        [issued]="password"
        [waiting]="waiting().length > 1"
        (closed)="shownAndGone(password)"
      />
    }
    @if (deactivating(); as user) {
      <app-deactivate-dialog
        [user]="user"
        (saved)="deactivated(user, $event)"
        (closed)="deactivating.set(null)"
      />
    }
    @if (erasing(); as user) {
      <app-erase-dialog
        [user]="user"
        (saved)="changed('Tirocinante eliminato.')"
        (closed)="erasing.set(null)"
      />
    }
    @if (numbering(); as user) {
      <app-trainee-code-dialog
        [user]="user"
        (saved)="changed('Codice identificativo aggiornato.')"
        (closed)="numbering.set(null)"
      />
    }
  `,
})
export class Users implements PasswordHolder {
  private readonly api = inject(Api);
  private readonly newUser = viewChild(NewUserDialog);
  protected readonly roles = ROLES;
  protected readonly roleList = Object.entries(ROLES);
  protected readonly size = 20;
  /** Back to the first page when the search changes. */
  protected readonly page = linkedSignal(() => {
    this.search();
    return 0;
  });
  private readonly role = signal<Role | ''>('');
  protected readonly search = signal('');
  protected readonly users = rxResource({
    params: () => ({ q: this.search(), role: this.role(), page: this.page(), size: this.size }),
    stream: ({ params }) => this.api.users(params),
  });
  private readonly keepFocus = keepFocus(this.users.isLoading);
  protected readonly creating = signal(false);
  protected readonly resetting = signal<ManagedUser | null>(null);
  /**
   * The passwords just generated, each dropped when its window closes. One that arrives while
   * another is on screen waits for it, so that neither gets lost.
   */
  protected readonly waiting = signal<IssuedPassword[]>([]);
  protected readonly shown = computed(() => this.waiting().slice(0, 1));
  protected readonly issued = computed(() => this.waiting()[0] ?? null);
  protected readonly deactivating = signal<ManagedUser | null>(null);
  protected readonly erasing = signal<ManagedUser | null>(null);
  protected readonly numbering = signal<ManagedUser | null>(null);
  protected readonly busy = signal(false);
  protected readonly me = inject(Session).user()?.id;
  protected readonly message = signal('');
  protected readonly error = signal('');

  constructor() {
    // A window closed after a failure: what was sent may have arrived all the same.
    inject(Writes)
      .stale.pipe(takeUntilDestroyed())
      .subscribe(() => this.users.reload());
  }

  holdsPassword(): boolean {
    return this.busy() || this.waiting().length > 0 || !!this.newUser()?.sending();
  }

  private readonly oauth = inject(OAuth);

  /** Reloading or closing the tab asks first, never once signed out. */
  protected warn(event: Event): void {
    if (this.oauth.accessToken && this.holdsPassword()) {
      event.preventDefault();
    }
  }

  protected choose(role: Role | ''): void {
    this.role.set(role);
    this.page.set(0);
  }

  protected created(issued: IssuedPassword): void {
    this.creating.set(false);
    this.keep(issued);
    this.done(`Utente creato: ${issued.user.email}.`);
  }

  protected isExpired({ temporaryPasswordExpiresAt: end }: ManagedUser): boolean {
    return !!end && Date.parse(end) <= Date.now();
  }

  /** Trainees are erased instead. */
  protected canDeactivate(user: ManagedUser): boolean {
    return user.id !== this.me && user.role !== 'TRAINEE';
  }

  /** A host tutor left without an organization cannot come back. */
  protected withoutOrganization(user: ManagedUser): boolean {
    return user.role === 'HOST_TUTOR' && user.status === 'DISABLED' && !user.hostOrganizationId;
  }

  protected deactivated(user: ManagedUser, deleted: boolean): void {
    this.changed(
      deleted
        ? `Account cancellato, perché non era mai entrato: l’email ${user.email} è di nuovo libera.`
        : `Utente disattivato: ${user.email}.`,
    );
  }

  protected changed(message: string): void {
    this.deactivating.set(null);
    this.erasing.set(null);
    this.numbering.set(null);
    this.done(message);
  }

  protected shownAndGone(password: IssuedPassword): void {
    this.waiting.update((all) => all.filter((other) => other !== password));
  }

  private keep(password: IssuedPassword): void {
    this.waiting.update((all) => [...all, password]);
  }

  /** What follows a change, without touching the windows that may be open. */
  private done(message: string): void {
    this.error.set('');
    this.message.set(message);
    this.keepFocus();
    this.users.reload();
  }

  protected reactivate(user: ManagedUser): void {
    this.issue(this.api.reactivateUser(user.id), `Utente riattivato: ${user.email}.`);
  }

  protected reset(user: ManagedUser, confirmed: boolean): void {
    this.resetting.set(null);
    if (confirmed) {
      this.issue(this.api.temporaryPassword(user.id), `Nuova password per ${user.email}.`);
    }
  }

  private issue(request: Observable<UserWithPassword>, message: string): void {
    this.message.set('');
    this.error.set('');
    this.busy.set(true);
    request.subscribe({
      next: (issued) => {
        this.busy.set(false);
        this.keep(issued);
        this.done(message);
      },
      error: (failure: unknown) => {
        this.busy.set(false);
        this.error.set(errorMessage(failure));
        this.users.reload();
      },
    });
  }
}
