import { offer, pageOf, student } from '../../../testing/fixtures';
import { nameOf, TestPage } from '../../../testing/page';
import { Role } from '../../core/models';

/** What tells the buttons of an offer from those of another one. */
const WEB = 'Sviluppo web, Tech Salerno';
const DEFAULTS = { bachelor: 310, master: 460 };

async function open(role: Role, items = [offer()]) {
  const page = await TestPage.open('/offerte', role);
  await page.reply('GET', '/api/offers', pageOf(items));
  await page.reply('GET', '/api/settings/internship-hours', DEFAULTS);
  await page.see('Sviluppo web');
  await page.settle();
  return page;
}

describe('offers: actions of each role', () => {
  it.each([
    ['STUDENT', [`Scegli ${WEB}`]],
    ['PROFESSOR', [`Proponi a uno studente : ${WEB}`]],
    ['COMPANY', ['Nuova offerta', `Modifica ${WEB}`]],
    ['ADMIN', ['Monte ore predefinito', 'Nuova offerta', `Modifica ${WEB}`]],
  ] as [Role, string[]][])('%s: %s', async (role, expected) => {
    const page = await open(role);
    const names = page.buttons(/./, page.root.querySelector('app-offers')!).map(nameOf);
    expect(names).toEqual(expected);
    expect(page.text).toContain('300 ore');
  });
});

describe('offers: search', () => {
  it('filters on the server and goes back to the first page', async () => {
    const page = await TestPage.open('/offerte', 'STUDENT');
    await page.reply('GET', '/api/offers', pageOf([offer()], 30));
    await page.see('Pagina 1 di 3');
    await page.click('Successivi');
    await page.reply('GET', '/api/offers', pageOf([offer()], 30));
    await page.fill('Cerca', 'java');
    const search = await page.reply('GET', '/api/offers', pageOf([]));
    expect(search.request.params.toString()).toBe('q=java&page=0&size=12');
    await page.see('Nessuna offerta trovata.');
    await page.fill('Corso di laurea', 'MASTER');
    const { request } = await page.request('GET', '/api/offers');
    expect(request.params.toString()).toBe('q=java&degreeLevel=MASTER&page=0&size=12');
  });
});

describe('offers: the student chooses', () => {
  it('sends the request and goes to the internships', async () => {
    const page = await open('STUDENT');
    await page.click(`Scegli ${WEB}`);
    expect(page.text).toContain('Il tuo professore dovrà approvarla, poi l’azienda');
    expect(page.pendingRequests()).toEqual([]);
    await page.click('Invia richiesta');
    const { request } = await page.reply('POST', '/api/internships', {});
    expect(request.body).toEqual({ offerId: 'o-1' });
    await page.arrive('/tirocini');
  });

  it.each([
    ['PROFESSOR_REQUIRED', 'Prima scegli il professore nel tuo profilo.'],
    ['INTERNSHIP_ALREADY_OPEN', 'Hai già un tirocinio in corso'],
    ['DEGREE_LEVEL_MISMATCH', 'riservata a un altro livello di laurea'],
  ])('explains the refusal %s', async (code, message) => {
    const page = await open('STUDENT');
    await page.click(`Scegli ${WEB}`);
    await page.click('Invia richiesta');
    await page.fail('POST', '/api/internships', 409, code);
    await page.see(message);
    expect(page.button('Invia richiesta').disabled).toBe(false);
  });
});

