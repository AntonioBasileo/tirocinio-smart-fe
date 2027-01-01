import { managed, offer, pageOf, trainee } from '../../../testing/fixtures';
import { nameOf, TestPage } from '../../../testing/page';
import { Role } from '../../core/models';

/** What tells the buttons of an offer from those of another one. */
const WEB = 'Sviluppo web, Tech Salerno';
const DEFAULTS = { hours: 310 };
const ORGANIZATIONS = '/api/host-organizations';
const TUTORS = `${ORGANIZATIONS}/c-1/tutors`;
/** The tutors of Tech Salerno, one of whom has been deactivated. */
const paolo = managed('HOST_TUTOR', { id: 'h-1', firstName: 'Paolo', lastName: 'Esposito' });
const laura = managed('HOST_TUTOR', { id: 'h-3', firstName: 'Laura', lastName: 'Fontana' });
const ugo = managed('HOST_TUTOR', { id: 'h-4', lastName: 'Neri', status: 'DISABLED' });

async function open(role: Role, items = [offer()]) {
  const page = await TestPage.open('/offerte', role);
  await page.reply('GET', '/api/offers', pageOf(items));
  await page.reply('GET', '/api/settings/internship-hours', DEFAULTS);
  await page.see('Sviluppo web');
  await page.settle();
  return page;
}

describe('offers: hours', () => {
  it.each([
    [1, '1 ora'],
    [2, '2 ore'],
  ])('%i: in the card and in the window of the request', async (requiredHours, text) => {
    const page = await open('TRAINEE', [offer({ requiredHours })]);
    expect(page.block('Sviluppo web').textContent!.replace(/\s+/g, ' ')).toContain(text);
    await page.click(`Scegli ${WEB}`);
    expect(page.dialog!.textContent!.replace(/\s+/g, ' ')).toContain(`(${text})`);
  });
});

describe('offers: actions of each role', () => {
  it.each([
    ['TRAINEE', [`Scegli ${WEB}`]],
    ['PROMOTER_TUTOR', [`Proponi a un tirocinante : ${WEB}`]],
    ['HOST_TUTOR', ['Nuova offerta', `Modifica ${WEB}`]],
    ['ADMIN', ['Monte ore predefinito', 'Nuova offerta', `Modifica ${WEB}`]],
  ] as [Role, string[]][])('%s: %s', async (role, expected) => {
    const page = await open(role);
    const names = page.buttons(/./, page.root.querySelector('app-offers')!).map(nameOf);
    expect(names).toEqual(expected);
    expect(page.text).toContain('300 ore');
    expect(page.text).toContain('Tutor: Paolo Esposito');
  });
});

describe('offers: search', () => {
  it('filters on the server and goes back to the first page', async () => {
    const page = await TestPage.open('/offerte', 'TRAINEE');
    await page.reply('GET', '/api/offers', pageOf([offer()], 30));
    await page.see('Pagina 1 di 3');
    await page.click('Successivi');
    await page.reply('GET', '/api/offers', pageOf([offer()], 30));
    await page.fill('Cerca', 'java');
    const search = await page.reply('GET', '/api/offers', pageOf([]));
    expect(search.request.params.toString()).toBe('q=java&page=0&size=12');
    await page.see('Nessuna offerta trovata.');
  });
});

