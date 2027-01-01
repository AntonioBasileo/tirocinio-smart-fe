import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import {
  entry,
  EXPIRES_AT,
  internship,
  managed,
  offer,
  pageOf,
  register,
  trainee,
  TEMPORARY,
  withTemporary,
} from '../../testing/fixtures';
import { configure, left, signIn, TestPage, tracesOf } from '../../testing/page';
import { errorMessage, UnknownOutcome } from './http';
import { Offer, Register, Role } from './models';
import { OAuth } from './oauth';
import { Session } from './session';

/**
 * What follows a write that has not gone well: whether it is known not to have been done, what is
 * read before it can be sent again, and what is left of what has been written.
 */

const MAYBE = 'potrebbe essere';
const REGISTER = '/api/internships/i-1/register';
const TOKEN = '/api/oauth/token';
const HOURS = { hours: 310 };

const freezeTime = () => vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
async function pass(page: TestPage, seconds: number) {
  await vi.advanceTimersByTimeAsync(seconds * 1000);
  await page.settle();
}
/** Whether the browser asks before the page is reloaded or closed. */
const asksToLeave = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
const frozen = (control: Element) => control.matches(':disabled');

afterEach(() => vi.useRealTimers());

describe('outcome of a request', () => {
  /** How it ends for who has made it. */
  function outcome(method: string, url: string, status: number): unknown {
    let failure: unknown;
    TestBed.inject(HttpClient)
      .request(method, url)
      .subscribe({ error: (error: unknown) => (failure = error) });
    const request = TestBed.inject(HttpTestingController).expectOne({ method, url });
    if (status) {
      request.flush({ status }, { status, statusText: 'Error' });
    } else {
      request.error(new ProgressEvent('error'));
    }
    return failure;
  }

  beforeEach(() => {
    configure();
    signIn();
  });

  it.each([0, 500, 502, 503, 504])('of a write is not known after %i', (status) => {
    for (const method of ['POST', 'PUT', 'DELETE']) {
      const failure = outcome(method, '/api/offers', status);
      expect(failure).toBeInstanceOf(UnknownOutcome);
      expect(errorMessage(failure)).toContain('L’operazione potrebbe essere riuscita: ');
    }
  });

  it.each([400, 403, 404, 409, 422, 429])('of a write is certain after %i', (status) => {
    const failure = outcome('POST', '/api/offers', status);
    expect(failure).toBeInstanceOf(HttpErrorResponse);
    expect(errorMessage(failure)).not.toContain(MAYBE);
  });

  it('gives one advice only, and says that the error is of the server', () => {
    const text = (status: number) => errorMessage(outcome('POST', '/api/offers', status));
    const maybe = 'L’operazione potrebbe essere riuscita: controlla prima di riprovare.';
    expect(text(500)).toBe(`Errore del server. ${maybe}`);
    expect(text(503)).toBe(`Server non raggiungibile. ${maybe}`);
  });

  describe('refused for its token', () => {
    /** A write refused with 401, while the token is renewed. */
    function refused() {
      const http = TestBed.inject(HttpTestingController);
      const seen: { failure?: unknown } = {};
      TestBed.inject(HttpClient)
        .post('/api/offers', {})
        .subscribe({ error: (error: unknown) => (seen.failure = error) });
      http.expectOne('/api/offers').flush({}, { status: 401, statusText: 'Error' });
      return { http, seen, renewal: http.expectOne(TOKEN) };
    }

    it.each([0, 500, 503])('is certain when the renewal ends with %i', (status) => {
      const { http, seen, renewal } = refused();
      if (status) {
        renewal.flush({}, { status, statusText: 'Error' });
      } else {
        renewal.error(new ProgressEvent('error'));
      }
      expect(seen.failure).toBeDefined();
      expect(seen.failure).not.toBeInstanceOf(UnknownOutcome);
      expect(errorMessage(seen.failure)).not.toContain(MAYBE);
      http.expectNone('/api/offers');
    });

    it('is certain when the renewal has no answer, and is not sent later', async () => {
      freezeTime();
      const { http, seen, renewal } = refused();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(seen.failure).not.toBeInstanceOf(UnknownOutcome);
      expect(errorMessage(seen.failure)).toBe('Il server non risponde. Riprova più tardi.');
      renewal.flush({ access_token: 'access-2', refresh_token: 'refresh-2' });
      http.expectNone('/api/offers');
    });

    it.each([
      [503, true],
      [400, false],
      [401, false],
    ])('once sent again, ends as the second time: %i', (status, unknown) => {
      const { http, seen, renewal } = refused();
      renewal.flush({ access_token: 'access-2', refresh_token: 'refresh-2' });
      const again = http.expectOne('/api/offers');
      expect(again.request.headers.get('Authorization')).toBe('Bearer access-2');
      again.flush({}, { status, statusText: 'Error' });
      expect(seen.failure instanceof UnknownOutcome).toBe(unknown);
    });

    it('is not known when it is the second sending that has no answer', async () => {
      freezeTime();
      const { http, seen, renewal } = refused();
      renewal.flush({ access_token: 'access-2', refresh_token: 'refresh-2' });
      http.expectOne('/api/offers');
      await vi.advanceTimersByTimeAsync(30_000);
      expect(seen.failure).toBeInstanceOf(UnknownOutcome);
    });
  });

  it.each([
    ['GET', '/api/offers'],
    ['POST', '/api/auth/login'],
    ['POST', '/api/auth/logout'],
    ['POST', TOKEN],
  ])('is not in question for %s %s', (method, url) => {
    for (const status of [0, 500, 503]) {
      const failure = outcome(method, url, status);
      expect(failure).toBeInstanceOf(HttpErrorResponse);
      expect(errorMessage(failure)).not.toContain(MAYBE);
    }
  });
});

