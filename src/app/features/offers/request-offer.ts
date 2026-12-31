import { Component, inject, input, output, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Api } from '../../core/api';
import { errorMessage } from '../../core/http';
import { Offer } from '../../core/models';
import { Dialog } from '../../shared/ui';
import { Button } from '../../shared/button';

/** A student chooses an offer: the professor approves it, then the company accepts it. */
@Component({
  selector: 'app-request-offer',
  imports: [Button, Dialog],
  template: `
    <app-dialog #dialog heading="Scegli questo tirocinio" (closed)="closed.emit()">
      <p>
        Invii la richiesta per <strong>{{ offer().title }}</strong> presso
        {{ offer().company.name }} ({{ offer().requiredHours }} ore). Il tuo professore dovrà
        approvarla, poi l’azienda potrà accettarla o rifiutarla.
      </p>
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }
      <div class="window-foot">
        <button type="button" appButton [disabled]="dialog.locked()" (click)="dialog.close()">
          Annulla
        </button>
        <button
          type="button"
          appButton="primary"
          icon="send"
          [busy]="sending()"
          [disabled]="sending()"
          (click)="send()"
        >
          Invia richiesta
        </button>
      </div>
    </app-dialog>
  `,
})
export class RequestOffer {
  private readonly api = inject(Api);
  private readonly router = inject(Router);

  readonly offer = input.required<Offer>();
  readonly closed = output<void>();

  protected readonly sending = signal(false);
  protected readonly error = signal('');

  protected send(): void {
    this.sending.set(true);
    this.error.set('');
    this.api.requestInternship(this.offer().id).subscribe({
      next: () => this.router.navigateByUrl('/tirocini'),
      error: (failure: unknown) => {
        this.sending.set(false);
        this.error.set(errorMessage(failure));
      },
    });
  }
}
