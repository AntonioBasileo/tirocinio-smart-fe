import { EXPIRES_AT, managed, pageOf, TEMPORARY, withTemporary } from '../../../testing/fixtures';
import { TestPage } from '../../../testing/page';

const USERS = '/api/users';
const PROFESSORS = '/api/professors';
const verdi = { id: 'p-2', firstName: 'Luca', lastName: 'Verdi' };
const PERSON = {
  firstName: 'Mario',
  lastName: 'Rossi',
  email: 'demo-studente-1@studenti.unisa.it',
};

/** The window, before the professors have been read. */
async function openWindow() {
  const page = await TestPage.open('/utenti', 'ADMIN');
  await page.reply('GET', USERS, pageOf([managed('ADMIN')]));
  await page.click('Nuovo utente');
  return page;
}

async function open() {
  const page = await openWindow();
  await page.reply('GET', PROFESSORS, [verdi]);
  await page.settle();
  return page;
}

async function fillStudent(page: TestPage, email = PERSON.email) {
  await page.fill('Nome', PERSON.firstName);
  await page.fill('Cognome', PERSON.lastName);
  await page.fill('Email', email);
  await page.fill('Matricola', ' 0512100001 ');
}

const issuedTo = (role: 'STUDENT' | 'PROFESSOR' | 'ADMIN') => ({
  user: withTemporary(managed(role)),
  temporaryPassword: TEMPORARY,
  expiresAt: EXPIRES_AT,
});

