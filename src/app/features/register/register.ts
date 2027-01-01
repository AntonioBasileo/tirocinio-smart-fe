import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { Api } from '../../core/api';
import { errorMessage, isOutOfDate } from '../../core/http';
import { RegisterEntry } from '../../core/models';
import { Notifications } from '../../core/notifications';
import { canApproveDays, canWriteRegister } from '../../core/permissions';
import { Session } from '../../core/session';
import { dayInItaly, DurationPipe, ENTRY_STATUS } from '../../shared/format';
import { keepFocus } from '../../shared/keep-focus';
import { kept } from '../../shared/kept';
import { BADGE_TONES, StatusBadge } from '../../shared/status-badge';
import { Dialog, ReasonDialog, State } from '../../shared/ui';
import { Button, IconButton } from '../../shared/button';
import { PageHeader } from '../../shared/page-header';
import { EmptyState } from '../../shared/empty-state';
import { EntryDialog } from './entry-dialog';
import { exportRegister } from './export-register';
import { Writes } from '../../core/writes';

/** Percentages of the ring of the hours: the gap between two arcs, and the shortest arc seen. */
const RING_GAP = 1.5;
const RING_MIN = 1.5;

/**
 * Where the arcs of the ring end. Every part above zero is seen, also when very small or beyond the
 * required hours, and a gap inside the ring tells approved and to be approved apart whatever their
 * colours are.
 */
function ring(approvedMinutes: number, loggedMinutes: number, requiredMinutes: number) {
  if (!requiredMinutes) {
    return { start: 0, approved: 0, from: 0, to: 0 };
  }
  const share = (minutes: number) => (minutes / requiredMinutes) * 100;
  const hasApproved = approvedMinutes > 0;
  const hasPending = loggedMinutes > approvedMinutes;
  const split = hasApproved && hasPending;
  const hasMissing = loggedMinutes < requiredMinutes;
  // The missing hours keep their place too.
  const end = hasMissing ? 100 - RING_MIN : 100;
  // A full ring needs the gap also where it closes.
  const start = split && !hasMissing ? RING_GAP : 0;
  const approved = hasApproved
    ? Math.min(
        Math.max(share(approvedMinutes), start + RING_MIN),
        split ? end - RING_GAP - RING_MIN : end,
      )
    : 0;
  const from = split ? approved + RING_GAP : approved;
  const to = hasPending ? Math.min(Math.max(share(loggedMinutes), from + RING_MIN), end) : from;
  return { start, approved, from, to };
}

/** Attendance register of an internship. */
@Component({
  selector: 'app-register',
  imports: [
    Button,
    DatePipe,
    Dialog,
    DurationPipe,
    EmptyState,
    EntryDialog,
    IconButton,
    PageHeader,
    ReasonDialog,
    RouterLink,
    State,
    StatusBadge,
  ],
  templateUrl: './register.html',
  styleUrl: './register.css',
})
export class RegisterPage {
  private readonly api = inject(Api);
  private readonly notifications = inject(Notifications);
  private readonly role = inject(Session).user()!.role;

  /** From the route, or from the page of the menu. */
  readonly id = input.required<string>();
  /** Shown as the page of the menu, which has nothing to go back to. */
  readonly fromMenu = input(false);
  /** What had failed is being read again. */
  readonly retried = output<void>();
  /** A reading of this page has failed, and it says so. */
  readonly failed = computed(() => !!(this.internship.error() || this.register.error()));

  protected readonly labels = ENTRY_STATUS;
  protected readonly tones = BADGE_TONES;
  protected readonly isPromoter = this.role === 'PROMOTER_TUTOR';

