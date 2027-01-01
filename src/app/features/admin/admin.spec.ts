import { EXPIRES_AT, managed, pageOf, TEMPORARY, withTemporary } from '../../../testing/fixtures';
import { installation, TestPage, userOf } from '../../../testing/page';
import { HostOrganization, ManagedUser } from '../../core/models';

const ORGANIZATIONS = '/api/host-organizations';
const TUTORS = `${ORGANIZATIONS}/c-1/tutors`;

const organization = (data: Partial<HostOrganization> = {}): HostOrganization => ({
  id: 'c-1',
  name: 'Tech Salerno',
  vatNumber: '01234567890',
  city: 'Salerno',
  website: null,
  description: null,
  agreementStatus: 'ACTIVE',
  ...data,
});

const answer = (data?: Partial<HostOrganization>) => ({
  hostOrganization: organization(data),
  temporaryPassword: TEMPORARY,
  expiresAt: EXPIRES_AT,
});

const paolo = managed('HOST_TUTOR', {
  id: 'h-1',
  firstName: 'Paolo',
  lastName: 'Esposito',
  email: 'paolo@example.test',
  hostOrganizationName: 'Tech Salerno',
});
const laura = managed('HOST_TUTOR', {
  id: 'h-3',
  firstName: 'Laura',
  lastName: 'Fontana',
  email: 'laura@example.test',
  hostOrganizationName: 'Tech Salerno',
});

/** The day before the temporary password expires, or the day after. */
const moveTo = (day: 'before' | 'after') => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(day === 'before' ? '2026-01-19T12:30:00Z' : '2026-01-21T12:30:00Z'));
};
afterEach(() => vi.useRealTimers());

describe('host organizations', () => {
  async function open(items = [organization()]) {
    const page = await TestPage.open('/soggetti-ospitanti', 'ADMIN');
    await page.reply('GET', '/api/host-organizations', pageOf(items));
    await page.see(items[0].name);
    return page;
  }

  it('are listed with the agreement, and no tutor in particular', async () => {
    const page = await open([
      organization(),
      organization({ id: 'c-2', name: 'Cloud Campania', agreementStatus: 'INACTIVE' }),
    ]);
    expect(page.block('Tech Salerno').textContent).toMatch(/P\. IVA 01234567890 Salerno\s+Attiva/);
    expect(page.block('Cloud Campania').textContent).toContain('Disattivata');
    expect(page.buttons('Attiva la convenzione di Cloud Campania')).toHaveLength(1);
    expect(page.buttons('Tutor di Cloud Campania')).toHaveLength(1);
  });

  it.each([
    ['ACTIVE', 'INACTIVE', /^Disattiva /, 'disattivata'],
    ['INACTIVE', 'ACTIVE', /^Attiva /, 'attivata'],
  ] as const)('have the agreement changed from %s to %s', async (from, to, button, message) => {
    const page = await open([organization({ agreementStatus: from })]);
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
      '/api/host-organizations/c-1/agreement',
      organization({ agreementStatus: to }),
    );
    expect(request.body).toEqual({ status: to });
    await page.reply(
      'GET',
      '/api/host-organizations',
      pageOf([organization({ agreementStatus: to })]),
    );
    await page.see(`Convenzione di Tech Salerno ${message}.`);
  });

  it('keep the agreement when the change fails', async () => {
    const page = await open();
    await page.click(/^Disattiva /);
    await page.click('Conferma disattivazione');
    await page.fail('PUT', '/api/host-organizations/c-1/agreement', 500);
    await page.see('Errore del server. L’operazione potrebbe essere riuscita');
    expect(page.button(/^Disattiva /).disabled).toBe(false);
  });

  const PENDING = '/api/host-organizations/c-1/pending-requests';

  it.each(['Nuovo soggetto', 'Tutor di Tech Salerno'])(
    'no longer show an old error after «%s» has succeeded',
    async (button) => {
      const page = await open([organization({ agreementStatus: 'INACTIVE' })]);
      await page.click(/^Attiva /);
      await page.fail('PUT', '/api/host-organizations/c-1/agreement', 503);
      await page.settle();
      expect(page.alerts()).toHaveLength(1);
      await page.click(button);
      if (button === 'Nuovo soggetto') {
        await page.fill('Ragione sociale', 'Nuova');
        await page.fill('Partita IVA', '01234567890');
      }
      await page.fill('Nome', 'Paolo');
      await page.fill('Cognome', 'Esposito');
      await page.fill('Email', 'hr@example.test');
      if (button === 'Nuovo soggetto') {
        await page.click('Crea soggetto ospitante');
        await page.reply('POST', '/api/host-organizations', answer());
      } else {
        await page.click('Aggiungi tutor');
        await page.reply('POST', TUTORS, {
          user: withTemporary(paolo),
          temporaryPassword: TEMPORARY,
          expiresAt: EXPIRES_AT,
        });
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
    await page.request('PUT', '/api/host-organizations/c-1/agreement');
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
    const { request } = await page.request('GET', '/api/host-organizations');
    expect(request.params.get('agreementStatus')).toBe('INACTIVE');
  });

  it('are created with the first tutor', async () => {
    const page = await open();
    await page.click('Nuovo soggetto');
    await page.fill('Ragione sociale', 'Nuova');
    await page.fill('Partita IVA', '123');
    await page.fill('Sito web (facoltativo)', 'javascript:alert(1)');
    await page.fill('Nome', 'Paolo');
    await page.fill('Cognome', 'Esposito');
    await page.fill('Email', 'hr@example.test');
    await page.click('Crea soggetto ospitante');
    expect(page.alerts()).toEqual([
      'La partita IVA ha 11 cifre.',
      'L’indirizzo deve iniziare con http:// o https://.',
    ]);
    expect(page.pendingRequests()).toEqual([]);

    await page.fill('Partita IVA', '01234567890');
    await page.fill('Sito web (facoltativo)', '');
    await page.click('Crea soggetto ospitante');
    const { request } = await page.fail(
      'POST',
      '/api/host-organizations',
      409,
      'EMAIL_ALREADY_USED',
    );
    expect(request.body).toEqual({
      name: 'Nuova',
      vatNumber: '01234567890',
      city: null,
      website: null,
      description: null,
      tutor: { email: 'hr@example.test', firstName: 'Paolo', lastName: 'Esposito' },
    });
    await page.see('Esiste già un utente con questa email.');
    await page.click('Crea soggetto ospitante');
    await page.fail('POST', '/api/host-organizations', 409, 'VAT_NUMBER_ALREADY_USED');
    await page.see('Esiste già un soggetto ospitante con questa partita IVA.');
    expect(page.field('Partita IVA').value).toBe('01234567890');
    await page.click('Crea soggetto ospitante');
    await page.reply('POST', '/api/host-organizations', answer());
    await page.see('Soggetto ospitante creato.');
    // Its window has left the place to that of the password.
    expect(page.root.querySelector('app-host-organization-dialog')).toBeNull();
    await page.request('GET', '/api/host-organizations');
  });
});

