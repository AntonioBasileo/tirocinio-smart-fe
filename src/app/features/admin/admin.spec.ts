import { EXPIRES_AT, managed, pageOf, TEMPORARY, withTemporary } from '../../../testing/fixtures';
import { TestPage, userOf } from '../../../testing/page';
import { Company, ManagedUser } from '../../core/models';

const company = (data: Partial<Company> = {}): Company => ({
  id: 'c-1',
  name: 'Tech Salerno',
  vatNumber: '01234567890',
  city: 'Salerno',
  website: null,
  description: null,
  agreementStatus: 'ACTIVE',
  delegate: withTemporary(managed('COMPANY')),
  ...data,
});

const answer = (data?: Partial<Company>) => ({
  company: company(data),
  temporaryPassword: TEMPORARY,
  expiresAt: EXPIRES_AT,
});

/** The day before the temporary password expires, or the day after. */
const moveTo = (day: 'before' | 'after') => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(day === 'before' ? '2026-01-19T12:30:00Z' : '2026-01-21T12:30:00Z'));
};
afterEach(() => vi.useRealTimers());

describe('companies', () => {
  async function open(items = [company()]) {
    const page = await TestPage.open('/aziende', 'ADMIN');
    await page.reply('GET', '/api/companies', pageOf(items));
    await page.see(items[0].name);
    return page;
  }

  it('are listed with the agreement and the delegate', async () => {
    moveTo('before');
    const page = await open([
      company(),
      company({
        id: 'c-2',
        name: 'Cloud Campania',
        agreementStatus: 'INACTIVE',
        delegate: managed('COMPANY'),
      }),
    ]);
    expect(page.block('Tech Salerno').textContent).toMatch(/Password provvisoria\s[\s\S]*Attiva/);
    expect(page.block('Cloud Campania').textContent).toContain('Disattivata');
    expect(page.block('Tech Salerno').textContent).not.toContain('scaduta');
    expect(page.block('Cloud Campania').textContent).not.toContain('Password provvisoria');
    expect(page.buttons('Attiva la convenzione di Cloud Campania')).toHaveLength(1);
  });

  it('say when the delegate has let the temporary password expire', async () => {
    moveTo('after');
    const page = await open();
    expect(page.block('Tech Salerno').textContent).toContain('Password provvisoria scaduta');
  });

  it.each([
    ['ACTIVE', 'INACTIVE', /^Disattiva /, 'disattivata'],
    ['INACTIVE', 'ACTIVE', /^Attiva /, 'attivata'],
  ] as const)('have the agreement changed from %s to %s', async (from, to, button, message) => {
    const page = await open([company({ agreementStatus: from })]);
    await page.click(button);
    if (to === 'INACTIVE') {
      expect(page.confirmation!.textContent).toMatch(
        /richieste di tirocinio in attesa con Tech Salerno verranno eliminate/,
      );
      expect(page.pendingRequests()).toEqual([`GET ${PENDING}`]);
      await page.click('Conferma disattivazione');
    }
    expect(page.confirmation).toBeNull();
    const { request } = await page.reply(
      'PUT',
      '/api/companies/c-1/agreement',
      company({ agreementStatus: to }),
    );
    expect(request.body).toEqual({ status: to });
    await page.reply('GET', '/api/companies', pageOf([company({ agreementStatus: to })]));
    await page.see(`Convenzione di Tech Salerno ${message}.`);
  });

  it('keep the agreement when the change fails', async () => {
    const page = await open();
    await page.click(/^Disattiva /);
    await page.click('Conferma disattivazione');
    await page.fail('PUT', '/api/companies/c-1/agreement', 500);
    await page.see('Errore del server. L’operazione potrebbe essere riuscita');
    expect(page.button(/^Disattiva /).disabled).toBe(false);
  });

  const PENDING = '/api/companies/c-1/pending-requests';

  it.each(['Nuova azienda', 'Sostituisci delegato di Tech Salerno'])(
    'no longer show an old error after «%s» has succeeded',
    async (button) => {
      const page = await open([company({ agreementStatus: 'INACTIVE' })]);
      await page.click(/^Attiva /);
      await page.fail('PUT', '/api/companies/c-1/agreement', 503);
      await page.settle();
      expect(page.alerts()).toHaveLength(1);
      await page.click(button);
      if (button === 'Nuova azienda') {
        await page.fill('Ragione sociale', 'Nuova');
        await page.fill('Partita IVA', '01234567890');
      }
      await page.fill('Nome', 'Paolo');
      await page.fill('Cognome', 'Esposito');
      await page.fill('Email', 'hr@example.test');
      if (button === 'Nuova azienda') {
        await page.click('Crea azienda');
        await page.reply('POST', '/api/companies', answer());
      } else {
        await page.click('Conferma sostituzione');
        await page.reply('PUT', '/api/companies/c-1/delegate', answer());
      }
      await page.see('La vedi solo ora');
      await page.settle();
      expect(page.alerts()).toEqual([]);
    },
  );

  it('are deactivated knowing how many requests wait, if they can be counted', async () => {
    const page = await open();
    await page.click(/^Disattiva /);
    await page.reply('GET', PENDING, { count: 4 });
    await page.see('Richieste in attesa in questo momento: 4.');
    await page.click('Annulla');
    await page.click(/^Disattiva /);
    // The old count is not shown while the new one is on its way.
    expect(page.text).not.toContain('Richieste in attesa in questo momento');
    await page.fail('GET', PENDING, 500);
    await page.settle();
    expect(page.text).not.toContain('Richieste in attesa in questo momento');
    await page.click('Conferma disattivazione');
    await page.request('PUT', '/api/companies/c-1/agreement');
  });

  it.each(['Annulla', 'Chiudi', 'Esc'])('keep the agreement after %s', async (way) => {
    const page = await open();
    await page.click(/^Disattiva /);
    if (way === 'Esc') {
      await page.pressEsc();
    } else {
      await page.click(way, page.confirmation!);
    }
    expect(page.confirmation).toBeNull();
    expect(page.pendingRequests()).toEqual([`GET ${PENDING}`]);

    // The answer is not remembered: the next time it is asked again.
    await page.click(/^Disattiva /);
    expect(page.confirmation).not.toBeNull();
    expect(page.pendingRequests()).toEqual([`GET ${PENDING}`]);
  });

  it('are filtered by agreement', async () => {
    const page = await open();
    await page.fill('Convenzione', 'INACTIVE');
    const { request } = await page.request('GET', '/api/companies');
    expect(request.params.get('agreementStatus')).toBe('INACTIVE');
  });

  it('are created with the delegate', async () => {
    const page = await open();
    await page.click('Nuova azienda');
    await page.fill('Ragione sociale', 'Nuova');
    await page.fill('Partita IVA', '123');
    await page.fill('Sito web (facoltativo)', 'javascript:alert(1)');
    await page.fill('Nome', 'Paolo');
    await page.fill('Cognome', 'Esposito');
    await page.fill('Email', 'hr@example.test');
    await page.click('Crea azienda');
    expect(page.alerts()).toEqual([
      'La partita IVA ha 11 cifre.',
      'L’indirizzo deve iniziare con http:// o https://.',
    ]);
    expect(page.pendingRequests()).toEqual([]);

    await page.fill('Partita IVA', '01234567890');
    await page.fill('Sito web (facoltativo)', '');
    await page.click('Crea azienda');
    const { request } = await page.fail('POST', '/api/companies', 409, 'EMAIL_ALREADY_USED');
    expect(request.body).toEqual({
      name: 'Nuova',
      vatNumber: '01234567890',
      city: null,
      website: null,
      description: null,
      delegate: { email: 'hr@example.test', firstName: 'Paolo', lastName: 'Esposito' },
    });
    await page.see('Esiste già un utente con questa email.');
    await page.click('Crea azienda');
    await page.fail('POST', '/api/companies', 409, 'VAT_NUMBER_ALREADY_USED');
    await page.see('Esiste già un’azienda con questa partita IVA.');
    expect(page.field('Partita IVA').value).toBe('01234567890');
    await page.click('Crea azienda');
    await page.reply('POST', '/api/companies', answer());
    await page.see('Azienda creata.');
    // Its window has left the place to that of the password.
    expect(page.root.querySelector('app-company-dialog')).toBeNull();
    await page.request('GET', '/api/companies');
  });
});