describe('offers: the trainee chooses', () => {
  it('sends the request and goes to the internships', async () => {
    const page = await open('TRAINEE');
    await page.click(`Scegli ${WEB}`);
    expect(page.text).toContain(
      'Il tutor ospitante Paolo Esposito potrà accettarla o rifiutarla, poi il tuo tutor promotore',
    );
    expect(page.pendingRequests()).toEqual([]);
    await page.click('Invia richiesta');
    const { request } = await page.reply('POST', '/api/internships', {});
    expect(request.body).toEqual({ offerId: 'o-1' });
    await page.arrive('/tirocini');
  });

  it.each([
    ['PROMOTER_TUTOR_REQUIRED', 'Prima scegli il tutor promotore nel tuo profilo.'],
    ['INTERNSHIP_ALREADY_OPEN', 'Hai già un tirocinio in corso'],
    ['OFFER_NOT_AVAILABLE', 'L’offerta non è più disponibile.'],
  ])('explains the refusal %s', async (code, message) => {
    const page = await open('TRAINEE');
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

  it('proposes the default hours, which can be changed, and is of the tutor who writes it', async () => {
    const page = await open('HOST_TUTOR');
    await page.click('Nuova offerta');
    // Their own organization and themselves: there is nothing to choose.
    expect(page.dialog!.textContent).not.toMatch(/Soggetto ospitante|Tutor ospitante/);
    expect(page.field('Monte ore').value).toBe('310');
    await page.fill('Monte ore', '400');
    await fillOffer(page);
    await page.click('Salva');
    const { request } = await page.reply('POST', '/api/offers', offer());
    expect(request.body).toEqual({
      hostTutorId: null,
      title: 'Nuova',
      description: 'Descrizione',
      requiredHours: 400,
      location: null,
      status: 'OPEN',
      hardSkills: [],
      softSkills: [],
    });
    await page.see('Offerta salvata.');
    await page.request('GET', '/api/offers');
  });

  it('asks the admin for an active tutor of an organization with an active agreement', async () => {
    const page = await open('ADMIN');
    await page.click('Nuova offerta');
    const organizations = await page.reply(
      'GET',
      ORGANIZATIONS,
      pageOf([{ id: 'c-1', name: 'Tech Salerno' }]),
    );
    expect(organizations.request.params.get('agreementStatus')).toBe('ACTIVE');
    await page.settle();
    await fillOffer(page);
    await page.click('Salva');
    expect(page.alerts()).toEqual(['Scegli il tutor ospitante.']);
    await page.fill('Soggetto ospitante', 'c-1');
    await page.reply('GET', TUTORS, [ugo, paolo, laura]);
    await page.settle();
    expect(page.choices('Tutor ospitante')).toEqual({ values: ['', 'h-1', 'h-3'], chosen: '' });
    await page.click('Salva');
    expect(page.alerts()).toEqual(['Scegli il tutor ospitante.']);
    await page.fill('Tutor ospitante', 'h-3');
    await page.click('Salva');
    const { request } = await page.fail('POST', '/api/offers', 409, 'AGREEMENT_INACTIVE');
    expect(request.body).toEqual({
      hostTutorId: 'h-3',
      title: 'Nuova',
      description: 'Descrizione',
      requiredHours: 310,
      location: null,
      status: 'OPEN',
      hardSkills: [],
      softSkills: [],
    });
    await page.see('La convenzione con il soggetto ospitante è disattivata.');
  });

  it('tells the admin that an organization has no active tutor', async () => {
    const page = await open('ADMIN');
    await page.click('Nuova offerta');
    await page.reply('GET', ORGANIZATIONS, pageOf([{ id: 'c-1', name: 'Tech Salerno' }]));
    await page.settle();
    expect(page.text).not.toContain('Nessun tutor attivo');
    await page.fill('Soggetto ospitante', 'c-1');
    await page.reply('GET', TUTORS, [ugo]);
    await page.see('Nessun tutor attivo: aggiungilo dalla pagina «Soggetti ospitanti».');
  });

  describe('organization and tutor of a new offer', () => {
    const tech = { id: 'c-1', name: 'Tech Salerno' };
    const cloud = { id: 'c-2', name: 'Cloud Campania' };
    const elena = managed('HOST_TUTOR', { id: 'h-2', firstName: 'Elena', lastName: 'Russo' });

    async function create(items = [tech], total = items.length) {
      const page = await open('ADMIN');
      await page.click('Nuova offerta');
      const { request } = await page.reply('GET', ORGANIZATIONS, pageOf(items, total));
      await page.settle();
      await fillOffer(page);
      return { page, request };
    }

    async function chooseTech(page: TestPage) {
      await page.fill('Soggetto ospitante', 'c-1');
      await page.reply('GET', TUTORS, [paolo, laura]);
      await page.settle();
      await page.fill('Tutor ospitante', 'h-1');
    }

    it('are looked for on the server', async () => {
      const { page, request } = await create([tech], 21);
      expect(request.params.toString()).toBe('agreementStatus=ACTIVE&size=20');
      expect(page.text).toContain('Mostrati 1 di 21: affina la ricerca.');
      await page.fill('Cerca soggetto ospitante', 'cloud');
      // Until the answer the previous choices stay.
      expect(page.choices('Soggetto ospitante').values).toEqual(['', 'c-1']);
      const search = await page.reply('GET', ORGANIZATIONS, pageOf([cloud]));
      expect(search.request.params.toString()).toBe('agreementStatus=ACTIVE&q=cloud&size=20');
      await page.settle();
      expect(page.choices('Soggetto ospitante')).toEqual({ values: ['', 'c-2'], chosen: '' });
    });

    it('are not sent by Enter in the search, which is inside the form', async () => {
      const { page } = await create();
      expect(page.pressEnter('Cerca soggetto ospitante')).toBe(false);
      expect(page.pressEnter('Titolo')).toBe(true);
    });

    it('stay chosen while the search finds them, then have to be chosen again', async () => {
      const { page } = await create([tech, cloud]);
      await chooseTech(page);
      await page.fill('Cerca soggetto ospitante', 'salerno');
      await page.reply('GET', ORGANIZATIONS, pageOf([tech]));
      await page.settle();
      expect(page.choices('Soggetto ospitante').chosen).toBe('c-1');
      expect(page.choices('Tutor ospitante').chosen).toBe('h-1');

      await page.fill('Cerca soggetto ospitante', 'cloud');
      await page.reply('GET', ORGANIZATIONS, pageOf([cloud]));
      await page.settle();
      expect(page.choices('Soggetto ospitante').chosen).toBe('');
      expect(page.choices('Tutor ospitante')).toEqual({ values: [''], chosen: '' });
      await page.click('Salva');
      expect(page.alerts()).toEqual(['Scegli il tutor ospitante.']);
      expect(page.pendingRequests()).toEqual([]);
      await page.fill('Soggetto ospitante', 'c-2');
      await page.reply('GET', `${ORGANIZATIONS}/c-2/tutors`, [elena]);
      await page.settle();
      await page.fill('Tutor ospitante', 'h-2');
      await page.click('Salva');
      const { request } = await page.request('POST', '/api/offers');
      expect(request.body).toMatchObject({ hostTutorId: 'h-2', title: 'Nuova' });
    });

    it('do not keep the tutor of an organization when another one is chosen', async () => {
      const { page } = await create([tech, cloud]);
      await chooseTech(page);
      await page.fill('Soggetto ospitante', 'c-2');
      await page.reply('GET', `${ORGANIZATIONS}/c-2/tutors`, [elena]);
      await page.settle();
      expect(page.choices('Tutor ospitante')).toEqual({ values: ['', 'h-2'], chosen: '' });
      await page.click('Salva');
      expect(page.alerts()).toEqual(['Scegli il tutor ospitante.']);
      expect(page.pendingRequests()).toEqual([]);
    });

    it('can be looked for again after an error, without losing the rest', async () => {
      const { page } = await create();
      await chooseTech(page);
      await page.fill('Cerca soggetto ospitante', 'tech');
      await page.fail('GET', ORGANIZATIONS, 503);
      await page.see('Server non raggiungibile. Riprova più tardi.');
      expect(page.choices('Soggetto ospitante').chosen).toBe('c-1');
      await page.click('Riprova');
      const { request } = await page.reply('GET', ORGANIZATIONS, pageOf([tech]));
      expect(request.params.get('q')).toBe('tech');
      await page.settle();
      expect(page.choices('Soggetto ospitante').chosen).toBe('c-1');
      expect(page.choices('Tutor ospitante').chosen).toBe('h-1');
      expect(page.field('Titolo').value).toBe('Nuova');
    });

    it('can have the tutors read again after an error', async () => {
      const { page } = await create();
      await page.fill('Soggetto ospitante', 'c-1');
      await page.fail('GET', TUTORS, 503);
      await page.see('Server non raggiungibile. Riprova più tardi.');
      expect(page.text).not.toContain('Nessun tutor attivo');
      await page.click('Riprova');
      await page.reply('GET', TUTORS, [paolo]);
      await page.settle();
      expect(page.choices('Tutor ospitante').values).toEqual(['', 'h-1']);
      expect(page.field('Titolo').value).toBe('Nuova');
    });
  });

  describe('tutor of an offer already there', () => {
    async function change(data = {}) {
      const page = await open('ADMIN', [offer(data)]);
      await page.click(`Modifica ${WEB}`);
      await page.settle();
      return page;
    }

    it('can be another active one of the same organization, chosen by the admin', async () => {
      const page = await change();
      await page.reply('GET', TUTORS, [ugo, paolo, laura]);
      await page.settle();
      expect(page.choices('Tutor ospitante')).toEqual({
        values: ['', 'h-1', 'h-3'],
        chosen: 'h-1',
      });
      // The organization of an offer does not change.
      expect(page.dialog!.textContent).not.toContain('Cerca soggetto ospitante');
      await page.fill('Tutor ospitante', 'h-3');
      await page.click('Salva');
      const { request } = await page.request('PUT', '/api/offers/o-1');
      expect(request.body).toMatchObject({ hostTutorId: 'h-3' });
    });

    it('stays the one it has when the tutors cannot be read', async () => {
      const page = await change();
      await page.fail('GET', TUTORS, 503);
      await page.see('Server non raggiungibile.');
      expect(page.choices('Tutor ospitante')).toEqual({ values: ['', 'h-1'], chosen: 'h-1' });
      await page.click('Salva');
      const { request } = await page.request('PUT', '/api/offers/o-1');
      expect(request.body).toMatchObject({ hostTutorId: 'h-1' });
    });

    it('stays the one it has also when it is no longer active', async () => {
      const page = await change({ hostTutor: { id: 'h-4', firstName: 'Ugo', lastName: 'Neri' } });
      await page.reply('GET', TUTORS, [ugo, laura]);
      await page.settle();
      expect(page.choices('Tutor ospitante')).toEqual({
        values: ['', 'h-4', 'h-3'],
        chosen: 'h-4',
      });
    });

    it('is not in the window of a host tutor, and is not sent', async () => {
      const page = await open('HOST_TUTOR');
      await page.click(`Modifica ${WEB}`);
      expect(page.dialog!.textContent).not.toContain('Tutor ospitante');
      await page.click('Salva');
      const { request } = await page.request('PUT', '/api/offers/o-1');
      expect(request.body).toMatchObject({ hostTutorId: null });
    });
  });

  it.each(['', '0', '-5', '300.5', '10001'])('does not send the hours "%s"', async (hours) => {
    const page = await open('HOST_TUTOR');
    await page.click('Nuova offerta');
    await fillOffer(page);
    await page.fill('Monte ore', hours);
    await page.click('Salva');
    expect(page.pendingRequests()).toEqual([]);
    expect(page.alerts()).toHaveLength(1);
  });

  it('accepts up to 10000 hours', async () => {
    const page = await open('HOST_TUTOR');
    await page.click('Nuova offerta');
    await fillOffer(page);
    await page.fill('Monte ore', '10000');
    await page.click('Salva');
    const { request } = await page.request('POST', '/api/offers');
    expect(request.body).toMatchObject({ requiredHours: 10000 });
  });

  it('does not send texts made of spaces', async () => {
    const page = await open('HOST_TUTOR');
    await page.click('Nuova offerta');
    await page.fill('Titolo', '  ');
    await page.fill('Descrizione', '  ');
    await page.click('Salva');
    expect(page.alerts()).toEqual(['Inserisci il titolo.', 'Inserisci la descrizione.']);
    expect(page.pendingRequests()).toEqual([]);
  });

  it('includes the skills written but not added', async () => {
    const page = await open('HOST_TUTOR');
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
      hostTutorId: 'h-1',
      title: 'Sviluppo web',
      description: 'Un prodotto reale.',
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
    const page = await open('HOST_TUTOR');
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

  it.each(['HOST_TUTOR', 'ADMIN'] as Role[])('tells %s how many requests wait', async (role) => {
    const page = await open(role);
    await page.click(`Modifica ${WEB}`);
    await page.fill('Stato', 'CLOSED');
    await page.click('Salva');
    const text = 'Richieste in attesa in questo momento: 3.';
    expect(page.text).not.toContain(text);
    await page.reply('GET', PENDING, { count: 3 });
    await page.see(text);
  });

  it('can close an offer also when the requests cannot be counted', async () => {
    const page = await open('HOST_TUTOR');
    await page.click(`Modifica ${WEB}`);
    await page.fill('Stato', 'CLOSED');
    await page.click('Salva');
    await page.fail('GET', PENDING, 503);
    await page.settle();
    expect(page.confirmation!.textContent).not.toContain('in questo momento');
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
    const page = await open('HOST_TUTOR', [offer({ status: 'CLOSED' })]);
    await page.click(`Modifica ${WEB}`);
    await page.fill('Stato', to);
    await page.click('Salva');
    expect(page.confirmation).toBeNull();
    const { request } = await page.request('PUT', '/api/offers/o-1');
    expect(request.body).toMatchObject({ status: to });
  });

  it('creates a closed offer without asking', async () => {
    const page = await open('HOST_TUTOR');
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
    expect(page.dialog!.textContent).toContain('quelle esistenti non cambiano');
    expect(page.field('Ore').value).toBe('310');
    await page.fill('Ore', '0');
    await page.click('Salva');
    expect(page.alerts()).toEqual(['Le ore devono essere positive.']);
    await page.fill('Ore', '320.5');
    await page.click('Salva');
    expect(page.alerts()).toEqual(['Inserisci un numero intero di ore.']);
    await page.fill('Ore', '10001');
    await page.click('Salva');
    expect(page.alerts()).toEqual(['Al massimo 10000 ore.']);
    expect(page.pendingRequests()).toEqual([]);
    await page.fill('Ore', '320');
    await page.click('Salva');
    const { request } = await page.reply('PUT', '/api/settings/internship-hours', DEFAULTS);
    expect(request.body).toEqual({ hours: 320 });
    await page.request('GET', '/api/settings/internship-hours');
  });
});

describe('offers: proposal of the promoter tutor', () => {
  const ferrara = trainee({ id: 's-2', lastName: 'Ferrara', firstName: 'Giulia' });
  const marino = trainee({ id: 's-3', lastName: 'Marino', firstName: 'Luca' });

  it('goes to one of their trainees', async () => {
    const page = await open('PROMOTER_TUTOR');
    await page.click(`Proponi a un tirocinante : ${WEB}`);
    await page.reply('GET', '/api/trainees', pageOf([trainee(), ferrara]));
    await page.see('Rossi Mario');
    expect(page.choices('Tirocinante')).toEqual({ values: ['s-1', 's-2'], chosen: 's-1' });
    await page.fill('Messaggio (facoltativo)', ' Fa per te ');
    await page.click('Invia proposta');
    const { request } = await page.reply('POST', '/api/proposals', {});
    expect(request.body).toEqual({ traineeId: 's-1', offerId: 'o-1', message: 'Fa per te' });
    await page.see('Proposta inviata.');
  });

  async function propose(trainees = [trainee()], total = trainees.length) {
    const page = await open('PROMOTER_TUTOR');
    await page.click(`Proponi a un tirocinante : ${WEB}`);
    const { request } = await page.reply('GET', '/api/trainees', pageOf(trainees, total));
    await page.see('Rossi Mario');
    await page.settle();
    return { page, request };
  }

  it('looks for the trainee on the server', async () => {
    const { page, request } = await propose([trainee()], 45);
    expect(request.params.toString()).toBe('size=20');
    expect(page.text).toContain('Mostrati 1 di 45: affina la ricerca.');
    await page.fill('Cerca tirocinante', 'ferrara');
    const search = await page.reply('GET', '/api/trainees', pageOf([ferrara]));
    expect(search.request.params.toString()).toBe('q=ferrara&size=20');
    await page.settle();
    await page.click('Invia proposta');
    const sent = await page.request('POST', '/api/proposals');
    expect(sent.request.body).toMatchObject({ traineeId: 's-2' });
  });

  it('keeps the trainee chosen while the search still finds them', async () => {
    const { page } = await propose([trainee(), ferrara]);
    expect(page.choices('Tirocinante').chosen).toBe('s-1');
    await page.fill('Tirocinante', 's-2');
    await page.fill('Cerca tirocinante', 'a');
    await page.reply('GET', '/api/trainees', pageOf([marino, trainee(), ferrara]));
    await page.settle();
    expect(page.choices('Tirocinante')).toEqual({ values: ['s-3', 's-1', 's-2'], chosen: 's-2' });
    // What is sent is what is on screen, also when the trainee chosen is no longer found.
    await page.fill('Cerca tirocinante', 'marino');
    await page.reply('GET', '/api/trainees', pageOf([marino]));
    await page.settle();
    expect(page.choices('Tirocinante').chosen).toBe('s-3');
    await page.click('Invia proposta');
    const { request } = await page.request('POST', '/api/proposals');
    expect(request.body).toMatchObject({ traineeId: 's-3' });
  });

  it('keeps the message written when a search finds nobody', async () => {
    const { page } = await propose();
    await page.fill('Messaggio (facoltativo)', 'Fa per te');
    await page.fill('Cerca tirocinante', 'rosi');
    await page.reply('GET', '/api/trainees', pageOf([]));
    await page.see('Nessun risultato.');
    await page.fill('Cerca tirocinante', 'rossi');
    await page.reply('GET', '/api/trainees', pageOf([trainee()]));
    await page.see('Rossi Mario');
    await page.settle();
    expect(page.field('Messaggio (facoltativo)').value).toBe('Fa per te');
    await page.click('Invia proposta');
    const { request } = await page.request('POST', '/api/proposals');
    expect(request.body).toEqual({ traineeId: 's-1', offerId: 'o-1', message: 'Fa per te' });
  });

  it('explains when no trainee has chosen them yet', async () => {
    const page = await open('PROMOTER_TUTOR');
    await page.click(`Proponi a un tirocinante : ${WEB}`);
    await page.reply('GET', '/api/trainees', pageOf([]));
    await page.see('Nessun tirocinante ti ha ancora scelto.');
    expect(page.buttons('Invia proposta')).toHaveLength(0);
  });
});