describe('tutors of a host organization', () => {
  const ADD = 'Aggiungi tutor';

  async function openTutors(tutors: ManagedUser[] = [paolo]) {
    const page = await TestPage.open('/soggetti-ospitanti', 'ADMIN');
    await page.reply('GET', ORGANIZATIONS, pageOf([organization()]));
    await page.see('Tech Salerno');
    await page.click('Tutor di Tech Salerno');
    await page.reply('GET', TUTORS, tutors);
    await page.settle();
    return page;
  }

  async function fillSara(page: TestPage) {
    await page.fill('Nome', 'Sara');
    await page.fill('Cognome', 'Greco');
    await page.fill('Email', 'sara@example.test');
  }

  /** Who they are and how each one is. */
  const listed = (page: TestPage) =>
    [...page.dialog!.querySelectorAll('ul[aria-label="Tutor del soggetto ospitante"] li')].map(
      (item) => {
        const texts = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
        const found: string[] = [];
        while (texts.nextNode()) {
          found.push(texts.currentNode.textContent!.trim());
        }
        return found.filter(Boolean).join(' ');
      },
    );

  it('may be many: each one with their status, also those deactivated', async () => {
    moveTo('before');
    const expired = {
      ...withTemporary(laura),
      temporaryPasswordExpiresAt: '2026-01-10T12:00:00Z',
    };
    const page = await openTutors([
      paolo,
      withTemporary(managed('HOST_TUTOR', { ...laura, id: 'h-5', lastName: 'Nuova' })),
      expired,
      managed('HOST_TUTOR', { id: 'h-4', firstName: 'Ugo', lastName: 'Neri', status: 'DISABLED' }),
    ]);
    expect(page.dialog!.textContent).toContain('Tech Salerno');
    expect(listed(page)).toEqual([
      'Paolo Esposito paolo@example.test Attivo',
      'Laura Nuova laura@example.test Password provvisoria',
      'Laura Fontana laura@example.test Password provvisoria scaduta',
      'Ugo Neri host_tutor@example.test Disattivato',
    ]);
    expect(page.dialog!.textContent).toContain('vai a «Utenti»');
  });

  it('may be none', async () => {
    const page = await openTutors([]);
    expect(page.dialog!.textContent).toContain('Nessun tutor: aggiungine uno.');
    expect(listed(page)).toEqual([]);
  });

  it('can be read again after an error', async () => {
    const page = await TestPage.open('/soggetti-ospitanti', 'ADMIN');
    await page.reply('GET', ORGANIZATIONS, pageOf([organization()]));
    await page.see('Tech Salerno');
    await page.click('Tutor di Tech Salerno');
    await page.fail('GET', TUTORS, 503);
    await page.see('Server non raggiungibile.');
    expect(page.dialog!.textContent).not.toContain('Nessun tutor');
    await page.click('Riprova', page.dialog!);
    await page.reply('GET', TUTORS, [paolo]);
    await page.see('paolo@example.test');
  });

  it('get a new one without losing the others', async () => {
    const page = await openTutors();
    await page.fill('Nome', '  ');
    await page.fill('Email', 'non-valida');
    await page.click(ADD);
    expect(page.alerts()).toEqual([
      'Inserisci il nome.',
      'Inserisci il cognome.',
      'L’email non è valida.',
    ]);
    expect(page.pendingRequests()).toEqual([]);

    await fillSara(page);
    await page.click(ADD);
    const { request } = await page.reply('POST', TUTORS, {
      user: withTemporary(managed('HOST_TUTOR', { firstName: 'Sara', lastName: 'Greco' })),
      temporaryPassword: TEMPORARY,
      expiresAt: EXPIRES_AT,
    });
    expect(request.body).toEqual({
      firstName: 'Sara',
      lastName: 'Greco',
      email: 'sara@example.test',
    });
    await page.see('Tutor aggiunto.');
    expect(page.root.querySelector('app-host-tutors-dialog')).toBeNull();
    expect(page.dialog!.textContent).toMatch(/Per Sara Greco/);
  });

  it('do not get who already has an account', async () => {
    const page = await openTutors();
    await fillSara(page);
    await page.click(ADD);
    await page.fail('POST', TUTORS, 409, 'EMAIL_ALREADY_USED');
    await page.see('Esiste già un utente con questa email.');
    expect(page.field('Email').value).toBe('sara@example.test');
    expect(listed(page)).toHaveLength(1);
  });

  it('are shown again with the one added by a request whose answer was lost', async () => {
    const page = await openTutors();
    await fillSara(page);
    await page.click(ADD);
    await page.fail('POST', TUTORS, 503);
    await page.see('se il tutor è nell’elenco, la password provvisoria è persa');
    await page.click('Chiudi', page.dialog!);
    await page.click('Tutor di Tech Salerno');
    await page.reply('GET', TUTORS, [paolo, { ...laura, email: 'sara@example.test' }]);
    await page.see('sara@example.test');
  });
});

