import { Component, effect, inject, input, output, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Api } from '../../core/api';
import { Offer } from '../../core/models';
import { State } from '../../shared/ui';
import { OfferCard } from '../offers/offer-card';
import { Button } from '../../shared/button';
import { EmptyState } from '../../shared/empty-state';
import { Icon } from '../../shared/icon';
import { StatusBadge } from '../../shared/status-badge';

const RETRY_MS = 5000;
const MAX_RETRIES = 6;

/** The offers that the AI of the back end finds closest to the skills of a trainee. */
@Component({
  selector: 'app-recommendations',
  styles: `
    .analysis {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
      padding: 32px 16px;
      text-align: center;
    }
    .analysis > app-icon {
      color: var(--ai-ink);
      --icon-size: 36px;
    }
    p {
      margin: 0;
    }
    .score {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 8px;
      padding: 12px;
      border-radius: var(--r);
      background: var(--ai-soft);
    }
    .score progress {
      background: var(--surface);
    }
    .score progress::-webkit-progress-bar {
      background: var(--surface);
    }
    .score .muted {
      color: var(--ink);
    }
    .all {
      grid-column: 1 / -1;
    }
  `,
  imports: [Button, EmptyState, Icon, OfferCard, RouterLink, State, StatusBadge],
  template: `
    <app-state [resource]="result" (retry)="result.reload()" />
    @if (result.hasValue()) {
      @switch (result.value().status) {
        @case ('PENDING') {
          <div class="card analysis" role="status">
            <app-icon name="spark" />
            <p>
              @if (retries() < maxRetries) {
                L’analisi delle competenze è in corso…
              } @else {
                L’analisi richiede più tempo del previsto. Riprova più tardi.
              }
            </p>
          </div>
        }
        @case ('UNAVAILABLE') {
          <div class="card analysis" role="alert">
            <app-icon name="alert" />
            <p>I suggerimenti non sono disponibili in questo momento.</p>
            <button type="button" appButton icon="refresh" (click)="result.reload()">
              Riprova
            </button>
          </div>
        }
        @default {
          <div class="grid">
            @for (item of result.value().items; track item.offer.id) {
              <app-offer-card [offer]="item.offer">
                <div class="score">
                  <app-badge tone="ai">Affinità {{ item.score }}%</app-badge>
                  <progress max="100" [value]="item.score" aria-label="Affinità"></progress>
                  <p>{{ item.explanation }}</p>
                  @if (item.missingSkills.length) {
                    <p class="muted">Da approfondire: {{ item.missingSkills.join(', ') }}</p>
                  }
                </div>
                @if (selectable()) {
                  <div class="actions">
                    <button
                      type="button"
                      appButton="primary"
                      icon="check"
                      (click)="chosen.emit(item.offer)"
                    >
                      Scegli&ngsp;<span class="visually-hidden"
                        >{{ item.offer.title }}, {{ item.offer.hostOrganization.name }}</span
                      >
                    </button>
                  </div>
                }
              </app-offer-card>
            } @empty {
              <app-empty-state
                class="all"
                icon="spark"
                heading="Nessun suggerimento: servono le competenze nel profilo."
              >
                @if (selectable()) {
                  <a appButton="primary" icon="user" routerLink="/profilo">Vai al profilo</a>
                }
              </app-empty-state>
            }
          </div>
        }
      }
    }
  `,
})
export class RecommendationsList {
  private readonly api = inject(Api);

  /** Missing for the logged-in trainee. */
  readonly traineeId = input<string>();
  readonly selectable = input(false);
  readonly chosen = output<Offer>();

  protected readonly maxRetries = MAX_RETRIES;
  protected readonly retries = signal(0);
  protected readonly result = rxResource({
    params: () => ({ traineeId: this.traineeId() }),
    stream: ({ params }) => this.api.recommendations(params.traineeId),
  });

  constructor() {
    // While the back end is still computing, asks again a few times.
    effect((onCleanup) => {
      const pending = this.result.hasValue() && this.result.value().status === 'PENDING';
      if (pending && this.retries() < MAX_RETRIES) {
        const timer = setTimeout(() => {
          this.retries.update((count) => count + 1);
          this.result.reload();
        }, RETRY_MS);
        onCleanup(() => clearTimeout(timer));
      }
    });
  }
}
