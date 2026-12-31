import { DOCUMENT } from '@angular/common';
import { afterRenderEffect, inject, Signal } from '@angular/core';

/**
 * For a change that may take away the focused control, such as the row of a deleted item: call what
 * is returned before reading again, and once the list is back a lost focus goes to the title of the
 * page. To be called in an injection context.
 */
export function keepFocus(loading: Signal<boolean>): () => void {
  const document = inject(DOCUMENT);
  let wanted = false;
  afterRenderEffect(() => {
    if (loading() || !wanted) {
      return;
    }
    wanted = false;
    if (document.activeElement === document.body) {
      document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true });
    }
  });
  return () => (wanted = true);
}
