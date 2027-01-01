import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { form, FormField, FormRoot } from '@angular/forms/signals';
import { tap } from 'rxjs';
import { Api } from '../../core/api';
import { AppConfig } from '../../core/app-config';
import { entryRules, firstAllowedDay } from '../../core/input-rules';
import { RegisterEntry } from '../../core/models';
import { today } from '../../shared/format';
import { FieldError, submission } from '../../shared/forms';
import { Dialog } from '../../shared/ui';
import { Button } from '../../shared/button';

@Component({
  selector: 'app-entry-dialog',
  imports: [Button, DatePipe, Dialog, FieldError, FormField, FormRoot],
  template: `
    <app-dialog
      #dialog
      [heading]="entry() ? 'Modifica giornata' : 'Registra presenza'"
      (closed)="closed.emit()"
    >
      <form class="form" [formRoot]="form">
        <div class="field">
          <label for="date">Data</label>
          <input
            id="date"
            class="input"
            type="date"
            [min]="minDay()"
            [attr.aria-describedby]="firstDay() ? 'date-hint' : null"
            [formField]="form.date"
          />
        </div>
        @if (firstDay(); as first) {
          <p id="date-hint" class="muted">
            @if (entry() && entry()!.date < first) {
              Questa giornata è precedente all’inizio del tirocinio: per salvarla cambia la data.
            }
            Primo giorno ammesso: {{ allowed() | date: 'd MMMM y'
            }}{{
              allowed() === first ? ', inizio del tirocinio' : ', per il termine di inserimento'
            }}. Ultimo: oggi.
          </p>
        }
        @if (!config.rules().registerWeekendsAllowed) {
          <p class="muted">Non si registrano il sabato e la domenica.</p>
        }
        <app-field-error [field]="form.date" />
        <div class="columns">
          <div>
            <div class="field">
              <label for="start">Orario di ingresso</label>
              <input id="start" class="input" type="time" [formField]="form.startTime" />
              <app-field-error [field]="form.startTime" />
            </div>
          </div>
          <div>
            <div class="field">
              <label for="end">Orario di uscita</label>
              <input id="end" class="input" type="time" [formField]="form.endTime" />
              <app-field-error [field]="form.endTime" />
            </div>
          </div>
        </div>
        <div class="field">
          <label for="activity">Attività svolta</label>
          <textarea id="activity" class="input" rows="4" [formField]="form.activity"></textarea>
          <app-field-error [field]="form.activity" />
        </div>
        @if (error()) {
          <p class="error" role="alert">{{ error() }}</p>
        }
        <div class="window-foot">
          <button type="button" appButton [disabled]="dialog.locked()" (click)="dialog.close()">
            Annulla
          </button>
          <button
            type="submit"
            appButton="primary"
            icon="check"
            [busy]="form().submitting()"
            [disabled]="form().submitting()"
          >
            Salva
          </button>
        </div>
      </form>
    </app-dialog>
  `,
})
export class EntryDialog implements OnInit {
  private readonly api = inject(Api);
  protected readonly config = inject(AppConfig);

  readonly internshipId = input.required<string>();
  readonly entry = input<RegisterEntry | null>(null);
  /** YYYY-MM-DD, null when not known. */
  readonly firstDay = input<string | null>(null);
  /** All the entries of the register, for the maximum of a day. */
  readonly entries = input<readonly RegisterEntry[]>([]);
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly error = signal('');
  private readonly model = signal({ date: today(), startTime: '', endTime: '', activity: '' });
  protected readonly allowed = computed(() =>
    firstAllowedDay(this.firstDay(), this.config.rules()),
  );
  /** An entry keeps its date even when it could not be given now. */
  protected readonly minDay = computed(() => {
    const allowed = this.allowed() ?? '';
    const kept = this.entry()?.date;
    return kept && kept < allowed && !(kept < (this.firstDay() ?? '')) ? kept : allowed;
  });

  private readonly context = () => ({
    firstDay: this.firstDay(),
    rules: this.config.rules(),
    current: this.entry(),
    entries: this.entries(),
  });

  protected readonly form = form(this.model, (path) => entryRules(path, this.context), {
    submission: submission(
      () =>
        this.api
          .saveEntry(this.internshipId(), this.model(), this.entry()?.id)
          .pipe(tap(() => this.saved.emit())),
      this.error,
    ),
  });

  ngOnInit(): void {
    // The rules may have changed since the start.
    this.config.reload();
    const entry = this.entry();
    if (entry) {
      const { date, startTime, endTime, activity } = entry;
      this.model.set({ date, startTime, endTime, activity });
    }
  }
}
