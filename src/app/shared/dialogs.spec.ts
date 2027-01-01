import { entry, internship, managed, pageOf, register } from '../../testing/fixtures';
import { TestPage } from '../../testing/page';
import { Role } from '../core/models';

/** What every window does, tried on the real ones. */

const anna = managed('PROMOTER_TUTOR', { id: 'p-1', email: 'anna@example.test' });
const mario = managed('TRAINEE', {
  id: 's-1',
  email: 'demo-tirocinante-1@example.com',
  traineeCode: '0512100001',
});
const organization = {
  id: 'c-1',
  name: 'Tech Salerno',
  vatNumber: '01234567890',
  city: null,
  website: null,
  description: null,
  agreementStatus: 'ACTIVE',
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

async function openOrganizations() {
  const page = await TestPage.open('/soggetti-ospitanti', 'ADMIN');
  await page.reply('GET', '/api/host-organizations', pageOf([organization]));
  await page.see(organization.name);
  return page;
}

async function openRegister(role: Role, minutes = 240) {
  const page = await TestPage.open('/tirocini/i-1/registro', role);
  await page.reply('GET', '/api/internships/i-1', internship());
  const day = entry({ status: role === 'PROMOTER_TUTOR' ? 'APPROVED' : 'PENDING', minutes });
  await page.reply('GET', REGISTER, register([day], { requiredMinutes: 240 }));
  await page.see('Analisi dei requisiti');
  await page.settle();
  return page;
}

async function openInternships(role: Role) {
  const page = await TestPage.open('/tirocini', role);
  const status = role === 'PROMOTER_TUTOR' ? 'PENDING_PROMOTER' : 'PENDING_HOST';
  await page.reply('GET', '/api/internships', pageOf([internship({ status })]));
  await page.see('Sviluppo web');
  return page;
}

/** The button that opens each window with something to confirm. */
const WINDOWS: [string, () => Promise<TestPage>, string | RegExp][] = [
  ['a new user', openUsers, 'Nuovo utente'],
  ['a deactivation', openUsers, 'Disattiva anna@example.test'],
  ['a new password', openUsers, 'Nuova password per anna@example.test'],
  ['the code of a trainee', openUsers, /^Codice identificativo di/],
  ['an erasure', openUsers, /^Elimina/],
  ['a new host organization', openOrganizations, 'Nuovo soggetto'],
  ['the tutors of an organization', openOrganizations, 'Tutor di Tech Salerno'],
  ['the end of an agreement', openOrganizations, /^Disattiva la convenzione/],
  ['a new day', () => openRegister('TRAINEE'), 'Registra presenza'],
  ['the deletion of a day', () => openRegister('TRAINEE'), `Elimina ${DAY}`],
  ['the refusal of a day', () => openRegister('HOST_TUTOR'), `Respingi ${DAY}`],
  ['the final approval', () => openRegister('PROMOTER_TUTOR'), 'Approva il registro'],
  ['the refusal of a request', () => openInternships('PROMOTER_TUTOR'), /^Rifiuta/],
  ['one’s own password', openUsers, 'Cambia password'],
];

describe.each(WINDOWS)('window of %s', (title, open, name) => {
  // That one has also something to read: there is nothing to give up.
  const out = title === 'the tutors of an organization' ? 'Chiudi' : 'Annulla';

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
    const heading = document.getElementById(page.dialog!.getAttribute('aria-labelledby')!);
    expect(heading!.textContent!.trim()).not.toBe('');
    expect(page.dialog!.contains(heading)).toBe(true);
    const names = page.buttons(/./, page.dialog!).map((button) => button.textContent!.trim());
    expect(names[0]).toBe('Chiudi');
    expect(names.at(-2)).toBe(out);
    expect(page.buttons(out, page.dialog!).at(-1)!.type).toBe('button');
  });

  it.each(['the foot', 'Chiudi', 'Esc'])(
    'closes at once with %s, sends nothing and gives the focus back',
    async (way) => {
      const page = await openWindow();
      // As browsers do, the focus is in the window.
      page.buttons(out, page.dialog!).at(-1)!.focus();
      if (way === 'Esc') {
        await page.pressEsc();
      } else if (way === 'the foot') {
        page.buttons(out, page.dialog!).at(-1)!.click();
        await page.settle();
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
    const page = await openRegister('TRAINEE');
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
    page.button(/^Codice identificativo di/).focus();
    await page.click(/^Codice identificativo di/);
    page.field('Codice (facoltativo)').focus();
    await page.click('Salva');
    await page.reply('PUT', '/api/users/s-1/trainee-code', mario);
    await page.see('Codice identificativo aggiornato.');
    await page.settle();
    // The rows are being read again.
    await page.reply('GET', '/api/users', pageOf([anna, mario]));
    await page.settle();
    expect(page.root.querySelector('main')!.contains(document.activeElement)).toBe(true);
  });
});