describe('delegate of a company', () => {
  async function replace() {
    const page = await TestPage.open('/aziende', 'ADMIN');
    await page.reply('GET', '/api/companies', pageOf([company()]));
    await page.see('Tech Salerno');
    await page.click('Sostituisci delegato di Tech Salerno');
    expect(page.dialog!.textContent).toMatch(/perde subito l’accesso/);
    return page;
  }

  it('is replaced by another person', async () => {
    const page = await replace();
    await page.fill('Nome', '  ');
    await page.fill('Email', 'non-valida');
    await page.click('Conferma sostituzione');
    expect(page.alerts()).toEqual([
      'Inserisci il nome.',
      'Inserisci il cognome.',
      'L’email non è valida.',
    ]);
    expect(page.pendingRequests()).toEqual([]);

    await page.fill('Nome', 'Sara');
    await page.fill('Cognome', 'Greco');
    await page.fill('Email', 'sara@example.test');
    await page.click('Conferma sostituzione');
    const { request } = await page.reply('PUT', '/api/companies/c-1/delegate', answer());
    expect(request.body).toEqual({
      firstName: 'Sara',
      lastName: 'Greco',
      email: 'sara@example.test',
    });
    await page.see('Delegato sostituito.');
    expect(page.root.querySelector('app-delegate-dialog')).toBeNull();
    await page.request('GET', '/api/companies');
  });

  it('is not replaced by who already has an account', async () => {
    const page = await replace();
    await page.fill('Nome', 'Sara');
    await page.fill('Cognome', 'Greco');
    await page.fill('Email', 'sara@example.test');
    await page.click('Conferma sostituzione');
    await page.fail('PUT', '/api/companies/c-1/delegate', 409, 'EMAIL_ALREADY_USED');
    await page.see('Esiste già un utente con questa email.');
    expect(page.field('Email').value).toBe('sara@example.test');
  });

  it('is shown again when another admin has just replaced it', async () => {
    const page = await replace();
    await page.fill('Nome', 'Sara');
    await page.fill('Cognome', 'Greco');
    await page.fill('Email', 'sara@example.test');
    await page.click('Conferma sostituzione');
    await page.fail('PUT', '/api/companies/c-1/delegate', 409, 'DELEGATE_REPLACED');
    await page.see('Il delegato è appena stato sostituito da un’altra richiesta.');
    const luisa = managed('COMPANY', { firstName: 'Luisa' });
    await page.reply('GET', '/api/companies', pageOf([company({ delegate: luisa })]));
    await page.settle();
    // The explanation stays until the window is closed.
    expect(page.dialog!.textContent).toContain('Chiudi e controlla chi è ora.');
    await page.click('Chiudi');
    expect(page.block('Tech Salerno').textContent).toContain('Luisa');
  });
});

