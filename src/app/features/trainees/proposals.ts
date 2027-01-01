import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Api } from '../../core/api';
import { Offer } from '../../core/models';
import { Session } from '../../core/session';
import { State } from '../../shared/ui';
import { OfferCard } from '../offers/offer-card';
import { RequestOffer } from '../offers/request-offer';
import { Button } from '../../shared/button';
import { PageHeader } from '../../shared/page-header';

/** The offers proposed by the promoter tutor: received by the trainee, sent by the promoter tutor. */
@Component({
  selector: 'app-proposals',
  imports: [Button, DatePipe, OfferCard, PageHeader, RequestOffer, State],
  template: `
    <app-page-header heading="Proposte" kicker="Offerte">
      @if (isTrainee) {
        <p subtitle>Le offerte che ti ha proposto il tutor promotore.</p>
      } @else {
        <p subtitle>Le offerte che hai proposto ai tuoi tirocinanti.</p>
      }
    </app-page-header>
    <app-state
      [resource]="proposals"
      [empty]="proposals.hasValue() && !proposals.value().length"
      emptyText="Non ci sono ancora proposte."
      emptyIcon="send"
      (retry)="proposals.reload()"
    />
    @if (proposals.hasValue()) {
      <div class="grid">
        @for (proposal of proposals.value(); track proposal.id) {
          <app-offer-card [offer]="proposal.offer">
            <div class="notice">
              <strong>
                @if (isTrainee) {
                  Da {{ proposal.promoterTutor.firstName }}
                  {{ proposal.promoterTutor.lastName }}
                } @else {
                  Per {{ proposal.trainee.firstName }} {{ proposal.trainee.lastName }}
                }
              </strong>
              · {{ proposal.createdAt | date: 'd MMM y' }}
              @if (proposal.message) {
                <p>{{ proposal.message }}</p>
              }
            </div>
            @if (isTrainee) {
              <div class="actions">
                <button
                  type="button"
                  appButton="primary"
                  icon="check"
                  (click)="choosing.set(proposal.offer)"
                >
                  Scegli&ngsp;<span class="visually-hidden"
                    >{{ proposal.offer.title }}, {{ proposal.offer.hostOrganization.name }}</span
                  >
                </button>
              </div>
            }
          </app-offer-card>
        }
      </div>
    }
    @if (choosing(); as offer) {
      <app-request-offer [offer]="offer" (closed)="choosing.set(null)" />
    }
  `,
})
export class Proposals {
  private readonly api = inject(Api);
  protected readonly isTrainee = inject(Session).user()?.role === 'TRAINEE';
  protected readonly proposals = rxResource({ stream: () => this.api.proposals() });
  protected readonly choosing = signal<Offer | null>(null);
}
