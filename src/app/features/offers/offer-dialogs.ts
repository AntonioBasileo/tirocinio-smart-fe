import { Recheck } from '../../shared/recheck';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  OnInit,
  output,
  signal,
  untracked,
  viewChildren,
  viewChild,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import {
  form,
  FormField,
  FormRoot,
  max,
  maxLength,
  min,
  required,
  SchemaPath,
  validate,
} from '@angular/forms/signals';
import { of, tap, catchError, map, throwError, EMPTY, expand, last } from 'rxjs';
import { Api } from '../../core/api';
import { errorMessage, UnknownOutcome } from '../../core/http';
import { DegreeLevel, HourDefaults, Offer, OfferInput, Page } from '../../core/models';
import { Session } from '../../core/session';
import { FieldError, requiredText, submission } from '../../shared/forms';
import { CHOICES, lastValue, ListSearch } from '../../shared/list-search';
import { ConfirmDialog, Dialog, Skills, State } from '../../shared/ui';
import { Button } from '../../shared/button';

/** The largest page the back end gives. */
const MAX_SIZE = 100;

function wholeHours(path: SchemaPath<number>): void {
  validate(path, ({ value }) =>
    Number.isInteger(value())
      ? undefined
      : { kind: 'integer', message: 'Inserisci un numero intero di ore.' },
  );
}

/** New offer, or change of an existing one. */
@Component({
  selector: 'app-offer-dialog',
  imports: [
    Recheck,
    Button,
    ConfirmDialog,
    Dialog,
    FieldError,
    FormField,
    FormRoot,
    ListSearch,
    Skills,
    State,
  ],
  template: `
    <app-dialog
      #dialog
      [heading]="offer() ? 'Modifica offerta' : 'Nuova offerta'"
      (closed)="closed.emit()"
    >
      <form #element class="form" [formRoot]="form">
        @if (isAdmin && !offer()) {
          <app-list-search
            label="Cerca azienda"
            inputId="company-search"
            [shown]="found()?.items?.length ?? 0"
            [total]="found()?.total ?? 0"
            [(query)]="companySearch"
          />
          @if (companies.error()) {
            <app-state [resource]="companies" (retry)="companies.reload()" />
          }
          <div class="field">
            <label for="company">Azienda</label>
            <select id="company" class="input" [formField]="form.companyId">
              <option value="">Scegli…</option>
              @for (company of found()?.items; track company.id) {
                <option [value]="company.id">{{ company.name }}</option>
              }
            </select>
            <app-field-error [field]="form.companyId" />
          </div>
        }
        <div class="field">
          <label for="title">Titolo</label>
          <input id="title" class="input" [formField]="form.title" />
          <app-field-error [field]="form.title" />
        </div>
        <div class="field">
          <label for="description">Descrizione</label>
          <textarea
            id="description"
            class="input"
            rows="4"
            [formField]="form.description"
          ></textarea>
          <app-field-error [field]="form.description" />
        </div>
        <div class="columns">
          <div>
            <div class="field">
              <label for="level">Corso di laurea</label>
              <select
                id="level"
                class="input"
                [formField]="form.degreeLevel"
                (change)="useDefaultHours()"
              >
                <option value="BACHELOR">Triennale</option>
                <option value="MASTER">Magistrale</option>
              </select>
            </div>
          </div>
          <div>
            <div class="field">
              <label for="hours">Monte ore</label>
              <input id="hours" class="input" type="number" [formField]="form.requiredHours" />
              <app-field-error [field]="form.requiredHours" />
            </div>
          </div>
        </div>
        <div class="columns">
          <div>
            <div class="field">
              <label for="location">Sede (facoltativa)</label>
              <input id="location" class="input" [formField]="form.location" />
            </div>
          </div>
          <div>
            <div class="field">
              <label for="status">Stato</label>
              <select id="status" class="input" [formField]="form.status">
                <option value="OPEN">Aperta</option>
                <option value="CLOSED">Chiusa</option>
              </select>
            </div>
          </div>
        </div>
        <app-skills label="Hard skill" inputId="offer-hard" [(skills)]="hardSkills" />
        <app-skills label="Soft skill" inputId="offer-soft" [(skills)]="softSkills" />
        @if (doubted() !== undefined) {
          <app-recheck [read]="readOffers()" />
        }
        @if (error()) {
          <p class="error" role="alert">{{ error() }}</p>
        }
        <div class="window-foot">
          <button type="button" appButton [disabled]="dialog.locked()" (click)="dialog.close()">
            Annulla
          </button>
          <button
            type="submit"
            appButton="primary"
            icon="check"
            [busy]="form().submitting()"
            [disabled]="form().submitting() || checking()"
          >
            Salva
          </button>
        </div>
      </form>
      @if (confirming()) {
        <app-confirm-dialog
          heading="Chiudere l’offerta?"
          [message]="closingMessage"
          [detail]="pending.hasValue() ? pendingLabel + ' ' + pending.value().count + '.' : ''"
          action="Conferma chiusura"
          [danger]="true"
          (answered)="answer($event, element)"
        />
      }
    </app-dialog>
  `,
})
export class OfferDialog implements OnInit {
  private readonly api = inject(Api);

