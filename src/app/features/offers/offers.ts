import { Component, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Api } from '../../core/api';
import { Offer } from '../../core/models';
import { canManageOffers } from '../../core/permissions';
import { Session } from '../../core/session';
import { Pager, State } from '../../shared/ui';
import { OfferCard } from './offer-card';
import { HoursDialog, OfferDialog, ProposeDialog } from './offer-dialogs';
import { RequestOffer } from './request-offer';
import { Button } from '../../shared/button';
import { Icon } from '../../shared/icon';
import { PageHeader } from '../../shared/page-header';
import { Writes } from '../../core/writes';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

const PAGE_SIZE = 12;

@Component({
  selector: 'app-offers',
  styles: `
    .toolbar {
      margin-bottom: 18px;
    }
    .filters {
      border: 0;
      border-radius: var(--card-r);
    }
  `,
  imports: [
    Button,
    HoursDialog,
    Icon,
    OfferCard,
    OfferDialog,
    PageHeader,
    Pager,
    ProposeDialog,
    RequestOffer,
    State,
  ],
  template: `
    <app-page-header heading="Offerte formative" kicker="Aziende convenzionate">
      @if (role === 'ADMIN') {
        <button
          type="button"
          appButton
          icon="clock"
          [disabled]="!defaults.hasValue()"
          (click)="hours.set(true)"
        >
          Monte ore predefinito
        </button>
      }
      @if (canManage) {
        <button
          type="button"
          appButton="primary"
          icon="plus"
          [disabled]="!defaults.hasValue()"
          (click)="edit(null)"
        >
          Nuova offerta
        </button>
      }
    </app-page-header>

    <div class="card flush toolbar" role="search">
      <div class="filters">
        <div class="control search">
          <label class="visually-hidden" for="q">Cerca</label>
          <app-icon name="search" />
          <input
            #q
            id="q"
            class="input"
            type="search"
            maxlength="100"
            placeholder="Titolo, azienda o competenza"
            (input)="search.set(q.value)"
          />
        </div>
        <label class="visually-hidden" for="level">Corso di laurea</label>
        <select #level id="level" class="input" (change)="degreeLevel.set(level.value)">
          <option value="">Tutti i corsi</option>
          <option value="BACHELOR">Triennale</option>
          <option value="MASTER">Magistrale</option>
        </select>
      </div>
    </div>

    @if (message()) {
      <p class="notice success" role="status">{{ message() }}</p>
    }
    <app-state
      [resource]="offers"
      [empty]="offers.hasValue() && !offers.value().total"
      emptyText="Nessuna offerta trovata."
      emptyIcon="offer"
      (retry)="offers.reload()"
    />
    @if (offers.hasValue()) {
      <div class="grid">
        @for (offer of offers.value().items; track offer.id) {
          <app-offer-card [offer]="offer">
            <div class="actions">
              @if (role === 'STUDENT') {
                <button
                  type="button"
                  appButton="primary"
                  icon="check"
                  (click)="choosing.set(offer)"
                >
                  Scegli&ngsp;<span class="visually-hidden"
                    >{{ offer.title }}, {{ offer.company.name }}</span
                  >
                </button>
              }
              @if (role === 'PROFESSOR') {
                <button type="button" appButton icon="send" (click)="proposing.set(offer)">
                  Proponi a uno studente&ngsp;<span class="visually-hidden"
                    >: {{ offer.title }}, {{ offer.company.name }}</span
                  >
                </button>
              }
              @if (canManage) {
                <button
                  type="button"
                  appButton
                  icon="pencil"
                  [disabled]="!defaults.hasValue()"
                  (click)="edit(offer)"
                >
                  Modifica&ngsp;<span class="visually-hidden"
                    >{{ offer.title }}, {{ offer.company.name }}</span
                  >
                </button>
              }
            </div>
          </app-offer-card>
        }
      </div>
      <app-pager [(page)]="page" [total]="offers.value().total" [size]="size" />
    }

    @if (editing() !== undefined && defaults.hasValue()) {
      <app-offer-dialog
        [offer]="editing() ?? null"
        [defaults]="defaults.value()"
        (saved)="afterSave('Offerta salvata.')"
        (closed)="editing.set(undefined)"
      />
    }
    @if (hours() && defaults.hasValue()) {
      <app-hours-dialog
        [defaults]="defaults.value()"
        (saved)="afterSave('Monte ore predefinito salvato.')"
        (closed)="hours.set(false)"
      />
    }
    @if (proposing(); as offer) {
      <app-propose-dialog
        [offer]="offer"
        (sent)="afterSave('Proposta inviata.')"
        (closed)="proposing.set(null)"
      />
    }
    @if (choosing(); as offer) {
      <app-request-offer [offer]="offer" (closed)="choosing.set(null)" />
    }
  `,
})
export class Offers {
  private readonly api = inject(Api);

  protected readonly role = inject(Session).user()!.role;
  protected readonly canManage = canManageOffers(this.role);
  protected readonly size = PAGE_SIZE;

  protected readonly search = signal('');
  protected readonly degreeLevel = signal('');
  /** Back to the first page when the filters change. */
  protected readonly page = linkedSignal(() => {
    this.search();
    this.degreeLevel();
    return 0;
  });
  protected readonly offers = rxResource({
    params: () => ({
      q: this.search(),
      degreeLevel: this.degreeLevel(),
      page: this.page(),
      size: PAGE_SIZE,
    }),
    stream: ({ params }) => this.api.offers(params),
  });
  protected readonly defaults = rxResource({ stream: () => this.api.hourDefaults() });

  /** Undefined while the dialog is closed, null for a new offer. */
  protected readonly editing = signal<Offer | null | undefined>(undefined);
  protected readonly hours = signal(false);
  protected readonly proposing = signal<Offer | null>(null);
  protected readonly choosing = signal<Offer | null>(null);
  protected readonly message = signal('');

  constructor() {
    // A window closed after a failure: what was sent may have arrived all the same.
    inject(Writes)
      .stale.pipe(takeUntilDestroyed())
      .subscribe(() => {
        this.offers.reload();
        this.defaults.reload();
      });
  }

  protected edit(offer: Offer | null): void {
    this.message.set('');
    this.editing.set(offer);
  }

  protected afterSave(message: string): void {
    this.editing.set(undefined);
    this.hours.set(false);
    this.proposing.set(null);
    this.message.set(message);
    this.offers.reload();
    this.defaults.reload();
  }
}
