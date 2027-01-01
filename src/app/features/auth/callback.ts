import { Location } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { OAuth } from '../../core/oauth';
import { Button } from '../../shared/button';
import { Logo } from '../../shared/logo';
import { OrganizationMark } from '../../shared/organization-mark';

const EMPTY_KEY = 'oauth.empty-callback';
const EMPTY_PAUSE_MS = 60_000;

/** Where the back end sends back after an authorization request. */
@Component({
  selector: 'app-callback',
  imports: [Button, Logo, OrganizationMark, RouterLink],
  template: `
    <main class="auth">
      <div class="card">
        <app-logo [size]="48" />
        <app-organization />
        @if (failed()) {
          <h1>Accesso non riuscito</h1>
          <p role="alert">Non è stato possibile completare l’accesso.</p>
          <a appButton="primary" icon="arrow-left" routerLink="/accedi">Torna all’accesso</a>
        } @else {
          <p role="status">Accesso in corso…</p>
        }
      </div>
    </main>
  `,
})
export class Callback {
  protected readonly failed = signal(false);

  constructor() {
    const router = inject(Router);
    const params = inject(ActivatedRoute).snapshot.queryParamMap;
    // Reloaded, or opened on its own: there is nothing to redeem. A new authorization starts.
    if (!params.keys.length) {
      // Twice in a row means that the server drops the parameters of the redirect: stopped here.
      if (Date.now() - Number(sessionStorage.getItem(EMPTY_KEY)) < EMPTY_PAUSE_MS) {
        this.failed.set(true);
        return;
      }
      sessionStorage.setItem(EMPTY_KEY, String(Date.now()));
      router.navigateByUrl('/', { replaceUrl: true });
      return;
    }
    sessionStorage.removeItem(EMPTY_KEY);
    // The code leaves the address bar and the history at once.
    inject(Location).replaceState('/auth/callback');
    inject(OAuth)
      .redeem(params)
      .subscribe({
        next: (destination) => router.navigateByUrl(destination, { replaceUrl: true }),
        error: () => this.failed.set(true),
      });
  }
}
