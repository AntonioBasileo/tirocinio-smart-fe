import { DatePipe } from '@angular/common';
import { Component, inject, linkedSignal, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationSkipped, Router, RouterLink } from '@angular/router';
import { filter } from 'rxjs';
import { Api } from '../../core/api';
import { errorMessage, isOutOfDate } from '../../core/http';
import { Internship, InternshipStatus } from '../../core/models';
import { canDecide } from '../../core/permissions';
import { Session } from '../../core/session';
import { DurationPipe, INTERNSHIP_STATUS } from '../../shared/format';
import { Avatar } from '../../shared/avatar';
import { Button } from '../../shared/button';
import { PageHeader } from '../../shared/page-header';
import { BADGE_TONES, StatusBadge } from '../../shared/status-badge';
import { Pager, ReasonDialog, State } from '../../shared/ui';
import { InterruptDialog } from './interrupt-dialog';
import { keepFocus } from '../../shared/keep-focus';
import { Writes } from '../../core/writes';

const TITLES = {
  STUDENT: ['Il mio tirocinio', 'Le tue richieste e il tirocinio in corso.'],
  PROFESSOR: ['Tirocini', 'Gli studenti che hanno scelto un tirocinio con te.'],
  COMPANY: ['Tirocinanti', 'Le richieste da valutare e gli studenti in azienda.'],
  ADMIN: ['Tirocini', 'I tirocini degli studenti.'],
};

/** The internships that concern the logged-in user. */
@Component({
  selector: 'app-internships',
  imports: [
    Avatar,
    Button,
    DatePipe,
    DurationPipe,
    InterruptDialog,
    PageHeader,
    Pager,
    ReasonDialog,
    RouterLink,
    State,
    StatusBadge,
  ],
  templateUrl: './internships.html',
  styles: `
    article {
      display: flex;
      flex-direction: column;
      align-items: stretch;
      gap: 12px;
      min-width: 0;
    }
    article p {
      margin: 0;
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
    }
    .actions {
      margin-top: auto;
    }
    .actions:empty {
      display: none;
    }
  `,
})
export class Internships {
  private readonly api = inject(Api);

  protected readonly role = inject(Session).user()!.role;
  protected readonly title = TITLES[this.role];
  protected readonly labels = INTERNSHIP_STATUS;
  protected readonly tones = BADGE_TONES;
  /** The company does not see the requests that the professor has not approved yet. */
  protected readonly statuses = Object.entries(INTERNSHIP_STATUS).filter(
    ([status]) => this.role !== 'COMPANY' || status !== 'PENDING_PROFESSOR',
  );
  protected readonly canDecide = canDecide;
  protected readonly size = 12;

  /** The admin starts from the active ones. */
  protected readonly status = signal<InternshipStatus | ''>(this.role === 'ADMIN' ? 'ACTIVE' : '');
  protected readonly page = linkedSignal(() => {
    this.status();
    return 0;
  });
  protected readonly internships = rxResource({
    params: () => ({ status: this.status(), page: this.page(), size: this.size }),
    stream: ({ params }) => this.api.internships(params),
  });

  private readonly keepFocus = keepFocus(this.internships.isLoading);

  protected readonly rejecting = signal<Internship | null>(null);
  protected readonly interrupting = signal<Internship | null>(null);
  protected readonly refusal = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  constructor() {
    // A link to this page followed while on it, such as that of a notification: the list is read
    // again, since the router does nothing.
    inject(Router)
      .events.pipe(
        filter((event) => event instanceof NavigationSkipped),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.internships.reload());
    // A window closed after a failure: what was sent may have arrived all the same.
    inject(Writes)
      .stale.pipe(takeUntilDestroyed())
      .subscribe(() => this.internships.reload());
  }

  protected abandon(): void {
    this.rejecting.set(null);
    this.refusal.set('');
  }

  /** Also after a refusal: the internship may have changed in the meantime. */
  protected closeInterruption(): void {
    this.interrupting.set(null);
    this.internships.reload();
  }

  protected decide(item: Internship, decision: 'approve' | 'reject' | 'cancel', reason?: string) {
    this.busy.set(true);
    this.error.set('');
    this.refusal.set('');
    this.api.decideInternship(item.id, decision, reason).subscribe({
      next: () => {
        this.busy.set(false);
        this.abandon();
        this.keepFocus();
        this.internships.reload();
      },
      error: (failure: unknown) => {
        this.busy.set(false);
        // The window of the reason stays with it, unless the request is no longer as shown.
        if (decision === 'reject' && !isOutOfDate(failure)) {
          this.refusal.set(errorMessage(failure));
          return;
        }
        this.abandon();
        this.error.set(errorMessage(failure));
        this.internships.reload();
      },
    });
  }
}