describe('what would be there twice', () => {
  const offers = (page: TestPage, items = [offer()]) =>
    page.reply('GET', '/api/offers', pageOf(items));

  async function openOffers(role: Role) {
    const page = await TestPage.open('/offerte', role);
    await offers(page);
    await page.reply('GET', '/api/settings/internship-hours', HOURS);
    await page.settle();
    return page;
  }

  /** A new offer whose sending has failed, before the list is read. */
  async function newOffer() {
    const page = await openOffers('HOST_TUTOR');
    await page.click('Nuova offerta');
    await page.fill('Titolo', ' Cloud ');
    await page.fill('Descrizione', 'Testo da non perdere');
    await page.click('Salva');
    await page.fail('POST', '/api/offers', 503);
    await page.settle();
    return page;
  }

  it.each([
    ['is there', [offer({ title: 'Cloud' })], 'Nell’elenco c’è già un’offerta «Cloud»'],
    ['has a similar name', [offer({ title: 'Cloud 2' })], 'per ora non c’è un’offerta «Cloud»'],
    ['is not there', [], 'per ora non c’è un’offerta «Cloud»'],
  ])('an offer that %s: it is told, and nothing is sent by itself', async (_, items, text) => {
    const page = await newOffer();
    expect(page.button('Salva').disabled).toBe(true);
    expect(page.text).toContain('Controllo l’elenco…');
    const { request } = await offers(page, items);
    expect(request.params.get('q')).toBe('Cloud');
    await page.see(text);
    expect(page.button('Salva').disabled).toBe(false);
    expect(page.field('Descrizione').value).toBe('Testo da non perdere');
    expect(page.pendingRequests()).toEqual([]);

    // Who has decided to send it once more can, and what was told goes.
    await page.click('Salva');
    expect(page.text).not.toContain(text);
    await page.reply('POST', '/api/offers', offer());
    await page.see('Offerta salvata.');
  });

  it('an offer cannot be sent again until the list has been read', async () => {
    const page = await newOffer();
    await page.fail('GET', '/api/offers', 503);
    await page.see('senza, non si può inviare di nuovo');
    expect(page.button('Salva').disabled).toBe(true);
    // The window can be closed all the same.
    expect(page.button('Annulla', page.dialog!).disabled).toBe(false);
    await page.click('Rileggi');
    await offers(page, []);
    await page.see('puoi salvare di nuovo');
    expect(page.button('Salva').disabled).toBe(false);
    expect(page.field('Descrizione').value).toBe('Testo da non perdere');
  });

  describe('an offer in doubt, once the title is changed', () => {
    const CLOUD = 'per ora non c’è un’offerta «Cloud»';
    const DATA = 'per ora non c’è un’offerta «Dati»';

    /** The reading that is under way, for the offer with this title, finds nothing. */
    async function check(page: TestPage, title: string) {
      expect(page.button('Salva').disabled).toBe(true);
      const { request } = await offers(page, []);
      expect(request.params.get('q')).toBe(title);
      await page.settle();
    }

    /** «Cloud» is in doubt and has been looked for; then «Dati» is sent. */
    async function sendAnother(status: number) {
      const page = await newOffer();
      await check(page, 'Cloud');
      await page.fill('Titolo', 'Dati');
      await page.click('Salva');
      await page.fail('POST', '/api/offers', status);
      await page.settle();
      return page;
    }

    it('is still told of, without reading again nor stopping the new title', async () => {
      const page = await newOffer();
      await check(page, 'Cloud');
      for (const title of ['Clou', 'Dati', 'cloud']) {
        await page.fill('Titolo', title);
        expect(page.text).toContain(CLOUD);
        expect(page.button('Salva').disabled).toBe(false);
      }
      expect(page.pendingRequests()).toEqual([]);
    });

    it('stays in doubt when the other one is too, and each is looked for by itself', async () => {
      const page = await sendAnother(503);
      await check(page, 'Dati');
      expect(page.text).toContain(DATA);
      // The spaces around a title are not part of it.
      for (const [title, text] of [
        [' Cloud ', CLOUD],
        ['Dati', DATA],
        ['Cloud', CLOUD],
      ]) {
        await page.fill('Titolo', title);
        await check(page, title.trim());
        expect(page.text).toContain(text);
        expect(page.button('Salva').disabled).toBe(false);
      }
      expect(page.field('Descrizione').value).toBe('Testo da non perdere');
    });

    it('stays in doubt when the other one is refused', async () => {
      const page = await sendAnother(409);
      expect(page.alerts()[0]).not.toContain(MAYBE);
      // The one in doubt has already been looked for, and what was found is still told.
      await page.fill('Titolo', 'Cloud');
      expect(page.text).toContain(CLOUD);
      expect(page.button('Salva').disabled).toBe(false);
      expect(page.pendingRequests()).toEqual([]);
    });

    it('is not told of the answer to a check left halfway for another title', async () => {
      const page = await sendAnother(503);
      const halfway = await page.request('GET', '/api/offers');
      await page.fill('Titolo', 'Cloud');
      expect(halfway.cancelled).toBe(true);
      await check(page, 'Cloud');
      expect(page.text).toContain(CLOUD);
    });

    it('is forgotten with the window', async () => {
      const page = await newOffer();
      await check(page, 'Cloud');
      await page.click('Annulla', page.dialog!);
      await offers(page, []);
      await page.settle();
      await page.click('Nuova offerta');
      await page.fill('Titolo', 'Cloud');
      expect(page.text).not.toContain(CLOUD);
      expect(page.button('Salva').disabled).toBe(false);
    });
  });

  describe('an offer among many with a similar title', () => {
    const others = (page: number, items = [offer({ title: 'Cloud e altro' })]) => ({
      items,
      page,
      size: 100,
      total: 250,
    });
    const answer = async (page: TestPage, number: number, items?: Offer[]) => {
      const { request } = await page.reply('GET', '/api/offers', others(number, items));
      expect(request.params.get('page')).toBe(String(number));
      expect(request.params.get('q')).toBe('Cloud');
      await page.settle();
    };

    it('is found after the first page, and the others are not read', async () => {
      const page = await newOffer();
      await answer(page, 0);
      expect(page.button('Salva').disabled).toBe(true);
      expect(page.text).toContain('Controllo l’elenco…');
      await answer(page, 1, [offer({ title: 'Cloud' })]);
      await page.see('c’è già un’offerta «Cloud»');
      expect(page.pendingRequests()).toEqual([]);
    });

    it('is not there only once every page has been read', async () => {
      const page = await newOffer();
      for (const number of [0, 1]) {
        await answer(page, number);
        expect(page.text).not.toContain('per ora non c’è');
        expect(page.button('Salva').disabled).toBe(true);
      }
      await answer(page, 2);
      await page.see('per ora non c’è un’offerta «Cloud»');
      expect(page.pendingRequests()).toEqual([]);
    });

    it('is looked for from the start again if a page cannot be read', async () => {
      const page = await newOffer();
      await answer(page, 0);
      await page.fail('GET', '/api/offers', 503);
      await page.see('senza, non si può inviare di nuovo');
      expect(page.button('Salva').disabled).toBe(true);
      await page.click('Rileggi');
      await answer(page, 0);
      expect(page.button('Salva').disabled).toBe(true);
      await answer(page, 1, [offer({ title: 'Cloud' })]);
      await page.see('c’è già un’offerta «Cloud»');
    });
  });

  it('is asked for once more after a second failure', async () => {
    const page = await newOffer();
    await offers(page, []);
    await page.see('puoi salvare di nuovo');
    await page.click('Salva');
    await page.fail('POST', '/api/offers', 503);
    await page.settle();
    expect(page.button('Salva').disabled).toBe(true);
    await offers(page, [offer({ title: 'Cloud' })]);
    await page.see('c’è già');
  });

  it('is not the change of an offer, which can be repeated', async () => {
    const page = await openOffers('HOST_TUTOR');
    await page.click(/^Modifica/);
    await page.click('Salva');
    await page.fail('PUT', '/api/offers/o-1', 503);
    await page.settle();
    expect(page.button('Salva').disabled).toBe(false);
    expect(page.pendingRequests()).toEqual([]);
  });

  const proposal = (traineeId: string, offerId: string) => ({
    id: 'pr-1',
    trainee: { id: traineeId, firstName: 'Mario', lastName: 'Rossi' },
    promoterTutor: { id: 'p-1', firstName: 'Anna', lastName: 'Bianchi' },
    offer: offer({ id: offerId }),
    message: null,
    createdAt: '2026-03-01T10:00:00Z',
  });

  async function propose() {
    const page = await openOffers('PROMOTER_TUTOR');
    await page.click(/^Proponi a un tirocinante/);
    await page.reply(
      'GET',
      '/api/trainees',
      pageOf([trainee(), trainee({ id: 's-2', lastName: 'Ferrara' })]),
    );
    await page.settle();
    await page.fill('Messaggio (facoltativo)', 'Fa per te');
    await page.click('Invia proposta');
    await page.fail('POST', '/api/proposals', 503);
    await page.settle();
    return page;
  }

  it.each([
    ['is there', [proposal('s-1', 'o-1')], 'risulta già inviata'],
    ['is of another trainee', [proposal('s-2', 'o-1')], 'per ora non risulta'],
    ['is of another offer', [proposal('s-1', 'o-2')], 'per ora non risulta'],
    ['is not there', [], 'per ora non risulta'],
  ])('a proposal that %s', async (_, items, text) => {
    const page = await propose();
    expect(page.button('Invia proposta').disabled).toBe(true);
    await page.reply('GET', '/api/proposals', items);
    await page.see(text);
    expect(page.button('Invia proposta').disabled).toBe(false);
    expect(page.field('Messaggio (facoltativo)').value).toBe('Fa per te');
    expect(page.pendingRequests()).toEqual([]);
  });

  it('a proposal cannot be sent again until the list has been read', async () => {
    const page = await propose();
    await page.fail('GET', '/api/proposals', 500);
    await page.see('senza, non si può inviare di nuovo');
    expect(page.button('Invia proposta').disabled).toBe(true);
    page.dialog!.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await page.settle();
    expect(page.pendingRequests()).toEqual([]);
    await page.click('Rileggi');
    await page.reply('GET', '/api/proposals', []);
    await page.see('puoi inviarla di nuovo');
  });

  describe('a proposal in doubt, once another trainee is chosen', () => {
    const SEND = 'Invia proposta';

    /** The one to the first trainee is in doubt, the second one is chosen. */
    async function change() {
      const page = await propose();
      await page.reply('GET', '/api/proposals', [proposal('s-1', 'o-1')]);
      await page.see('risulta già inviata');
      await page.fill('Tirocinante', 's-2');
      return page;
    }

    it('takes away what was told, and does not stop this one', async () => {
      const page = await change();
      expect(page.text).not.toContain('La proposta a questo tirocinante');
      expect(page.alerts()).toEqual([]);
      expect(page.button(SEND).disabled).toBe(false);
      expect(page.field('Messaggio (facoltativo)').value).toBe('Fa per te');
      expect(page.pendingRequests()).toEqual([]);
      await page.click(SEND);
      const { request } = await page.reply('POST', '/api/proposals', proposal('s-2', 'o-1'));
      expect(request.body).toMatchObject({ traineeId: 's-2' });
    });

    it('is looked for again on the way back, before it can be sent', async () => {
      const page = await change();
      await page.fill('Tirocinante', 's-1');
      expect(page.button(SEND).disabled).toBe(true);
      await page.reply('GET', '/api/proposals', []);
      await page.see('puoi inviarla di nuovo');
      expect(page.button(SEND).disabled).toBe(false);
    });

    it('stays in doubt when the other one is too, and each is looked for by itself', async () => {
      const page = await change();
      await page.click(SEND);
      await page.fail('POST', '/api/proposals', 503);
      await page.settle();
      await page.reply('GET', '/api/proposals', []);
      await page.see('puoi inviarla di nuovo');
      const sent = [proposal('s-1', 'o-1')];
      for (const [id, text] of [
        ['s-1', 'risulta già inviata'],
        ['s-2', 'per ora non risulta'],
        ['s-1', 'risulta già inviata'],
      ]) {
        await page.fill('Tirocinante', id);
        expect(page.button(SEND).disabled).toBe(true);
        expect(page.text).toContain('Controllo l’elenco…');
        await page.reply('GET', '/api/proposals', sent);
        await page.see(text);
        expect(page.button(SEND).disabled).toBe(false);
      }
    });

    it('is not told of the answer to a check left halfway for another trainee', async () => {
      const page = await change();
      await page.click(SEND);
      await page.fail('POST', '/api/proposals', 503);
      const left = await page.request('GET', '/api/proposals');
      await page.fill('Tirocinante', 's-1');
      expect(left.cancelled).toBe(true);
      expect(page.button(SEND).disabled).toBe(true);
      await page.reply('GET', '/api/proposals', [proposal('s-1', 'o-1')]);
      await page.see('risulta già inviata');
    });

    it('stays in doubt when the other one is refused', async () => {
      const page = await change();
      await page.click(SEND);
      await page.fail('POST', '/api/proposals', 409, 'PROPOSAL_ALREADY_EXISTS');
      await page.settle();
      expect(page.alerts()).toHaveLength(1);
      expect(page.alerts()[0]).not.toContain(MAYBE);
      expect(page.button(SEND).disabled).toBe(false);
      await page.fill('Tirocinante', 's-1');
      expect(page.alerts()).toEqual([]);
      expect(page.button(SEND).disabled).toBe(true);
      await page.reply('GET', '/api/proposals', [proposal('s-1', 'o-1')]);
      await page.see('risulta già inviata');
    });
  });

  describe('a feedback', () => {
    const FEEDBACK = '/api/internships/i-1/feedback';
    const sent = {
      id: 'f-1',
      text: 'Molto autonomo',
      createdAt: '2026-04-01T10:00:00Z',
      author: { firstName: 'Paolo', lastName: 'Esposito' },
    };

    async function write() {
      const page = await TestPage.open('/feedback', 'HOST_TUTOR');
      await page.reply('GET', '/api/internships', pageOf([internship()]));
      await page.reply('GET', FEEDBACK, []);
      await page.settle();
      await page.fill('Nuovo feedback', 'Molto autonomo');
      page.button('Invia').focus();
      await page.click('Invia');
      return page;
    }

    it.each([
      ['has not arrived', []],
      ['has arrived', [sent]],
    ])('is looked for in the list, whether it %s', async (_, items) => {
      const page = await write();
      await page.fail('POST', FEEDBACK, 503);
      await page.settle();
      expect(page.alerts()[0]).toContain(MAYBE);
      expect(page.button('Invia').disabled).toBe(true);
      await page.reply('GET', FEEDBACK, items);
      await page.see('se il feedback c’è già, non inviarlo di nuovo');
      expect(page.button('Invia').disabled).toBe(false);
      expect(page.field('Nuovo feedback').value).toBe('Molto autonomo');
      expect(page.root.querySelectorAll('article')).toHaveLength(items.length);
    });

    it('cannot be sent again until the list has been read', async () => {
      const page = await write();
      await page.fail('POST', FEEDBACK, 503);
      await page.fail('GET', FEEDBACK, 503);
      await page.settle();
      expect(page.button('Invia').disabled).toBe(true);
      await page.click('Riprova');
      await page.reply('GET', FEEDBACK, []);
      await page.settle();
      expect(page.button('Invia').disabled).toBe(false);
    });

    it('is not in question after a refusal', async () => {
      const page = await write();
      await page.fail('POST', FEEDBACK, 409, 'INTERNSHIP_NOT_ACTIVE');
      await page.settle();
      expect(page.alerts()).toEqual(['Il tirocinio non è attivo.']);
      expect(page.text).not.toContain('è stato riletto');
      expect(page.button('Invia').disabled).toBe(false);
      expect(page.pendingRequests()).toEqual([]);
    });

    it('cannot be changed while it is sent, and then goes on from where it was', async () => {
      const page = await write();
      const text = page.field('Nuovo feedback');
      expect(frozen(text)).toBe(true);
      await page.fail('POST', FEEDBACK, 400);
      await page.settle();
      expect(frozen(text)).toBe(false);
      expect(text.value).toBe('Molto autonomo');
      expect(document.activeElement).toBe(page.button('Invia'));
    });
  });
});