  readonly offer = input<Offer | null>(null);
  readonly defaults = input.required<HourDefaults>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly isAdmin = inject(Session).user()?.role === 'ADMIN';
  protected readonly error = signal('');
  protected readonly hardSkills = linkedSignal(() => this.offer()?.hardSkills ?? []);
  protected readonly softSkills = linkedSignal(() => this.offer()?.softSkills ?? []);
  protected readonly companySearch = signal('');
  protected readonly companies = rxResource({
    params: () => (this.isAdmin ? this.companySearch() : undefined),
    stream: ({ params }) =>
      this.api.companies({ agreementStatus: 'ACTIVE', q: params, size: CHOICES }),
  });
  protected readonly found = lastValue(this.companies);

  private readonly model = signal({
    companyId: '',
    title: '',
    description: '',
    degreeLevel: 'BACHELOR' as DegreeLevel,
    requiredHours: 0,
    location: '',
    status: 'OPEN' as 'OPEN' | 'CLOSED',
  });
  protected readonly form = form(
    this.model,
    (path) => {
      required(path.companyId, {
        message: 'Scegli l’azienda.',
        when: () => this.isAdmin && !this.offer(),
      });
      maxLength(path.location, 200, { message: 'Al massimo 200 caratteri.' });
      requiredText(path.title, 'Inserisci il titolo.');
      maxLength(path.title, 120, { message: 'Al massimo 120 caratteri.' });
      requiredText(path.description, 'Inserisci la descrizione.');
      maxLength(path.description, 2000, { message: 'Al massimo 2000 caratteri.' });
      required(path.requiredHours, { message: 'Inserisci il monte ore.' });
      min(path.requiredHours, 1, { message: 'Il monte ore deve essere positivo.' });
      max(path.requiredHours, 10000, { message: 'Il monte ore è al massimo 10000.' });
      wholeHours(path.requiredHours);
    },
    { submission: submission(() => this.save(), this.error) },
  );

  /**
   * The titles of the new offers that may or may not be in the list: saving one again would double
   * it.
   */
  private readonly unsure = signal<readonly string[]>([]);
  /** The one in the form if in doubt, otherwise the latest: a changed title does not hide it. */
  protected readonly doubted = computed(() => {
    const titles = this.unsure();
    const written = this.model().title.trim();
    return titles.includes(written) ? written : titles.at(-1);
  });
  private readonly recheck = viewChild(Recheck);
  protected readonly checking = computed(
    () => this.doubted() !== undefined && !this.recheck()?.ready(),
  );
  protected readonly readOffers = computed(() => {
    const title = this.doubted() ?? '';
    return () => this.readOffersTitled(title);
  });

  private readOffersTitled(title: string) {
    const read = (page: number) => this.api.offers({ q: title, page, size: MAX_SIZE });
    const has = ({ items }: Page<Offer>) => items.some((offer) => offer.title === title);
    // Many titles may contain the one sent: every page is read, until it is found.
    return read(0).pipe(
      expand((found) =>
        !has(found) && (found.page + 1) * found.size < found.total ? read(found.page + 1) : EMPTY,
      ),
      last(),
      map((found) =>
        has(found)
          ? `Nell’elenco c’è già un’offerta «${title}»: se è quella inviata, non salvarla di nuovo.`
          : `Nell’elenco per ora non c’è un’offerta «${title}»: puoi salvare di nuovo.`,
      ),
    );
  }

  private readonly skillLists = viewChildren(Skills);

  constructor() {
    // A company that a search has taken off the list is no longer chosen: what is not seen is not
    // sent.
    effect(() => {
      if (!this.companies.hasValue()) {
        return;
      }
      const { items } = this.companies.value();
      const { companyId } = untracked(this.model);
      if (!this.offer() && companyId && !items.some(({ id }) => id === companyId)) {
        this.model.update((data) => ({ ...data, companyId: '' }));
      }
    });
  }

  protected readonly confirming = signal(false);
  private closingConfirmed = false;

