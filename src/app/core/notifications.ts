import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { computed, inject, Service, signal } from '@angular/core';
import { catchError, EMPTY, filter, interval, merge, startWith, Subject, switchMap } from 'rxjs';
import { API_URL, query } from './http';
import { AppNotification, Page } from './models';

const POLL_MS = 60_000;
const URL = `${API_URL}/notifications`;

/**
 * The notifications of the user. The frame follows those not read, their number and the latest one:
 * at the start, every minute and after a change that may have added or read some.
 */
@Service()
export class Notifications {
  private readonly http = inject(HttpClient);
  private readonly document = inject(DOCUMENT);
  private readonly refreshes = new Subject<void>();
  private readonly unread = signal<Page<AppNotification> | null>(null);

  /** False until the number has been read once. */
  readonly known = computed(() => this.unread() !== null);
  /** How many are still to be read. */
  readonly count = computed(() => this.unread()?.total ?? 0);
  readonly latest = computed(() => this.unread()?.items[0]);

  /** Polls while subscribed. A failed request is tried again at the next turn. */
  readonly listen = merge(
    this.refreshes,
    interval(POLL_MS).pipe(filter(() => this.document.visibilityState === 'visible')),
  ).pipe(
    startWith(undefined),
    switchMap(() => this.list({ read: false, page: 0, size: 1 }).pipe(catchError(() => EMPTY))),
  );

  /** The latest first; all of them unless `read` is given. */
  list({ read, page, size }: { read?: boolean; page: number; size: number }) {
    const params = query({ read: read === undefined ? null : String(read), page, size });
    return this.http.get<Page<AppNotification>>(URL, { params });
  }

  markRead(id: string) {
    return this.http.post<void>(`${URL}/${encodeURIComponent(id)}/read`, null);
  }

  markAllRead() {
    return this.http.post<void>(`${URL}/read-all`, null);
  }

  /** All have just been read: true even if reading the number again fails. */
  noneUnread(): void {
    this.unread.set({ items: [], page: 0, size: 1, total: 0 });
  }

  refresh(): void {
    this.refreshes.next();
  }

  set(unread: Page<AppNotification> | null): void {
    this.unread.set(unread);
  }
}
