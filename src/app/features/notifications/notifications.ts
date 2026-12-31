import { DatePipe } from '@angular/common';
import {
  afterRenderEffect,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  signal,
  untracked,
  viewChild,
  viewChildren,
} from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationSkipped, Router, RouterLink } from '@angular/router';
import { filter, Observable, tap } from 'rxjs';
import { errorMessage } from '../../core/http';
import { AppNotification } from '../../core/models';
import { notificationText } from '../../core/notification-text';
import { Notifications } from '../../core/notifications';
import { Session } from '../../core/session';
import { Pager, State } from '../../shared/ui';
import { Button } from '../../shared/button';
import { Icon } from '../../shared/icon';
import { PageHeader } from '../../shared/page-header';
import { StatusBadge } from '../../shared/status-badge';

type Show = 'all' | 'unread' | 'read';

const READ: Record<Show, boolean | undefined> = { all: undefined, unread: false, read: true };

/** All the notifications of the user, read or not. */
@Component({
  selector: 'app-notifications',
  imports: [Button, DatePipe, Icon, PageHeader, Pager, RouterLink, State, StatusBadge],
  template: `
    <app-page-header #header heading="Notifiche" kicker="Avvisi">
      @if (notifications.known()) {
        <p subtitle>Da leggere: {{ notifications.count() }}</p>
      }
      @if (anyUnread()) {
        <button type="button" appButton icon="check" (click)="readAll()">
          Segna tutte come lette
        </button>
      }
    </app-page-header>
    <div class="toolbar">
      <label class="visually-hidden" for="show">Quali notifiche</label>
      <select #filter id="show" class="input" (change)="choose($any(filter.value))">
        <option value="all">Tutte</option>
        <option value="unread">Da leggere</option>
        <option value="read">Lette</option>
      </select>
    </div>
    <p class="visually-hidden" role="status">{{ done() }}</p>
    @if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
    }
    <app-state
      [resource]="list"
      [empty]="list.hasValue() && !list.value().total"
      emptyText="Nessuna notifica."
      emptyIcon="bell"
      (retry)="list.reload()"
    />
    @if (list.hasValue()) {
      <ul class="stack">
        @for (item of rows(); track item.id) {
          <li #row class="card" tabindex="-1" [class.unread]="!item.readAt">
            <app-icon name="bell" />
            <div class="body">
              <p class="text">{{ item.text }}</p>
              <p class="meta">
                <span class="muted">{{ item.createdAt | date: 'd MMM y, HH:mm' }}</span>
                <app-badge [tone]="item.readAt ? 'off' : 'wait'">
                  {{ item.readAt ? 'Letta' : 'Da leggere' }}
                </app-badge>
              </p>
              @if (item.link || !item.readAt) {
                <div class="actions">
                  @if (item.link) {
                    <a appButton="primary" icon="arrow-right" [routerLink]="item.link.commands">
                      {{ item.link.label }}&ngsp;<span class="visually-hidden"
                        >: {{ item.text }}</span
                      >
                    </a>
                  }
                  @if (!item.readAt) {
                    <button type="button" appButton icon="check" (click)="read(item, $index)">
                      Segna come letta&ngsp;<span class="visually-hidden">: {{ item.text }}</span>
                    </button>
                  }
                </div>
              }
            </div>
          </li>
        }
      </ul>
      <app-pager [(page)]="page" [total]="list.value().total" [size]="size" />
    }
  `,
  styles: `
    .toolbar {
      margin-bottom: 16px;
    }
    select {
      max-width: 220px;
    }
    @media (max-width: 600px) {
      select {
        max-width: none;
      }
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      gap: 14px;
    }
    li > app-icon {
      margin-top: 2px;
      color: var(--muted);
    }
    li.unread {
      border-left: 4px solid var(--accent-strong);
    }
    li.unread > app-icon {
      color: var(--accent-strong);
    }
    .body {
      flex: 1;
      min-width: 0;
    }
    .text {
      margin: 0;
      font-weight: 600;
    }
    .meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
    }
    .actions {
      margin-top: 10px;
    }
  `,
})
export class NotificationsPage {
  protected readonly notifications = inject(Notifications);
  private readonly role = inject(Session).user()!.role;
  private readonly header = viewChild.required<PageHeader>('header');
  private readonly elements = viewChildren<ElementRef<HTMLElement>>('row');

  protected readonly size = 20;
  private readonly show = signal<Show>('all');
  protected readonly page = signal(0);
  protected readonly list = rxResource({
    params: () => ({ read: READ[this.show()], page: this.page(), size: this.size }),
    stream: ({ params }) => this.notifications.list(params),
  });
  protected readonly rows = computed(() =>
    this.list.hasValue()
      ? this.list.value().items.map((item) => ({ ...item, ...notificationText(item, this.role) }))
      : [],
  );
  /** By the number, or by what is on screen when the number is not known. */
  protected readonly anyUnread = computed(
    () => this.notifications.count() > 0 || this.rows().some(({ readAt }) => !readAt),
  );
  protected readonly done = signal('');
  protected readonly error = signal('');
  private readonly busy = signal(false);
  /** The row that takes the focus when the list has been read again, -1 for the title. */
  private readonly focusOn = signal<number | null>(null);

  constructor() {
    // A new notification has arrived while on the page.
    const newest = computed(() => this.notifications.latest()?.id);
    let seen = untracked(newest);
    effect(() => {
      const id = newest();
      if (id !== seen) {
        seen = id;
        untracked(() => this.list.reload());
      }
    });
    inject(Router)
      .events.pipe(
        filter((event) => event instanceof NavigationSkipped),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.list.reload());
    // The button that was used is gone: the focus stays where it was, not at the top of the page.
    afterRenderEffect(() => {
      const target = this.focusOn();
      const elements = this.elements();
      if (target === null || this.list.isLoading()) {
        return;
      }
      const row = target < 0 ? undefined : elements[Math.min(target, elements.length - 1)];
      if (row) {
        row.nativeElement.focus();
      } else {
        this.header().focusTitle();
      }
      this.focusOn.set(null);
    });
  }

  protected choose(show: Show): void {
    this.show.set(show);
    this.page.set(0);
  }

  protected read({ id }: AppNotification, index: number): void {
    this.mark(this.notifications.markRead(id), index, 'Notifica segnata come letta.');
  }

  protected readAll(): void {
    this.mark(
      this.notifications.markAllRead().pipe(tap(() => this.notifications.noneUnread())),
      -1,
      'Tutte le notifiche sono segnate come lette.',
    );
  }

  /** One at a time: a button is not disabled, which would lose the focus. */
  private mark(request: Observable<void>, focus: number, message: string): void {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.done.set('');
    this.error.set('');
    request.subscribe({
      next: () => {
        this.busy.set(false);
        this.done.set(message);
        this.list.reload();
        this.focusOn.set(focus);
        this.notifications.refresh();
      },
      error: (failure: unknown) => {
        this.busy.set(false);
        this.error.set(errorMessage(failure));
      },
    });
  }
}