describe('management of the users', () => {
  const user = (data: Partial<ManagedUser>) => managed('PROMOTER_TUTOR', data);
  const anna = user({ id: 'p-1', email: 'anna@example.test', lastName: 'Bianchi' });
  const mario = user({
    id: 's-1',
    role: 'TRAINEE',
    firstName: 'Mario',
    lastName: 'Rossi',
    email: 'demo-tirocinante-1@example.com',
    traineeCode: '0512100001',
  });

  async function open(...items: ManagedUser[]) {
    const page = await TestPage.open('/utenti', 'ADMIN');
    await page.reply('GET', '/api/users', pageOf(items));
    await page.see(items[0].email);
    return page;
  }

  it('offers what can be done with each role and status', async () => {
    const tutor = { role: 'HOST_TUTOR', hostOrganizationId: 'c-1' } as const;
    const cases: [Partial<ManagedUser>, string[]][] = [
      [{ role: 'PROMOTER_TUTOR' }, ['Disattiva', 'Nuova']],
      [{ role: 'PROMOTER_TUTOR', mustChangePassword: true }, ['Disattiva', 'Nuova']],
      [{ role: 'PROMOTER_TUTOR', status: 'DISABLED' }, ['Riattiva']],
      [{ role: 'ADMIN' }, ['Disattiva', 'Nuova']],
      [{ role: 'TRAINEE', traineeCode: '1' }, ['Codice', 'Nuova', 'Elimina']],
      [{ role: 'TRAINEE', traineeCode: null }, ['Codice', 'Nuova', 'Elimina']],
      [tutor, ['Disattiva', 'Nuova']],
      [{ ...tutor, mustChangePassword: true }, ['Disattiva', 'Nuova']],
      [{ ...tutor, status: 'DISABLED' }, ['Riattiva']],
      // Left without an organization, and for good.
      [{ ...tutor, status: 'DISABLED', hostOrganizationId: null }, []],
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
    expect(page.block('x9@example.test').textContent).toContain('Senza soggetto ospitante');
    expect(page.block('x8@example.test').textContent).not.toContain('Senza soggetto ospitante');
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

  it('deactivates a promoter tutor, whose trainees go to another active one', async () => {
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
    await page.reply('GET', '/api/promoter-tutors', [anna, verdi].map(choice));
    await vi.waitFor(() =>
      expect(page.choices('Tutor promotore sostituto').values).toEqual(['', 'p-2']),
    );

    // The server knows whether there is someone to entrust.
    await page.click('Conferma disattivazione');
    const first = await page.fail(
      'POST',
      '/api/users/p-1/deactivate',
      409,
      'REPLACEMENT_PROMOTER_TUTOR_REQUIRED',
    );
    expect(first.request.body).toEqual({});
    await page.see('Il tutor promotore ha tirocinanti o tirocini aperti: scegli un sostituto.');
    await page.fill('Tutor promotore sostituto', 'p-2');
    await page.click('Conferma disattivazione');
    const { request } = await page.reply('POST', '/api/users/p-1/deactivate', anna);
    expect(request.body).toEqual({ replacementPromoterTutorId: 'p-2' });
    await page.see('Utente disattivato: anna@example.test.');
  });

  describe('deactivation of a host tutor', () => {
    const PATH = '/api/users/h-1/deactivate';
    const REPLACEMENT = 'Tutor ospitante sostituto';
    const ugo = { ...laura, id: 'h-4', lastName: 'Neri', status: 'DISABLED' as const };

    async function ask(tutors: ManagedUser[] = [paolo, ugo, laura]) {
      const page = await open(paolo);
      await page.click('Disattiva paolo@example.test');
      // Only of the same organization.
      await page.reply('GET', TUTORS, tutors);
      await page.settle();
      return page;
    }

    it('says before that an account never used is deleted', async () => {
      const page = await ask();
      expect(page.dialog!.textContent).toContain(
        'Se non è mai entrato, l’account viene cancellato.',
      );
      expect(page.dialog!.textContent).toMatch(/offerte, con richieste e tirocini, passano al/);
    });

    it('gives the offers to another active tutor, when the server says it is needed', async () => {
      const page = await ask();
      expect(page.choices(REPLACEMENT)).toEqual({ values: ['', 'h-3'], chosen: '' });
      await page.click('Conferma disattivazione');
      const first = await page.fail('POST', PATH, 409, 'REPLACEMENT_HOST_TUTOR_REQUIRED');
      expect(first.request.body).toEqual({});
      await page.see('Il tutor ha delle offerte: scegli un sostituto.');
      await page.fill(REPLACEMENT, 'h-3');
      await page.click('Conferma disattivazione');
      const { request } = await page.reply('POST', PATH, { ...paolo, status: 'DISABLED' });
      expect(request.body).toEqual({ replacementHostTutorId: 'h-3' });
      await page.see('Utente disattivato: paolo@example.test.');
      expect(page.text).not.toContain('Account cancellato');
      await page.request('GET', '/api/users');
    });

    it('explains what to do with the only tutor of an organization', async () => {
      const page = await ask([paolo]);
      expect(page.choices(REPLACEMENT).values).toEqual(['']);
      await page.click('Conferma disattivazione');
      await page.fail('POST', PATH, 409, 'REPLACEMENT_HOST_TUTOR_REQUIRED');
      await page.see('Se non ce ne sono, aggiungi prima un altro tutor.');
    });

    it('tells that the account has been deleted, after an answer without content', async () => {
      const page = await ask();
      await page.click('Conferma disattivazione');
      const request = await page.request('POST', PATH);
      request.flush(null, { status: 204, statusText: 'No Content' });
      await page.see(
        'Account cancellato, perché non era mai entrato: l’email paolo@example.test è di nuovo ' +
          'libera.',
      );
      expect(page.text).not.toContain('Utente disattivato');
      expect(page.dialog).toBeNull();
      await page.reply('GET', '/api/users', pageOf([anna]));
      await page.settle();
      expect(page.root.querySelector('table')!.textContent).not.toContain('paolo@example.test');
    });

    it('can go on when the other tutors cannot be read', async () => {
      const page = await open(paolo);
      await page.click('Disattiva paolo@example.test');
      await page.fail('GET', TUTORS, 503);
      await page.see('Server non raggiungibile.');
      await page.click('Conferma disattivazione');
      const { request } = await page.request('POST', PATH);
      expect(request.body).toEqual({});
    });
  });

  it('tells of which organization a host tutor is', async () => {
    const page = await open(paolo, anna);
    expect(page.block('paolo@example.test').textContent).toContain('Tech Salerno');
    expect(page.block('paolo@example.test').textContent).toContain('Tutor ospitante');
    expect(page.block(anna.email).textContent).toContain('Tutor promotore');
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

  it('erases a trainee only after their address has been typed', async () => {
    const page = await open(mario);
    await page.click(/^Elimina/);
    expect(page.dialog!.textContent).toContain('L’operazione è irreversibile.');
    const label = 'Per confermare, scrivi l’email demo-tirocinante-1@example.com';
    expect(page.field(label).value).toBe('');
    await page.click('Elimina definitivamente');
    expect(page.alerts()).toEqual(['Scrivi l’email del tirocinante.']);
    await page.fill(label, 'demo-tirocinante-2@example.com');
    await page.click('Elimina definitivamente');
    expect(page.alerts()).toEqual(['L’email non coincide.']);
    expect(page.pendingRequests()).toEqual([]);

    await page.fill(label, 'Demo-tirocinante-1@example.com');
    await page.click('Elimina definitivamente');
    const path = '/api/users/s-1/erase';
    const { request } = await page.fail('POST', path, 409, 'TRAINEE_HAS_ACTIVE_INTERNSHIP');
    expect(request.body).toEqual({ confirmEmail: 'Demo-tirocinante-1@example.com' });
    await page.see('Il tirocinante ha un tirocinio attivo e non si può eliminare.');
    await page.click('Elimina definitivamente');
    await page.reply('POST', path, null);
    await page.see('Tirocinante eliminato.');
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

  describe('code of a trainee', () => {
    const PATH = '/api/users/s-1/trainee-code';
    const CODE = 'Codice (facoltativo)';
    const BUTTON = `Codice identificativo di ${mario.email}`;

    it('is corrected, unless it is of another trainee', async () => {
      const page = await open(mario);
      expect(page.block(mario.email).textContent).toContain('Codice 0512100001');
      await page.click(BUTTON);
      expect(page.field(CODE).value).toBe('0512100001');
      await page.fill(CODE, '1'.repeat(21));
      await page.click('Salva');
      expect(page.alerts()).toEqual(['Al massimo 20 caratteri.']);
      expect(page.pendingRequests()).toEqual([]);

      await page.fill(CODE, ` ${'2'.repeat(18)} `);
      await page.click('Salva');
      const { request } = await page.fail('PUT', PATH, 409, 'TRAINEE_CODE_TAKEN');
      expect(request.body).toEqual({ traineeCode: '2'.repeat(18) });
      await page.see('Il codice identificativo è già di un altro tirocinante.');
      // The admin is not told to contact the admin.
      expect(page.text).not.toContain('contatta');
      await page.click('Salva');
      await page.reply('PUT', PATH, mario);
      await page.see('Codice identificativo aggiornato.');
    });

    it('is given to who has none, and may be taken away', async () => {
      const page = await open({ ...mario, traineeCode: null });
      expect(page.block(mario.email).textContent).not.toMatch(/Codice (?!identificativo di)/);
      await page.click(BUTTON);
      expect(page.field(CODE).value).toBe('');
      expect(page.dialog!.textContent).toContain('Lascialo vuoto per toglierlo.');
      await page.fill(CODE, '   ');
      await page.click('Salva');
      const { request } = await page.reply('PUT', PATH, mario);
      expect(request.body).toEqual({ traineeCode: null });
      await page.see('Codice identificativo aggiornato.');
    });

    it('cannot be taken away where it is mandatory, as read when the window opens', async () => {
      const page = await open(mario);
      installation.rules = { traineeCodeRequired: true };
      await page.click(BUTTON);
      expect(page.dialog!.textContent).toContain('Il codice è obbligatorio.');
      // Its label no longer says that it can be left out.
      expect(page.dialog!.textContent).not.toContain('facoltativo');
      await page.fill('Codice', ' ');
      await page.click('Salva');
      expect(page.alerts()).toEqual(['Il codice identificativo è obbligatorio.']);
      expect(page.pendingRequests()).toEqual([]);
    });

    it('has become mandatory while the window was open: it is explained', async () => {
      const page = await open(mario);
      await page.click(BUTTON);
      await page.fill(CODE, '');
      installation.rules = { traineeCodeRequired: true };
      await page.click('Salva');
      await page.fail('PUT', PATH, 422, 'TRAINEE_CODE_REQUIRED');
      await page.settle();
      expect(page.alerts()).toContain('Il codice identificativo è obbligatorio.');
      expect(page.dialog!.textContent).toContain('Il codice è obbligatorio.');
    });
  });
});

describe('texts made of spaces', () => {
  it('are refused for a new host organization and its tutor', async () => {
    const page = await TestPage.open('/soggetti-ospitanti', 'ADMIN');
    await page.reply('GET', '/api/host-organizations', pageOf([]));
    await page.click('Nuovo soggetto');
    for (const label of ['Ragione sociale', 'Nome', 'Cognome']) {
      await page.fill(label, '  ');
    }
    await page.fill('Partita IVA', '01234567890');
    await page.fill('Email', 'hr@example.test');
    await page.click('Crea soggetto ospitante');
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
    await page.fill('Codice identificativo (facoltativo)', '  ');
    await page.click('Crea utente');
    expect(page.alerts()).toEqual(['Inserisci il nome.', 'Inserisci il cognome.']);
    await page.reply('GET', '/api/promoter-tutors', []);
    expect(page.pendingRequests()).toEqual([]);
  });
});

describe('users', () => {
  const promoterTutor = managed('PROMOTER_TUTOR');

  async function open() {
    const page = await TestPage.open('/utenti', 'ADMIN');
    await page.reply('GET', '/api/users', pageOf([promoterTutor, managed('ADMIN')]));
    await page.see(promoterTutor.email);
    return page;
  }

  it('are filtered by role', async () => {
    const page = await open();
    await page.fill('Ruolo', 'HOST_TUTOR');
    const { request } = await page.request('GET', '/api/users');
    expect(request.params.get('role')).toBe('HOST_TUTOR');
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
      const { request } = await page.reply('GET', '/api/users', pageOf([managed('TRAINEE')]));
      expect(Object.fromEntries(asked(request.urlWithParams))).toEqual({
        q: 'rossi',
        page: '0',
        size: '20',
      });
      await page.see('trainee@example.test');
      expect(page.text).not.toContain(promoterTutor.email);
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
      await page.reply('GET', '/api/users', pageOf([promoterTutor], 41));
      await page.see('Pagina 1 di 3');
      await page.fill('Ruolo', 'PROMOTER_TUTOR');
      await page.reply('GET', '/api/users', pageOf([promoterTutor], 41));
      await page.see('Pagina 1 di 3');
      await page.click('Successivi');
      await page.reply('GET', '/api/users', pageOf([promoterTutor], 41));
      await page.see('Pagina 2 di 3');
      await type(page, 'prof');
      const { request } = await page.reply('GET', '/api/users', pageOf([promoterTutor], 41));
      expect(Object.fromEntries(asked(request.urlWithParams))).toEqual({
        q: 'prof',
        role: 'PROMOTER_TUTOR',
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
      await page.reply('GET', '/api/users', pageOf([promoterTutor]));
      await page.see(promoterTutor.email);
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
      const { request } = await page.reply('GET', '/api/users', pageOf([promoterTutor]));
      expect(request.params.get('q')).toBe('anna');
      await page.see(promoterTutor.email);
      expect(page.alerts()).toEqual([]);
    });
  });

  it('are shown from the first page when the role changes', async () => {
    const page = await TestPage.open('/utenti', 'ADMIN');
    await page.reply('GET', '/api/users', pageOf([promoterTutor], 41));
    await page.see('Pagina 1 di 3');
    await page.click('Successivi');
    await page.reply('GET', '/api/users', pageOf([promoterTutor], 41));
    await page.see('Pagina 2 di 3');
    await page.fill('Ruolo', 'ADMIN');
    const { request } = await page.request('GET', '/api/users');
    expect([request.params.get('role'), request.params.get('page')]).toEqual(['ADMIN', '0']);
  });
});