describe('new user', () => {
  it('is a student, a professor or an admin: a delegate comes with the company', async () => {
    const page = await open();
    const roles = page.radios('Ruolo');
    expect(roles.map(({ value }) => value)).toEqual(['STUDENT', 'PROFESSOR', 'ADMIN']);
    expect(roles.map(({ checked }) => checked)).toEqual([true, false, false]);
  });

  it('when a student has all the data of the profile', async () => {
    const page = await open();
    await fillStudent(page);
    await page.fill('Corso di laurea', 'MASTER');
    await page.fill('Professore (facoltativo)', 'p-2');
    await page.fill('Hard skill', ' Java ');
    await page.click('Aggiungi', page.field('Hard skill').parentElement!);
    // Written and not added: not lost.
    await page.fill('Soft skill', 'Ascolto');
    await page.click('Crea utente');
    const { request } = await page.reply('POST', USERS, issuedTo('STUDENT'));
    expect(request.body).toEqual({
      ...PERSON,
      role: 'STUDENT',
      studentNumber: '0512100001',
      degreeLevel: 'MASTER',
      professorId: 'p-2',
      hardSkills: ['Java'],
      softSkills: ['Ascolto'],
    });
    await page.see('Utente creato: student@example.test.');
    expect(page.root.querySelector('app-new-user-dialog')).toBeNull();
    await page.request('GET', USERS);
  });

  it('may be a student without a professor, also when these cannot be read', async () => {
    const page = await openWindow();
    await page.fail('GET', PROFESSORS, 503);
    await page.see('Server non raggiungibile.');
    expect(page.choices('Professore (facoltativo)')).toEqual({ values: [''], chosen: '' });
    await fillStudent(page);
    await page.click('Crea utente');
    expect((await page.request('POST', USERS)).request.body).toEqual({
      ...PERSON,
      role: 'STUDENT',
      studentNumber: '0512100001',
      degreeLevel: 'BACHELOR',
      professorId: null,
      hardSkills: [],
      softSkills: [],
    });
  });

  it('reads the professors again on request', async () => {
    const page = await openWindow();
    await page.fail('GET', PROFESSORS, 503);
    await page.see('Server non raggiungibile.');
    await page.click('Riprova', page.dialog!);
    await page.reply('GET', PROFESSORS, [verdi]);
    await vi.waitFor(() =>
      expect(page.choices('Professore (facoltativo)').values).toEqual(['', 'p-2']),
    );
  });

  it.each([
    ['PROFESSOR', 'Professore'],
    ['ADMIN', 'Admin'],
  ] as const)('when %s has only the data of a person', async (role, label) => {
    const page = await open();
    // What was written as a student is not sent.
    await page.fill('Matricola', '0512100001');
    await page.fill('Hard skill', 'Java');
    await page.pick('Ruolo', label);
    expect(page.dialog!.textContent).not.toMatch(/Matricola|Corso di laurea|skill|facoltativo/);
    await page.fill('Nome', 'Sara');
    await page.fill('Cognome', 'Greco');
    await page.fill('Email', 'non-valida');
    await page.click('Crea utente');
    expect(page.alerts()).toEqual(['L’email non è valida.']);
    await page.fill('Email', 'sara@unisa.example');
    await page.click('Crea utente');
    const { request } = await page.reply('POST', USERS, issuedTo(role));
    expect(request.body).toEqual({
      role,
      firstName: 'Sara',
      lastName: 'Greco',
      email: 'sara@unisa.example',
    });
    await page.see('Utente creato');
  });

  it.each([
    'demo-studente-1@example.com',
    'demo-studente-1@unisa.it',
    'demo-studente-1@studenti.unisa.it.example.com',
    'demo-studente-1@altri-studenti.unisa.it',
    'demo-studente-1@x.studenti.unisa.it',
    // Neither dot stands for any character.
    'demo-studente-1@studentixunisa.it',
    'demo-studente-1@studenti.unisaxit',
  ])('cannot be a student with the address %s', async (email) => {
    const page = await open();
    await fillStudent(page, email);
    await page.click('Crea utente');
    expect(page.alerts()).toEqual(['Per uno studente serve l’email @studenti.unisa.it.']);
    expect(document.activeElement).toBe(page.field('Email'));
    expect(page.pendingRequests()).toEqual([]);
  });

  it.each(['demo-studente-1@example.com@studenti.unisa.it', '@studenti.unisa.it'])(
    'cannot have the address %s, which is not one',
    async (email) => {
      const page = await open();
      await fillStudent(page, email);
      await page.click('Crea utente');
      expect(page.alerts()).toHaveLength(1);
      expect(page.pendingRequests()).toEqual([]);
    },
  );

  it('can be a student whose address has capital letters', async () => {
    const page = await open();
    await fillStudent(page, 'Demo-Studente-1@STUDENTI.unisa.it');
    await page.click('Crea utente');
    expect((await page.request('POST', USERS)).request.body).toMatchObject({
      email: 'Demo-Studente-1@STUDENTI.unisa.it',
    });
  });

  it('has every mandatory field, not longer than the server allows', async () => {
    const page = await open();
    await page.click('Crea utente');
    expect(page.alerts()).toEqual([
      'Inserisci il nome.',
      'Inserisci il cognome.',
      'Inserisci l’email.',
      'Inserisci la matricola.',
    ]);
    expect(document.activeElement).toBe(page.field('Nome'));
    await page.fill('Nome', 'a'.repeat(101));
    await page.fill('Cognome', 'a'.repeat(101));
    await page.fill('Matricola', '1'.repeat(21));
    await page.fill('Email', `${'a'.repeat(240)}@studenti.unisa.it`);
    await page.click('Crea utente');
    expect(page.alerts()).toEqual([
      'Al massimo 100 caratteri.',
      'Al massimo 100 caratteri.',
      'Al massimo 254 caratteri.',
      'Al massimo 20 caratteri.',
    ]);
    expect(page.pendingRequests()).toEqual([]);
  });

  it('is not stopped by a student number too long, once it is not a student', async () => {
    const page = await open();
    await fillStudent(page);
    await page.fill('Matricola', '1'.repeat(21));
    await page.click('Crea utente');
    expect(page.alerts()).toEqual(['Al massimo 20 caratteri.']);
    await page.pick('Ruolo', 'Professore');
    await page.click('Crea utente');
    const { request } = await page.request('POST', USERS);
    expect(request.body).toEqual({ ...PERSON, role: 'PROFESSOR' });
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
    await fillStudent(page);
    await page.click('Crea utente');
    const { request } = await page.request('POST', USERS);
    const { hardSkills } = request.body as { hardSkills: string[] };
    expect(hardSkills).toHaveLength(30);
    expect(hardSkills).not.toContain('Skill 31');
  });

  it.each([
    [409, 'EMAIL_ALREADY_USED', 'Esiste già un utente con questa email.'],
    [409, 'STUDENT_NUMBER_TAKEN', 'La matricola è già di un altro studente.'],
    [422, 'SKILL_TOO_LONG', 'Ogni skill può avere al massimo 50 caratteri.'],
    [422, 'TOO_MANY_SKILLS', 'Puoi indicare al massimo 30 skill per tipo.'],
    [422, 'VALIDATION_ERROR', 'Controlla i dati inseriti.'],
    [403, 'FORBIDDEN', 'Non hai i permessi per questa operazione.'],
  ])('is not created after a %i %s, and the data stay', async (status, code, message) => {
    const page = await open();
    await fillStudent(page);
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