  private readonly isCompany = inject(Session).user()?.role === 'COMPANY';
  /** A company knows only of the requests that have reached it: no number for the others. */
  protected readonly closingMessage =
    'Le richieste di tirocinio in attesa per questa offerta verranno eliminate. ' +
    'I tirocini attivi continuano.' +
    (this.isCompany ? ' Saranno eliminate anche quelle che non ti sono ancora arrivate.' : '');
  protected readonly pendingLabel = this.isCompany
    ? 'Richieste arrivate a te e ancora in attesa:'
    : 'Richieste in attesa in questo momento:';
  protected readonly pending = rxResource({
    params: () => (this.confirming() ? this.offer()?.id : undefined),
    stream: ({ params }) => this.api.offerPendingRequests(params),
  });

  protected answer(confirmed: boolean, element: HTMLFormElement): void {
    this.confirming.set(false);
    if (confirmed) {
      this.closingConfirmed = true;
      element.requestSubmit();
    }
  }

  ngOnInit(): void {
    const offer = this.offer();
    if (offer) {
      this.model.set({
        companyId: offer.company.id,
        title: offer.title,
        description: offer.description,
        degreeLevel: offer.degreeLevel,
        requiredHours: offer.requiredHours,
        location: offer.location ?? '',
        status: offer.status,
      });
    } else {
      this.useDefaultHours();
    }
  }

  protected useDefaultHours(): void {
    const { bachelor, master } = this.defaults();
    this.model.update((data) => ({
      ...data,
      requiredHours: data.degreeLevel === 'MASTER' ? master : bachelor,
    }));
  }

  private save() {
    this.skillLists().forEach((list) => list.commit());
    const data = this.model();
    const confirmed = this.closingConfirmed;
    // One answer is good for one attempt.
    this.closingConfirmed = false;
    if (this.offer()?.status === 'OPEN' && data.status === 'CLOSED' && !confirmed) {
      this.confirming.set(true);
      return of(null);
    }
    const input: OfferInput = {
      ...data,
      companyId: this.isAdmin ? data.companyId : null,
      location: data.location.trim() || null,
      hardSkills: this.hardSkills(),
      softSkills: this.softSkills(),
    };
    const title = input.title.trim();
    // Sent again after the check; what is in doubt under other titles stays so.
    this.unsure.update((titles) => titles.filter((other) => other !== title));
    return this.api.saveOffer(input, this.offer()?.id).pipe(
      tap(() => this.saved.emit()),
      catchError((failure: unknown) => {
        // Changing an offer can be repeated; a new one would be there twice.
        if (!this.offer() && failure instanceof UnknownOutcome) {
          this.unsure.update((titles) => [...titles, title]);
        }
        return throwError(() => failure);
      }),
    );
  }
}

/** The default hours of the two degree levels. */
@Component({
  selector: 'app-hours-dialog',
  imports: [Button, Dialog, FieldError, FormField, FormRoot],
  template: `
    <app-dialog #dialog heading="Monte ore predefinito" (closed)="closed.emit()">
      <form class="form" [formRoot]="form">
        <p class="hint">Valgono per le nuove offerte: quelle esistenti non cambiano.</p>
        <div class="field">
          <label for="bachelor">Triennale (ore)</label>
          <input id="bachelor" class="input" type="number" [formField]="form.bachelor" />
          <app-field-error [field]="form.bachelor" />
        </div>
        <div class="field">
          <label for="master">Magistrale (ore)</label>
          <input id="master" class="input" type="number" [formField]="form.master" />
          <app-field-error [field]="form.master" />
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
            appButton="primary"
            icon="check"
            [busy]="form().submitting()"
            [disabled]="form().submitting()"
          >
            Salva
          </button>
        </div>
      </form>
    </app-dialog>
  `,
})
export class HoursDialog implements OnInit {
  private readonly api = inject(Api);

  readonly defaults = input.required<HourDefaults>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly error = signal('');
  private readonly model = signal<HourDefaults>({ bachelor: 0, master: 0 });
  protected readonly form = form(
    this.model,
    (path) => {
      for (const field of [path.bachelor, path.master]) {
        required(field, { message: 'Inserisci le ore.' });
        min(field, 1, { message: 'Le ore devono essere positive.' });
        max(field, 10000, { message: 'Al massimo 10000 ore.' });
        wholeHours(field);
      }
    },
    {
      submission: submission(
        () => this.api.saveHourDefaults(this.model()).pipe(tap(() => this.saved.emit())),
        this.error,
      ),
    },
  );

  ngOnInit(): void {
    this.model.set({ ...this.defaults() });
  }
}

