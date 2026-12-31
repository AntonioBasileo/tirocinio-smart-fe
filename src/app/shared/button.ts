import { booleanAttribute, Component, input, numberAttribute } from '@angular/core';
import { Icon, IconName } from './icon';

/** `inverse` is for the dark bar only. */
export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'inverse';

const orSecondary = (variant: ButtonVariant | ''): ButtonVariant => variant || 'secondary';

/**
 * A button, or a link that looks like one, with its text as content. At most one `primary` in each
 * view. The type, `disabled` and the events stay those of the element.
 */
@Component({
  selector: 'button[appButton], a[appButton]',
  imports: [Icon],
  template: `
    @if (busy()) {
      <span class="spin" aria-hidden="true"></span>
    } @else if (icon(); as name) {
      <app-icon [name]="name" />
    }
    <ng-content />
  `,
  styleUrl: './button.css',
  host: {
    '[attr.data-variant]': 'variant()',
    '[attr.aria-busy]': 'busy() || null',
  },
})
export class Button {
  readonly variant = input<ButtonVariant, ButtonVariant | ''>('secondary', {
    alias: 'appButton',
    transform: orSecondary,
  });
  readonly icon = input<IconName>();
  /** Shows that the action is going on: whoever uses it also disables the button. */
  readonly busy = input(false, { transform: booleanAttribute });
}

/** A square button with an icon alone. Its name, read and shown on hover, cannot be left out. */
@Component({
  selector: 'button[appIconButton], a[appIconButton]',
  imports: [Icon],
  template: `
    <app-icon [name]="icon()" />
    <span class="visually-hidden">{{ label() }}</span>
    @if (count()) {
      <span class="count" aria-hidden="true">{{ count() }}</span>
    }
  `,
  styleUrl: './button.css',
  styles: `
    :host {
      width: var(--h);
      padding: 0;
    }
  `,
  host: {
    '[attr.data-variant]': 'variant()',
    '[attr.title]': 'label()',
  },
})
export class IconButton {
  readonly variant = input<ButtonVariant, ButtonVariant | ''>('secondary', {
    alias: 'appIconButton',
    transform: orSecondary,
  });
  readonly icon = input.required<IconName>();
  /** It says what it acts on too, such as «Modifica la giornata del 3 marzo». */
  readonly label = input.required<string>();
  /** Shown in a corner. The label has to say it too. */
  readonly count = input(0, { transform: numberAttribute });
}
