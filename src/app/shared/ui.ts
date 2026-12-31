import { DOCUMENT } from '@angular/common';
import {
  afterNextRender,
  Component,
  ElementRef,
  input,
  linkedSignal,
  model,
  output,
  Resource,
  signal,
  viewChild,
  computed,
  effect,
  DestroyRef,
  inject,
  Injector,
} from '@angular/core';
import { errorMessage } from '../core/http';
import { Writes } from '../core/writes';
import { Button, IconButton } from './button';
import { EmptyState } from './empty-state';
import { Frozen } from './frozen';
import { Icon, IconName } from './icon';
import { SessionWarning } from './session-warning';

/**
 * Modal window, open as long as it exists: whoever shows it removes it on `closed`. The browser
 * keeps the focus inside, closes it with Esc and gives the focus back.
 */
@Component({
  selector: 'app-dialog',
  imports: [Frozen, IconButton, SessionWarning],
  template: `
    <dialog
      #dialog
      class="window"
      [attr.aria-labelledby]="titleId"
      [attr.aria-describedby]="subtitle() ? titleId + '-about' : null"
      (cancel)="onCancel($event)"
      (close)="onClose()"
    >
      <div class="window-head">
        <div>
          <h2 [id]="titleId">{{ heading() }}</h2>
          @if (subtitle()) {
            <p class="muted" [id]="titleId + '-about'">{{ subtitle() }}</p>
          }
        </div>
        <button
          type="button"
          appIconButton="ghost"
          icon="x"
          label="Chiudi"
          [disabled]="locked()"
          (click)="close()"
        ></button>
      </div>
      <div class="window-body">
        <!-- A modal window hides the rest of the page, the warning included. -->
        <app-session-warning />
        <app-frozen [locked]="locked()"><ng-content /></app-frozen>
      </div>
    </dialog>
  `,
})
export class Dialog {
  private static count = 0;
  /** A window may open over another: each one is named by its own title. */
  protected readonly titleId = `dialog-title-${++Dialog.count}`;

  readonly subtitle = input('');
  readonly heading = input.required<string>();
  private readonly writes = inject(Writes);
  /**
   * While what the window has sent has no answer, it stays open: its «Annulla» buttons take this
   * to look disabled.
   */
  readonly locked = computed(() => this.writes.holds(this));
  readonly closed = output<void>();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    const document = inject(DOCUMENT);
    let opener: HTMLElement | null = null;
    afterNextRender(() => {
      opener = document.activeElement as HTMLElement | null;
      this.dialog().nativeElement.showModal();
      this.writes.opened(this);
    });
    inject(DestroyRef).onDestroy(() => this.writes.gone(this));
    // A window removed after a save has not been closed, so the browser does not give the focus
    // back: it goes to what opened the window, or to the title of the page.
    inject(DestroyRef).onDestroy(() =>
      queueMicrotask(() => {
        if (document.activeElement && document.activeElement !== document.body) {
          return;
        }
        const back =
          opener?.isConnected && opener !== document.body && !opener.matches(':disabled')
            ? opener
            : document.querySelector<HTMLElement>('main h1');
        back?.focus({ preventScroll: true });
      }),
    );
  }

  close(): void {
    if (!this.locked()) {
      this.dialog().nativeElement.close();
    }
  }

  /** Esc: refused only while locked. */
  protected onCancel(event: Event): void {
    if (this.locked()) {
      event.preventDefault();
    }
  }

  protected onClose(): void {
    // Some browsers close at the second Esc, whatever the page says: opened again.
    if (this.locked()) {
      this.dialog().nativeElement.showModal();
    } else {
      // Out of the way first: what follows may send, and that is not of this window.
      this.writes.closed(this);
      this.closed.emit();
    }
  }
}

/** Asks before an action with consequences. The answer is false if the window is just closed. */
@Component({
  selector: 'app-confirm-dialog',
  imports: [Button, Dialog],
  template: `
    <app-dialog #dialog [heading]="heading()" (closed)="answered.emit(confirmed)">
      <p>{{ message() }}</p>
      <p role="status">{{ detail() }}</p>
      <div class="window-foot">
        <button type="button" appButton [disabled]="dialog.locked()" (click)="dialog.close()">
          Annulla
        </button>
        <button
          type="button"
          [appButton]="danger() ? 'danger' : 'primary'"
          (click)="confirmed = true; dialog.close()"
        >
          {{ action() }}
        </button>
      </div>
    </app-dialog>
  `,
})
export class ConfirmDialog {
  readonly heading = input.required<string>();
  readonly message = input.required<string>();
  readonly action = input.required<string>();
  /** What may arrive after the window has opened. */
  readonly detail = input('');
  /** The action takes something away. */
  readonly danger = input(false);
  readonly answered = output<boolean>();