describe('fields of what is being sent', () => {
  const PROFILE = '/api/me/trainee-profile';

  async function saveProfile() {
    const page = await TestPage.open('/profilo', 'TRAINEE');
    await page.reply('GET', PROFILE, trainee());
    await page.reply('GET', '/api/promoter-tutors', []);
    await page.settle();
    page.button('Salva').focus();
    await page.click('Salva');
    return page;
  }

  it('cannot be changed in the profile, until the answer', async () => {
    const page = await saveProfile();
    const fields = () => [
      page.field('Hard skill'),
      page.field('Soft skill'),
      page.field('Il tuo tutor promotore'),
      page.button('Rimuovi Angular'),
    ];
    expect(fields().map(frozen)).toEqual([true, true, true, true]);
    await page.reply('PUT', PROFILE, trainee());
    await page.see('Profilo salvato.');
    expect(fields().map(frozen)).toEqual([false, false, false, false]);
  });

  it('do not take back the focus from who has gone elsewhere on the page', async () => {
    const page = await saveProfile();
    page.button('Esci').focus();
    await page.fail('PUT', PROFILE, 400);
    await page.settle();
    expect(document.activeElement).toBe(page.button('Esci'));
  });

  it('have the focus back in a window where it was, such as after Enter in a field', async () => {
    const page = await TestPage.open('/utenti', 'ADMIN');
    await page.reply('GET', '/api/users', pageOf([managed('TRAINEE', { id: 's-1' })]));
    await page.settle();
    await page.click(/^Codice identificativo di/);
    await page.fill('Codice (facoltativo)', '0512100002');
    page.field('Codice (facoltativo)').focus();
    page.dialog!.querySelector('form')!.requestSubmit();
    await page.settle();
    expect(frozen(page.field('Codice (facoltativo)'))).toBe(true);
    await page.fail('PUT', '/api/users/s-1/trainee-code', 409, 'TRAINEE_CODE_TAKEN');
    await page.settle();
    expect(page.alerts()).toEqual(['Il codice identificativo è già di un altro tirocinante.']);
    expect(document.activeElement).toBe(page.field('Codice (facoltativo)'));
  });
});