describe('management of the users', () => {
  const user = (data: Partial<ManagedUser>) => managed('PROFESSOR', data);
  const anna = user({ id: 'p-1', email: 'anna@example.test', lastName: 'Bianchi' });
  const mario = user({
    id: 's-1',
    role: 'STUDENT',
    firstName: 'Mario',
    lastName: 'Rossi',
    email: 'demo-studente-1@studenti.unisa.it',
    studentNumber: '0512100001',
  });

  async function open(...items: ManagedUser[]) {
    const page = await TestPage.open('/utenti', 'ADMIN');
    await page.reply('GET', '/api/users', pageOf(items));
    await page.see(items[0].email);
    return page;
  }

  it('offers what can be done with each role and status', async () => {
    const delegate = { role: 'COMPANY', companyId: 'c-1' } as const;
    const cases: [Partial<ManagedUser>, string[]][] = [
      [{ role: 'PROFESSOR' }, ['Disattiva', 'Nuova']],
      [{ role: 'PROFESSOR', mustChangePassword: true }, ['Disattiva', 'Nuova']],
      [{ role: 'PROFESSOR', status: 'DISABLED' }, ['Riattiva']],
      [{ role: 'ADMIN' }, ['Disattiva', 'Nuova']],
      [{ role: 'STUDENT', studentNumber: '1' }, ['Matricola', 'Nuova', 'Elimina']],
      [delegate, ['Nuova']],
      [{ ...delegate, mustChangePassword: true }, ['Nuova']],
      // Replaced: without a company, and for good.
      [{ ...delegate, status: 'DISABLED', companyId: null }, []],
    ];
    const items = cases.map(([data], index) =>
      user({ ...data, id: `x-${index}`, email: `x${index}@example.test` }),
    );
    // The admin who is signed in cannot shut themselves out.
    const page = await open(...items, managed('ADMIN'));
    const actions = (email: string) =>
      page
        .buttons(/./, page.block(email))
        .map((button) => button.textContent?.trim().split(' ')[0]);
    cases.forEach(([data, expected], index) =>
      expect(actions(`x${index}@example.test`), JSON.stringify(data)).toEqual(expected),
    );
    expect(actions(userOf('ADMIN').email)).toEqual([]);
    expect(page.block('x7@example.test').textContent).toContain('Delegato sostituito');
  });

  it('deactivates an admin without asking for a replacement', async () => {
    const page = await open(user({ id: 'a-2', role: 'ADMIN', email: 'altro@example.test' }));
    await page.click(/^Disattiva/);
    expect(page.dialog!.querySelector('select')).toBeNull();
    expect(page.dialog!.textContent).toMatch(/dovrà\s+scegliere\s+una\s+nuova\s+password/);
    expect(page.pendingRequests()).toEqual([]);
    await page.click('Conferma disattivazione');
    const { request } = await page.reply('POST', '/api/users/a-2/deactivate', anna);
    expect(request.body).toEqual({});
    await page.see('Utente disattivato: altro@example.test.');
    expect(page.dialog).toBeNull();
    await page.request('GET', '/api/users');
  });

  it('deactivates a professor, whose students go to another active one', async () => {
    const page = await open(anna);
    await page.click(/^Disattiva/);
    // The server sends only the active ones, all together.
    const choice = ({ id, firstName, lastName, email }: ManagedUser) => ({
      id,
      firstName,
      lastName,
      email,
    });
    const verdi = user({ id: 'p-2', lastName: 'Verdi' });
    await page.reply('GET', '/api/professors', [anna, verdi].map(choice));
    await vi.waitFor(() =>
      expect(page.choices('Professore sostituto').values).toEqual(['', 'p-2']),
    );

    // The server knows whether there is someone to entrust.
    await page.click('Conferma disattivazione');
    const first = await page.fail(
      'POST',
      '/api/users/p-1/deactivate',
      409,
      'REPLACEMENT_PROFESSOR_REQUIRED',
    );
    expect(first.request.body).toEqual({});
    await page.see('Il professore ha studenti o tirocini aperti: scegli un sostituto.');
    await page.fill('Professore sostituto', 'p-2');
    await page.click('Conferma disattivazione');
    const { request } = await page.reply('POST', '/api/users/p-1/deactivate', anna);
    expect(request.body).toEqual({ replacementProfessorId: 'p-2' });
    await page.see('Utente disattivato: anna@example.test.');
  });

  it('reactivates a user with a new password', async () => {
    const page = await open({ ...anna, status: 'DISABLED' });
    await page.click(/^Riattiva/);
    const { request } = await page.reply('POST', '/api/users/p-1/reactivate', {
      user: withTemporary(anna),
      temporaryPassword: TEMPORARY,
      expiresAt: EXPIRES_AT,
    });
    expect(request.body).toBeNull();
    await page.see('Utente riattivato: anna@example.test.');
    await page.request('GET', '/api/users');
  });

  it('explains why a user cannot be reactivated, and reads the list again', async () => {
    const page = await open({ ...anna, status: 'DISABLED' });
    await page.click(/^Riattiva/);
    await page.fail('POST', '/api/users/p-1/reactivate', 409, 'USER_NOT_DEACTIVATED');
    await page.see('L’utente non è disattivato.');
    expect(page.dialog).toBeNull();
    await page.reply('GET', '/api/users', pageOf([anna]));
    await vi.waitFor(() => expect(page.buttons(/^Disattiva/)).toHaveLength(1));
  });

  it('tells who still has a temporary password, and until when', async () => {
    moveTo('before');
    const later = { ...withTemporary(anna), temporaryPasswordExpiresAt: '2026-01-25T12:00:00Z' };
    const page = await open(mario, later);
    expect(page.block(mario.email).textContent).toContain('Attivo');
    expect(page.block(mario.email).textContent).not.toContain('Password provvisoria');
    expect(page.block(anna.email).textContent).toMatch(/Password provvisoria\s+Fino al 2[56] gen/);
    expect(page.block(anna.email).textContent).not.toMatch(/Attivo|scaduta/);
  });

  it('tells whose temporary password is no longer good', async () => {
    moveTo('after');
    const page = await open(withTemporary(anna), { ...withTemporary(mario), status: 'DISABLED' });
    expect(page.block(anna.email).textContent).toContain('Password provvisoria scaduta');
    // Who is deactivated has no password at all.
    expect(page.block(mario.email).textContent).toContain('Disattivato');
    expect(page.block(mario.email).textContent).not.toContain('Password provvisoria');
  });

  describe('new password', () => {
    const PATH = '/api/users/p-1/temporary-password';

    async function ask() {
      const page = await open(anna);
      await page.click('Nuova password per anna@example.test');
      return page;
    }

    it('is generated only after a confirmation that tells what happens', async () => {
      const page = await ask();
      expect(page.confirmation!.textContent).toMatch(
        /La password attuale di Nome Bianchi smette di valere e la persona viene disconnessa/,
      );
      expect(page.pendingRequests()).toEqual([]);
      await page.click('Genera password provvisoria');
      const { request } = await page.request('POST', PATH);
      expect(request.body).toBeNull();
      expect(page.confirmation).toBeNull();
      // Another one cannot be asked meanwhile.
      expect(page.button(/^Nuova password/).disabled).toBe(true);
    });

    it.each(['Annulla', 'Chiudi'])('is not generated after %s', async (way) => {
      const page = await ask();
      await page.click(way, page.confirmation!);
      expect(page.dialog).toBeNull();
      expect(page.pendingRequests()).toEqual([]);
    });

    it.each([
      ['CANNOT_RESET_SELF', 'Per la tua password usa «Cambia password».'],
      ['USER_DEACTIVATED', 'L’utente è disattivato.'],
    ])('is refused with %s, and the list is read again', async (code, message) => {
      const page = await ask();
      await page.click('Genera password provvisoria');
      await page.fail('POST', PATH, 409, code);
      await page.see(message);
      expect(page.dialog).toBeNull();
      await page.reply('GET', '/api/users', pageOf([{ ...anna, status: 'DISABLED' as const }]));
      await vi.waitFor(() => expect(page.buttons(/^Riattiva/)).toHaveLength(1));
    });
  });

  it('erases a student only after their address has been typed', async () => {
    const page = await open(mario);
    await page.click(/^Elimina/);
    expect(page.dialog!.textContent).toContain('L’operazione è irreversibile.');
    const label = 'Per confermare, scrivi l’email demo-studente-1@studenti.unisa.it';
    expect(page.field(label).value).toBe('');
    await page.click('Elimina definitivamente');
    expect(page.alerts()).toEqual(['Scrivi l’email dello studente.']);
    await page.fill(label, 'demo-studente-2@studenti.unisa.it');
    await page.click('Elimina definitivamente');
    expect(page.alerts()).toEqual(['L’email non coincide.']);
    expect(page.pendingRequests()).toEqual([]);

    await page.fill(label, 'Demo-Studente-1@studenti.unisa.it');
    await page.click('Elimina definitivamente');
    const path = '/api/users/s-1/erase';
    const { request } = await page.fail('POST', path, 409, 'STUDENT_HAS_ACTIVE_INTERNSHIP');
    expect(request.body).toEqual({ confirmEmail: 'Demo-Studente-1@studenti.unisa.it' });
    await page.see('Lo studente ha un tirocinio attivo e non si può eliminare.');
    await page.click('Elimina definitivamente');
    await page.reply('POST', path, null);
    await page.see('Studente eliminato.');
    expect(page.dialog).toBeNull();
  });

  it('does not stay on a page that has become empty after an erasure', async () => {
    const page = await TestPage.open('/utenti', 'ADMIN');
    await page.reply('GET', '/api/users', pageOf([anna], 21));
    await page.see('Pagina 1 di 2');
    await page.click('Successivi');
    await page.reply('GET', '/api/users', pageOf([mario], 21));
    await page.see(mario.email);
    await page.click(/^Elimina/);
    await page.fill(`Per confermare, scrivi l’email ${mario.email}`, mario.email);
    await page.click('Elimina definitivamente');
    await page.reply('POST', '/api/users/s-1/erase', null);
    const empty = await page.reply('GET', '/api/users', pageOf([], 20));
    expect(empty.request.params.get('page')).toBe('1');
    const first = await page.reply('GET', '/api/users', pageOf([anna], 20));
    expect(first.request.params.get('page')).toBe('0');
    await page.see(anna.email);
  });

  it('corrects a student number, unless it is of another student', async () => {
    const page = await open(mario);
    expect(page.text).toContain('Matricola 0512100001');
    await page.click(/^Matricola/);
    expect(page.field('Matricola').value).toBe('0512100001');
    for (const [value, message] of [
      ['  ', 'Inserisci la matricola.'],
      ['1'.repeat(21), 'Al massimo 20 caratteri.'],
    ]) {
      await page.fill('Matricola', value);
      await page.click('Salva');
      expect(page.alerts()).toEqual([message]);
    }
    expect(page.pendingRequests()).toEqual([]);

    await page.fill('Matricola', ' 0512100002 ');
    await page.click('Salva');
    const path = '/api/users/s-1/student-number';
    const { request } = await page.fail('PUT', path, 409, 'STUDENT_NUMBER_TAKEN');
    expect(request.body).toEqual({ studentNumber: '0512100002' });
    await page.see('La matricola è già di un altro studente.');
    // The admin is not told to contact the admin.
    expect(page.text).not.toContain('contatta l’amministratore');
    await page.click('Salva');
    await page.reply('PUT', path, mario);
    await page.see('Matricola aggiornata.');
  });
});

