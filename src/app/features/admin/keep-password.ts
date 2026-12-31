import { inject } from '@angular/core';
import { CanDeactivateFn } from '@angular/router';
import { Session } from '../../core/session';

/** A page that may have a temporary password on the way or on screen, shown only once. */
export interface PasswordHolder {
  holdsPassword(): boolean;
}

/**
 * Keeps the page, such as against the «Back» of the browser, while leaving it would lose a password.
 * The end of the session always wins.
 */
export const keepPassword: CanDeactivateFn<PasswordHolder> = (page) =>
  inject(Session).user() === null || !page.holdsPassword();
