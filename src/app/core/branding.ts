import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { inject, Service, signal } from '@angular/core';
import { timeout } from 'rxjs';
import { brandTokens, DEFAULT_COLOR, isColor } from './theme-colors';

/** Served with the application, and replaced by each installation. */
export const BRANDING_URL = 'branding';

const WAIT_MS = 4000;
const MAX_NAME = 100;
/** Controls and the marks that turn the direction of the text. */
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g;

/**
 * Name and colour of the organization that runs this installation. Nothing waits for them: without
 * them, or if they are wrong, the application looks as it does by itself.
 */
@Service()
export class Branding {
  private readonly document = inject(DOCUMENT);

  /** Empty when there is none: then no logo either. It is text, never markup. */
  readonly name = signal('');

  constructor() {
    inject(HttpClient)
      .get<unknown>(`${BRANDING_URL}/ente.json`)
      .pipe(timeout(WAIT_MS))
      .subscribe({ next: (data) => this.apply(data), error: () => undefined });
  }

  private apply(data: unknown): void {
    const { name, color } = (data ?? {}) as { name?: unknown; color?: unknown };
    const text = typeof name === 'string' ? name.replace(HIDDEN, '').trim() : '';
    this.name.set(text.length > MAX_NAME ? '' : text);
    if (!isColor(color) || color.toLowerCase() === DEFAULT_COLOR) {
      return;
    }
    const tokens = brandTokens(color);
    // Through the object model, which the content security policy allows.
    for (const [property, value] of Object.entries(tokens)) {
      this.document.documentElement.style.setProperty(property, value);
    }
    this.document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', tokens['--bar']);
  }
}
