import { DOCUMENT } from '@angular/common';
import { afterRenderEffect, Component, ElementRef, inject, input, viewChild } from '@angular/core';

/**
 * The fields of something being sent: nothing can be typed that would be lost. Once freed, the focus
 * goes back where it was, or to the button that sends.
 */
@Component({
  selector: 'app-frozen',
  template: `<fieldset #fields [disabled]="locked()"><ng-content /></fieldset>`,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    fieldset {
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
    }
  `,
})
export class Frozen {
  readonly locked = input.required<boolean>();

  private readonly fields = viewChild.required<ElementRef<HTMLFieldSetElement>>('fields');

  constructor() {
    const document = inject(DOCUMENT);
    let held: HTMLElement | null = null;
    let wasLocked = false;
    afterRenderEffect(() => {
      const locked = this.locked();
      const fields = this.fields().nativeElement;
      const active = document.activeElement as HTMLElement | null;
      if (locked && !wasLocked) {
        held = active && fields.contains(active) ? active : null;
      }
      // In a window the focus belongs among its fields; on a page it is not taken from whoever has
      // gone elsewhere in the meantime.
      const window = fields.closest('dialog');
      const lost =
        !active ||
        active.matches(':disabled') ||
        (window ? !fields.contains(active) : active === document.body);
      if (wasLocked && !locked && lost) {
        const usable = (element: HTMLElement | null) =>
          element?.isConnected && !element.matches(':disabled') ? element : null;
        const find = (selector: string) => usable(fields.querySelector<HTMLElement>(selector));
        (
          usable(held) ??
          find('[type=submit]') ??
          find('.window-foot button:last-child') ??
          find('textarea, input, select')
        )?.focus();
      }
      wasLocked = locked;
    });
  }
}