describe('texts made of spaces', () => {
  it('are refused for a new company and its delegate', async () => {
    const page = await TestPage.open('/aziende', 'ADMIN');
    await page.reply('GET', '/api/companies', pageOf([]));
    await page.click('Nuova azienda');
    for (const label of ['Ragione sociale', 'Nome', 'Cognome']) {
      await page.fill(label, '  ');
    }
    await page.fill('Partita IVA', '01234567890');
    await page.fill('Email', 'hr@example.test');
    await page.click('Crea azienda');
    expect(page.alerts()).toEqual([
      'Inserisci la ragione sociale.',
      'Inserisci il nome.',
      'Inserisci il cognome.',
    ]);
    expect(page.pendingRequests()).toEqual([]);
  });

  it('are refused for a new user', async () => {
    const page = await TestPage.open('/utenti', 'ADMIN');
    await page.reply('GET', '/api/users', pageOf([]));
    await page.click('Nuovo utente');
    await page.fill('Nome', '  ');
    await page.fill('Cognome', '  ');
    await page.fill('Email', 'sara@example.test');
    await page.fill('Matricola', '  ');
    await page.click('Crea utente');
    expect(page.alerts()).toEqual([
      'Inserisci il nome.',
      'Inserisci il cognome.',
      'Per uno studente serve l’email @studenti.unisa.it.',
      'Inserisci la matricola.',
    ]);
    await page.reply('GET', '/api/professors', []);
    expect(page.pendingRequests()).toEqual([]);
  });
});

