import { DatePipe } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { interval, map, startWith } from 'rxjs';
import { OAuth } from '../core/oauth';
import { Button } from './button';

const WARNING_MS = 10 * 60_000;
/** The clock is read again and again, so that a computer back from sleep warns at once. */
const CHECK_MS = 15_000;

/**
 * Tells, shortly before, that the sign-in is about to end, so that the user can save. It states the
 * time rather than counting down, so that screen readers announce it once.
 */
@Component({
  selector: 'app-session-warning',
  imports: [Button, DatePipe],
  styles: `
    p {
      margin: 0;
    }
    button {
      margin-top: 8px;
    }
  `,
  template: `
    <div role="status">
      @if (warning(); as warning) {
        <div class="notice warning">
          @if (warning.over) {
            <p>
              <strong>L’accesso è scaduto alle {{ warning.end | date: 'HH:mm' }}.</strong> Non puoi
              più salvare. Copia ciò che ti serve entro le {{ warning.copyEnd | date: 'HH:mm' }}:
              poi i dati spariscono dallo schermo.
            </p>
            <button type="button" appButton icon="key" (click)="signInAgain()">
              Accedi di nuovo
            </button>
          } @else {
            <p>
              <strong>L’accesso scade alle {{ warning.end | date: 'HH:mm' }}.</strong> Salva il
              lavoro: non si può prorogare e dovrai accedere di nuovo.
            </p>
          }
        </div>
      }
    </div>
  `,
})
export class SessionWarning {
  private readonly oauth = inject(OAuth);
  private readonly router = inject(Router);
  private readonly now = toSignal(
    interval(CHECK_MS).pipe(
      startWith(0),
      map(() => Date.now()),
    ),
    { requireSync: true },
  );

  protected readonly warning = computed(() => {
    const end = this.oauth.loginEndsAt();
    const now = this.now();
    return end !== null && end - now <= WARNING_MS
      ? { end, copyEnd: this.oauth.copyEndsAt(), over: this.oauth.isOver(now) }
      : null;
  });

  /** Leaves the page: the user has been told. */
  protected signInAgain(): void {
    this.oauth.authorize(this.router.url).catch(() => undefined);
  }
}