/** A professor proposes an offer to one of their students. */
@Component({
  selector: 'app-propose-dialog',
  styles: `
    app-list-search {
      margin-bottom: 16px;
    }
  `,
  imports: [Recheck, Button, Dialog, ListSearch, State],
  template: `
    <app-dialog #dialog heading="Proponi a uno studente" (closed)="closed.emit()">
      <p class="muted">{{ offer().title }} · {{ offer().company.name }}</p>
      <app-list-search
        label="Cerca studente"
        inputId="student-search"
        [shown]="found()?.items?.length ?? 0"
        [total]="found()?.total ?? 0"
        [(query)]="search"
      />
      <app-state
        [resource]="students"
        [empty]="students.hasValue() && !eligible().length && !search()"
        emptyText="Nessuno dei tuoi studenti è del corso di laurea richiesto."
        (retry)="students.reload()"
      />
      @if (eligible().length) {
        <form class="form" (submit)="send($event, student.value)">
          <div class="field">
            <label for="student">Studente</label>
            <select
              #student
              id="student"
              class="input"
              required
              (change)="chosen.set(student.value)"
            >
              @for (item of eligible(); track item.id) {
                <option [value]="item.id" [selected]="item.id === selected()">
                  {{ item.lastName }} {{ item.firstName }}
                </option>
              }
            </select>
          </div>
          <div class="field">
            <label for="message">Messaggio (facoltativo)</label>
            <textarea
              #field
              id="message"
              class="input"
              rows="3"
              maxlength="500"
              [value]="message()"
              (input)="message.set(field.value)"
            ></textarea>
          </div>
          @if (error()) {
            <p class="error" role="alert">{{ error() }}</p>
          }
          @if (inDoubt()) {
            <app-recheck [read]="readProposals()" />
          }
          <div class="window-foot">
            <button type="button" appButton [disabled]="dialog.locked()" (click)="dialog.close()">
              Annulla
            </button>
            <button
              type="submit"
              appButton="primary"
              icon="send"
              [busy]="sending()"
              [disabled]="sending() || checking()"
            >
              Invia proposta
            </button>
          </div>
        </form>
      }
    </app-dialog>
  `,
})
export class ProposeDialog {
  private readonly api = inject(Api);

  readonly offer = input.required<Offer>();
  readonly closed = output<void>();
  readonly sent = output<void>();

  protected readonly sending = signal(false);
  /** It is about the student chosen when it came: choosing another one takes it away. */
  protected readonly error = linkedSignal({
    source: (): string | undefined => this.selected(),
    computation: () => '',
  });
  /** Kept here: the form goes away while a search finds nobody. */
  protected readonly message = signal('');
  protected readonly search = signal('');
  protected readonly students = rxResource({
    params: () => ({ q: this.search(), degreeLevel: this.offer().degreeLevel }),
    stream: ({ params }) => this.api.students({ ...params, size: CHOICES }),
  });
  protected readonly found = lastValue(this.students);

  protected readonly eligible = computed(
    () => this.found()?.items.filter((s) => s.degreeLevel === this.offer().degreeLevel) ?? [],
  );
  /** The student picked, while on the list; otherwise the first one found. */
  protected readonly chosen = signal('');
  protected readonly selected = computed(() =>
    this.eligible().some(({ id }) => id === this.chosen()) ? this.chosen() : this.eligible()[0]?.id,
  );

  /** To whom a proposal may or may not have arrived: sending it again would double it. */
  private readonly unsure = signal<readonly string[]>([]);
  protected readonly inDoubt = computed(() => this.unsure().includes(this.selected() ?? ''));
  private readonly recheck = viewChild(Recheck);
  protected readonly checking = computed(() => this.inDoubt() && !this.recheck()?.ready());
  /** A new one for each student, so that the list is read again for the one chosen. */
  protected readonly readProposals = computed(() => {
    const studentId = this.selected();
    const offerId = this.offer().id;
    return () =>
      this.api
        .proposals()
        .pipe(
          map((all) =>
            all.some((item) => item.student.id === studentId && item.offer.id === offerId)
              ? 'La proposta a questo studente risulta già inviata: non inviarla di nuovo.'
              : 'La proposta a questo studente per ora non risulta: puoi inviarla di nuovo.',
          ),
        );
  });

  protected send(event: Event, studentId: string): void {
    event.preventDefault();
    if (this.checking()) {
      return;
    }
    // What is in doubt about other students stays so.
    this.unsure.update((ids) => ids.filter((id) => id !== studentId));
    this.sending.set(true);
    this.error.set('');
    this.api
      .propose({ studentId, offerId: this.offer().id, message: this.message().trim() || null })
      .subscribe({
        next: () => this.sent.emit(),
        error: (failure: unknown) => {
          this.sending.set(false);
          this.error.set(errorMessage(failure));
          if (failure instanceof UnknownOutcome) {
            this.unsure.update((ids) => [...ids, studentId]);
          }
        },
      });
  }
}
