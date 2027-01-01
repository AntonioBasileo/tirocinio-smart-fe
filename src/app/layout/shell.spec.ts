import { notification, pageOf } from '../../testing/fixtures';
import { nameOf, stubWidth, TestPage } from '../../testing/page';
import { Role } from '../core/models';

const MENU = 'nav[aria-label=Principale]';
const OPEN = 'Apri il menu';

describe('menu on a narrow window', () => {
  afterEach(() => vi.unstubAllGlobals());

  async function open(role: Role = 'ADMIN') {
    const width = stubWidth(true);
    const page = await TestPage.open('/offerte', role);
    return { page, width };
  }

  async function openMenu(role?: Role) {
    const opened = await open(role);
    opened.page.button(OPEN).focus();
    await opened.page.click(OPEN);
    return opened;
  }

  it('is behind a button, which says whether it is open', async () => {
    const { page } = await open();
    expect(page.root.querySelector(MENU)).toBeNull();
    expect(page.button(OPEN).getAttribute('aria-expanded')).toBe('false');
    // What is in the menu is not on the bar too.
    expect(page.buttons(/^(Esci|Cambia password)$/)).toEqual([]);
    await page.click(OPEN);
    expect(page.button(OPEN).getAttribute('aria-expanded')).toBe('true');
    expect(page.dialog!.open).toBe(true);
    expect(page.dialog!.getAttribute('aria-label')).toBe('Menu');
    expect(page.buttons(/^(Esci|Cambia password)$/, page.dialog!)).toHaveLength(2);
  });

  it.each<[Role, string[]]>([
    [
      'TRAINEE',
      ['Notifiche', 'Tirocini', 'Registro presenze', 'Offerte', 'Per te IA', 'Proposte', 'Profilo'],
    ],
    ['PROMOTER_TUTOR', ['Notifiche', 'Tirocini', 'Tirocinanti', 'Offerte', 'Proposte', 'Feedback']],
    ['HOST_TUTOR', ['Notifiche', 'Tirocini', 'Offerte', 'Feedback']],
    ['ADMIN', ['Notifiche', 'Soggetti ospitanti', 'Tirocini', 'Offerte', 'Utenti', 'Impostazioni']],
  ])('has every page of %s', async (role, pages) => {
    const { page } = await openMenu(role);
    const links = [...page.root.querySelectorAll(`${MENU} a`)];
    expect(links.map(nameOf)).toEqual(pages);
    expect(links.filter((link) => link.getAttribute('aria-current')).map(nameOf)).toEqual([
      'Offerte',
    ]);
  });

  it('says how many notifications are to be read, as the bell does', async () => {
    const { page } = await openMenu();
    await page.reply('GET', '/api/notifications', pageOf([notification()], 3));
    await page.settle();
    const [first] = page.root.querySelectorAll(`${MENU} a`);
    expect(nameOf(first)).toBe('Notifiche 3 da leggere');
    expect(nameOf(page.root.querySelector('nav[aria-label=Notifiche] a')!)).toBe(
      'Notifiche, 3 da leggere',
    );
  });

  it.each(['/tirocini', '/offerte'])(
    'closes on the choice of %s, also when it is the page already open',
    async (path) => {
      const { page } = await openMenu();
      page.dialog!.querySelector<HTMLAnchorElement>(`a[href="${path}"]`)!.click();
      await page.arrive(path);
      await page.settle();
      expect(page.dialog).toBeNull();
      expect(page.button(OPEN).getAttribute('aria-expanded')).toBe('false');
    },
  );

  it.each(['Chiudi il menu', 'Esc', 'a click outside'])('closes with %s', async (way) => {
    const { page } = await openMenu();
    if (way === 'Esc') {
      await page.pressEsc();
    } else if (way === 'a click outside') {
      // Inside it stays.
      page.dialog!.querySelector<HTMLElement>('nav')!.click();
      await page.settle();
      expect(page.dialog).not.toBeNull();
      page.dialog!.click();
      await page.settle();
    } else {
      await page.click(way);
    }
    expect(page.dialog).toBeNull();
    // And it can be opened again.
    await page.click(OPEN);
    expect(page.dialog!.open).toBe(true);
  });

  it('gives way to the change of the password', async () => {
    const { page } = await openMenu();
    await page.click('Cambia password', page.dialog!);
    expect(page.root.querySelectorAll('dialog')).toHaveLength(1);
    expect(page.field('Password attuale').value).toBe('');
  });

  it('logs out, and shows why it could not', async () => {
    const { page } = await openMenu();
    await page.click('Esci', page.dialog!);
    await page.fail('POST', '/api/auth/logout', 503);
    await page.see('Uscita non riuscita. Server non raggiungibile.');
    expect(page.dialog).toBeNull();
    await page.click(OPEN);
    await page.click('Esci', page.dialog!);
    await page.reply('POST', '/api/auth/logout', null);
    await page.arrive('/accedi');
  });

  it('is there only once when the window changes width, and does not stay open', async () => {
    const { page, width } = await openMenu();
    width.change(false);
    await page.settle();
    expect(page.root.querySelectorAll(MENU)).toHaveLength(1);
    expect(page.dialog).toBeNull();
    expect(page.buttons(OPEN)).toEqual([]);
    expect(page.buttons('Esci')).toHaveLength(1);
    width.change(true);
    await page.settle();
    expect(page.root.querySelector(MENU)).toBeNull();
    expect(page.dialog).toBeNull();
  });
});
