import { entry, internship, managed, pageOf, register } from '../../testing/fixtures';
import { TestPage } from '../../testing/page';
import { Role } from '../core/models';

/** What every window does, tried on the real ones. */

const anna = managed('PROFESSOR', { id: 'p-1', email: 'anna@example.test' });
const mario = managed('STUDENT', {
  id: 's-1',
  email: 'demo-studente-1@studenti.unisa.it',
  studentNumber: '0512100001',
});
const company = {
  id: 'c-1',
  name: 'Tech Salerno',
  vatNumber: '01234567890',
  city: null,
  website: null,
  description: null,
  agreementStatus: 'ACTIVE',
  delegate: managed('COMPANY'),
};
/** The day of `entry()`, as its buttons name it. */
const DAY = 'la giornata del 10 marzo dalle 09:00';
const REGISTER = '/api/internships/i-1/register';

async function openUsers() {
  const page = await TestPage.open('/utenti', 'ADMIN');
  await page.reply('GET', '/api/users', pageOf([anna, mario]));
  await page.see(anna.email);
  return page;
}

async function openCompanies() {
  const page = await TestPage.open('/aziende', 'ADMIN');
  await page.reply('GET', '/api/companies', pageOf([company]));
  await page.see(company.name);
  return page;
}

async function openRegister(role: Role, minutes = 240) {
  const page = await TestPage.open('/tirocini/i-1/registro', role);
  await page.reply('GET', '/api/internships/i-1', internship());
  const day = entry({ status: role === 'PROFESSOR' ? 'APPROVED' : 'PENDING', minutes });
  await page.reply('GET', REGISTER, register([day], { requiredMinutes: 240 }));
  await page.see('Analisi dei requisiti');
  await page.settle();
  return page;
}

async function openInternships(role: Role) {
  const page = await TestPage.open('/tirocini', role);
  const status = role === 'PROFESSOR' ? 'PENDING_PROFESSOR' : 'PENDING_COMPANY';
  await page.reply('GET', '/api/internships', pageOf([internship({ status })]));
  await page.see('Sviluppo web');
  return page;
}

/** The button that opens each window with something to confirm. */
const WINDOWS: [string, () => Promise<TestPage>, string | RegExp][] = [
  ['a new user', openUsers, 'Nuovo utente'],
  ['a deactivation', openUsers, 'Disattiva anna@example.test'],
  ['a new password', openUsers, 'Nuova password per anna@example.test'],
  ['a student number', openUsers, /^Matricola di/],
  ['an erasure', openUsers, /^Elimina/],
  ['a new company', openCompanies, 'Nuova azienda'],
  ['a new delegate', openCompanies, /^Sostituisci delegato/],
  ['the end of an agreement', openCompanies, /^Disattiva la convenzione/],
  ['a new day', () => openRegister('STUDENT'), 'Registra presenza'],
  ['the deletion of a day', () => openRegister('STUDENT'), `Elimina ${DAY}`],
  ['the refusal of a day', () => openRegister('COMPANY'), `Respingi ${DAY}`],
  ['the final approval', () => openRegister('PROFESSOR'), 'Approva il registro'],
  ['the refusal of a request', () => openInternships('PROFESSOR'), /^Rifiuta/],
  ['one’s own password', openUsers, 'Cambia password'],
];

describe.each(WINDOWS)('window of %s', (_, open, name) => {
  async function openWindow() {
    const page = await open();
    page.button(name).focus();
    await page.click(name);
    // What the window reads for itself is not of interest here.
    page.pendingRequests();
    return page;
  }

  it('is named by its title, and has a way out next to the action', async () => {
    const page = await openWindow();
    const title = document.getElementById(page.dialog!.getAttribute('aria-labelledby')!);
    expect(title!.textContent!.trim()).not.toBe('');
    expect(page.dialog!.contains(title)).toBe(true);
    const names = page.buttons(/./, page.dialog!).map((button) => button.textContent!.trim());
    expect(names[0]).toBe('Chiudi');
    expect(names.at(-2)).toBe('Annulla');
    expect(page.button('Annulla', page.dialog!).type).toBe('button');
  });

  it.each(['Annulla', 'Chiudi', 'Esc'])(
    'closes at once with %s, sends nothing and gives the focus back',
    async (way) => {
      const page = await openWindow();
      // As browsers do, the focus is in the window.
      page.button('Annulla', page.dialog!).focus();
      if (way === 'Esc') {
        await page.pressEsc();
      } else {
        await page.click(way, page.dialog!);
      }
      expect(page.dialog).toBeNull();
      expect(page.pendingRequests()).toEqual([]);
      expect(document.activeElement).toBe(page.button(name));
    },
  );
});

describe('focus after a window', () => {
  it('goes to the title of the page when what opened it is gone', async () => {
    const page = await openRegister('STUDENT');
    page.button(`Elimina ${DAY}`).focus();
    await page.click(`Elimina ${DAY}`);
    await page.click('Elimina', page.dialog!);
    await page.reply('DELETE', `${REGISTER}/entries/e-1`, null);
    await page.reply('GET', REGISTER, register([]));
    await page.see('Nessuna giornata registrata.');
    await page.settle();
    expect(document.activeElement).toBe(page.root.querySelector('main h1'));
  });

  it('goes back to what opened it also after a save', async () => {
    const page = await openUsers();
    page.button(/^Matricola di/).focus();
    await page.click(/^Matricola di/);
    page.field('Matricola').focus();
    await page.click('Salva');
    await page.reply('PUT', '/api/users/s-1/student-number', mario);
    await page.see('Matricola aggiornata.');
    await page.settle();
    // The rows are being read again.
    await page.reply('GET', '/api/users', pageOf([anna, mario]));
    await page.settle();
    expect(page.root.querySelector('main')!.contains(document.activeElement)).toBe(true);
  });
});
