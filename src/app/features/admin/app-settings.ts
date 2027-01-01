import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { form, FormField, FormRoot, validate } from '@angular/forms/signals';
import { tap } from 'rxjs';
import { Api } from '../../core/api';
import { AppConfig, DEFAULT_CONFIG } from '../../core/app-config';
import { errorCode } from '../../core/http';
import { AppSettings } from '../../core/models';
import { Button } from '../../shared/button';
import { submission } from '../../shared/forms';
import { Frozen } from '../../shared/frozen';
import { PageHeader } from '../../shared/page-header';
import { State } from '../../shared/ui';

const EMPTY: AppSettings = { version: 0, ...DEFAULT_CONFIG };

const between = (min: number, max: number, value: number | null) =>
  value === null || (Number.isInteger(value) && value >= min && value <= max)
    ? undefined
    : { kind: 'range', message: `Scrivi un numero intero da ${min} a ${max}, o lascia vuoto.` };

/** The features and the rules of the installation, saved all together. */
@Component({
  selector: 'app-app-settings',
  imports: [Button, FormField, FormRoot, Frozen, PageHeader, State],
  template: `
    <app-page-header heading="Regole e funzioni" kicker="Amministrazione">
      <p subtitle>Valgono per tutti, dalla richiesta successiva al salvataggio.</p>
    </app-page-header>
    <app-state [resource]="settings" (retry)="settings.reload()" />
    <div role="status">
      @if (saved()) {
        <p class="notice success">Impostazioni salvate.</p>
      }
    </div>
    @if (notice(); as text) {
      <p class="error" role="alert">{{ text }}</p>
    }
    @if (settings.hasValue()) {
      <form [formRoot]="form">
        <app-frozen [locked]="form().submitting() || settings.isLoading()">
          <div class="card form">
            <fieldset>
              <legend>Funzioni</legend>
              <p class="hint">
                Una funzione spenta sparisce dai menu. Ciò che è già stato scritto non si cancella e
                torna quando la riaccendi.
              </p>
              <label class="check">
                <input type="checkbox" [formField]="form.features.feedback" />
                <span>Feedback sui tirocinanti</span>
              </label>
              <label class="check">
                <input type="checkbox" [formField]="form.features.proposals" />
                <span>Proposte di offerte ai tirocinanti</span>
              </label>
              <label class="check">
                <input type="checkbox" [formField]="form.features.recommendations" />
                <span>Offerte suggerite dall’IA</span>
              </label>
            </fieldset>
            <fieldset>
              <legend>Regole</legend>
              <p class="hint">
                Valgono da ora in poi: le giornate e i tirocinanti già inseriti restano validi.
              </p>
              <label class="check">
                <input type="checkbox" [formField]="form.rules.traineeCodeRequired" />
                <span>Il codice identificativo del tirocinante è obbligatorio</span>
              </label>
              <label class="check">
                <input type="checkbox" [formField]="form.rules.registerWeekendsAllowed" />
                <span>Si possono registrare giornate di sabato e di domenica</span>
              </label>
              <div class="field">
                <label for="maxHours">Massimo di ore al giorno nel registro</label>
                <input
                  id="maxHours"
                  class="input"
                  type="number"
                  inputmode="numeric"
                  aria-describedby="maxHours-hint"
                  [formField]="form.rules.registerMaxHoursPerDay"
                />
                <p id="maxHours-hint" class="hint">Da 1 a 24. Vuoto: nessun limite.</p>
                @if (form.rules.registerMaxHoursPerDay().errors()[0]; as problem) {
                  <p class="error" role="alert">{{ problem.message }}</p>
                }
              </div>
              <div class="field">
                <label for="deadline">Giorni per inserire una giornata svolta</label>
                <input
                  id="deadline"
                  class="input"
                  type="number"
                  inputmode="numeric"
                  aria-describedby="deadline-hint"
                  [formField]="form.rules.registerEntryDeadlineDays"
                />
                <p id="deadline-hint" class="hint">
                  Da 0 (solo il giorno stesso) a 365, contando anche sabati e festivi. Vuoto: nessun
                  termine.
                </p>
                @if (form.rules.registerEntryDeadlineDays().errors()[0]; as problem) {
                  <p class="error" role="alert">{{ problem.message }}</p>
                }
              </div>
            </fieldset>
            <div class="actions">
              <button
                type="submit"
                appButton="primary"
                icon="check"
                [busy]="form().submitting()"
                [disabled]="form().submitting() || settings.isLoading()"
              >
                Salva
              </button>
            </div>
          </div>
        </app-frozen>
      </form>
    }
  `,
  styles: `
    .card {
      max-width: 640px;
    }
    fieldset {
      display: grid;
      gap: 12px;
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
    }
    legend {
      margin-bottom: 8px;
      font: 600 20px/1.3 var(--font-display);
    }
    .check {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 32px;
    }
    .check input {
      flex: none;
      width: 20px;
      height: 20px;
      accent-color: var(--primary);
    }
    .field .input {
      max-width: 200px;
    }
    [role='status']:empty {
      display: none;
    }
  `,
})
export class AppSettingsPage {
  private readonly api = inject(Api);
  private readonly config = inject(AppConfig);

  protected readonly settings = rxResource({ stream: () => this.api.appSettings() });
  private readonly model = linkedSignal<AppSettings>(() =>
    structuredClone(this.settings.hasValue() ? this.settings.value() : EMPTY),
  );
  protected readonly saved = signal(false);
  protected readonly error = signal('');
  /** The last save was refused because another admin had saved. */
  private readonly conflict = signal(false);
  /** What is said of the new values follows their reading, which may also fail. */
  protected readonly notice = computed(() => {
    const error = this.error();
    if (!error || !this.conflict()) {
      return error;
    }
    if (this.settings.isLoading()) {
      return `${error} Rileggo i valori.`;
    }
    return this.settings.hasValue()
      ? `${error} Qui ora ci sono i valori nuovi: ripeti la modifica.`
      : error;
  });

  protected readonly form = form(
    this.model,
    (path) => {
      validate(path.rules.registerMaxHoursPerDay, ({ value }) => between(1, 24, value()));
      validate(path.rules.registerEntryDeadlineDays, ({ value }) => between(0, 365, value()));
    },
    {
      submission: submission(() => {
        this.saved.set(false);
        this.conflict.set(false);
        return this.api.saveAppSettings(this.model()).pipe(
          tap({
            next: (settings) => {
              this.settings.set(settings);
              this.saved.set(true);
              this.config.reload();
            },
            // Another admin has saved in the meantime: the new values are shown.
            error: (failure: unknown) => {
              if (errorCode(failure) === 'SETTINGS_CHANGED') {
                this.conflict.set(true);
                this.settings.reload();
              }
            },
          }),
        );
      }, this.error),
    },
  );
}
