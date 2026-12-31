import { Component, input } from '@angular/core';
import { Icon, IconName } from './icon';

/**
 * What is shown where there is nothing yet: an icon, what is missing, a line on how it arrives and,
 * as content, the button that helps.
 */
@Component({
  selector: 'app-empty-state',
  imports: [Icon],
  template: `
    <span class="mark"><app-icon [name]="icon()" /></span>
    <p class="title">{{ heading() }}</p>
    @if (text()) {
      <p class="text">{{ text() }}</p>
    }
    <ng-content />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      padding: 36px 16px;
      text-align: center;
    }
    p {
      margin: 0;
      max-width: 46ch;
    }
    .mark {
      display: grid;
      place-items: center;
      width: 56px;
      height: 56px;
      border-radius: 50%;
      background: var(--accent-soft);
      color: var(--accent-ink);
      --icon-size: 28px;
    }
    .title {
      font: 600 18px var(--font-display);
    }
    .text {
      color: var(--muted);
    }
  `,
})
export class EmptyState {
  readonly icon = input.required<IconName>();
  readonly heading = input.required<string>();
  readonly text = input('');
}
