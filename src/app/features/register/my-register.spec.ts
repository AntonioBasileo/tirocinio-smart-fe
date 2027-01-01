import { entry, internship, pageOf, register } from '../../../testing/fixtures';
import { TestPage } from '../../../testing/page';
import { Internship } from '../../core/models';

const LIST = '/api/internships';

async function open(items: Internship[]) {
  const page = await TestPage.open('/registro', 'TRAINEE');
  const { request } = await page.reply('GET', LIST, pageOf(items));
  await page.settle();
  return { page, request };
}

const links = (page: TestPage) =>
  [...page.root.querySelectorAll('main a')].map((link) => [
    link.textContent?.trim(),
    link.getAttribute('href'),
  ]);

const active = internship({ id: 'i-active', requestedAt: '2026-01-01T09:00:00Z' });
const completed = (id: string, completedAt: string) =>
  internship({ id, status: 'COMPLETED', completedAt });
const interrupted = (id: string, interruptedAt: string) =>
  internship({ id, status: 'INTERRUPTED', interruptedAt, interruptionReason: 'Azienda chiusa' });

describe('register from the menu', () => {
  it.each<[string, string, Internship[]]>([
    [
      'the one in progress, before any other',
      'i-active',
      [
        completed('i-1', '2026-06-01T09:00:00Z'),
        interrupted('i-2', '2026-07-01T09:00:00Z'),
        active,
        internship({ id: 'i-3', status: 'PENDING_HOST', requestedAt: '2026-08-01T09:00:00Z' }),
      ],
    ],
    [
      'the last one ended, when completed',
      'i-2',
      [interrupted('i-1', '2026-05-01T09:00:00Z'), completed('i-2', '2026-06-01T09:00:00Z')],
    ],
    [
      'the last one ended, when interrupted',
      'i-2',
      [completed('i-1', '2026-05-01T09:00:00Z'), interrupted('i-2', '2026-06-01T09:00:00Z')],
    ],
    [
      'the last one ended, also with a new request waiting',
      'i-1',
      [
        internship({ id: 'i-2', status: 'PENDING_PROMOTER', requestedAt: '2026-08-01T09:00:00Z' }),
        completed('i-1', '2026-05-01T09:00:00Z'),
      ],
    ],
  ])('is %s', async (_, id, items) => {
    const { page } = await open(items);
    const shown = items.find((item) => item.id === id)!;
    await page.reply('GET', `${LIST}/${id}`, shown);
    await page.reply('GET', `${LIST}/${id}/register`, register([entry()]));
    await page.see('4 h svolte');
    expect(page.text).toContain('Mario Rossi · Sviluppo web · Tech Salerno');
    expect(page.pendingRequests()).toEqual([]);
    // There is nothing to go back to.
    expect(page.text).not.toContain('Torna ai tirocini');
    expect(page.buttons('Registra presenza')).toHaveLength(id === 'i-active' ? 1 : 0);
  });

  it('asks for all the internships of the trainee together', async () => {
    const { request } = await open([]);
    expect(request.params.get('size')).toBe('100');
  });

  const OFFERS = [['Scegli un’offerta', '/offerte']];
  const REQUEST = [['Vedi la richiesta', '/tirocini']];

  it.each<[string, Internship[], string, string[][]]>([
    ['no internship', [], 'Non hai ancora un tirocinio.', OFFERS],
    [
      'a request to the promoter tutor',
      [internship({ status: 'PENDING_PROMOTER' })],
      'La tua richiesta per Sviluppo web (Tech Salerno) è in attesa del tutor promotore.',
      REQUEST,
    ],
    [
      'a request to the host tutor',
      [internship({ status: 'PENDING_HOST' })],
      'La tua richiesta per Sviluppo web (Tech Salerno) è in attesa del tutor ospitante, poi toccherà ' +
        'al tutor promotore.',
      REQUEST,
    ],
    [
      'a refusal of the promoter tutor',
      [internship({ status: 'REJECTED', rejectedBy: 'PROMOTER', rejectionReason: 'Mancano CFU' })],
      'è stata rifiutata dal tutor promotore: Mancano CFU',
      OFFERS,
    ],
    [
      'a refusal of the host tutor',
      [internship({ status: 'REJECTED', rejectedBy: 'HOST', rejectionReason: 'Posti finiti' })],
      'è stata rifiutata dal tutor ospitante: Posti finiti',
      OFFERS,
    ],
    ['a request cancelled', [internship({ status: 'CANCELLED' })], 'è stata annullata.', OFFERS],
    [
      'the latest of the requests closed',
      [
        internship({ status: 'CANCELLED', requestedAt: '2026-01-01T09:00:00Z' }),
        internship({
          id: 'i-2',
          status: 'REJECTED',
          rejectedBy: 'HOST',
          rejectionReason: 'Posti finiti',
          requestedAt: '2026-02-01T09:00:00Z',
        }),
      ],
      'è stata rifiutata dal tutor ospitante: Posti finiti',
      OFFERS,
    ],
    [
      'a request waiting, also after a later refusal',
      [
        internship({
          id: 'i-2',
          status: 'REJECTED',
          rejectionReason: 'No',
          requestedAt: '2026-05-01T09:00:00Z',
        }),
        internship({ status: 'PENDING_HOST', requestedAt: '2026-04-01T09:00:00Z' }),
      ],
      'è in attesa del tutor ospitante',
      REQUEST,
    ],
  ])('says why there is none, with %s', async (_, items, text, expected) => {
    const { page } = await open(items);
    expect(page.text).toContain(text);
    expect(page.text).toContain('Il registro si apre quando il tirocinio è attivo.');
    expect(links(page)).toEqual(expected);
    expect(page.pendingRequests()).toEqual([]);
  });

  it('says that it is loading, explains an error and tries again', async () => {
    const page = await TestPage.open('/registro', 'TRAINEE');
    await page.see('Caricamento in corso…');
    expect(page.text).not.toContain('Non hai ancora un tirocinio');
    await page.fail('GET', LIST, 503);
    await page.see('Server non raggiungibile.');
    expect(page.text).not.toContain('Non hai ancora un tirocinio');
    await page.click('Riprova');
    await page.reply('GET', LIST, pageOf([active]));
    await page.reply('GET', `${LIST}/i-active`, active);
    await page.reply('GET', `${LIST}/i-active/register`, register([]));
    await page.see('Nessuna giornata registrata.');
    expect(page.alerts()).toEqual([]);
  });

  /** The entry of the menu, chosen again while on its page. */
  async function chooseAgain(page: TestPage) {
    page.root.querySelector<HTMLAnchorElement>('nav a[href="/registro"]')!.click();
    await page.settle();
  }

  it('opens as soon as the request is accepted, choosing the menu again', async () => {
    const { page } = await open([internship({ status: 'PENDING_HOST' })]);
    await chooseAgain(page);
    // What was on screen stays until the answer.
    expect(page.text).toContain('è in attesa del tutor ospitante');
    await page.reply('GET', LIST, pageOf([internship()]));
    await page.reply('GET', `${LIST}/i-1`, internship());
    await page.reply('GET', `${LIST}/i-1/register`, register([]));
    await page.see('Nessuna giornata registrata.');
    expect(page.buttons('Registra presenza')).toHaveLength(1);
    await page.settle();
    expect(page.pendingRequests()).toEqual([]);
  });

  /** The register in progress, with one day. */
  async function openRegister() {
    const { page } = await open([internship()]);
    await page.reply('GET', `${LIST}/i-1`, internship());
    await page.reply('GET', `${LIST}/i-1/register`, register([entry()]));
    await page.see('Analisi dei requisiti');
    return page;
  }

  it('is read again, choosing the menu again', async () => {
    const page = await openRegister();
    await chooseAgain(page);
    expect(page.text).toContain('Analisi dei requisiti');
    await page.reply('GET', LIST, pageOf([internship()]));
    await page.reply('GET', `${LIST}/i-1`, internship());
    await page.reply(
      'GET',
      `${LIST}/i-1/register`,
      register([entry({ status: 'REJECTED', rejectionReason: 'Eri assente' })]),
    );
    await page.see('Respinta: Eri assente');
    await page.settle();
    expect(page.pendingRequests()).toEqual([]);
  });

  it('does not lose the day being written while it is read again', async () => {
    const page = await openRegister();
    await chooseAgain(page);
    await page.click('Registra presenza');
    await page.fill('Attività svolta', 'Testo in corso');
    await page.reply('GET', LIST, pageOf([internship()]));
    await page.reply('GET', `${LIST}/i-1`, internship());
    await page.reply('GET', `${LIST}/i-1/register`, register([]));
    await page.see('Nessuna giornata registrata.');
    expect(page.field('Attività svolta').value).toBe('Testo in corso');
  });

  const ONE = `${LIST}/i-1`;
  const REGISTER = `${ONE}/register`;
  const started = internship({ startedAt: '2026-03-05T09:00:00Z' });

  /** What the three readings answer, with something new in each. */
  const answers: Record<string, unknown> = {
    [LIST]: pageOf([started]),
    [ONE]: { ...started, hostOrganization: { id: 'c-1', name: 'Nome nuovo' } },
    [REGISTER]: register([entry({ activity: 'Attività nuova' })]),
  };

  it.each([LIST, ONE, REGISTER])(
    'keeps the register and the day being written when %s cannot be read again',
    async (failing) => {
      const page = await openRegister();
      await chooseAgain(page);
      await page.click('Registra presenza');
      await page.fill('Attività svolta', 'Testo in corso');
      for (const path of [LIST, ONE, REGISTER]) {
        if (path === failing) {
          await page.fail('GET', path, 503);
        } else {
          await page.reply('GET', path, answers[path]);
        }
      }
      await page.settle();
      const kept = () => {
        expect(page.text).toContain('Mario Rossi · Sviluppo web');
        expect(page.root.querySelectorAll('tbody tr')).toHaveLength(1);
        expect(page.buttons('Registra presenza')).toHaveLength(1);
        expect(page.field('Data').min).toBe('2026-03-05');
        expect(page.field('Attività svolta').value).toBe('Testo in corso');
      };
      kept();
      expect(page.text).toContain(failing === ONE ? 'Tech Salerno' : 'Nome nuovo');
      expect(page.text).toContain(
        failing === REGISTER ? 'Analisi dei requisiti' : 'Attività nuova',
      );
      expect(page.alerts()).toHaveLength(1);
      expect(page.alerts()[0]).toContain('Server non raggiungibile.');

      await page.click('Riprova');
      await page.reply('GET', failing, answers[failing]);
      await page.settle();
      // Only what had failed is read again.
      expect(page.pendingRequests()).toEqual([]);
      expect(page.alerts()).toEqual([]);
      kept();
      expect(page.text).toContain('Nome nuovo');
      expect(page.text).toContain('Attività nuova');
    },
  );

  it.each([
    ['the list and the register', [LIST, REGISTER]],
    ['the list and the internship', [LIST, ONE]],
    ['everything', [LIST, ONE, REGISTER]],
  ])('says once that %s cannot be read again, and one button retries', async (_, failing) => {
    const page = await openRegister();
    await chooseAgain(page);
    for (const path of [LIST, ONE, REGISTER]) {
      if (failing.includes(path)) {
        await page.fail('GET', path, 503);
      } else {
        await page.reply('GET', path, answers[path]);
      }
    }
    await page.settle();
    expect(page.alerts()).toHaveLength(1);
    expect(page.buttons('Riprova')).toHaveLength(1);
    // What could be read is new, the rest is still there.
    expect(page.text).toContain(
      failing.includes(REGISTER) ? 'Analisi dei requisiti' : 'Attività nuova',
    );

    await page.click('Riprova');
    for (const path of failing) {
      await page.reply('GET', path, answers[path]);
    }
    await page.settle();
    expect(page.pendingRequests()).toEqual([]);
    expect(page.alerts()).toEqual([]);
    expect(page.text).toContain('Nome nuovo');
    expect(page.text).toContain('Attività nuova');
  });

  it('goes on telling what still fails after a retry, with its button', async () => {
    const page = await openRegister();
    await chooseAgain(page);
    for (const path of [LIST, ONE, REGISTER]) {
      await page.fail('GET', path, 503);
    }
    await page.settle();
    await page.click('Riprova');
    await page.fail('GET', LIST, 503);
    await page.reply('GET', ONE, answers[ONE]);
    await page.reply('GET', REGISTER, answers[REGISTER]);
    await page.see('Attività nuova');
    await page.settle();
    expect(page.alerts()).toHaveLength(1);
    await page.click('Riprova');
    expect(page.pendingRequests()).toEqual([`GET ${LIST}`]);
  });

  it.each([403, 404])(
    'takes the data away when the list cannot be seen any more: %i',
    async (status) => {
      const page = await openRegister();
      await chooseAgain(page);
      await page.click('Registra presenza');
      await page.fail('GET', LIST, status);
      await page.settle();
      expect(page.text).not.toMatch(/Mario|Sviluppo web|Analisi dei requisiti/);
      expect(page.dialog).toBeNull();
      expect(page.root.querySelector('table')).toBeNull();
      expect(page.alerts()).toHaveLength(1);
      // Nor does it say that there is no internship, which is not known.
      expect(page.text).not.toContain('Non hai ancora un tirocinio');
      // Those of the register went with it.
      page.pendingRequests();
      // They do not come back while it is read once more, or when that fails in another way.
      await page.click('Riprova');
      expect(page.text).not.toMatch(/Mario|Sviluppo web/);
      await page.fail('GET', LIST, 503);
      await page.settle();
      expect(page.text).not.toMatch(/Mario|Sviluppo web/);
      await page.click('Riprova');
      await page.reply('GET', LIST, answers[LIST]);
      await page.reply('GET', ONE, answers[ONE]);
      await page.reply('GET', REGISTER, answers[REGISTER]);
      await page.see('Attività nuova');
    },
  );

  it.each([403, 404])('takes the data away when it cannot be seen any more: %i', async (status) => {
    const page = await openRegister();
    await chooseAgain(page);
    await page.reply('GET', LIST, pageOf([started]));
    await page.fail('GET', ONE, status);
    await page.fail('GET', REGISTER, status);
    await page.settle();
    expect(page.text).not.toMatch(/Mario|Rossi|Analisi dei requisiti/);
    expect(page.root.querySelector('table')).toBeNull();
    expect(page.buttons('Registra presenza')).toHaveLength(0);
    expect(page.button('Esporta in Excel').disabled).toBe(true);
    // Nor do they come back while it is read once more, or when that fails in another way.
    await page.click('Riprova');
    await page.fail('GET', ONE, 503);
    await page.fail('GET', REGISTER, 503);
    await page.settle();
    expect(page.text).not.toMatch(/Mario|Rossi|Analisi dei requisiti/);
  });

  describe('when another internship has started', () => {
    const DAY = 'la giornata del 10 marzo dalle 09:00';
    const other = internship({ id: 'i-2', offer: { ...started.offer, title: 'Cloud' } });
    const ended = { ...started, status: 'COMPLETED' as const, completedAt: '2026-06-01T09:00:00Z' };

    /** Read again while a window is open. */
    async function openWith(window: string) {
      const page = await openRegister();
      await chooseAgain(page);
      await page.click(window);
      await page.reply('GET', LIST, pageOf([other, ended]));
      await page.reply('GET', ONE, ended);
      await page.reply('GET', REGISTER, register([entry()]));
      await page.settle();
      return page;
    }

    async function expectOther(page: TestPage) {
      await page.reply('GET', `${LIST}/i-2`, other);
      // Nothing of the previous one is under the new one.
      expect(page.text).not.toContain('Analisi dei requisiti');
      await page.reply('GET', `${LIST}/i-2/register`, register([entry({ activity: 'Nuvole' })]));
      await page.see('Nuvole');
      expect(page.text).toContain('Mario Rossi · Cloud');
      expect(page.text).not.toContain('Sviluppo web');
    }

    it.each(['Registra presenza', `Modifica ${DAY}`, `Elimina ${DAY}`])(
      'does not move there under the window of «%s», but once it is closed',
      async (name) => {
        const page = await openWith(name);
        expect(page.dialog).not.toBeNull();
        expect(page.text).toContain('Sviluppo web');
        expect(page.pendingRequests()).toEqual([]);
        page.dialog!.close();
        await page.settle();
        await expectOther(page);
      },
    );

    it('writes on the one that was open, and keeps the text when it is refused', async () => {
      const page = await openWith('Registra presenza');
      await page.fill('Data', '2026-03-10');
      await page.fill('Orario di ingresso', '14:00');
      await page.fill('Orario di uscita', '18:00');
      await page.fill('Attività svolta', 'Testo in corso');
      await page.click('Salva');
      await page.fail('POST', `${REGISTER}/entries`, 409, 'INTERNSHIP_NOT_ACTIVE');
      await page.see('Il tirocinio non è attivo.');
      expect(page.field('Attività svolta').value).toBe('Testo in corso');
      expect(page.pendingRequests()).toEqual([]);
      page.dialog!.close();
      await page.settle();
      await expectOther(page);
    });

    it('does not tell there that a day of the previous one could not be deleted', async () => {
      const page = await openWith(`Elimina ${DAY}`);
      await page.click('Elimina', page.dialog!);
      const refused = await page.request('DELETE', `${REGISTER}/entries/e-1`);
      await expectOther(page);
      refused.flush(
        { status: 409, code: 'INTERNSHIP_NOT_ACTIVE' },
        { status: 409, statusText: 'Error' },
      );
      await page.settle();
      expect(page.alerts()).toEqual([]);
      expect(page.text).toContain('Nuvole');
      expect(page.button('Registra presenza').disabled).toBe(false);
      expect(page.pendingRequests()).toEqual([]);
    });

    it('moves there at once without a window', async () => {
      const page = await openRegister();
      await chooseAgain(page);
      await page.reply('GET', LIST, pageOf([other, ended]));
      await page.settle();
      await expectOther(page);
    });
  });

  it('keeps the way back when it is opened from the card', async () => {
    const page = await TestPage.open('/tirocini/i-1/registro', 'TRAINEE');
    expect(links(page)).toEqual([['Torna ai tirocini', '/tirocini']]);
  });
});
