import { EXPIRES_AT, managed, pageOf, TEMPORARY, withTemporary } from '../../../testing/fixtures';
import { installation, TestPage } from '../../../testing/page';
import { AppRules } from '../../core/models';

const USERS = '/api/users';
const PROMOTER_TUTORS = '/api/promoter-tutors';
const CODE = 'Codice identificativo (facoltativo)';
const MANDATORY_CODE = 'Codice identificativo';
const verdi = { id: 'p-2', firstName: 'Luca', lastName: 'Verdi' };
const PERSON = {
  firstName: 'Mario',
  lastName: 'Rossi',
  email: 'demo-tirocinante-1@example.com',
};

/** The window, before the promoter tutors have been read. */
async function openWindow(rules: Partial<AppRules> = {}) {
  const page = await TestPage.open('/utenti', 'ADMIN', undefined, { rules });
  await page.reply('GET', USERS, pageOf([managed('ADMIN')]));
  await page.click('Nuovo utente');
  return page;
}

async function open(rules?: Partial<AppRules>) {
  const page = await openWindow(rules);
  await page.reply('GET', PROMOTER_TUTORS, [verdi]);
  await page.settle();
  return page;
}

async function fillTrainee(page: TestPage, email = PERSON.email) {
  await page.fill('Nome', PERSON.firstName);
  await page.fill('Cognome', PERSON.lastName);
  await page.fill('Email', email);
  await page.fill(CODE, ' 0512100001 ');
}

const issuedTo = (role: 'TRAINEE' | 'PROMOTER_TUTOR' | 'ADMIN') => ({
  user: withTemporary(managed(role)),
  temporaryPassword: TEMPORARY,
  expiresAt: EXPIRES_AT,
});

