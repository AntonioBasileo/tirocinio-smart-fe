import { internship, pageOf } from '../../../testing/fixtures';
import { TestPage } from '../../../testing/page';
import { InternshipStatus, Role } from '../../core/models';

const URL = '/api/internships';
const STATUSES: InternshipStatus[] = [
  'PENDING_HOST',
  'PENDING_PROMOTER',
  'ACTIVE',
  'REJECTED',
  'CANCELLED',
  'COMPLETED',
  'INTERRUPTED',
];

/** One internship for each status, with the status as title. */
const all = STATUSES.map((status) =>
  internship({
    id: `i-${status}`,
    status,
    offer: { id: 'o-1', title: `[${status}]` },
    rejectedBy: status === 'REJECTED' ? 'HOST' : null,
    rejectionReason: status === 'REJECTED' ? 'Posti esauriti' : null,
    interruptedAt: status === 'INTERRUPTED' ? '2026-04-10T10:00:00Z' : null,
    interruptionReason: status === 'INTERRUPTED' ? 'Azienda in liquidazione' : null,
  }),
);

async function open(role: Role, items = all) {
  const page = await TestPage.open('/tirocini', role);
  const { request } = await page.reply('GET', URL, pageOf(items));
  if (items.length) {
    await page.see(items[0].offer.title);
  }
  return { page, request };
}

describe('internships: actions of each role', () => {
  const EXPECTED: Record<Role, Partial<Record<InternshipStatus, string[]>>> = {
    TRAINEE: {
      PENDING_PROMOTER: ['Annulla richiesta per Sviluppo web'],
      PENDING_HOST: ['Annulla richiesta per Sviluppo web'],
      ACTIVE: ['Registro presenze di Rossi, Sviluppo web'],
      COMPLETED: ['Registro presenze di Rossi, Sviluppo web'],
      INTERRUPTED: ['Registro presenze di Rossi, Sviluppo web'],
    },
    PROMOTER_TUTOR: {
      PENDING_PROMOTER: ['Attiva la richiesta di Rossi', 'Rifiuta la richiesta di Rossi'],
      ACTIVE: ['Registro presenze di Rossi, Sviluppo web'],
      COMPLETED: ['Registro presenze di Rossi, Sviluppo web'],
      INTERRUPTED: ['Registro presenze di Rossi, Sviluppo web'],
    },
    HOST_TUTOR: {
      PENDING_HOST: ['Accetta la richiesta di Rossi', 'Rifiuta la richiesta di Rossi'],
      ACTIVE: ['Registro presenze di Rossi, Sviluppo web'],
      COMPLETED: ['Registro presenze di Rossi, Sviluppo web'],
      INTERRUPTED: ['Registro presenze di Rossi, Sviluppo web'],
    },
    ADMIN: { ACTIVE: ['Interrompi il tirocinio di Rossi'] },
  };

  for (const role of Object.keys(EXPECTED) as Role[]) {
    it(`shows ${role} only what they can do in each status`, async () => {
      const { page } = await open(role);
      for (const status of STATUSES) {
        const actions = [...page.block(`[${status}]`).querySelectorAll('.actions > *')].map(
          (item) => item.textContent?.replace(/\s+/g, ' ').trim(),
        );
        expect(actions, status).toEqual(
          // Each offer of this list has the status as its title.
          (EXPECTED[role][status] ?? []).map((name) => name.replace('Sviluppo web', `[${status}]`)),
        );
      }
    });
  }
});