  protected confirmed = false;
}

/** Loading, error and empty state of data read from the server. */
@Component({
  selector: 'app-state',
  imports: [Button, EmptyState, Icon],
  template: `
    @if (resource().isLoading() && !resource().hasValue()) {
      <p class="state loading" role="status">
        <span class="spin" aria-hidden="true"></span>Caricamento in corso…
      </p>
    } @else if (resource().error(); as failure) {
      <div class="state failure" role="alert">
        <app-icon name="alert" />
        <p>{{ message(failure) }}</p>
        <button type="button" appButton icon="refresh" (click)="retry.emit()">Riprova</button>
      </div>
    } @else if (empty()) {
      <app-empty-state [icon]="emptyIcon()" [heading]="emptyText()" [text]="emptyHint()">
        <ng-content />
      </app-empty-state>
    }
  `,
  styles: `
    :host:empty {
      display: none;
    }
    .state {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
      margin: 0;
      padding: 32px 16px;
      color: var(--muted);
      text-align: center;
    }
    .failure {
      margin-bottom: 16px;
      border: 1px solid var(--danger-line);
      border-radius: var(--card-r);
      background: var(--danger-soft);
      color: var(--danger);
      --icon-size: 28px;
    }
    .failure p {
      margin: 0;
    }
    .spin {
      width: 28px;
      height: 28px;
      border: 3px solid var(--primary);
      border-right-color: transparent;
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
    }
    @keyframes spin {
      to {
        transform: rotate(360deg);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .spin {
        animation: none;
      }
    }
  `,
})
export class State {
  readonly resource = input.required<Resource<unknown>>();
  readonly empty = input(false);
  readonly emptyText = input('Non c’è ancora nulla da mostrare.');
  readonly emptyHint = input('');
  readonly emptyIcon = input<IconName>('info');
  readonly retry = output<void>();

  protected readonly message = errorMessage;
}

@Component({
  selector: 'app-pager',
  imports: [Button],
  template: `
    @if (total() > size()) {
      <nav aria-label="Pagine">
        <button
          type="button"
          appButton
          icon="arrow-left"
          [disabled]="page() === 0"
          (click)="go(-1)"
        >
          Precedenti
        </button>
        <span aria-live="polite">Pagina {{ page() + 1 }} di {{ pages() }}</span>
        <button
          type="button"
          appButton
          icon="arrow-right"
          [disabled]="page() + 1 >= pages()"
          (click)="go(1)"
        >
          Successivi
        </button>
      </nav>
    }
  `,
  styles: `
    nav {
      display: flex;
      align-items: center;
      justify-content: center;
      flex-wrap: wrap;
      gap: 14px;
      margin-top: 20px;
      color: var(--muted);
      font-size: 13px;
    }
    button {
      width: 140px;
    }
  `,
})
export class Pager {
  readonly page = model.required<number>();
  readonly total = input.required<number>();
  readonly size = input.required<number>();

  constructor() {
    // The last item of the last page may be gone: back to a page that exists.
    effect(() => {
      const last = Math.max(this.pages() - 1, 0);
      if (this.page() > last) {
        this.page.set(last);
      }
    });
  }

  protected pages(): number {
    return Math.ceil(this.total() / this.size());
  }

  protected go(step: number): void {
    this.page.update((page) => page + step);
  }
}

const MAX_SKILLS = 30;

