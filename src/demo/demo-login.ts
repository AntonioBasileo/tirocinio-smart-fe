import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, inject, input, signal } from '@angular/core';
import { DemoLoginForm } from '../app/app.config';

/**
 * The part of the login page that exists only in the demo: in the real application the role comes
 * with the account, and nothing of this is in the build.
 */

/** The back end of the demo takes any password for these: one is written so that the form is full. */
const ANY_PASSWORD = 'demo-senza-password';

const PROFILES = [
  { label: 'Tirocinante', email: 'demo-tirocinante-1@example.com' },
  { label: 'Tutor promotore', email: 'a.bianchi@ente.example' },
  { label: 'Tutor ospitante', email: 'p.esposito@techsalerno.example' },
  { label: 'Admin', email: 'admin@ente.example' },
];

/** On the phone the profiles are a drop-down list. To go back to the options, always: no `phone`. */
const PHONE = '(max-width: 600px)';

/**
 * Above the form: choosing a profile fills it in. What is chosen follows the email in the form, so
 * that another one written by hand leaves none chosen.
 */
@Component({
  selector: 'app-demo-profiles',
  template: `
    @if (phone()) {
      <div class="field">
        <label for="demo-profile">Modalità dimostrativa: entra come</label>
        <select
          #list
          id="demo-profile"
          class="input"
          aria-describedby="demo-how"
          (change)="login().fill(list.value, password)"
        >
          <!-- Shown when the email is of no profile; it cannot be chosen. -->
          <option value="" disabled [selected]="!isKnown(login().email())">Scegli un ruolo</option>
          @for (profile of profiles; track profile.email) {
            <option [value]="profile.email" [selected]="login().email() === profile.email">
              {{ profile.label }}
            </option>
          }
        </select>
      </div>
    } @else {
      <fieldset class="segmented" aria-describedby="demo-how">
        <legend>Modalità dimostrativa: entra come</legend>
        @for (profile of profiles; track profile.email) {
          <label>
            <input
              type="radio"
              name="demo-profile"
              [value]="profile.email"
              [checked]="login().email() === profile.email"
              (change)="login().fill(profile.email, password)"
            />
            <span>{{ profile.label }}</span>
          </label>
        }
      </fieldset>
    }
    <p id="demo-how" class="hint">Email e password si compilano: premi «Accedi».</p>
  `,
  styles: `
    fieldset.segmented {
      gap: 6px;
    }
    .segmented label {
      flex-basis: 100%;
    }
    /* The mark of a choice, at the left of each: empty, or full for the one chosen. */
    .segmented span {
      position: relative;
      font-weight: 600;
    }
    .segmented span::before {
      content: '';
      position: absolute;
      left: 14px;
      width: 16px;
      height: 16px;
      border: 2px solid var(--line-strong);
      border-radius: 50%;
      background: var(--surface);
    }
    .segmented input:checked + span::before {
      border: 5px solid var(--primary);
    }
    p {
      margin: 6px 0 0;
      text-align: center;
    }
  `,
})
export class DemoProfiles {
  readonly login = input.required<DemoLoginForm>();
  protected readonly profiles = PROFILES;
  protected readonly password = ANY_PASSWORD;

  /** Only one of the two is in the page, also for who listens to it. */
  private readonly media = inject(DOCUMENT).defaultView?.matchMedia?.(PHONE);
  protected readonly phone = signal(this.media?.matches ?? false);

  constructor() {
    const resize = ({ matches }: MediaQueryListEvent) => this.phone.set(matches);
    this.media?.addEventListener?.('change', resize);
    inject(DestroyRef).onDestroy(() => this.media?.removeEventListener?.('change', resize));
  }

  protected isKnown(email: string): boolean {
    return PROFILES.some((profile) => profile.email === email);
  }
}