describe('reason of a refusal', () => {
  const DAY = 'la giornata del 10 marzo dalle 09:00';
  const OTHER = 'la giornata del 11 marzo dalle 09:00';
  const days = () => register([entry(), entry({ id: 'e-2', date: '2026-03-11' })]);

  async function answer(page: TestPage, data: Register = days()) {
    await page.reply('GET', REGISTER, data);
    await page.settle();
  }

  async function openRegister() {
    const page = await TestPage.open('/tirocini/i-1/registro', 'HOST_TUTOR');
    await page.reply('GET', '/api/internships/i-1', internship());
    await answer(page);
    return page;
  }

  async function refuse(page: TestPage, status: number, code?: string) {
    await page.click(`Respingi ${DAY}`);
    await page.fill('Motivazione', 'Orario errato');
    await page.click('Conferma');
    await page.fail('POST', `${REGISTER}/entries/e-1/reject`, status, code);
    await page.settle();
  }

  it.each([
    [409, 'ENTRY_CHANGED', 'La giornata è cambiata nel frattempo: ricontrollala.'],
    [404, 'NOT_FOUND', 'Elemento non trovato.'],
  ])('closes after %i %s, and is not found for another day', async (status, code, text) => {
    const page = await openRegister();
    await refuse(page, status, code);
    expect(page.dialog).toBeNull();
    expect(page.alerts()).toEqual([text]);
    await answer(page);
    await page.click(`Respingi ${OTHER}`);
    expect(page.field('Motivazione').value).toBe('');
  });

  it('is found again, and sent with the new version of the day once confirmed', async () => {
    const page = await openRegister();
    await refuse(page, 409, 'ENTRY_CHANGED');
    await answer(page, register([entry({ version: 2, activity: 'Dopo la modifica' })]));
    expect(page.text).toContain('Dopo la modifica');
    await page.click(`Respingi ${DAY}`);
    expect(page.field('Motivazione').value).toBe('Orario errato');
    // Nothing has been sent by itself.
    expect(page.pendingRequests()).toEqual([]);
    await page.click('Conferma');
    const { request } = await page.reply('POST', `${REGISTER}/entries/e-1/reject`, null);
    expect(request.body).toEqual({ version: 2, reason: 'Orario errato' });
    await answer(page);
    expect(page.dialog).toBeNull();
    await page.click(`Respingi ${DAY}`);
    expect(page.field('Motivazione').value).toBe('');
  });

  it.each(['Annulla', 'Chiudi', 'Esc'])('is thrown away with %s', async (way) => {
    const page = await openRegister();
    await refuse(page, 409, 'ENTRY_CHANGED');
    await answer(page);
    await page.click(`Respingi ${DAY}`);
    expect(page.field('Motivazione').value).toBe('Orario errato');
    if (way === 'Esc') {
      await page.pressEsc();
    } else {
      await page.click(way, page.dialog!);
    }
    await page.click(`Respingi ${DAY}`);
    expect(page.field('Motivazione').value).toBe('');
  });

  it.each([
    [409, 'INTERNSHIP_STATE_INVALID', 'La richiesta è cambiata nel frattempo.'],
    [404, 'NOT_FOUND', 'Elemento non trovato.'],
  ])('goes with a request that has changed, after %i %s', async (status, code, text) => {
    const pending = pageOf([internship({ status: 'PENDING_PROMOTER' })]);
    const page = await TestPage.open('/tirocini', 'PROMOTER_TUTOR');
    await page.reply('GET', '/api/internships', pending);
    await page.settle();
    await page.click(/^Rifiuta/);
    await page.fill('Motivazione', 'Non adatta');
    await page.click('Conferma');
    await page.fail('POST', '/api/internships/i-1/reject', status, code);
    await page.settle();
    expect(page.dialog).toBeNull();
    expect(page.alerts()).toEqual([text]);
    await page.reply('GET', '/api/internships', pending);
    await page.settle();
    await page.click(/^Rifiuta/);
    expect(page.field('Motivazione').value).toBe('');
  });
});

