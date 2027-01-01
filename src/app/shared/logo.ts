import { booleanAttribute, Component, input, numberAttribute } from '@angular/core';

/** The mark of the application, with its name unless `markOnly`. */
@Component({
  selector: 'app-logo',
  template: `
    <svg
      viewBox="0 0 64 64"
      focusable="false"
      [attr.width]="size()"
      [attr.height]="size()"
      [attr.role]="markOnly() ? 'img' : null"
      [attr.aria-label]="markOnly() ? 'TirocinioSmart' : null"
      [attr.aria-hidden]="markOnly() ? null : true"
    >
      <rect class="ground" width="64" height="64" rx="12" />
      <path class="arch" d="M11 51V33a21 21 0 0 1 42 0v18H42V33a10 10 0 0 0-20 0v18Z" />
      <circle class="dot" cx="32" cy="45" r="7" />
    </svg>
    @if (!markOnly()) {
      <span>TirocinioSmart</span>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      color: var(--ink);
      font: 700 var(--logo-size, 20px) var(--font-display);
      white-space: nowrap;
    }
    svg {
      flex: none;
    }
    .ground {
      fill: var(--bar);
    }
    .arch {
      fill: #fbf7f0;
    }
    .dot {
      fill: #f0785a;
    }
    /* On the dark bar: the colours of the mark are swapped. */
    :host([data-inverse]) {
      color: var(--on-bar);
    }
    :host([data-inverse]) .ground {
      fill: #fbf7f0;
    }
    :host([data-inverse]) .arch {
      fill: var(--bar);
    }
  `,
  host: { '[attr.data-inverse]': 'inverse() ? "" : null' },
})
export class Logo {
  readonly size = input(34, { transform: numberAttribute });
  readonly markOnly = input(false, { transform: booleanAttribute });
  readonly inverse = input(false, { transform: booleanAttribute });
}