/** A list of skills, added one at a time with Enter or with the button. */
@Component({
  selector: 'app-skills',
  imports: [Button, Icon],
  template: `
    <label class="label" [for]="inputId()">{{ label() }}</label>
    <div class="control">
      <input
        #field
        class="input"
        maxlength="50"
        [id]="inputId()"
        [placeholder]="placeholder()"
        [value]="draft()"
        (input)="draft.set(field.value)"
        (keydown.enter)="add($event)"
        [attr.aria-describedby]="full() ? inputId() + '-full' : null"
      />
      <button type="button" appButton icon="plus" (click)="add($event)">Aggiungi</button>
    </div>
    <div role="status">
      @if (full()) {
        <p class="hint" [id]="inputId() + '-full'">
          Hai raggiunto il massimo di {{ max }} voci: rimuovine una per aggiungerne altre.
        </p>
        @if (excess()) {
          <p class="error">
            Il testo nel campo non è tra le voci e non verrà salvato: rimuovine una per aggiungerlo.
          </p>
        }
      }
    </div>
    <ul class="chips" [attr.aria-label]="label() + ' inserite'">
      @for (skill of skills(); track skill) {
        <li class="chip">
          {{ skill }}
          <button type="button" [attr.aria-label]="'Rimuovi ' + skill" (click)="remove(skill)">
            <app-icon name="x" />
          </button>
        </li>
      }
    </ul>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    [role='status']:empty {
      display: none;
    }
  `,
})
export class Skills {
  readonly label = input.required<string>();
  readonly inputId = input.required<string>();
  readonly placeholder = input('');
  readonly skills = model<string[]>([]);

  protected readonly draft = signal('');
  protected readonly max = MAX_SKILLS;
  protected readonly full = computed(() => this.skills().length >= MAX_SKILLS);
  /** A new text for which there is no room. */
  protected readonly excess = computed(() => this.isNew(this.draft().trim()));

  /** Adds the text still in the field: called before saving, so that it is not lost. */
  commit(): void {
    const skill = this.draft().trim();
    if (this.isNew(skill)) {
      if (this.full()) {
        return;
      }
      this.skills.update((skills) => [...skills, skill]);
    }
    this.draft.set('');
  }

  protected add(event: Event): void {
    event.preventDefault();
    this.commit();
  }

  private isNew(skill: string): boolean {
    const known = this.skills().some((other) => other.toLowerCase() === skill.toLowerCase());
    return !!skill && !known;
  }

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);

  /** The focus goes to the next cross, to the one before, or to the field. */
  protected remove(skill: string): void {
    const index = this.skills().indexOf(skill);
    this.skills.update((skills) => skills.filter((other) => other !== skill));
    afterNextRender(
      () => {
        const crosses = this.host.querySelectorAll<HTMLElement>('.chips button');
        (crosses[index] ?? crosses[index - 1] ?? this.host.querySelector('input'))?.focus();
      },
      { injector: this.injector },
    );
  }
}

/** Asks for the reason of a refusal. */
@Component({
  selector: 'app-reason-dialog',
  imports: [Button, Dialog],
  template: `
    <app-dialog #dialog [heading]="heading()" (closed)="closed.emit()">
      <form class="form" (submit)="send($event)">
        <div class="field">
          <label for="reason">Motivazione</label>
          <textarea
            #reason
            id="reason"
            class="input"
            rows="4"
            maxlength="500"
            required
            aria-describedby="reason-why"
            [value]="text()"
            (input)="text.set(reason.value)"
          ></textarea>
          <p id="reason-why" class="hint">Scrivi il motivo per poter confermare.</p>
        </div>
        @if (error()) {
          <p class="error" role="alert">{{ error() }}</p>
        }
        <div class="window-foot">
          <button type="button" appButton [disabled]="dialog.locked()" (click)="dialog.close()">
            Annulla
          </button>
          <button
            type="submit"
            appButton="danger"
            icon="x"
            [busy]="dialog.locked()"
            [disabled]="dialog.locked() || !text().trim()"
          >
            Conferma
          </button>
        </div>
      </form>
    </app-dialog>
  `,
})
export class ReasonDialog {
  readonly heading = input.required<string>();
  readonly closed = output<void>();
  /** Whoever shows the window sends it, and removes it once the server has answered. */
  readonly confirmed = output<string>();
  /** Why it has not been sent. */
  readonly error = input('');
  /** What had been written before, for the same thing. */
  readonly initial = input('');

  protected readonly text = linkedSignal(() => this.initial());

  protected send(event: Event): void {
    event.preventDefault();
    const reason = this.text().trim();
    if (reason) {
      this.confirmed.emit(reason);
    }
  }
}