describe('offers: management', () => {
  async function fillOffer(page: TestPage) {
    await page.fill('Titolo', 'Nuova');
    await page.fill('Descrizione', 'Descrizione');
  }

  it('proposes the default hours of the degree level, which can be changed', async () => {
    const page = await open('COMPANY');
    await page.click('Nuova offerta');
    expect(page.root.querySelector('#company')).toBeNull();
    expect(page.field('Monte ore').value).toBe('310');
    await page.fill('Corso di laurea', 'BACHELOR');
    const level = page.dialog!.querySelector<HTMLSelectElement>('#level')!;
    level.value = 'MASTER';
    level.dispatchEvent(new Event('input', { bubbles: true }));
    level.dispatchEvent(new Event('change', { bubbles: true }));
    await page.settle();
    expect(page.field('Monte ore').value).toBe('460');
    await page.fill('Monte ore', '400');
    await fillOffer(page);
    await page.click('Salva');
    const { request } = await page.reply('POST', '/api/offers', offer());
    expect(request.body).toEqual({
      companyId: null,
      title: 'Nuova',
      description: 'Descrizione',
      degreeLevel: 'MASTER',
      requiredHours: 400,
      location: null,
      status: 'OPEN',
      hardSkills: [],
      softSkills: [],
    });
    await page.see('Offerta salvata.');
    await page.request('GET', '/api/offers');
  });

  it('asks the admin for the company, among those with an active agreement', async () => {
    const page = await open('ADMIN');
    await page.click('Nuova offerta');
    const companies = await page.reply(
      'GET',
      '/api/companies',
      pageOf([{ id: 'c-1', name: 'Tech Salerno' }]),
    );
    expect(companies.request.params.get('agreementStatus')).toBe('ACTIVE');
    await page.settle();
    await fillOffer(page);
    await page.click('Salva');
    expect(page.alerts()).toEqual(['Scegli l’azienda.']);
    await page.fill('Azienda', 'c-1');
    await page.click('Salva');
    const { request } = await page.fail('POST', '/api/offers', 409, 'AGREEMENT_INACTIVE');
    expect(request.body).toMatchObject({ companyId: 'c-1' });
    await page.see('La convenzione con l’azienda è disattivata.');
  });

  describe('company of a new offer', () => {
    const COMPANIES = '/api/companies';
    const tech = { id: 'c-1', name: 'Tech Salerno' };
    const cloud = { id: 'c-2', name: 'Cloud Campania' };

    async function create(items = [tech], total = items.length) {
      const page = await open('ADMIN');
      await page.click('Nuova offerta');
      const { request } = await page.reply('GET', COMPANIES, pageOf(items, total));
      await page.settle();
      await fillOffer(page);
      return { page, request };
    }

    it('is looked for on the server', async () => {
      const { page, request } = await create([tech], 21);
      expect(request.params.toString()).toBe('agreementStatus=ACTIVE&size=20');
      expect(page.text).toContain('Mostrati 1 di 21: affina la ricerca.');
      await page.fill('Cerca azienda', 'cloud');
      // Until the answer the previous choices stay.
      expect(page.choices('Azienda').values).toEqual(['', 'c-1']);
      const search = await page.reply('GET', COMPANIES, pageOf([cloud]));
      expect(search.request.params.toString()).toBe('agreementStatus=ACTIVE&q=cloud&size=20');
      await page.settle();
      expect(page.choices('Azienda')).toEqual({ values: ['', 'c-2'], chosen: '' });
    });

    it('is not sent by Enter in the search, which is inside the form', async () => {
      const { page } = await create();
      expect(page.pressEnter('Cerca azienda')).toBe(false);
      expect(page.pressEnter('Titolo')).toBe(true);
    });

    it('stays chosen while the search finds it, then has to be chosen again', async () => {
      const { page } = await create([tech, cloud]);
      await page.fill('Azienda', 'c-1');
      await page.fill('Cerca azienda', 'salerno');
      await page.reply('GET', COMPANIES, pageOf([tech]));
      await page.settle();
      expect(page.choices('Azienda').chosen).toBe('c-1');

      await page.fill('Cerca azienda', 'cloud');
      await page.reply('GET', COMPANIES, pageOf([cloud]));
      await page.settle();
      expect(page.choices('Azienda').chosen).toBe('');
      await page.click('Salva');
      expect(page.alerts()).toEqual(['Scegli l’azienda.']);
      expect(page.pendingRequests()).toEqual([]);
      await page.fill('Azienda', 'c-2');
      await page.click('Salva');
      const { request } = await page.request('POST', '/api/offers');
      expect(request.body).toMatchObject({ companyId: 'c-2', title: 'Nuova' });
    });

    it('can be looked for again after an error, without losing the rest', async () => {
      const { page } = await create();
      await page.fill('Azienda', 'c-1');
      await page.fill('Cerca azienda', 'tech');
      await page.fail('GET', COMPANIES, 503);
      await page.see('Server non raggiungibile. Riprova più tardi.');
      expect(page.choices('Azienda').chosen).toBe('c-1');
      await page.click('Riprova');
      const { request } = await page.reply('GET', COMPANIES, pageOf([tech]));
      expect(request.params.get('q')).toBe('tech');
      await page.settle();
      expect(page.choices('Azienda').chosen).toBe('c-1');
      expect(page.field('Titolo').value).toBe('Nuova');
    });
  });

  it.each(['', '0', '-5', '300.5', '10001'])('does not send the hours "%s"', async (hours) => {
    const page = await open('COMPANY');
    await page.click('Nuova offerta');
    await fillOffer(page);
    await page.fill('Monte ore', hours);
    await page.click('Salva');
    expect(page.pendingRequests()).toEqual([]);
    expect(page.alerts()).toHaveLength(1);
  });

  it('accepts up to 10000 hours', async () => {
    const page = await open('COMPANY');
    await page.click('Nuova offerta');
    await fillOffer(page);
    await page.fill('Monte ore', '10000');
    await page.click('Salva');
    const { request } = await page.request('POST', '/api/offers');
    expect(request.body).toMatchObject({ requiredHours: 10000 });
  });

  it('does not send texts made of spaces', async () => {
    const page = await open('COMPANY');
    await page.click('Nuova offerta');
    await page.fill('Titolo', '  ');
    await page.fill('Descrizione', '  ');
    await page.click('Salva');
    expect(page.alerts()).toEqual(['Inserisci il titolo.', 'Inserisci la descrizione.']);
    expect(page.pendingRequests()).toEqual([]);
  });

  it('includes the skills written but not added', async () => {
    const page = await open('COMPANY');
    await page.click('Nuova offerta');
    await fillOffer(page);
    await page.fill('Hard skill', 'Java');
    await page.fill('Soft skill', 'Ascolto');
    await page.click('Salva');
    const { request } = await page.request('POST', '/api/offers');
    expect(request.body).toMatchObject({ hardSkills: ['Java'], softSkills: ['Ascolto'] });
  });

  it('changes an offer starting from its data, and closes it', async () => {
    const page = await open('ADMIN', [offer({ requiredHours: 250 })]);
    await page.click(`Modifica ${WEB}`);
    expect(page.field('Titolo').value).toBe('Sviluppo web');
    expect(page.field('Monte ore').value).toBe('250');
    await page.fill('Stato', 'CLOSED');
    await page.click('Rimuovi Angular');
    await page.click('Salva');
    expect(page.confirmation!.textContent).toContain(
      'Le richieste di tirocinio in attesa per questa offerta verranno eliminate.',
    );
    expect(page.pendingRequests()).not.toContain('PUT /api/offers/o-1');
    await page.click('Conferma chiusura');
    const { request } = await page.request('PUT', '/api/offers/o-1');
    expect(request.body).toEqual({
      companyId: 'c-1',
      title: 'Sviluppo web',
      description: 'Un prodotto reale.',
      degreeLevel: 'BACHELOR',
      requiredHours: 250,
      location: 'Salerno',
      status: 'CLOSED',
      hardSkills: [],
      softSkills: ['Lavoro di squadra'],
    });
  });

  const PENDING = '/api/offers/o-1/pending-requests';

  /** Opens an offer and tries to close it: the confirmation is on screen. */
  async function askToClose() {
    const page = await open('COMPANY');
    await page.click(`Modifica ${WEB}`);
    await page.fill('Titolo', 'Titolo nuovo');
    await page.fill('Stato', 'CLOSED');
    await page.click('Salva');
    expect(page.confirmation).not.toBeNull();
    await page.reply('GET', PENDING, { count: 2 });
    await page.settle();
    return page;
  }

  it.each(['Annulla', 'Chiudi', 'Esc'])('does not close an offer after %s', async (way) => {
    const page = await askToClose();
    if (way === 'Esc') {
      // What the browser does with that key.
      page.confirmation!.close();
      await page.settle();
    } else {
      await page.click(way, page.confirmation!);
    }
    expect(page.confirmation).toBeNull();
    expect(page.pendingRequests()).toEqual([]);
    // The offer is still open for changes, with what has been written.
    expect(page.field('Titolo').value).toBe('Titolo nuovo');
    await page.click('Salva');
    expect(page.confirmation).not.toBeNull();
    // Only the count is asked again.
    expect(page.pendingRequests()).toEqual([`GET ${PENDING}`]);
    await page.click('Annulla', page.confirmation!);
    await page.fill('Stato', 'OPEN');
    await page.click('Salva');
    const { request } = await page.request('PUT', '/api/offers/o-1');
    expect(request.body).toMatchObject({ title: 'Titolo nuovo', status: 'OPEN' });
  });

  it.each([
    ['COMPANY', 'Richieste arrivate a te e ancora in attesa: 3.', true],
    ['ADMIN', 'Richieste in attesa in questo momento: 3.', false],
  ] as [Role, string, boolean][])('tells %s how many requests wait', async (role, text, hidden) => {
    const page = await open(role);
    await page.click(`Modifica ${WEB}`);
    await page.fill('Stato', 'CLOSED');
    await page.click('Salva');
    expect(page.text).not.toContain(text);
    await page.reply('GET', PENDING, { count: 3 });
    await page.see(text);
    // The company does not count those still waiting for the professor, but it is told of them.
    expect(page.text.includes('quelle che non ti sono ancora arrivate')).toBe(hidden);
  });

  it('can close an offer also when the requests cannot be counted', async () => {
    const page = await open('COMPANY');
    await page.click(`Modifica ${WEB}`);
    await page.fill('Stato', 'CLOSED');
    await page.click('Salva');
    await page.fail('GET', PENDING, 503);
    await page.settle();
    expect(page.confirmation!.textContent).not.toContain('ancora in attesa:');
    await page.click('Conferma chiusura');
    await page.request('PUT', '/api/offers/o-1');
  });

  it('asks again before closing an offer when the first attempt has failed', async () => {
    const page = await askToClose();
    await page.click('Conferma chiusura');
    await page.fail('PUT', '/api/offers/o-1', 503);
    await page.see('Server non raggiungibile. L’operazione potrebbe essere riuscita');
    expect(page.confirmation).toBeNull();
    await page.click('Salva');
    expect(page.pendingRequests()).toEqual([`GET ${PENDING}`]);
    await page.click('Conferma chiusura');
    await page.reply('PUT', '/api/offers/o-1', offer({ status: 'CLOSED' }));
    await page.see('Offerta salvata.');
    expect(page.dialog).toBeNull();
  });

  it.each(['CLOSED', 'OPEN'])('saves as %s an offer already closed, without asking', async (to) => {
    const page = await open('COMPANY', [offer({ status: 'CLOSED' })]);
    await page.click(`Modifica ${WEB}`);
    await page.fill('Stato', to);
    await page.click('Salva');
    expect(page.confirmation).toBeNull();
    const { request } = await page.request('PUT', '/api/offers/o-1');
    expect(request.body).toMatchObject({ status: to });
  });

  it('creates a closed offer without asking', async () => {
    const page = await open('COMPANY');
    await page.click('Nuova offerta');
    await fillOffer(page);
    await page.fill('Stato', 'CLOSED');
    await page.click('Salva');
    expect(page.confirmation).toBeNull();
    const { request } = await page.request('POST', '/api/offers');
    expect(request.body).toMatchObject({ status: 'CLOSED' });
  });

  it('gives the confirmation its own title for screen readers', async () => {
    const page = await askToClose();
    const id = page.confirmation!.getAttribute('aria-labelledby')!;
    expect(document.getElementById(id)?.textContent).toBe('Chiudere l’offerta?');
  });

  it('lets the admin change the default hours', async () => {
    const page = await open('ADMIN');
    await page.click('Monte ore predefinito');
    expect(page.field('Magistrale (ore)').value).toBe('460');
    await page.fill('Triennale (ore)', '0');
    await page.click('Salva');
    expect(page.alerts()).toEqual(['Le ore devono essere positive.']);
    await page.fill('Triennale (ore)', '320.5');
    await page.click('Salva');
    expect(page.alerts()).toEqual(['Inserisci un numero intero di ore.']);
    await page.fill('Triennale (ore)', '10001');
    await page.click('Salva');
    expect(page.alerts()).toEqual(['Al massimo 10000 ore.']);
    expect(page.pendingRequests()).toEqual([]);
    await page.fill('Triennale (ore)', '320');
    await page.click('Salva');
    const { request } = await page.reply('PUT', '/api/settings/internship-hours', DEFAULTS);
    expect(request.body).toEqual({ bachelor: 320, master: 460 });
    await page.request('GET', '/api/settings/internship-hours');
  });
});

