import { Component, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Api } from '../../core/api';
import { TraineeProfile } from '../../core/models';
import { Dialog, Pager, State } from '../../shared/ui';
import { AppConfig } from '../../core/app-config';
import { RecommendationsList } from './recommendations-list';
import { Avatar } from '../../shared/avatar';
import { Button } from '../../shared/button';
import { PageHeader } from '../../shared/page-header';

/** The trainees who chose the logged-in promoter tutor. */
@Component({
  selector: 'app-trainees',
  styles: `
    article {
      display: flex;
      flex-direction: column;
      gap: 14px;
      min-width: 0;
    }
    h2 {
      margin: 0;
    }
    .actions {
      margin-top: auto;
    }
  `,
  imports: [Avatar, Button, Dialog, PageHeader, Pager, RecommendationsList, State],
  template: `
    <app-page-header heading="I tuoi tirocinanti" kicker="Tutor promotore">
      <p subtitle>Per inviare una proposta, scegli un’offerta dalla pagina Offerte.</p>
    </app-page-header>
    <app-state
      [resource]="trainees"
      [empty]="trainees.hasValue() && !trainees.value().total"
      emptyText="Nessun tirocinante ti ha ancora scelto."
      emptyIcon="cap"
      (retry)="trainees.reload()"
    />
    @if (trainees.hasValue()) {
      <div class="grid">
        @for (trainee of trainees.value().items; track trainee.id) {
          <article class="card">
            <div class="who">
              <app-avatar [person]="trainee" />
              <div>
                <h2>{{ trainee.firstName }} {{ trainee.lastName }}</h2>
                <span class="muted">
                  {{ trainee.email }}
                  @if (trainee.traineeCode) {
                    · codice {{ trainee.traineeCode }}
                  }
                </span>
              </div>
            </div>
            <ul class="chips" aria-label="Competenze">
              @for (skill of trainee.hardSkills; track skill) {
                <li class="chip">{{ skill }}</li>
              }
              @for (skill of trainee.softSkills; track skill) {
                <li class="chip soft-skill">{{ skill }}</li>
              }
            </ul>
            @if (config.features().recommendations) {
              <div class="actions">
                <button type="button" appButton icon="spark" (click)="selected.set(trainee)">
                  Offerte suggerite dall’IA&ngsp;<span class="visually-hidden"
                    >per {{ trainee.firstName }} {{ trainee.lastName }}</span
                  >
                </button>
              </div>
            }
          </article>
        }
      </div>
      <app-pager [(page)]="page" [total]="trainees.value().total" [size]="size" />
    }
    @if (config.features().recommendations && selected(); as trainee) {
      <app-dialog
        [heading]="'Suggerimenti per ' + trainee.firstName + ' ' + trainee.lastName"
        (closed)="selected.set(null)"
      >
        <app-recommendations [traineeId]="trainee.id" />
      </app-dialog>
    }
  `,
})
export class Trainees {
  private readonly api = inject(Api);
  protected readonly config = inject(AppConfig);
  protected readonly size = 12;
  protected readonly page = signal(0);
  protected readonly trainees = rxResource({
    params: () => this.page(),
    stream: ({ params }) => this.api.trainees({ page: params, size: this.size }),
  });
  protected readonly selected = signal<TraineeProfile | null>(null);
}
