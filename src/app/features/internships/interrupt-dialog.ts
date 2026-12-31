import { Component, inject, input, output, signal } from '@angular/core';
import { form, FormField, FormRoot, maxLength } from '@angular/forms/signals';
import { tap } from 'rxjs';
import { Api } from '../../core/api';
import { Internship } from '../../core/models';
import { FieldError, requiredText, submission } from '../../shared/forms';
import { Dialog } from '../../shared/ui';
import { Button } from '../../shared/button';

/** The admin ends an internship in progress, for good. */
@Component({
  selector: 'app-interrupt-dialog',
  imports: [Button, Dialog, FieldError, FormField, FormRoot],
  template: `
    <app-dialog #dialog heading="Interrompere il tirocinio?" (closed)="closed.emit()">
      <form class="form" [formRoot]="form">
        <p>
          <strong>L’interruzione è definitiva.</strong> Il tirocinio di
          {{ internship().student.firstName }} {{ internship().student.lastName }} presso
          {{ internship().company.name }} si chiude: il registro non si potrà più compilare e le ore
          svolte non valgono per un altro tirocinio.
        </p>
        <div class="field">
          <label for="reason">Motivo dell’interruzione</label>
          <textarea
            id="reason"
            class="input"
            rows="4"
            aria-describedby="reason-hint"
            [formField]="form.reason"
          ></textarea>
          <p id="reason-hint" class="hint">Lo leggeranno lo studente, il professore e l’azienda.</p>
          <app-field-error [field]="form.reason" />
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
            appButton="danger"
            icon="stop"
            [busy]="form().submitting()"
            [disabled]="form().submitting()"
          >
            Conferma interruzione
          </button>
        </div>
      </form>
    </app-dialog>
  `,
})
export class InterruptDialog {
  private readonly api = inject(Api);

  readonly internship = input.required<Internship>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly error = signal('');
  private readonly model = signal({ reason: '' });
  protected readonly form = form(
    this.model,
    (path) => {
      requiredText(path.reason, 'Scrivi il motivo.');
      maxLength(path.reason, 1000, { message: 'Al massimo 1000 caratteri.' });
    },
    {
      submission: submission(
        () =>
          this.api
            .interruptInternship(this.internship().id, this.model().reason.trim())
            .pipe(tap(() => this.saved.emit())),
        this.error,
      ),
    },
  );
}