describe('offers: proposal of the professor', () => {
  it('goes to one of their students of the same degree level', async () => {
    const page = await open('PROFESSOR');
    await page.click(`Proponi a uno studente : ${WEB}`);
    await page.reply(
      'GET',
      '/api/students',
      pageOf([student(), student({ id: 's-2', lastName: 'Ferrara', degreeLevel: 'MASTER' })]),
    );
    await page.see('Rossi Mario');
    expect(page.text).not.toContain('Ferrara');
    await page.fill('Messaggio (facoltativo)', ' Fa per te ');
    await page.click('Invia proposta');
    const { request } = await page.reply('POST', '/api/proposals', {});
    expect(request.body).toEqual({ studentId: 's-1', offerId: 'o-1', message: 'Fa per te' });
    await page.see('Proposta inviata.');
  });

  async function propose(students = [student()], total = students.length) {
    const page = await open('PROFESSOR');
    await page.click(`Proponi a uno studente : ${WEB}`);
    const { request } = await page.reply('GET', '/api/students', pageOf(students, total));
    await page.see('Rossi Mario');
    await page.settle();
    return { page, request };
  }
  const ferrara = student({ id: 's-2', lastName: 'Ferrara', firstName: 'Giulia' });
  const marino = student({ id: 's-3', lastName: 'Marino', firstName: 'Luca' });

  it('looks for the student on the server', async () => {
    const { page, request } = await propose([student()], 45);
    expect(request.params.toString()).toBe('degreeLevel=BACHELOR&size=20');
    expect(page.text).toContain('Mostrati 1 di 45: affina la ricerca.');
    await page.fill('Cerca studente', 'ferrara');
    const search = await page.reply('GET', '/api/students', pageOf([ferrara]));
    expect(search.request.params.toString()).toBe('q=ferrara&degreeLevel=BACHELOR&size=20');
    await page.settle();
    await page.click('Invia proposta');
    const sent = await page.request('POST', '/api/proposals');
    expect(sent.request.body).toMatchObject({ studentId: 's-2' });
  });

  it('keeps the student chosen while the search still finds them', async () => {
    const { page } = await propose([student(), ferrara]);
    expect(page.choices('Studente').chosen).toBe('s-1');
    await page.fill('Studente', 's-2');
    await page.fill('Cerca studente', 'a');
    await page.reply('GET', '/api/students', pageOf([marino, student(), ferrara]));
    await page.settle();
    expect(page.choices('Studente')).toEqual({ values: ['s-3', 's-1', 's-2'], chosen: 's-2' });
    // What is sent is what is on screen, also when the student chosen is no longer found.
    await page.fill('Cerca studente', 'marino');
    await page.reply('GET', '/api/students', pageOf([marino]));
    await page.settle();
    expect(page.choices('Studente').chosen).toBe('s-3');
    await page.click('Invia proposta');
    const { request } = await page.request('POST', '/api/proposals');
    expect(request.body).toMatchObject({ studentId: 's-3' });
  });

  it('keeps the message written when a search finds nobody', async () => {
    const { page } = await propose();
    await page.fill('Messaggio (facoltativo)', 'Fa per te');
    await page.fill('Cerca studente', 'rosi');
    await page.reply('GET', '/api/students', pageOf([]));
    await page.see('Nessun risultato.');
    await page.fill('Cerca studente', 'rossi');
    await page.reply('GET', '/api/students', pageOf([student()]));
    await page.see('Rossi Mario');
    await page.settle();
    expect(page.field('Messaggio (facoltativo)').value).toBe('Fa per te');
    await page.click('Invia proposta');
    const { request } = await page.request('POST', '/api/proposals');
    expect(request.body).toEqual({ studentId: 's-1', offerId: 'o-1', message: 'Fa per te' });
  });

  it('explains when no student is of the degree level', async () => {
    const page = await open('PROFESSOR', [offer({ degreeLevel: 'MASTER' })]);
    await page.click(`Proponi a uno studente : ${WEB}`);
    await page.reply('GET', '/api/students', pageOf([student()]));
    await page.see('Nessuno dei tuoi studenti è del corso di laurea richiesto.');
    expect(page.buttons('Invia proposta')).toHaveLength(0);
  });
});