describe('internships: requests', () => {
  const pending = (status: InternshipStatus) => [internship({ status })];

  it('the host tutor accepts first, then the list is read again', async () => {
    const { page } = await open('HOST_TUTOR', pending('PENDING_HOST'));
    expect(page.block('Sviluppo web').textContent).toContain('In attesa del tutor ospitante');
    await page.click(/^Accetta/);
    const { request } = await page.reply('POST', `${URL}/i-1/approve`, internship());
    expect(request.body).toBeNull();
    await page.reply('GET', URL, pageOf(pending('PENDING_PROMOTER')));
    await page.settle();
    expect(page.block('Sviluppo web').textContent).toContain('In attesa del tutor promotore');
    expect(page.buttons(/^(Accetta|Rifiuta)/)).toHaveLength(0);
  });

  it('the promoter tutor activates', async () => {
    const { page } = await open('PROMOTER_TUTOR', pending('PENDING_PROMOTER'));
    await page.click(/^Attiva/);
    await page.reply('POST', `${URL}/i-1/approve`, internship());
    await page.reply('GET', URL, pageOf([internship()]));
    await page.see('10 h di 300 h · approvate 1 h 30 min');
  });

  it.each([
    ['PROMOTER_TUTOR', 'PENDING_PROMOTER'],
    ['HOST_TUTOR', 'PENDING_HOST'],
  ] as [Role, InternshipStatus][])('%s refuses with a reason', async (role, status) => {
    const { page } = await open(role, pending(status));
    await page.click(/^Rifiuta/);
    expect(page.button('Conferma').disabled).toBe(true);
    await page.fill('Motivazione', 'Posti esauriti');
    await page.click('Conferma');
    const { request } = await page.reply('POST', `${URL}/i-1/reject`, internship());
    expect(request.body).toEqual({ reason: 'Posti esauriti' });
    await page.settle();
    expect(page.dialog).toBeNull();
  });

  it('nothing is sent when the refusal is abandoned', async () => {
    const { page } = await open('HOST_TUTOR', pending('PENDING_HOST'));
    await page.click(/^Rifiuta/);
    await page.click('Chiudi');
    expect(page.dialog).toBeNull();
    expect(page.pendingRequests()).toEqual([]);
  });

  it('the trainee withdraws a request', async () => {
    const { page } = await open('TRAINEE', pending('PENDING_HOST'));
    await page.click('Annulla richiesta per Sviluppo web');
    await page.request('POST', `${URL}/i-1/cancel`);
  });

  it('a request that has changed in the meantime is explained and updated', async () => {
    const { page } = await open('PROMOTER_TUTOR', pending('PENDING_PROMOTER'));
    await page.click(/^Attiva/);
    await page.fail('POST', `${URL}/i-1/approve`, 409, 'INTERNSHIP_STATE_INVALID');
    await page.reply('GET', URL, pageOf(pending('CANCELLED')));
    await page.see('Annullato');
    expect(page.alerts()).toEqual(['La richiesta è cambiata nel frattempo.']);
  });

  it('a request removed in the meantime is explained, and leaves the list', async () => {
    const { page } = await open('PROMOTER_TUTOR', pending('PENDING_PROMOTER'));
    await page.click(/^Attiva/);
    await page.fail('POST', `${URL}/i-1/approve`, 404, 'NOT_FOUND');
    await page.reply('GET', URL, pageOf([]));
    await page.see('Non ci sono tirocini da mostrare.');
    expect(page.alerts()).toEqual(['Elemento non trovato.']);
  });

  it.each([
    ['PROMOTER', 'dal tutor promotore'],
    ['HOST', 'dal tutor ospitante'],
  ] as const)('a request refused by %s tells who did it and why', async (rejectedBy, who) => {
    const { page } = await open('TRAINEE', [
      internship({ status: 'REJECTED', rejectedBy, rejectionReason: 'Non adatta' }),
    ]);
    expect(page.text).toContain(`Rifiutato ${who}: Non adatta`);
  });

  it.each<[Role, string[], string[]]>([
    ['TRAINEE', ['ospitante', 'promotore'], []],
    ['PROMOTER_TUTOR', ['ospitante'], ['promotore']],
    ['HOST_TUTOR', ['promotore'], ['ospitante']],
    ['ADMIN', ['ospitante', 'promotore'], []],
  ])('%s sees who the other tutors are', async (role, told, omitted) => {
    const { page } = await open(role, [internship()]);
    const names = {
      ospitante: 'Tutor ospitante: Paolo Esposito',
      promotore: 'Tutor promotore: Anna Bianchi',
    } as Record<string, string>;
    told.forEach((tutor) => expect(page.text).toContain(names[tutor]));
    omitted.forEach((tutor) => expect(page.text).not.toContain(names[tutor]));
  });
});

