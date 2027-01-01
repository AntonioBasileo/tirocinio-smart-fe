import { HttpTestingController, TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { internship, notification, pageOf } from '../../../testing/fixtures';
import { nameOf, TestPage } from '../../../testing/page';
import { AppNotification, Role } from '../../core/models';
import { Notifications } from '../../core/notifications';

const URL = '/api/notifications';
const SIZE = 20;
/** The button of any notification, and that of the first of `many`. */
const READ = /^Segna come letta : \S/;
const READ_FIRST = 'Segna come letta : Ente 1 ha un nuovo tutor ospitante.';

/** The notifications of the user as the back end keeps them, the latest first. */
class Inbox {
  readonly log: string[] = [];
  /** What the next requests of the list, not of the frame, are answered. */
  listFails = 0;
  /** The same for those of the frame, which asks how many are to be read. */
  countFails = 0;

  constructor(readonly items: AppNotification[]) {}

  /** Answers all that is asked, until the page has nothing more to ask. */
  async answer(page: TestPage): Promise<void> {
    const server = TestBed.inject(HttpTestingController);
    for (let turn = 0; turn < 10; turn++) {
      await page.settle();
      const asked = server
        .match((r) => r.url.startsWith(URL))
        .filter((request) => !request.cancelled);
      if (!asked.length) {
        return;
      }
      asked.forEach((request) => this.reply(request));
    }
    throw new Error(`The page does not stop asking: ${this.log.join(', ')}`);
  }

  private reply(asked: TestRequest): void {
    const { method, url, params } = asked.request;
    this.log.push(`${method} ${asked.request.urlWithParams.slice(URL.length)}`);
    if (method === 'POST') {
      const id = /\/([^/]+)\/read$/.exec(url)?.[1];
      for (const item of this.items) {
        if (!id || item.id === id) {
          item.readAt ??= '2026-05-02T10:00:00Z';
        }
      }
      asked.flush(null, { status: 204, statusText: 'No Content' });
      return;
    }
    const size = Number(params.get('size'));
    const status = size > 1 ? this.listFails : this.countFails;
    if (status) {
      asked.flush({ status }, { status, statusText: 'Error' });
      return;
    }
    const read = params.get('read');
    const found = this.items.filter((item) => read === null || String(!!item.readAt) === read);
    const start = Number(params.get('page')) * size;
    asked.flush(pageOf(found.slice(start, start + size), found.length));
  }
}

/** The day of each one is its number, to tell them apart. */
const many = (count: number, readAt: string | null = null) =>
  Array.from({ length: count }, (_, index) =>
    notification({
      id: `n-${index + 1}`,
      type: 'HOST_TUTOR_CHANGED',
      hostOrganizationName: `Ente ${index + 1}`,
      readAt,
    }),
  );

async function open(items: AppNotification[], role: Role = 'TRAINEE') {
  const page = await TestPage.open('/notifiche', role);
  const inbox = new Inbox(items);
  await inbox.answer(page);
  return { page, inbox };
}

const rows = (page: TestPage) => [...page.root.querySelectorAll<HTMLElement>('main li')];
const organizations = (page: TestPage) =>
  rows(page).map((row) => /Ente \d+/.exec(row.textContent!)?.[0]);
const badge = (page: TestPage) =>
  /(\d+)\s+da leggere/.exec(page.root.querySelector('nav a[href="/notifiche"]')!.textContent!)?.[1];

/** Every place that tells how many are to be read. */
function expectUnread(page: TestPage, count: number) {
  expect(page.root.querySelector('main header')!.textContent).toContain(`Da leggere: ${count}`);
  expect(badge(page)).toBe(count ? String(count) : undefined);
  expect(page.buttons('Segna tutte come lette')).toHaveLength(count ? 1 : 0);
}

describe('page of the notifications', () => {
  const promoterTutor = { id: 'p-1', firstName: 'Anna', lastName: 'Bianchi' };
  const administrator = { id: 'a-1', firstName: 'Carla', lastName: 'Neri' };

  it.each<[Role, AppNotification, string, [string, string] | null]>([
    [
      'TRAINEE',
      notification({ internshipId: 'i-1' }),
      'Monte ore raggiunto. Hai registrato tutte le ore previste dal tuo tirocinio.',
      ['Apri il registro', '/tirocini/i-1/registro'],
    ],
    [
      'PROMOTER_TUTOR',
      notification({ type: 'TRAINEES_ASSIGNED', promoterTutor }),
      'Ti sono stati assegnati i tirocinanti di Anna Bianchi.',
      ['Vedi i tirocinanti', '/tirocinanti'],
    ],
    [
      'HOST_TUTOR',
      notification({ type: 'PASSWORD_RESET_BY_ADMIN' }),
      'Un amministratore ha reimpostato la tua password.',
      null,
    ],
    [
      'ADMIN',
      notification({ type: 'ADMIN_DEACTIVATED', administrator }),
      'Un amministratore ha disattivato l’amministratore Carla Neri.',
      ['Vai agli utenti', '/utenti'],
    ],
  ])('shows %s what is theirs', async (role, item, text, link) => {
    const { page } = await open([item], role);
    expect(rows(page)).toHaveLength(1);
    expect(rows(page)[0].textContent).toContain(text);
    expect(rows(page)[0].textContent).toMatch(/1 mag 2026, \d\d:\d\d/);
    expect(rows(page)[0].textContent).toContain('Da leggere');
    const found = rows(page)[0].querySelector('a');
    expect(found && [nameOf(found), found.getAttribute('href')]).toEqual(
      link && [`${link[0]} : ${text}`, link[1]],
    );
    expectUnread(page, 1);
    expect(page.alerts()).toEqual([]);
  });

  it('keeps the order of the server and tells the ones read from the others', async () => {
    const [first, second, third] = many(3);
    const { page } = await open([first, { ...second, readAt: '2026-05-02T10:00:00Z' }, third]);
    expect(organizations(page)).toEqual(['Ente 1', 'Ente 2', 'Ente 3']);
    expect(rows(page)[1].textContent).toContain('Letta');
    expect(page.buttons(READ)).toHaveLength(2);
    expect(page.buttons(READ, rows(page)[1])).toHaveLength(0);
    expectUnread(page, 2);
  });

  it('names what can be pressed after the notification it is about', async () => {
    const { page } = await open([
      notification({ internshipId: 'i-1' }),
      notification({
        id: 'n-2',
        type: 'INTERNSHIP_INTERRUPTED',
        internshipId: 'i-2',
        offerTitle: 'Cloud',
        hostOrganizationName: 'Tech Salerno',
      }),
      ...many(2).map((item, index) => ({ ...item, id: `n-${index + 3}` })),
    ]);
    const names = [...page.root.querySelectorAll('main li button, main li a')].map(nameOf);
    expect(names.length).toBeGreaterThan(4);
    expect(new Set(names).size, names.join('\n')).toBe(names.length);
  });

  it('leads to why an internship was interrupted', async () => {
    const { page } = await open([
      notification({
        type: 'INTERNSHIP_INTERRUPTED',
        internshipId: 'i-1',
        offerTitle: 'Sviluppo web',
        hostOrganizationName: 'Tech Salerno',
      }),
    ]);
    const link = rows(page)[0].querySelector('a')!;
    expect(link.textContent).toContain('Leggi il motivo');
    link.click();
    await page.reply(
      'GET',
      '/api/internships',
      pageOf([internship({ status: 'INTERRUPTED', interruptionReason: 'Ente chiusa' })]),
    );
    await page.see('Ente chiusa');
  });

  it('says that there are none', async () => {
    const { page } = await open([]);
    expect(page.text).toContain('Nessuna notifica.');
    expect(rows(page)).toEqual([]);
    expectUnread(page, 0);
  });

  it.each([
    ['unread', 'false', ['Ente 1']],
    ['read', 'true', ['Ente 2']],
  ])('can show only the ones %s', async (value, read, shown) => {
    const [first, second] = many(2);
    const { page, inbox } = await open([first, { ...second, readAt: '2026-05-02T10:00:00Z' }]);
    await page.fill('Quali notifiche', value);
    await inbox.answer(page);
    expect(inbox.log.at(-1)).toBe(`GET ?read=${read}&page=0&size=${SIZE}`);
    expect(organizations(page)).toEqual(shown);
    await page.fill('Quali notifiche', 'all');
    await inbox.answer(page);
    expect(inbox.log.at(-1)).toBe(`GET ?page=0&size=${SIZE}`);
    expect(organizations(page)).toHaveLength(2);
  });

  it('is divided in pages, and a filter starts from the first', async () => {
    const { page, inbox } = await open(many(41));
    expect(rows(page)).toHaveLength(SIZE);
    expect(page.text).toContain('Pagina 1 di 3');
    await page.click('Successivi');
    await inbox.answer(page);
    expect(organizations(page)[0]).toBe('Ente 21');
    await page.fill('Quali notifiche', 'unread');
    await inbox.answer(page);
    expect(page.text).toContain('Pagina 1 di 3');
    expect(organizations(page)[0]).toBe('Ente 1');
  });

  describe('marking as read', () => {
    it('one of all changes it everywhere, and leaves the focus on its row', async () => {
      const { page, inbox } = await open(many(3));
      expectUnread(page, 3);
      await page.click(READ, rows(page)[1]);
      await inbox.answer(page);
      expect(inbox.log).toContain('POST /n-2/read');
      expect(rows(page)).toHaveLength(3);
      expect(rows(page)[1].textContent).toContain('Letta');
      expect(document.activeElement).toBe(rows(page)[1]);
      expect(page.text).toContain('Notifica segnata come letta.');
      expectUnread(page, 2);
    });

    it('the latest one changes also what the frame tells on the other pages', async () => {
      const { page, inbox } = await open(many(2));
      await page.click(READ, rows(page)[0]);
      await inbox.answer(page);
      expectUnread(page, 1);
      await TestBed.inject(Router).navigateByUrl('/offerte');
      await page.settle();
      const notice = page.root.querySelector('[role=status] a[href="/notifiche"]')!.parentElement!;
      expect(notice.textContent).toContain('Ente 2 ha un nuovo tutor ospitante.');
      expect(notice.textContent).toContain('(1 da leggere)');
    });

    it.each([
      ['in the middle', 1, 'Ente 3', 1],
      ['at the end', 2, 'Ente 2', 1],
    ])(
      'one %s of those to be read takes it away, and the focus goes to the one in its place',
      async (_, index, focused, position) => {
        const { page, inbox } = await open(many(3));
        await page.fill('Quali notifiche', 'unread');
        await inbox.answer(page);
        await page.click(READ, rows(page)[index]);
        await inbox.answer(page);
        expect(rows(page)).toHaveLength(2);
        expect(document.activeElement).toBe(rows(page)[position]);
        expect(document.activeElement!.textContent).toContain(focused);
        expectUnread(page, 2);
      },
    );

    it('the last one to be read leaves the focus on the title', async () => {
      const { page, inbox } = await open(many(1));
      await page.fill('Quali notifiche', 'unread');
      await inbox.answer(page);
      await page.click(READ);
      await inbox.answer(page);
      expect(page.text).toContain('Nessuna notifica.');
      expect(document.activeElement).toBe(page.root.querySelector('h1'));
      expectUnread(page, 0);
    });

    it('the only one of the last page goes back to a page that exists', async () => {
      const { page, inbox } = await open(many(21));
      await page.fill('Quali notifiche', 'unread');
      await inbox.answer(page);
      await page.click('Successivi');
      await inbox.answer(page);
      expect(organizations(page)).toEqual(['Ente 21']);
      await page.click(READ);
      await inbox.answer(page);
      expect(inbox.log.at(-1)).toBe(`GET ?read=false&page=0&size=${SIZE}`);
      expect(rows(page)).toHaveLength(SIZE);
      expect(page.text).not.toContain('Nessuna notifica.');
      expect(page.root.querySelector('nav[aria-label=Pagine]')).toBeNull();
      expect(page.root.querySelector('main')!.contains(document.activeElement)).toBe(true);
      expectUnread(page, 20);
    });

    it('all of them empties every count, also of the other pages of the list', async () => {
      const { page, inbox } = await open(many(25));
      expectUnread(page, 25);
      await page.click('Segna tutte come lette');
      await inbox.answer(page);
      expect(inbox.log).toContain('POST /read-all');
      expect(page.buttons(READ)).toHaveLength(0);
      expect(page.text).toContain('Tutte le notifiche sono segnate come lette.');
      expect(document.activeElement).toBe(page.root.querySelector('h1'));
      expectUnread(page, 0);
      await page.click('Successivi');
      await inbox.answer(page);
      expect(rows(page)).toHaveLength(5);
      expect(page.buttons(READ)).toHaveLength(0);
    });

    it.each([
      [READ_FIRST, `${URL}/n-1/read`],
      ['Segna tutte come lette', `${URL}/read-all`],
    ])('«%s» that fails changes nothing, and can be tried again', async (button, path) => {
      const { page, inbox } = await open(many(2));
      await page.click(button);
      await page.fail('POST', path, 503);
      await page.settle();
      expect(page.alerts()).toEqual([
        'Server non raggiungibile. L’operazione potrebbe essere riuscita: ' +
          'controlla prima di riprovare.',
      ]);
      expect(page.text).not.toMatch(/segnat[ae] come lett[ae]\./);
      expect(page.buttons(READ)).toHaveLength(2);
      expectUnread(page, 2);
      await page.click(button);
      await inbox.answer(page);
      expect(page.alerts()).toEqual([]);
      expectUnread(page, button === READ_FIRST ? 1 : 0);
    });

    it('is done one at a time', async () => {
      const { page } = await open(many(3));
      await page.click(READ, rows(page)[0]);
      await page.click(READ, rows(page)[1]);
      await page.click('Segna tutte come lette');
      const server = TestBed.inject(HttpTestingController);
      expect(server.match((r) => r.method === 'POST').map(({ request }) => request.url)).toEqual([
        `${URL}/n-1/read`,
      ]);
    });
  });

  describe('when how many are to be read is not known', () => {
    async function openUncounted(items: AppNotification[]) {
      const page = await TestPage.open('/notifiche', 'TRAINEE');
      const inbox = new Inbox(items);
      inbox.countFails = 503;
      await inbox.answer(page);
      return { page, inbox };
    }

    it('does not say that there are none, but lets all of them be read', async () => {
      const { page, inbox } = await openUncounted(many(2));
      expect(organizations(page)).toHaveLength(2);
      expect(page.text).not.toContain('Da leggere:');
      expect(badge(page)).toBeUndefined();
      await page.click('Segna tutte come lette');
      await inbox.answer(page);
      expect(inbox.log).toContain('POST /read-all');
      expectUnread(page, 0);
    });

    it('does not offer to read what is read already', async () => {
      const { page } = await openUncounted(many(2, '2026-05-02T10:00:00Z'));
      expect(page.text).not.toContain('Da leggere:');
      expect(page.buttons('Segna tutte come lette')).toHaveLength(0);
    });
  });

  it('has none to read after «Segna tutte», even if nothing can be read again', async () => {
    const { page, inbox } = await open(many(3));
    inbox.countFails = 503;
    inbox.listFails = 503;
    await page.click('Segna tutte come lette');
    await inbox.answer(page);
    expect(page.root.querySelector('main header')!.textContent).toContain('Da leggere: 0');
    expect(badge(page)).toBeUndefined();
    expect(page.alerts()[0]).toContain('Server non raggiungibile.');
    await TestBed.inject(Router).navigateByUrl('/offerte');
    await page.settle();
    expect(page.root.querySelector('[role=status] a[href="/notifiche"]')).toBeNull();
  });

  it('shows a new one that has arrived meanwhile', async () => {
    const { page, inbox } = await open(many(1));
    inbox.items.unshift(
      notification({ id: 'n-new', type: 'HOST_TUTOR_CHANGED', hostOrganizationName: 'Ente 99' }),
    );
    TestBed.inject(Notifications).refresh();
    await inbox.answer(page);
    expect(organizations(page)).toEqual(['Ente 99', 'Ente 1']);
    expectUnread(page, 2);
  });

  it('is read again from the menu, also when it is already open', async () => {
    const { page, inbox } = await open(many(2, '2026-05-02T10:00:00Z'));
    inbox.items.pop();
    page.root.querySelector<HTMLAnchorElement>('nav a[href="/notifiche"]')!.click();
    await inbox.answer(page);
    expect(rows(page)).toHaveLength(1);
  });

  it('explains that it cannot be read, and tries again', async () => {
    const page = await TestPage.open('/notifiche', 'TRAINEE');
    const inbox = new Inbox(many(1));
    inbox.listFails = 503;
    await inbox.answer(page);
    expect(page.alerts()).toHaveLength(1);
    expect(page.alerts()[0]).toContain('Server non raggiungibile.');
    expect(page.text).not.toContain('Nessuna notifica.');
    inbox.listFails = 0;
    await page.click('Riprova');
    await inbox.answer(page);
    expect(organizations(page)).toEqual(['Ente 1']);
    expect(page.alerts()).toEqual([]);
  });

  it('is the current entry of the menu', async () => {
    const { page } = await open([]);
    expect(page.root.querySelector('nav a[href="/notifiche"]')!.getAttribute('aria-current')).toBe(
      'page',
    );
  });
});