describe('sign-in ended by the server under the page', () => {
  const anna = managed('PROMOTER_TUTOR', { id: 'p-1', email: 'anna@example.test' });

  /** A temporary password is on screen when the server refuses both tokens. */
  async function revoke() {
    const page = await TestPage.open('/utenti', 'ADMIN');
    await page.reply('GET', '/api/users', pageOf([anna]));
    await page.settle();
    await page.click('Nuova password per anna@example.test');
    await page.click('Genera password provvisoria');
    await page.reply('POST', '/api/users/p-1/temporary-password', {
      user: withTemporary(anna),
      temporaryPassword: TEMPORARY,
      expiresAt: EXPIRES_AT,
    });
    await page.see('La vedi solo ora');
    expect(asksToLeave()).toBe(true);
    await page.fail('GET', '/api/users', 401);
    const renewal = await page.request('POST', TOKEN);
    renewal.flush({ error: 'invalid_grant' }, { status: 400, statusText: 'Error' });
    await vi.waitFor(() => expect(left).toHaveLength(1));
    await page.settle();
    return page;
  }

  it('does not stop the browser from leaving, and leaves nothing if it stays', async () => {
    const page = await revoke();
    expect(asksToLeave()).toBe(false);
    expect(page.text).toContain('I dati sono stati rimossi da questa pagina.');
    expect(page.dialog).toBeNull();
    expect(tracesOf(TEMPORARY)).toEqual([]);
    expect(page.root.innerHTML).not.toContain('anna@example.test');
    expect(TestBed.inject(Session).user()).toBeNull();
    expect(TestBed.inject(OAuth).accessToken).toBeNull();
    expect(left[0]).toMatch(/^\/api\/oauth\/authorize\?/);
    expect(page.pendingRequests()).toEqual([]);
  });

  it('can be tried again from the page, as many times as it takes', async () => {
    const page = await revoke();
    for (const times of [2, 3]) {
      await page.click('Accedi di nuovo');
      await vi.waitFor(() => expect(left).toHaveLength(times));
      expect(sessionStorage.getItem('oauth.destination')).toBe('/utenti');
    }
    expect(await TestBed.inject(Router).navigateByUrl('/accedi')).toBe(true);
  });
});

