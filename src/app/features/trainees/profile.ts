import { Component, inject, linkedSignal, signal, viewChildren } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Api } from '../../core/api';
import { errorMessage } from '../../core/http';
import { Skills, State } from '../../shared/ui';
import { Avatar } from '../../shared/avatar';
import { Button } from '../../shared/button';
import { PageHeader } from '../../shared/page-header';
import { Frozen } from '../../shared/frozen';

/** Skills and promoter tutor of the trainee. */
@Component({
  selector: 'app-profile',
  imports: [Frozen, Avatar, Button, PageHeader, Skills, State],
  template: `
    <app-page-header heading="Profilo" kicker="Il mio tirocinio">
      <p subtitle>Competenze e tutor promotore.</p>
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
                {{ profile.value().email }}
                @if (profile.value().traineeCode) {
                  · codice {{ profile.value().traineeCode }}
                }
              </span>
            </div>
          </div>
          <div class="field">
            <label for="promoterTutor">Il tuo tutor promotore</label>
            <select
              #promoterTutor
              id="promoterTutor"
              class="input"
              aria-describedby="promoterTutor-hint"
              (change)="promoterTutorId.set(promoterTutor.value)"
            >
              <option value="" [selected]="!promoterTutorId()">Non ancora scelto</option>
              @if (promoterTutors.hasValue()) {
                @for (item of promoterTutors.value(); track item.id) {
                  <option [value]="item.id" [selected]="item.id === promoterTutorId()">
                    {{ item.lastName }} {{ item.firstName }}
                  </option>
                }
              }
            </select>
            <p id="promoterTutor-hint" class="hint">
              Attiva il tirocinio dopo il sì del tutor ospitante e può inviarti proposte.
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

  protected readonly profile = rxResource({ stream: () => this.api.myProfile() });
  protected readonly promoterTutors = rxResource({ stream: () => this.api.promoterTutors() });

  private readonly loaded = () => (this.profile.hasValue() ? this.profile.value() : null);
  protected readonly promoterTutorId = linkedSignal(() => this.loaded()?.promoterTutor?.id ?? '');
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
        promoterTutorId: this.promoterTutorId() || null,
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
