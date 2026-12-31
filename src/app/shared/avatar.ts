import { booleanAttribute, Component, computed, input } from '@angular/core';

/** The initials of a person, next to the name that says who it is. */
@Component({
  selector: 'app-avatar',
  template: `{{ initials() }}`,
  styles: `
    :host {
      display: inline-grid;
      flex: none;
      place-items: center;
      width: 36px;
      height: 36px;
      border-radius: 50%;
      background: var(--accent-soft);
      color: var(--accent-ink);
      font: 700 12.5px var(--font);
    }
    :host([data-on-bar]) {
      background: var(--coral);
      color: #2a0d05;
    }
  `,
  host: {
    'aria-hidden': 'true',
    '[attr.data-on-bar]': 'onBar() ? "" : null',
  },
})
export class Avatar {
  readonly person = input.required<{ firstName: string; lastName: string }>();
  readonly onBar = input(false, { transform: booleanAttribute });

  protected readonly initials = computed(() => {
    const { firstName, lastName } = this.person();
    // By code points, not to cut a letter outside the basic plane in two.
    return [firstName, lastName]
      .map((name) => [...name.trim()][0] ?? '')
      .join('')
      .toUpperCase();
  });
}