describe('first access', () => {
  it('is forgotten with the session', () => {
    configure();
    const session = TestBed.inject(Session);
    const access = { email: 'a@example.test', temporaryPassword: TEMPORARY, next: null };
    for (const forget of [
      () => session.discard(),
      () => session.expire(),
      () => session.revoke(),
    ]) {
      session.keepFirstAccess(access);
      forget();
      expect(session.takeFirstAccess()).toBeNull();
    }
  });

  it('that has no answer is given up, says what to try and can be sent again', async () => {
    freezeTime();
    const page = await TestPage.open('/accedi', null);
    await page.fill('Email', 'demo-tirocinante-1@example.com');
    await page.fill('Password', TEMPORARY);
    await page.click('Accedi');
    await page.fail('POST', '/api/auth/login', 403, 'PASSWORD_CHANGE_REQUIRED');
    await page.arrive('/cambia-password');
    await page.settle();
    await page.fill('Nuova password', 'una-mia-password');
    await page.fill('Ripeti la nuova password', 'una-mia-password');
    await page.click('Salva e accedi');
    const request = await page.request('POST', '/api/auth/first-password');
    await pass(page, 29);
    expect(page.button('Salva e accedi').disabled).toBe(true);
    await pass(page, 1);
    expect(request.cancelled).toBe(true);
    expect(page.alerts()).toEqual([
      'Il server non risponde. L’operazione potrebbe essere riuscita: ' +
        'prova ad accedere con la nuova password.',
    ]);
    expect(page.button('Salva e accedi').disabled).toBe(false);
    expect(page.field('Nuova password').value).toBe('una-mia-password');
    expect(page.url).toBe('/cambia-password');
  });
});

