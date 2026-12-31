import { Component, signal } from '@angular/core';
import { Offer } from '../../core/models';
import { RequestOffer } from '../offers/request-offer';
import { RecommendationsList } from './recommendations-list';
import { PageHeader } from '../../shared/page-header';

@Component({
  selector: 'app-recommendations-page',
  imports: [PageHeader, RecommendationsList, RequestOffer],
  template: `
    <app-page-header heading="Offerte per te" kicker="Suggerimenti" ai>
      <p subtitle>
        Scelte in base alle tue hard e soft skill. Controlla sempre i dettagli dell’offerta.
      </p>
    </app-page-header>
    <app-recommendations [selectable]="true" (chosen)="choosing.set($event)" />
    @if (choosing(); as offer) {
      <app-request-offer [offer]="offer" (closed)="choosing.set(null)" />
    }
  `,
})
export class RecommendationsPage {
  protected readonly choosing = signal<Offer | null>(null);
}
