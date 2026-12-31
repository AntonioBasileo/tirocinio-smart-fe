import { Component, inject, linkedSignal, signal, viewChildren } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Api } from '../../core/api';
import { errorMessage } from '../../core/http';
import { LEVELS } from '../../shared/format';
import { Skills, State } from '../../shared/ui';
import { Avatar } from '../../shared/avatar';
import { Button } from '../../shared/button';
import { PageHeader } from '../../shared/page-header';
import { Frozen } from '../../shared/frozen';

/** Skills and professor of the student. */
@Component({
  selector: 'app-profile',
  imports: [Frozen, Avatar, Button, PageHeader, Skills, State],
  template: `
    <app-page-header heading="Profilo" kicker="Il mio tirocinio">
      <p subtitle>Competenze e professore: da qui nascono i suggerimenti.</p>
    </app-page-header>
    <app-state [resource]="profile" (retry)="profile.reload()" />
    @if (profile.hasValue()) {
      <app-frozen [locked]="saving()">
        <form class="card form" (submit)="save($event)">
          <div class="who">
            <app-avatar [person]="profile.value()" />
            <div>
              <strong>{{ profile.value().firstName }} {{ profile.value().lastName }}</strong>
              <span class="muted">
                {{ profile.value().email }} · matricola {{ profile.value().studentNumber }} ·
                {{ levels[profile.value().degreeLevel] }}
              </span>
            </div>
          </div>
          <div class="field">
            <label for="professor">Professore con cui fare il tirocinio</label>
            <select
              #professor
              id="professor"
              class="input"
              aria-describedby="professor-hint"
              (change)="professorId.set(professor.value)"
            >
              <option value="" [selected]="!professorId()">Non ancora scelto</option>
              @if (professors.hasValue()) {
                @for (item of professors.value(); track item.id) {
                  <option [value]="item.id" [selected]="item.id === professorId()">
                    {{ item.lastName }} {{ item.firstName }}
                  </option>
                }
              }
            </select>
            <p id="professor-hint" class="hint">
              Approva la tua richiesta di tirocinio e può inviarti proposte.
            </p>
          </div>
          <app-skills label="Hard skill" inputId="hard" [(skills)]="hardSkills" />
          <app-skills label="Soft skill" inputId="soft" [(skills)]="softSkills" />
          <div role="status">
            @if (saved()) {
              <p class="notice success">Profilo salvato.</p>
            }
          </div>
          @if (error()) {
            <p class="error" role="alert">{{ error() }}</p>
          }
          <div class="actions">
            <button
              type="submit"
              appButton="primary"
              icon="check"
              [busy]="saving()"
              [disabled]="saving()"
            >
              Salva
            </button>
          </div>
        </form>
      </app-frozen>
    }
  `,
  styles: `
    .card {
      max-width: 640px;
    }
    [role='status']:empty {
      display: none;
    }
  `,
})
export class Profile {
  private readonly api = inject(Api);
  protected readonly levels = LEVELS;

  protected readonly profile = rxResource({ stream: () => this.api.myProfile() });
  protected readonly professors = rxResource({ stream: () => this.api.professors() });

  private readonly loaded = () => (this.profile.hasValue() ? this.profile.value() : null);
  protected readonly professorId = linkedSignal(() => this.loaded()?.professor?.id ?? '');
  protected readonly hardSkills = linkedSignal(() => this.loaded()?.hardSkills ?? []);
  protected readonly softSkills = linkedSignal(() => this.loaded()?.softSkills ?? []);

  private readonly skillLists = viewChildren(Skills);

  protected readonly saving = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal('');

  protected save(event: Event): void {
    event.preventDefault();
    this.saving.set(true);
    this.saved.set(false);
    this.error.set('');
    this.skillLists().forEach((list) => list.commit());
    this.api
      .saveProfile({
        professorId: this.professorId() || null,
        hardSkills: this.hardSkills(),
        softSkills: this.softSkills(),
      })
      .subscribe({
        next: (profile) => {
          this.profile.set(profile);
          this.saving.set(false);
          this.saved.set(true);
        },
        error: (failure: unknown) => {
          this.saving.set(false);
          this.error.set(errorMessage(failure));
        },
      });
  }
}
