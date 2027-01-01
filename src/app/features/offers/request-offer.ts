import { Component, inject, input, output, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Api } from '../../core/api';
import { errorMessage } from '../../core/http';
import { Offer } from '../../core/models';
import { Dialog } from '../../shared/ui';
import { Button } from '../../shared/button';

/** A trainee asks for an offer: its host tutor accepts, then the promoter tutor activates. */
@Component({
  selector: 'app-request-offer',
  imports: [Button, Dialog],
  template: `
    <app-dialog #dialog heading="Scegli questo tirocinio" (closed)="closed.emit()">
      <p>
        Invii la richiesta per <strong>{{ offer().title }}</strong> presso
        {{ offer().hostOrganization.name }} ({{ offer().requiredHours }}
        {{ offer().requiredHours === 1 ? 'ora' : 'ore' }}). Il tutor ospitante
        {{ offer().hostTutor.firstName }} {{ offer().hostTutor.lastName }} potrà accettarla o
        rifiutarla, poi il tuo tutor promotore potrà attivare il tirocinio.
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