describe('return without anything to redeem', () => {
  const back = async (page: TestPage, query = '') => {
    page.goTo('/accedi');
    await page.arrive('/accedi');
    page.goTo(`/auth/callback${query}`);
    await page.settle();
  };
  const failed = (page: TestPage) => page.text.includes('Accesso non riuscito');

  it('stops at the second one within a minute, and can start again after it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    configure();
    const page = await TestPage.create();
    await back(page);
    expect(failed(page)).toBe(false);
    vi.advanceTimersByTime(59_000);
    await back(page);
    expect(failed(page)).toBe(true);
    expect(page.root.querySelector('a[href="/accedi"]')).not.toBeNull();
    vi.advanceTimersByTime(2_000);
    await back(page);
    expect(failed(page)).toBe(false);
  });

  it('does not count when there are normal sign-ins in the middle, however close', async () => {
    configure();
    const page = await TestPage.create();
    await back(page);
    for (let turn = 0; turn < 2; turn++) {
      sessionStorage.setItem('oauth.attempt', JSON.stringify({ state: 's', verifier: 'v' }));
      await back(page, `?code=c&state=s&iss=${encodeURIComponent(location.origin)}`);
      expect(failed(page)).toBe(false);
      await page.request('POST', TOKEN);
    }
    await back(page);
    expect(failed(page)).toBe(false);
  });
});
