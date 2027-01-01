import { Component, input } from '@angular/core';
import { Offer } from '../../core/models';
import { Icon } from '../../shared/icon';
import { StatusBadge } from '../../shared/status-badge';

/** The data of an offer, with the actions of whoever shows it as content. */
@Component({
  selector: 'app-offer-card',
  imports: [Icon, StatusBadge],
  template: `
    <div>
      <h2>{{ offer().title }}</h2>
      <p class="hostOrganization muted">
        <app-icon name="building" />
        <span>
          {{ offer().hostOrganization.name }}
          @if (offer().location) {
            · {{ offer().location }}
          }
        </span>
      </p>
      <p class="muted">Tutor: {{ offer().hostTutor.firstName }} {{ offer().hostTutor.lastName }}</p>
    </div>
    <div class="tags">
      <span class="tag"
        >{{ offer().requiredHours }} {{ offer().requiredHours === 1 ? 'ora' : 'ore' }}</span
      >
      @if (offer().status === 'CLOSED') {
        <app-badge tone="off">Chiusa</app-badge>
      }
    </div>
    <p>{{ offer().description }}</p>
    <ul class="chips" aria-label="Competenze richieste">
      @for (skill of offer().hardSkills; track skill) {
        <li class="chip">{{ skill }}</li>
      }
      @for (skill of offer().softSkills; track skill) {
        <li class="chip soft-skill">{{ skill }}</li>
      }
    </ul>
    <ng-content />
  `,
  host: { class: 'card' },
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-width: 0;
    }
    .hostOrganization {
      display: flex;
      align-items: center;
      gap: 6px;
      --icon-size: 16px;
    }
    p {
      margin: 0;
    }
  `,
})
export class OfferCard {
  readonly offer = input.required<Offer>();
}
