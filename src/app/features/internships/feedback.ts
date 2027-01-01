import { DatePipe } from '@angular/common';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Api } from '../../core/api';
import { errorMessage, UnknownOutcome } from '../../core/http';
import { Internship, InternshipStatus } from '../../core/models';
import { Session } from '../../core/session';
import { CHOICES, lastValue, ListSearch } from '../../shared/list-search';
import { State } from '../../shared/ui';
import { Avatar } from '../../shared/avatar';
import { Button } from '../../shared/button';
import { PageHeader } from '../../shared/page-header';
import { Frozen } from '../../shared/frozen';

/** The internships a feedback can be about, or has been. */
const STATUSES: InternshipStatus[] = ['ACTIVE', 'COMPLETED', 'INTERRUPTED'];

/** Feedback on the trainees: written by the host organization, read by the promoter tutor. */
@Component({
  selector: 'app-feedback',
  styles: `
    app-list-search,
    .list {
      max-width: 760px;
    }
    .list {
      margin-top: 16px;
    }
    .text {
      margin: 10px 0 0;
      white-space: pre-line;
    }
  `,
  imports: [Frozen, Avatar, Button, DatePipe, ListSearch, PageHeader, State],
  template: `
    <app-page-header heading="Feedback" kicker="Valutazioni">
      @if (isHost) {
        <p subtitle>Scrivi un feedback sui tuoi tirocinanti.</p>
      } @else {
        <p subtitle>I feedback dei tutor ospitanti sui tuoi tirocinanti.</p>
      }
    </app-page-header>
    <app-list-search
      label="Cerca tirocinio"
      inputId="internship-search"
      [shown]="found()?.items?.length ?? 0"
      [total]="found()?.total ?? 0"
      [(query)]="search"
    />
    <app-state
      [resource]="internships"
      [empty]="internships.hasValue() && !eligible().length && !search()"
      emptyText="Non ci sono tirocini attivi o conclusi."
      emptyIcon="chat"
      (retry)="internships.reload()"
    />
    @if (eligible().length) {
      <div class="stack list">
        <div class="field">
          <label for="internship">Tirocinante</label>
          <select #choice id="internship" class="input" (change)="selected.set(choice.value)">
            @for (item of eligible(); track item.id) {
              <option [value]="item.id" [selected]="item.id === selected()">
                {{ item.trainee.lastName }} {{ item.trainee.firstName }} · {{ item.offer.title }}
              </option>
            }
          </select>
        </div>

        @if (isHost && interrupted()) {
          <p class="notice">Il tirocinio è stato interrotto: non si aggiungono nuovi feedback.</p>
        } @else if (isHost) {
          <app-frozen [locked]="sending()">
            <form class="card form" (submit)="send($event)">
              <div class="field">
                <label for="text">Nuovo feedback</label>
                <textarea
                  #text
                  id="text"
                  class="input"
                  rows="4"
                  maxlength="2000"
                  required
                  aria-describedby="text-hint"
                  [value]="draft()"
                  (input)="write(text.value)"
                ></textarea>
                <p id="text-hint" class="hint">
                  Scrivi il testo per inviarlo. Lo leggerà il tutor promotore e non potrai
                  modificarlo.
                </p>
              </div>
              @if (error()) {
                <p class="error" role="alert">{{ error() }}</p>
              }
              <div class="actions">
                <button
                  type="submit"
                  appButton="primary"
                  icon="send"
                  [busy]="sending()"
                  [disabled]="sending() || !draft().trim() || checking()"
                >
                  Invia
                </button>
              </div>
            </form>
          </app-frozen>
          @if (unsure() === selected() && !checking()) {
            <p class="notice warning" role="status">
              L’elenco qui sotto è stato riletto: se il feedback c’è già, non inviarlo di nuovo.
            </p>
          }
        }

        <app-state
          [resource]="feedback"
          [empty]="feedback.hasValue() && !feedback.value().length"
          emptyText="Nessun feedback per questo tirocinio."
          emptyIcon="chat"
          (retry)="feedback.reload()"
        />
        @if (feedback.hasValue()) {
          @for (item of feedback.value(); track item.id) {
            <article class="card">
              <div class="who">
                <app-avatar [person]="item.author" />
                <span class="muted">
                  {{ item.author.firstName }} {{ item.author.lastName }} ·
                  {{ item.createdAt | date: 'd MMM y' }}
                </span>
              </div>
              <p class="text">{{ item.text }}</p>
            </article>
          }
        }
      </div>
    }
  `,
})
export class FeedbackPage {
  private readonly api = inject(Api);
  protected readonly isHost = inject(Session).user()?.role === 'HOST_TUTOR';

  protected readonly search = signal('');
  protected readonly internships = rxResource({
    params: () => this.search(),
    stream: ({ params }) =>
      this.api.internships({ q: params, status: [...STATUSES], size: CHOICES }),
  });
  protected readonly found = lastValue(this.internships);
  protected readonly eligible = computed(
    () => this.found()?.items.filter(({ status }) => STATUSES.includes(status)) ?? [],
  );
  /** The one picked, while on the list; otherwise the first one found. */
  protected readonly selected = linkedSignal<Internship[], string | undefined>({
    source: this.eligible,
    computation: (items, previous) =>
      items.some(({ id }) => id === previous?.value) ? previous?.value : items[0]?.id,
  });
  protected readonly interrupted = computed(
    () => this.eligible().find(({ id }) => id === this.selected())?.status === 'INTERRUPTED',
  );
  protected readonly feedback = rxResource({
    params: () => this.selected(),
    stream: ({ params }) => this.api.feedback(params),
  });

  /** One text for each internship: a search does not lose what has been written. */
  private readonly drafts = signal<Record<string, string>>({});
  protected readonly draft = computed(() => this.drafts()[this.selected() ?? ''] ?? '');
  protected readonly sending = signal(false);
  /** A failed sending is told only where it happened. */
  private readonly errors = signal<Record<string, string>>({});
  protected readonly error = computed(() => this.errors()[this.selected() ?? ''] ?? '');

  /** The internship whose feedback may or may not have arrived. */
  protected readonly unsure = signal('');
  /** Nothing is sent again before the list has been seen. */
  protected readonly checking = computed(
    () =>
      this.unsure() === this.selected() && (this.feedback.isLoading() || !this.feedback.hasValue()),
  );

  protected write(text: string, id = this.selected()): void {
    if (id) {
      this.drafts.update((drafts) => ({ ...drafts, [id]: text }));
    }
  }

  protected send(event: Event): void {
    event.preventDefault();
    const id = this.selected();
    const text = this.draft().trim();
    if (!id || !text) {
      return;
    }
    this.sending.set(true);
    this.setError(id, '');
    this.unsure.set('');
    this.api.addFeedback(id, text).subscribe({
      next: () => {
        this.sending.set(false);
        this.write('', id);
        this.feedback.reload();
      },
      error: (failure: unknown) => {
        this.sending.set(false);
        this.setError(id, errorMessage(failure));
        if (failure instanceof UnknownOutcome) {
          this.unsure.set(id);
          this.feedback.reload();
        }
      },
    });
  }

  private setError(id: string, message: string): void {
    this.errors.update((errors) => ({ ...errors, [id]: message }));
  }
}
