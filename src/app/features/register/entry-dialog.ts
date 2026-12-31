import { DatePipe } from '@angular/common';
import { Component, inject, input, OnInit, output, signal } from '@angular/core';
import { form, FormField, FormRoot, maxLength, required, validate } from '@angular/forms/signals';
import { tap } from 'rxjs';
import { Api } from '../../core/api';
import { RegisterEntry } from '../../core/models';
import { today } from '../../shared/format';
import { FieldError, requiredText, submission } from '../../shared/forms';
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
            [min]="firstDay() ?? ''"
            [attr.aria-describedby]="firstDay() ? 'date-hint' : null"
            [formField]="form.date"
          />
        </div>
        @if (firstDay(); as first) {
          <p id="date-hint" class="muted">
            @if (entry() && entry()!.date < first) {
              Questa giornata è precedente all’inizio del tirocinio: per salvarla cambia la data.
            }
            Primo giorno ammesso: {{ first | date: 'd MMMM y' }}, inizio del tirocinio. Ultimo:
            oggi.
          </p>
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

  readonly internshipId = input.required<string>();
  readonly entry = input<RegisterEntry | null>(null);
  /** YYYY-MM-DD, null when not known. */
  readonly firstDay = input<string | null>(null);
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly error = signal('');
  private readonly model = signal({ date: today(), startTime: '', endTime: '', activity: '' });
  protected readonly form = form(
    this.model,
    (path) => {
      required(path.date, { message: 'Inserisci la data.' });
      validate(path.date, ({ value }) =>
        value() > today() ? { kind: 'future', message: 'La data è nel futuro.' } : undefined,
      );
      validate(path.date, ({ value }) => {
        const first = this.firstDay();
        return first && value() && value() < first
          ? { kind: 'before-start', message: 'La data precede l’inizio del tirocinio.' }
          : undefined;
      });
      required(path.startTime, { message: 'Inserisci l’orario di ingresso.' });
      required(path.endTime, { message: 'Inserisci l’orario di uscita.' });
      validate(path.endTime, ({ value, valueOf }) =>
        value() && value() <= valueOf(path.startTime)
          ? { kind: 'range', message: 'L’uscita deve essere successiva all’ingresso.' }
          : undefined,
      );
      requiredText(path.activity, 'Descrivi l’attività svolta.');
      maxLength(path.activity, 1000, { message: 'Al massimo 1000 caratteri.' });
    },
    {
      submission: submission(
        () =>
          this.api
            .saveEntry(this.internshipId(), this.model(), this.entry()?.id)
            .pipe(tap(() => this.saved.emit())),
        this.error,
      ),
    },
  );

  ngOnInit(): void {
    const entry = this.entry();
    if (entry) {
      const { date, startTime, endTime, activity } = entry;
      this.model.set({ date, startTime, endTime, activity });
    }
  }
}
