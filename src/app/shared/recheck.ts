import { Component, computed, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Observable } from 'rxjs';
import { Button } from './button';

/**
 * After a write with an unknown outcome that would be doubled if repeated: the list is read again and
 * what is there is told. Whoever shows this sends again only once it is `ready`.
 */
@Component({
  selector: 'app-recheck',
  imports: [Button],
  template: `
    <div role="status">
      @if (found.isLoading()) {
        <p class="notice">Controllo l’elenco…</p>
      } @else if (found.hasValue()) {
        <p class="notice warning">{{ found.value() }}</p>
      }
    </div>
    @if (found.error()) {
      <p class="error" role="alert">
        Non è stato possibile rileggere l’elenco: senza, non si può inviare di nuovo.
      </p>
      <button type="button" appButton icon="refresh" (click)="found.reload()">Rileggi</button>
    }
  `,
})
export class Recheck {
  /** Reads the list and says what is there about what has been sent. */
  readonly read = input.required<() => Observable<string>>();

  protected readonly found = rxResource({
    params: () => this.read(),
    stream: ({ params }) => params(),
  });
  readonly ready = computed(() => this.found.hasValue() && !this.found.isLoading());
}