describe('new user', () => {
  it('is a trainee, a promoter tutor or an admin: a host tutor comes from the organization', async () => {
    const page = await open();
    const roles = page.radios('Ruolo');
    expect(roles.map(({ value }) => value)).toEqual(['TRAINEE', 'PROMOTER_TUTOR', 'ADMIN']);
    expect(roles.map(({ checked }) => checked)).toEqual([true, false, false]);
  });

  it('when a trainee has all the data of the profile', async () => {
    const page = await open();
    await fillTrainee(page);
    await page.fill('Tutor promotore (facoltativo)', 'p-2');
    await page.fill('Hard skill', ' Java ');
    await page.click('Aggiungi', page.field('Hard skill').parentElement!);
    // Written and not added: not lost.
    await page.fill('Soft skill', 'Ascolto');
    await page.click('Crea utente');
    const { request } = await page.reply('POST', USERS, issuedTo('TRAINEE'));
    expect(request.body).toEqual({
      ...PERSON,
      role: 'TRAINEE',
      traineeCode: '0512100001',
      promoterTutorId: 'p-2',
      hardSkills: ['Java'],
      softSkills: ['Ascolto'],
    });
    await page.see('Utente creato: trainee@example.test.');
    expect(page.root.querySelector('app-new-user-dialog')).toBeNull();
    await page.request('GET', USERS);
  });

  it('may be a trainee without a promoter tutor, also when these cannot be read', async () => {
    const page = await openWindow();
    await page.fail('GET', PROMOTER_TUTORS, 503);
    await page.see('Server non raggiungibile.');
    expect(page.choices('Tutor promotore (facoltativo)')).toEqual({ values: [''], chosen: '' });
    await fillTrainee(page);
    await page.click('Crea utente');
    expect((await page.request('POST', USERS)).request.body).toEqual({
      ...PERSON,
      role: 'TRAINEE',
      traineeCode: '0512100001',
      promoterTutorId: null,
      hardSkills: [],
      softSkills: [],
    });
  });

  it('reads the promoter tutors again on request', async () => {
    const page = await openWindow();
    await page.fail('GET', PROMOTER_TUTORS, 503);
    await page.see('Server non raggiungibile.');
    await page.click('Riprova', page.dialog!);
    await page.reply('GET', PROMOTER_TUTORS, [verdi]);
    await vi.waitFor(() =>
      expect(page.choices('Tutor promotore (facoltativo)').values).toEqual(['', 'p-2']),
    );
  });

  it.each([
    ['PROMOTER_TUTOR', 'Tutor promotore'],
    ['ADMIN', 'Admin'],
  ] as const)('when %s has only the data of a person', async (role, label) => {
    const page = await open();
    // What was written as a trainee is not sent.
    await page.fill(CODE, '0512100001');
    await page.fill('Hard skill', 'Java');
    await page.pick('Ruolo', label);
    expect(page.dialog!.textContent).not.toMatch(/[Cc]odice|skill|facoltativo/);
    await page.fill('Nome', 'Sara');
    await page.fill('Cognome', 'Greco');
    await page.fill('Email', 'non-valida');
    await page.click('Crea utente');
    expect(page.alerts()).toEqual(['L’email non è valida.']);
    await page.fill('Email', 'sara@example.test');
    await page.click('Crea utente');
    const { request } = await page.reply('POST', USERS, issuedTo(role));
    expect(request.body).toEqual({
      role,
      firstName: 'Sara',
      lastName: 'Greco',
      email: 'sara@example.test',
    });
    await page.see('Utente creato');
  });

  it.each(['a@b@example.com', '@example.com', 'senza-chiocciola', 'a b@example.com'])(
    'cannot have the address %s, which is not one',
    async (email) => {
      const page = await open();
      await fillTrainee(page, email);
      await page.click('Crea utente');
      expect(page.alerts()).toEqual(['L’email non è valida.']);
      expect(document.activeElement).toBe(page.field('Email'));
      expect(page.pendingRequests()).toEqual([]);
    },
  );

  it.each([
    'Demo-tirocinante-1@example.com',
    'demo-tirocinante-1@un-altro-ente.example',
    'demo+prova@mail.un-altro-ente.test',
  ])('can be a trainee with the address %s, whatever its domain', async (email) => {
    const page = await open();
    await fillTrainee(page, email);
    await page.click('Crea utente');
    expect((await page.request('POST', USERS)).request.body).toMatchObject({ email });
  });

  it('has every mandatory field, not longer than the server allows', async () => {
    const page = await open();
    await page.click('Crea utente');
    expect(page.alerts()).toEqual([
      'Inserisci il nome.',
      'Inserisci il cognome.',
      'Inserisci l’email.',
    ]);
    expect(document.activeElement).toBe(page.field('Nome'));
    await page.fill('Nome', 'a'.repeat(101));
    await page.fill('Cognome', 'a'.repeat(101));
    await page.fill(CODE, '1'.repeat(21));
    await page.fill('Email', `${'a'.repeat(243)}@example.com`);
    await page.click('Crea utente');
    expect(page.alerts()).toEqual([
      'Al massimo 100 caratteri.',
      'Al massimo 100 caratteri.',
      'Al massimo 254 caratteri.',
      'Al massimo 20 caratteri.',
    ]);
    expect(page.pendingRequests()).toEqual([]);
  });

  it('is not stopped by a code too long, once it is not a trainee', async () => {
    const page = await open();
    await fillTrainee(page);
    await page.fill(CODE, '1'.repeat(21));
    await page.click('Crea utente');
    expect(page.alerts()).toEqual(['Al massimo 20 caratteri.']);
    await page.pick('Ruolo', 'Tutor promotore');
    await page.click('Crea utente');
    const { request } = await page.request('POST', USERS);
    expect(request.body).toEqual({ ...PERSON, role: 'PROMOTER_TUTOR' });
  });

  it('has at most 30 skills of a kind, none twice', async () => {
    const page = await open();
    const add = async (skill: string) => {
      await page.fill('Hard skill', skill);
      page.pressEnter('Hard skill');
      await page.settle();
    };
    expect(page.field('Hard skill').maxLength).toBe(50);
    await add('java');
    await add('JAVA');
    for (let n = 2; n <= 31; n++) {
      await add(`Skill ${n}`);
    }
    expect(page.dialog!.textContent).toContain('Hai raggiunto il massimo di 30 voci');
    await fillTrainee(page);
    await page.click('Crea utente');
    const { request } = await page.request('POST', USERS);
    const { hardSkills } = request.body as { hardSkills: string[] };
    expect(hardSkills).toHaveLength(30);
    expect(hardSkills).not.toContain('Skill 31');
  });

  describe('code of a trainee', () => {
    const code = (body: unknown) => (body as { traineeCode: unknown }).traineeCode;

    it.each(['', '   '])('may be missing: «%s» is sent as null', async (value) => {
      const page = await open();
      await fillTrainee(page);
      await page.fill(CODE, value);
      await page.click('Crea utente');
      const { request } = await page.request('POST', USERS);
      expect(code(request.body)).toBeNull();
    });

    it('has up to 20 characters of any kind', async () => {
      const page = await open();
      await fillTrainee(page);
      const value = 'AB-12/è_'.padEnd(20, 'x');
      await page.fill(CODE, `${value}x`);
      await page.click('Crea utente');
      expect(page.alerts()).toEqual(['Al massimo 20 caratteri.']);
      expect(page.pendingRequests()).toEqual([]);
      await page.fill(CODE, value);
      await page.click('Crea utente');
      const { request } = await page.request('POST', USERS);
      expect(code(request.body)).toBe(value);
    });

    it.each(['', '   '])('is not «%s» where the admin has made it mandatory', async (value) => {
      const page = await open({ traineeCodeRequired: true });
      await page.fill('Nome', PERSON.firstName);
      await page.fill('Cognome', PERSON.lastName);
      await page.fill('Email', PERSON.email);
      await page.fill(MANDATORY_CODE, value);
      await page.click('Crea utente');
      expect(page.alerts()).toEqual(['Il codice identificativo è obbligatorio.']);
      expect(page.pendingRequests()).toEqual([]);
      await page.fill(MANDATORY_CODE, 'A1');
      await page.click('Crea utente');
      const { request } = await page.request('POST', USERS);
      expect(code(request.body)).toBe('A1');
    });

    it('is mandatory for trainees only', async () => {
      const page = await open({ traineeCodeRequired: true });
      await page.pick('Ruolo', 'Tutor promotore');
      await page.fill('Nome', PERSON.firstName);
      await page.fill('Cognome', PERSON.lastName);
      await page.fill('Email', PERSON.email);
      await page.click('Crea utente');
      const { request } = await page.request('POST', USERS);
      expect(request.body).toEqual({ ...PERSON, role: 'PROMOTER_TUTOR' });
    });

    it('becomes mandatory on screen when the server says it is now', async () => {
      const page = await open();
      await fillTrainee(page);
      await page.fill(CODE, '');
      await page.click('Crea utente');
      installation.rules = { traineeCodeRequired: true };
      await page.fail('POST', USERS, 422, 'TRAINEE_CODE_REQUIRED');
      await page.settle();
      expect(page.alerts()).toContain('Il codice identificativo è obbligatorio.');
      expect(page.field(MANDATORY_CODE).value).toBe('');
      expect(page.field('Nome').value).toBe(PERSON.firstName);
      await page.click('Crea utente');
      expect(page.pendingRequests()).toEqual([]);
    });
  });

  it.each([
    [409, 'EMAIL_ALREADY_USED', 'Esiste già un utente con questa email.'],
    [409, 'TRAINEE_CODE_TAKEN', 'Il codice identificativo è già di un altro tirocinante.'],
    [422, 'SKILL_TOO_LONG', 'Ogni skill può avere al massimo 50 caratteri.'],
    [422, 'TOO_MANY_SKILLS', 'Puoi indicare al massimo 30 skill per tipo.'],
    [422, 'VALIDATION_ERROR', 'Controlla i dati inseriti.'],
    [403, 'FORBIDDEN', 'Non hai i permessi per questa operazione.'],
  ])('is not created after a %i %s, and the data stay', async (status, code, message) => {
    const page = await open();
    await fillTrainee(page);
    await page.click('Crea utente');
    await page.fail('POST', USERS, status, code);
    await page.see(message);
    expect(page.field('Nome').value).toBe('Mario');
    expect(page.text).not.toContain('Utente creato');
    expect(page.root.querySelector('app-temporary-password-dialog')).toBeNull();
    await page.click('Crea utente');
    await page.request('POST', USERS);
  });
});
