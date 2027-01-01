import { booleanAttribute, Component, inject, input, signal } from '@angular/core';
import { Branding, BRANDING_URL } from '../core/branding';

/**
 * Logo and name of the organization, shown next to those of the application. The logo is on a light
 * plate of its own, so that it is not recoloured and stands on any background.
 */
@Component({
  selector: 'app-organization',
  template: `
    @if (branding.name(); as name) {
      @if (!broken()) {
        <span class="plate">
          <img [src]="logo" alt="" width="28" height="28" (error)="broken.set(true)" />
        </span>
      }
      <span class="name" [title]="name">{{ name }}</span>
    }
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      min-width: 0;
      font-weight: 600;
      overflow-wrap: anywhere;
    }
    :host:empty {
      display: none;
    }
    .plate {
      display: grid;
      flex: none;
      place-items: center;
      width: 36px;
      height: 36px;
      border-radius: var(--r);
      background: #fffdf9;
    }
    img {
      object-fit: contain;
    }
    /* In the bar: one line, cut if it does not fit. */
    :host([data-bar]) {
      justify-content: flex-start;
      font-size: 14px;
    }
    :host([data-bar]) .name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `,
  host: { '[attr.data-bar]': 'bar() ? "" : null' },
})
export class OrganizationMark {
  protected readonly branding = inject(Branding);
  protected readonly logo = `${BRANDING_URL}/logo.png`;
  protected readonly broken = signal(false);
  readonly bar = input(false, { transform: booleanAttribute });
}
