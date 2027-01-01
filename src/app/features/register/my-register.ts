import { Component, computed, inject, linkedSignal, signal, viewChild } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationSkipped, Router, RouterLink } from '@angular/router';
import { filter } from 'rxjs';
import { Api } from '../../core/api';
import { Internship } from '../../core/models';
import { isWaiting as isPending } from '../../core/permissions';
import { isGone, kept } from '../../shared/kept';
import { State } from '../../shared/ui';
import { RegisterPage } from './register';

/** The largest page of the back end: more than the requests of one trainee. */
const ALL = 100;

/** When a completed or interrupted internship ended. */
const endOf = (item: Internship) => item.completedAt ?? item.interruptedAt ?? item.requestedAt;

const latest = (items: Internship[], date: (item: Internship) => string) =>
  [...items].sort((a, b) => date(b).localeCompare(date(a))).at(0);

const isWaiting = ({ status }: Internship) => isPending(status);
import { Button } from '../../shared/button';
import { Icon } from '../../shared/icon';
import { PageHeader } from '../../shared/page-header';

/**
 * The register of the trainee, reached from the menu: that of the internship in progress or of the
 * last one ended. Without either, why there is none.
 */
@Component({
  selector: 'app-my-register',
  styles: `
    .waiting {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
      padding: 40px 20px;
      text-align: center;
    }
    .waiting > app-icon {
      color: var(--accent-strong);
      --icon-size: 40px;
    }
    p {
      max-width: 60ch;
      margin: 0;
    }
  `,
  imports: [Button, Icon, PageHeader, RegisterPage, RouterLink, State],
  template: `
    @if (shown(); as item) {
      <!-- One message and one button: the register, when it has failed too, retries both. -->
      @if (!register()?.failed()) {
        <app-state [resource]="internships" (retry)="internships.reload()" />
      }
      <app-register [id]="item.id" [fromMenu]="true" (retried)="retryList()" />
    } @else {
      <app-page-header heading="Registro presenze" kicker="Il mio tirocinio" />
      <app-state [resource]="internships" (retry)="internships.reload()" />
      @if (list()) {
        <div class="card waiting">
          <app-icon name="register" />
          @if (request(); as item) {
            <p>
              La tua richiesta per <strong>{{ item.offer.title }}</strong> ({{
                item.hostOrganization.name
              }})
              @switch (item.status) {
                @case ('PENDING_HOST') {
                  è in attesa del tutor ospitante, poi toccherà al tutor promotore.
                }
                @case ('PENDING_PROMOTER') {
                  è in attesa del tutor promotore.
                }
                @case ('REJECTED') {
                  è stata rifiutata
                  {{ item.rejectedBy === 'HOST' ? 'dal tutor ospitante' : 'dal tutor promotore' }}:
                  {{ item.rejectionReason }}
                }
                @default {
                  è stata annullata.
                }
              }
            </p>
          } @else {
            <p>Non hai ancora un tirocinio.</p>
          }
          <p>Il registro si apre quando il tirocinio è attivo.</p>
          @if (waiting()) {
            <a appButton="primary" icon="arrow-right" routerLink="/tirocini">Vedi la richiesta</a>
          } @else {
            <a appButton="primary" icon="offer" routerLink="/offerte">Scegli un’offerta</a>
          }
        </div>
      }
    }
  `,
})
export class MyRegister {
  private readonly api = inject(Api);
  protected readonly register = viewChild(RegisterPage);

  protected readonly internships = rxResource({
    stream: () => this.api.internships({ size: ALL }),
  });
  /** A reading that fails leaves the last list, so that the register stays open. */
  protected readonly list = kept(signal(''), this.internships);
  private readonly items = computed(() => this.list()?.items ?? []);

  /** The internship whose register is to be shown. */
  private readonly opened = computed(() => {
    const items = this.items();
    return (
      items.find(({ status }) => status === 'ACTIVE') ??
      latest(
        items.filter(({ status }) => status === 'COMPLETED' || status === 'INTERRUPTED'),
        endOf,
      )
    );
  });
  /**
   * The internship whose register is shown: it does not change under a form that is open, which
   * would then write on another one.
   */
  protected readonly shown = linkedSignal<
    { opened: Internship | undefined; writing: boolean; gone: boolean },
    Internship | undefined
  >({
    source: () => ({
      opened: this.opened(),
      writing: this.register()?.writing() ?? false,
      gone: isGone(this.internships.error()),
    }),
    computation: ({ opened, writing, gone }, previous) =>
      writing && !gone && previous?.value ? previous.value : opened,
  });
  /** The request that says why there is no register: the one waiting, else the latest. */
  protected readonly request = computed(
    () => this.items().find(isWaiting) ?? latest(this.items(), ({ requestedAt }) => requestedAt),
  );
  protected readonly waiting = computed(() => this.items().some(isWaiting));

  protected retryList(): void {
    if (this.internships.error()) {
      this.internships.reload();
    }
  }

  constructor() {
    // The entry of the menu chosen while on this page: everything is read again, since the router
    // does nothing.
    inject(Router)
      .events.pipe(
        filter((event) => event instanceof NavigationSkipped),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.internships.reload();
        this.register()?.reload();
      });
  }
}
