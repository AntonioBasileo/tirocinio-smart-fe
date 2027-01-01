import { DatePipe, DOCUMENT } from '@angular/common';
import { Component, inject, input, output, signal } from '@angular/core';
import { ManagedUser } from '../../core/models';
import { Dialog } from '../../shared/ui';
import { Button } from '../../shared/button';

/** A password just generated, which whoever shows this keeps only until it is closed. */
export interface IssuedPassword {
  user: Pick<ManagedUser, 'firstName' | 'lastName' | 'email'>;
  temporaryPassword: string;
  expiresAt: string;
}

@Component({
  selector: 'app-temporary-password-dialog',
  imports: [Button, DatePipe, Dialog],
  template: `
    <app-dialog #dialog heading="Password provvisoria" (closed)="closed.emit()">
      <p>
        Per <strong>{{ issued().user.firstName }} {{ issued().user.lastName }}</strong> ({{
          issued().user.email
        }}).
      </p>
      <p class="notice warning">
        La vedi solo ora: chiusa la finestra non si potrà rileggere. Consegnala di persona o su un
        canale sicuro.
      </p>
      <div class="field">
        <label for="temporary">Password provvisoria</label>
        <div class="control">
          <input
            id="temporary"
            class="input"
            readonly
            autocomplete="off"
            spellcheck="false"
            [value]="issued().temporaryPassword"
          />
          <button type="button" appButton icon="copy" (click)="copy()">Copia</button>
        </div>
      </div>
      <p class="muted">
        Vale fino al {{ issued().expiresAt | date: 'd MMMM y, HH:mm' }}. Al primo accesso va scelta
        una password propria.
      </p>
      <p role="status">{{ copied() }}</p>
      <p class="hint">
        Copiata, resta negli appunti: dopo averla consegnata, copia altro per sostituirla.
      </p>
      @if (waiting()) {
        <p class="notice">
          Chiusa questa finestra ne vedrai un’altra, con una seconda password da consegnare.
        </p>
      }
      <div class="window-foot">
        <button type="button" appButton="primary" icon="check" (click)="dialog.close()">
          Ho finito
        </button>
      </div>
    </app-dialog>
  `,
  styles: `
    #temporary {
      font-family: var(--font-mono);
    }
  `,
})
export class TemporaryPasswordDialog {
  private readonly view = inject(DOCUMENT).defaultView;

  readonly issued = input.required<IssuedPassword>();
  /** Another password is waiting to be shown after this one. */
  readonly waiting = input(false);
  readonly closed = output<void>();

  protected readonly copied = signal('');

  protected copy(): void {
    const failed = () => this.copied.set('Copia non riuscita: selezionala e copiala a mano.');
    // There is no clipboard outside a secure page.
    const clipboard = this.view?.navigator.clipboard;
    if (!clipboard) {
      failed();
      return;
    }
    clipboard
      .writeText(this.issued().temporaryPassword)
      .then(() => this.copied.set('Password copiata.'), failed);
  }
}
