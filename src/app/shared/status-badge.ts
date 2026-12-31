import { Component, computed, input } from '@angular/core';
import { Icon, IconName } from './icon';

export type BadgeTone = 'wait' | 'ok' | 'no' | 'off' | 'done' | 'ai';

/** The tone of the states described in format.ts. */
export const BADGE_TONES: Record<string, BadgeTone> = {
  amber: 'wait',
  green: 'ok',
  red: 'no',
  violet: 'done',
  '': 'off',
};

const ICONS: Record<BadgeTone, IconName> = {
  wait: 'clock',
  ok: 'check',
  no: 'x',
  off: 'stop',
  done: 'cap',
  ai: 'spark',
};

/** A state, told by the text and the icon as well as by the colour. */
@Component({
  selector: 'app-badge',
  imports: [Icon],
  template: `
    <app-icon [name]="icon() ?? defaultIcon()" />
    <ng-content />
  `,
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      min-height: 24px;
      padding: 0 9px 0 7px;
      border-radius: 4px;
      font-size: 12px;
      font-weight: 600;
      white-space: nowrap;
      --icon-size: 14px;
      --icon-stroke: 2.2;
    }
    :host([data-tone='wait']) {
      background: var(--warn-soft);
      color: var(--warn);
    }
    :host([data-tone='ok']) {
      background: var(--ok-soft);
      color: var(--ok);
    }
    :host([data-tone='no']) {
      background: var(--danger-soft);
      color: var(--danger);
    }
    :host([data-tone='off']) {
      background: var(--hover);
      color: var(--muted);
    }
    :host([data-tone='done']) {
      background: var(--accent-soft);
      color: var(--accent-ink);
    }
    :host([data-tone='ai']) {
      background: var(--ai-soft);
      color: var(--ai-ink);
    }
  `,
  host: { '[attr.data-tone]': 'tone()' },
})
export class StatusBadge {
  readonly tone = input.required<BadgeTone>();
  readonly icon = input<IconName>();
  protected readonly defaultIcon = computed(() => ICONS[this.tone()]);
}