  protected readonly internship = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.api.internship(params),
  });
  protected readonly register = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.api.register(params),
  });

  private readonly keepFocus = keepFocus(this.register.isLoading);

  /** What is on screen of the two readings. */
  protected readonly item = kept(this.id, this.internship);
  protected readonly data = kept(this.id, this.register);

  /** The resource whose state is shown: the internship only when it is the one that failed. */
  protected readonly shown = computed(() =>
    this.internship.error() && !this.register.error() ? this.internship : this.register,
  );

  protected readonly interrupted = computed(() => this.item()?.status === 'INTERRUPTED');
  /** An interrupted internship leaves its register to be read only. */
  protected readonly canApprove = computed(() => canApproveDays(this.role) && !this.interrupted());
  protected readonly canWrite = computed(
    () => canWriteRegister(this.role) && this.item()?.status === 'ACTIVE',
  );
  /** The latest days first: the register and its export keep the order of the days. */
  private readonly rows = computed(() => [...(this.data()?.entries ?? [])].reverse());
  /** The days by month, with the hours of each: rejected days do not count. */
  protected readonly months = computed(() => {
    const months: { first: string; minutes: number; entries: RegisterEntry[] }[] = [];
    for (const entry of this.rows()) {
      const first = `${entry.date.slice(0, 7)}-01`;
      let month = months.at(-1);
      if (month?.first !== first) {
        month = { first, minutes: 0, entries: [] };
        months.push(month);
      }
      month.entries.push(entry);
      month.minutes += entry.status === 'REJECTED' ? 0 : entry.minutes;
    }
    return months;
  });
  /** The first day that can be written: the one, in Italy, on which the internship started. */
  protected readonly firstDay = computed(() => {
    const startedAt = this.item()?.startedAt;
    return startedAt ? dayInItaly(startedAt) : null;
  });
  private readonly pending = computed(
    () => this.data()?.entries.filter(({ status }) => status === 'PENDING') ?? [],
  );
  protected readonly pendingCount = computed(() => this.pending().length);
  /** The hours by where they are: the ring and the list next to it. */
  protected readonly figures = computed(() => {
    const data = this.data();
    if (!data) {
      return null;
    }
    const { loggedMinutes, approvedMinutes, requiredMinutes } = data;
    return {
      pending: data.entries
        .filter(({ status }) => status === 'PENDING')
        .reduce((total, { minutes }) => total + minutes, 0),
      missing: Math.max(0, requiredMinutes - loggedMinutes),
      ring: ring(approvedMinutes, loggedMinutes, requiredMinutes),
    };
  });
  /** Entries chosen by the host organization, forgotten when the register changes. */
  protected readonly chosen = linkedSignal(() => {
    this.pending();
    return new Set<string>();
  });
  /** All days approved and required hours reached. */
  protected readonly approvable = computed(() => {
    const data = this.data();
    if (!data) {
      return false;
    }
    const { entries, approvedMinutes, requiredMinutes, finalApproval } = data;
    return (
      !finalApproval &&
      entries.every(({ status }) => status === 'APPROVED') &&
      approvedMinutes >= requiredMinutes
    );
  });

  /** Undefined while the dialog is closed, null for a new entry. */
  protected readonly editing = signal<RegisterEntry | null | undefined>(undefined);
  protected readonly rejecting = signal<RegisterEntry | null>(null);
  protected readonly refusal = signal('');
  protected readonly keptReason = signal<{ id: string; text: string } | null>(null);
  protected readonly deleting = signal<RegisterEntry | null>(null);
  /** The approved minutes seen when the final approval was asked, null while it is not. */
  protected readonly confirmingFinal = signal<number | null>(null);
  /** A window that writes on this internship is open. */
  readonly writing = computed(() => this.editing() !== undefined || this.deleting() !== null);
  /** The file is being made: the button says so, and a second press does nothing. */
  protected readonly exporting = signal(false);
  /** Both belong to one internship: they do not follow to another. */
  protected readonly busy = linkedSignal({ source: () => this.id(), computation: () => false });
  protected readonly error = linkedSignal({ source: () => this.id(), computation: () => '' });

  constructor() {
    // A window closed after a failure: what was sent may have arrived all the same.
    inject(Writes)
      .stale.pipe(takeUntilDestroyed())
      .subscribe(() => this.reread());
  }

  /** Reads again what is on screen. */
  reload(): void {
    this.internship.reload();
    this.register.reload();
  }

  protected retry(): void {
    for (const resource of [this.internship, this.register]) {
      if (resource.error()) {
        resource.reload();
      }
    }
    this.retried.emit();
  }

  protected toggle(id: string): void {
    this.chosen.update((chosen) => {
      const next = new Set(chosen);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });
  }

  protected chooseAll(): void {
    this.chosen.set(new Set(this.pending().map(({ id }) => id)));
  }

  protected approveChosen(): void {
    const entries = this.pending()
      .filter(({ id }) => this.chosen().has(id))
      .map(({ id, version }) => ({ id, version }));
    this.run(this.api.approveEntries(this.id(), entries));
  }

  /** The window stays until the answer, with the reason in it. */
  protected reject(entry: RegisterEntry, reason: string): void {
    const id = this.id();
    this.busy.set(true);
    this.error.set('');
    this.refusal.set('');
    this.api.rejectEntry(id, entry, reason).subscribe({
      complete: () => {
        this.busy.set(false);
        this.abandon();
        this.keepFocus();
        this.reread();
      },
      error: (failure: unknown) => {
        if (id !== this.id()) {
          return;
        }
        this.busy.set(false);
        // The day is not the one on screen any more: it is to be looked at again, and the reason
        // is found in the window when it is opened again.
        if (isOutOfDate(failure)) {
          this.keptReason.set({ id: entry.id, text: reason });
          this.rejecting.set(null);
          this.error.set(errorMessage(failure));
          this.keepFocus();
          this.register.reload();
        } else {
          this.refusal.set(errorMessage(failure));
        }
      },
    });
  }

  /** The window of the reason is closed for good. */
  protected abandon(): void {
    this.rejecting.set(null);
    this.refusal.set('');
    this.keptReason.set(null);
  }

  protected remove(entry: RegisterEntry): void {
    this.deleting.set(null);
    this.run(this.api.deleteEntry(this.id(), entry.id));
  }

  protected approveAll(approvedMinutes: number): void {
    this.confirmingFinal.set(null);
    this.run(this.api.approveRegister(this.id(), approvedMinutes));
  }

  /** The day of the window has been saved. */
  protected changed(): void {
    this.editing.set(undefined);
    this.reread();
  }

  /** After a write. A window open meanwhile stays, with what has been typed in it. */
  private reread(): void {
    this.register.reload();
    this.internship.reload();
    this.notifications.refresh();
  }

  protected export(): void {
    const item = this.item();
    const data = this.data();
    if (item && data) {
      if (this.exporting()) {
        return;
      }
      this.error.set('');
      this.exporting.set(true);
      exportRegister(item, data)
        .catch(() => this.error.set('Esportazione non riuscita. Riprova.'))
        .finally(() => this.exporting.set(false));
    }
  }

  private run(request: Observable<unknown>): void {
    const id = this.id();
    this.busy.set(true);
    this.error.set('');
    request.subscribe({
      complete: () => {
        this.busy.set(false);
        this.keepFocus();
        this.reread();
      },
      error: (failure: unknown) => {
        // Another internship may be on screen by now: what was refused is not about it.
        if (id !== this.id()) {
          return;
        }
        this.busy.set(false);
        this.error.set(errorMessage(failure));
        this.register.reload();
      },
    });
  }
}
