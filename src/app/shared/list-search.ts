import { Component, input, linkedSignal, model, Resource, Signal } from '@angular/core';
import { Icon } from './icon';

/** How many choices a list shows at once: the others are reached by searching. */
export const CHOICES = 20;

/** The last answer of a list, kept while the next search is on its way. */
export function lastValue<T>(resource: Resource<T | undefined>): Signal<T | undefined> {
  return linkedSignal<T | undefined, T | undefined>({
    source: () => (resource.hasValue() ? resource.value() : undefined),
    computation: (next, previous) => next ?? previous?.value,
  });
}

/** Narrows the choices of the list that follows it, which the back end searches. */
@Component({
  selector: 'app-list-search',
  imports: [Icon],
  template: `
    <label class="label" [for]="inputId()">{{ label() }}</label>
    <div class="control">
      <app-icon name="search" />
      <input
        #field
        class="input"
        type="search"
        maxlength="100"
        [id]="inputId()"
        [value]="query()"
        (input)="query.set(field.value)"
        (keydown.enter)="$event.preventDefault()"
      />
    </div>
    <div role="status">
      @if (total() > shown()) {
        <p class="hint">Mostrati {{ shown() }} di {{ total() }}: affina la ricerca.</p>
      } @else if (query() && total() === 0) {
        <p class="hint">Nessun risultato.</p>
      }
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    [role='status']:empty {
      display: none;
    }
  `,
})
export class ListSearch {
  readonly label = input.required<string>();
  readonly inputId = input.required<string>();
  readonly shown = input(0);
  readonly total = input(0);
  readonly query = model('');
}