describe('internships: interruption by the admin', () => {
  const REASON = 'Motivo dell’interruzione';

  async function ask() {
    const { page } = await open('ADMIN', [internship()]);
    await page.click(/^Interrompi/);
    expect(page.dialog!.textContent).toContain('L’interruzione è definitiva.');
    return page;
  }

  it.each([
    ['', 'Scrivi il motivo.'],
    ['   ', 'Scrivi il motivo.'],
    ['a'.repeat(1001), 'Al massimo 1000 caratteri.'],
  ])('needs a reason that is not too long (%#)', async (reason, message) => {
    const page = await ask();
    await page.fill(REASON, reason);
    await page.click('Conferma interruzione');
    expect(page.alerts()).toEqual([message]);
    expect(page.pendingRequests()).toEqual([]);
  });

  it('sends the reason, then reads the list again', async () => {
    const page = await ask();
    await page.fill(REASON, ` ${'a'.repeat(998)} `);
    await page.click('Conferma interruzione');
    const { request } = await page.reply('POST', `${URL}/i-1/interrupt`, internship());
    expect(request.body).toEqual({ reason: 'a'.repeat(998) });
    await page.reply('GET', URL, pageOf([]));
    await page.see('Non ci sono tirocini da mostrare.');
    expect(page.dialog).toBeNull();
  });

  it('is not done when the window is closed', async () => {
    const page = await ask();
    await page.fill(REASON, 'Motivo');
    await page.click('Chiudi');
    expect(page.dialog).toBeNull();
    expect(page.pendingRequests()).not.toContain(`POST ${URL}/i-1/interrupt`);
  });

  it('explains that the internship is no longer active, then shows what it has become', async () => {
    const page = await ask();
    await page.fill(REASON, 'Motivo');
    await page.click('Conferma interruzione');
    await page.fail('POST', `${URL}/i-1/interrupt`, 409, 'INTERNSHIP_NOT_ACTIVE');
    await page.see('Il tirocinio non è attivo.');
    await page.click('Chiudi');
    await page.reply('GET', URL, pageOf([internship({ status: 'COMPLETED' })]));
    await vi.waitFor(() => expect(page.buttons(/^Interrompi/)).toHaveLength(0));
  });

  it.each(['TRAINEE', 'PROMOTER_TUTOR', 'HOST_TUTOR'] as Role[])(
    'tells its reason to %s',
    async (role) => {
      const { page } = await open(role);
      expect(page.block('[INTERRUPTED]').textContent).toMatch(
        /Interrotto il 10 apr 2026: Azienda in liquidazione/,
      );
    },
  );
});

describe('internships: list', () => {
  it('goes back a page when the only one of the last page is interrupted', async () => {
    const page = await TestPage.open('/tirocini', 'ADMIN');
    await page.reply('GET', URL, pageOf([internship({ id: 'i-0' })], 13));
    await page.see('Pagina 1 di 2');
    await page.click('Successivi');
    await page.reply('GET', URL, pageOf([internship()], 13));
    await page.see('Pagina 2 di 2');
    await page.click(/^Interrompi/);
    await page.fill('Motivo dell’interruzione', 'Motivo');
    await page.click('Conferma interruzione');
    await page.reply('POST', `${URL}/i-1/interrupt`, internship());
    await page.reply('GET', URL, pageOf([], 12));
    const { request } = await page.reply('GET', URL, pageOf([internship({ id: 'i-0' })], 12));
    expect(request.params.get('page')).toBe('0');
    expect(request.params.get('status')).toBe('ACTIVE');
    await page.see('Sviluppo web');
  });

  it('starts from the active ones for the admin', async () => {
    const { page, request } = await open('ADMIN', [internship()]);
    expect(request.params.get('status')).toBe('ACTIVE');
    expect(page.field('Stato').value).toBe('ACTIVE');
    await page.fill('Stato', '');
    const next = await page.request('GET', URL);
    expect(next.request.params.has('status')).toBe(false);
  });

  it.each(['PROMOTER_TUTOR', 'HOST_TUTOR', 'ADMIN'] as Role[])(
    'can be filtered by every status by %s, in the order of the flow',
    async (role) => {
      const { page } = await open(role);
      expect(page.choices('Stato').values).toEqual(['', ...STATUSES]);
    },
  );

  it('goes back to the first page when the filter changes', async () => {
    const page = await TestPage.open('/tirocini', 'PROMOTER_TUTOR');
    await page.reply('GET', URL, pageOf([internship()], 30));
    await page.see('Pagina 1 di 3');
    expect(page.button('Precedenti').disabled).toBe(true);
    await page.click('Successivi');
    const second = await page.reply('GET', URL, pageOf([internship()], 30));
    expect(second.request.params.get('page')).toBe('1');
    await page.see('Pagina 2 di 3');
    await page.fill('Stato', 'COMPLETED');
    const filtered = await page.request('GET', URL);
    expect(filtered.request.params.get('page')).toBe('0');
    expect(filtered.request.params.get('status')).toBe('COMPLETED');
  });

  it('brings a trainee without internships to the offers', async () => {
    const { page } = await open('TRAINEE', []);
    await page.see('Non ci sono tirocini da mostrare.');
    expect(page.root.querySelector('main a[href="/offerte"]')).not.toBeNull();
  });
});