describe('users', () => {
  const professor = managed('PROFESSOR');

  async function open() {
    const page = await TestPage.open('/utenti', 'ADMIN');
    await page.reply('GET', '/api/users', pageOf([professor, managed('ADMIN')]));
    await page.see(professor.email);
    return page;
  }

  it('are filtered by role', async () => {
    const page = await open();
    await page.fill('Ruolo', 'COMPANY');
    const { request } = await page.request('GET', '/api/users');
    expect(request.params.get('role')).toBe('COMPANY');
  });

  describe('search', () => {
    const LABEL = 'Cerca utenti';

    /** Types without leaving the field. */
    async function type(page: TestPage, text: string) {
      const field = page.field(LABEL);
      field.focus();
      field.value = text;
      field.dispatchEvent(new Event('input', { bubbles: true }));
      await page.settle();
    }

    /** The text as the server reads it from the address. */
    const asked = (address: string) => new URL(address, location.origin).searchParams;

    it('asks the server, and leaves the user in the field', async () => {
      const page = await open();
      await type(page, 'rossi');
      const { request } = await page.reply('GET', '/api/users', pageOf([managed('STUDENT')]));
      expect(Object.fromEntries(asked(request.urlWithParams))).toEqual({
        q: 'rossi',
        page: '0',
        size: '20',
      });
      await page.see('student@example.test');
      expect(page.text).not.toContain(professor.email);
      expect(document.activeElement).toBe(page.field(LABEL));
      await type(page, '');
      const all = await page.request('GET', '/api/users');
      expect(all.request.params.has('q')).toBe(false);
    });

    it.each(['anna+prova@example.test', 'a&role=ADMIN', '100% #1?', 'D’Amico è = ü/\\', '"<b>"'])(
      'sends %s as it was written',
      async (text) => {
        const page = await open();
        await type(page, text);
        const { request } = await page.request('GET', '/api/users');
        expect(asked(request.urlWithParams).getAll('q')).toEqual([text]);
        expect(asked(request.urlWithParams).has('role')).toBe(false);
      },
    );

    it('starts from the first page and keeps the role', async () => {
      const page = await TestPage.open('/utenti', 'ADMIN');
      await page.reply('GET', '/api/users', pageOf([professor], 41));
      await page.see('Pagina 1 di 3');
      await page.fill('Ruolo', 'PROFESSOR');
      await page.reply('GET', '/api/users', pageOf([professor], 41));
      await page.see('Pagina 1 di 3');
      await page.click('Successivi');
      await page.reply('GET', '/api/users', pageOf([professor], 41));
      await page.see('Pagina 2 di 3');
      await type(page, 'prof');
      const { request } = await page.reply('GET', '/api/users', pageOf([professor], 41));
      expect(Object.fromEntries(asked(request.urlWithParams))).toEqual({
        q: 'prof',
        role: 'PROFESSOR',
        page: '0',
        size: '20',
      });
      await page.see('Pagina 1 di 3');
      await page.settle();
      // Once only.
      expect(page.pendingRequests()).toEqual([]);
      // The next page is of the same search.
      await page.click('Successivi');
      const next = await page.request('GET', '/api/users');
      expect([next.request.params.get('q'), next.request.params.get('page')]).toEqual([
        'prof',
        '1',
      ]);
    });

    it('never shows the answer to what was written before', async () => {
      const page = await open();
      await type(page, 'an');
      const old = await page.request('GET', '/api/users');
      await type(page, 'anna');
      expect(old.cancelled).toBe(true);
      await page.reply('GET', '/api/users', pageOf([professor]));
      await page.see(professor.email);
    });

    it('says that nobody was found, and why it may be', async () => {
      const page = await open();
      await type(page, 'nessuno');
      await page.reply('GET', '/api/users', pageOf([]));
      await page.see('Nessun utente.');
      expect(page.text).toContain('Controlla come hai scritto la ricerca.');
      expect(page.root.querySelector('table')).toBeNull();
      expect(page.field(LABEL).value).toBe('nessuno');
    });

    it('explains an error, and tries the same search again', async () => {
      const page = await open();
      await type(page, 'anna');
      await page.fail('GET', '/api/users', 503);
      await page.see('Server non raggiungibile.');
      expect(page.text).not.toContain('Nessun utente.');
      await page.click('Riprova');
      const { request } = await page.reply('GET', '/api/users', pageOf([professor]));
      expect(request.params.get('q')).toBe('anna');
      await page.see(professor.email);
      expect(page.alerts()).toEqual([]);
    });
  });

  it('are shown from the first page when the role changes', async () => {
    const page = await TestPage.open('/utenti', 'ADMIN');
    await page.reply('GET', '/api/users', pageOf([professor], 41));
    await page.see('Pagina 1 di 3');
    await page.click('Successivi');
    await page.reply('GET', '/api/users', pageOf([professor], 41));
    await page.see('Pagina 2 di 3');
    await page.fill('Ruolo', 'ADMIN');
    const { request } = await page.request('GET', '/api/users');
    expect([request.params.get('role'), request.params.get('page')]).toEqual(['ADMIN', '0']);
  });
});
