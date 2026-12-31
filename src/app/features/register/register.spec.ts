import { entry, internship, register } from '../../../testing/fixtures';
import { TestPage } from '../../../testing/page';
import { Internship, Register, RegisterEntry, Role } from '../../core/models';
import { today } from '../../shared/format';

const URL = '/api/internships/i-1/register';
/** The day of `entry()`, as its buttons name it. */
const DAY = 'la giornata del 10 marzo dalle 09:00';
const OLD_DAY = 'la giornata del 9 marzo dalle 09:00';
const APPROVED: Partial<RegisterEntry> = { status: 'APPROVED', approvedAt: '2026-03-20T10:00:00Z' };

async function open(role: Role, data: Register, of: Partial<Internship> = {}) {
  const page = await TestPage.open('/tirocini/i-1/registro', role);
  await page.reply('GET', '/api/internships/i-1', internship(of));
  await page.reply('GET', URL, data);
  await page.see('monte ore');
  await page.settle();
  return page;
}

/** After a change the page reads everything again. */
async function reload(page: TestPage, data: Register, of: Partial<Internship> = {}) {
  await page.reply('GET', URL, data);
  await page.reply('GET', '/api/internships/i-1', internship(of));
  await page.settle();
}

describe('register: hours', () => {
  it('counts logged, approved and required hours, and shows the reasons and the author', async () => {
    const page = await open(
      'STUDENT',
      register([
        entry({ id: 'e-1', ...APPROVED }),
        entry({ id: 'e-2', startTime: '14:00', endTime: '15:30', minutes: 90 }),
        entry({
          id: 'e-3',
          date: '2026-03-11',
          status: 'REJECTED',
          rejectionReason: 'Eri assente',
          createdBy: { id: 'p-1', firstName: 'Anna', lastName: 'Bianchi', role: 'PROFESSOR' },
        }),
      ]),
    );
    expect(page.text).toContain('5 h 30 min svolte');
    expect(page.text).toContain('4 h approvate dall’azienda');
    expect(page.text).toContain('300 h monte ore');
    expect(page.text).toContain('Respinta: Eri assente');
    expect(page.text).toContain('Inserita dal prof. Bianchi');
    expect(page.text).not.toContain('Monte ore raggiunto');
  });

  it('says that the required hours are reached on the logged ones', async () => {
    const page = await open(
      'STUDENT',
      register([entry({ minutes: 240 })], { requiredMinutes: 240 }),
    );
    expect(page.text).toContain('Monte ore raggiunto.');
  });
});

describe('register: months', () => {
  const day = (id: string, date: string, minutes: number, data: Partial<RegisterEntry> = {}) =>
    entry({ id, date, minutes, activity: `Attività ${id}`, ...data });

  /** The title, the hours and the days of each month, as they are on screen. */
  const months = (page: TestPage) =>
    [...page.root.querySelectorAll('table')].map((table) => ({
      name: table.getAttribute('aria-label'),
      hours: /(\d+ h(?: \d+ min)?|\d+ min) nel mese/.exec(
        table.previousElementSibling!.lastElementChild!.textContent!,
      )?.[1],
      days: [...table.querySelectorAll('tbody tr')].map(
        (row) => /Attività (\S+)/.exec(row.textContent!)![1],
      ),
    }));

  it('have a table each, the latest first, also across the years', async () => {
    const page = await open(
      'STUDENT',
      register([
        day('a', '2025-01-15', 60),
        day('b', '2025-11-30', 60),
        day('c', '2025-12-01', 60),
        day('d', '2025-12-31', 90),
        day('e', '2026-01-01', 120),
        day('f', '2026-01-31', 240),
      ]),
      { startedAt: '2025-01-10T09:00:00Z' },
    );
    expect(months(page)).toEqual([
      { name: 'Giornate registrate, gennaio 2026', hours: '6 h', days: ['f', 'e'] },
      { name: 'Giornate registrate, dicembre 2025', hours: '2 h 30 min', days: ['d', 'c'] },
      { name: 'Giornate registrate, novembre 2025', hours: '1 h', days: ['b'] },
      { name: 'Giornate registrate, gennaio 2025', hours: '1 h', days: ['a'] },
    ]);
  });

  it('are not the same one a year apart', async () => {
    const page = await open(
      'STUDENT',
      register([day('a', '2025-03-10', 60), day('b', '2026-03-10', 120)]),
      { startedAt: '2025-03-05T09:00:00Z' },
    );
    expect(months(page)).toEqual([
      { name: 'Giornate registrate, marzo 2026', hours: '2 h', days: ['b'] },
      { name: 'Giornate registrate, marzo 2025', hours: '1 h', days: ['a'] },
    ]);
  });

  it('do not count the hours of the days rejected, which stay in the table', async () => {
    const page = await open(
      'STUDENT',
      register([
        day('a', '2026-02-10', 240, { status: 'REJECTED', rejectionReason: 'No' }),
        day('b', '2026-03-10', 240, APPROVED),
        day('c', '2026-03-11', 90),
        day('d', '2026-03-12', 480, { status: 'REJECTED', rejectionReason: 'No' }),
      ]),
    );
    expect(months(page).map(({ hours, days }) => [hours, days])).toEqual([
      ['5 h 30 min', ['d', 'c', 'b']],
      ['0 h', ['a']],
    ]);
  });

  it('are in Italy those of the date, wherever the browser is', async () => {
    const page = await open('PROFESSOR', register([day('a', '2026-03-01', 60)]));
    expect(months(page).map(({ name }) => name)).toEqual(['Giornate registrate, marzo 2026']);
    expect(page.root.querySelector('tbody tr')!.textContent).toMatch(/dom 1 mar/);
  });

  it('are chosen together by the company, whatever their month', async () => {
    const page = await open(
      'COMPANY',
      register([day('a', '2026-02-10', 60), day('b', '2026-03-10', 60)]),
    );
    await page.click('Seleziona tutte le 2 da approvare');
    await page.click('Approva selezionate (2)');
    const { request } = await page.request('POST', `${URL}/approvals`);
    expect(request.body).toEqual({
      entries: [
        { id: 'a', version: 1 },
        { id: 'b', version: 1 },
      ],
    });
  });
});

describe('register: where the hours are', () => {
  /** The hours approved, to be approved and missing. */
  const figures = (page: TestPage) =>
    [...page.root.querySelectorAll('[aria-label="Conteggio delle ore"] li')].map((item) =>
      [...item.children].map(({ textContent }) => textContent!.trim()).join(' '),
    );

  it('divides the hours of the internship, without those rejected', async () => {
    const page = await open(
      'STUDENT',
      register(
        [
          entry({ id: 'a', ...APPROVED }),
          entry({ id: 'b', minutes: 90 }),
          entry({ id: 'c', status: 'REJECTED', rejectionReason: 'No' }),
        ],
        { requiredMinutes: 600 },
      ),
    );
    expect(figures(page)).toEqual([
      '4 h approvate dall’azienda',
      '1 h 30 min da approvare',
      '4 h 30 min mancanti',
    ]);
    const bar = page.root.querySelector('progress')!;
    expect([bar.value, bar.max]).toEqual([330, 600]);
  });

  it('never misses less than nothing', async () => {
    const page = await open(
      'STUDENT',
      register([entry({ ...APPROVED, minutes: 700 })], { requiredMinutes: 600 }),
    );
    expect(figures(page)).toEqual([
      '11 h 40 min approvate dall’azienda',
      '0 h da approvare',
      '0 h mancanti',
    ]);
  });

  it('misses everything at the start', async () => {
    const page = await open('STUDENT', register([], { requiredMinutes: 600 }));
    expect(figures(page).at(-1)).toBe('10 h mancanti');
    expect(page.root.querySelectorAll('table')).toHaveLength(0);
  });
});

describe('register: who writes', () => {
  for (const role of ['STUDENT', 'PROFESSOR'] as Role[]) {
    it(`lets ${role} add, change and delete days, but not the approved ones`, async () => {
      const page = await open(
        role,
        register([
          entry({ id: 'e-1', activity: 'Già approvata', ...APPROVED }),
          entry({ id: 'e-2', activity: 'In attesa' }),
          entry({ id: 'e-3', activity: 'Da rifare', status: 'REJECTED' }),
        ]),
      );
      expect(page.buttons('Registra presenza')).toHaveLength(1);
      expect(page.buttons(/Modifica|Elimina/, page.block('Già approvata'))).toHaveLength(0);
      expect(page.buttons(/Modifica|Elimina/, page.block('In attesa'))).toHaveLength(2);
      expect(page.buttons(/Modifica|Elimina/, page.block('Da rifare'))).toHaveLength(2);
      expect(page.buttons(/Respingi|Approva selezionate/)).toHaveLength(0);
      expect(page.root.querySelector('input[type=checkbox]')).toBeNull();
    });
  }

  it('never lets the company write', async () => {
    const page = await open(
      'COMPANY',
      register([entry({ id: 'e-1' }), entry({ id: 'e-2', status: 'REJECTED' })]),
    );
    expect(page.buttons(/Registra presenza|Modifica|Elimina/)).toHaveLength(0);
  });

  for (const role of ['STUDENT', 'PROFESSOR'] as Role[]) {
    it(`does not let ${role} write when the internship is over`, async () => {
      const page = await open(
        role,
        register([entry(APPROVED)], {
          finalApproval: { approvedAt: '2026-06-01T10:00:00Z', professorId: 'p-1' },
        }),
        { status: 'COMPLETED' },
      );
      expect(page.buttons(/Registra presenza|Modifica|Elimina|Approva/)).toHaveLength(0);
      expect(page.text).toContain('Registro approvato dal professore il 1 giu 2026.');
    });
  }
});

describe('register: interrupted internship', () => {
  const interrupted: Partial<Internship> = {
    status: 'INTERRUPTED',
    interruptedAt: '2026-04-10T10:00:00Z',
    interruptionReason: 'Azienda in liquidazione',
  };

  it.each(['STUDENT', 'PROFESSOR', 'COMPANY'] as Role[])('can only be read by %s', async (role) => {
    // Everything else would allow the final approval.
    const page = await open(
      role,
      register(
        [
          entry({ id: 'e-1', ...APPROVED }),
          entry({ id: 'e-2', startTime: '14:00' }),
          entry({ id: 'e-3', status: 'REJECTED' }),
        ],
        { requiredMinutes: 240 },
      ),
      interrupted,
    );
    expect(page.text).toContain('Tirocinio interrotto il 10 apr 2026');
    expect(page.text).toContain('Motivo: Azienda in liquidazione');
    expect(page.root.querySelectorAll('tbody tr')).toHaveLength(3);
    expect(page.root.querySelector('input[type=checkbox]')).toBeNull();
    const names = page
      .buttons(/./, page.root.querySelector('app-register')!)
      .map((button) => button.textContent?.trim());
    expect(names).toEqual(['Esporta in Excel']);
  });
});

describe('register: a day', () => {
  async function newDay(data: { date?: string; start?: string; end?: string; activity?: string }) {
    const page = await open('STUDENT', register([]));
    await page.click('Registra presenza');
    await page.fill('Data', data.date ?? '2026-03-10');
    await page.fill('Orario di ingresso', data.start ?? '09:00');
    await page.fill('Orario di uscita', data.end ?? '13:00');
    await page.fill('Attività svolta', data.activity ?? 'Sviluppo');
    await page.click('Salva');
    return page;
  }

  it('is saved, then the hours and the notifications are read again', async () => {
    const page = await newDay({});
    const { request } = await page.reply('POST', `${URL}/entries`, entry());
    expect(request.body).toEqual({
      date: '2026-03-10',
      startTime: '09:00',
      endTime: '13:00',
      activity: 'Sviluppo',
    });
    await reload(page, register([entry({ activity: 'Sviluppo' })]));
    await page.request('GET', '/api/notifications');
    expect(page.dialog).toBeNull();
    expect(page.text).toContain('4 h svolte');
  });

  it('starts from today', async () => {
    const page = await open('STUDENT', register([]));
    await page.click('Registra presenza');
    expect(page.field('Data').value).toBe(today());
  });

  it.each([
    ['an exit before the entrance', { start: '13:00', end: '09:00' }, /successiva all’ingresso/],
    ['an exit equal to the entrance', { start: '09:00', end: '09:00' }, /successiva all’ingresso/],
    ['a future date', { date: '2999-01-01' }, /La data è nel futuro/],
    ['no date', { date: '' }, /Inserisci la data/],
    ['no entrance', { start: '' }, /Inserisci l’orario di ingresso/],
    ['no exit', { end: '' }, /Inserisci l’orario di uscita/],
    ['no activity', { activity: '' }, /Descrivi l’attività svolta/],
    ['an activity too long', { activity: 'a'.repeat(1001) }, /Al massimo 1000 caratteri/],
  ])('with %s is not sent', async (_, data, message) => {
    const page = await newDay(data);
    expect(page.alerts()).toHaveLength(1);
    expect(page.alerts()[0]).toMatch(message);
    expect(page.pendingRequests()).toEqual([]);
  });

  it('with an activity made of spaces is not sent', async () => {
    const page = await newDay({ activity: '   ' });
    expect(page.pendingRequests()).toEqual([]);
  });

  it('is accepted when it is today', async () => {
    const page = await newDay({ date: today() });
    await page.request('POST', `${URL}/entries`);
  });

  it('keeps the data when it overlaps another one', async () => {
    const page = await newDay({});
    await page.fail('POST', `${URL}/entries`, 409, 'ENTRY_OVERLAP');
    await page.see('si sovrappone a un’altra voce');
    expect(page.field('Attività svolta').value).toBe('Sviluppo');
    expect(page.button('Salva').disabled).toBe(false);
  });

  it('is changed starting from its data', async () => {
    const page = await open('PROFESSOR', register([entry({ status: 'REJECTED' })]));
    await page.click(`Modifica ${DAY}`);
    expect(page.field('Data').value).toBe('2026-03-10');
    expect(page.field('Orario di ingresso').value).toBe('09:00');
    await page.fill('Orario di uscita', '12:00');
    await page.click('Salva');
    const { request } = await page.reply('PUT', `${URL}/entries/e-1`, entry());
    expect(request.body).toEqual({
      date: '2026-03-10',
      startTime: '09:00',
      endTime: '12:00',
      activity: 'Analisi dei requisiti',
    });
  });

  it('is deleted only after a confirmation', async () => {
    const page = await open('STUDENT', register([entry()]));
    await page.click(`Elimina ${DAY}`);
    await page.click('Annulla');
    expect(page.dialog).toBeNull();
    expect(page.pendingRequests()).toEqual([]);

    await page.click(`Elimina ${DAY}`);
    await page.click('Elimina', page.dialog!);
    await page.reply('DELETE', `${URL}/entries/e-1`, null);
    await reload(page, register([]));
    expect(page.text).toContain('Nessuna giornata registrata.');
  });

  it('that was approved in the meantime is not deleted, and the page is updated', async () => {
    const page = await open('STUDENT', register([entry()]));
    await page.click(`Elimina ${DAY}`);
    await page.click('Elimina', page.dialog!);
    await page.fail('DELETE', `${URL}/entries/e-1`, 409, 'ENTRY_LOCKED');
    await page.reply('GET', URL, register([entry(APPROVED)]));
    await page.see('La voce è stata approvata e non si può più modificare.');
    await page.settle();
    expect(page.buttons(/Modifica|Elimina/)).toHaveLength(0);
  });
});

describe('register: a day being written', () => {
  it.each(['Registra presenza', 'Modifica la giornata del 11 marzo dalle 09:00'])(
    'is not lost in the window of «%s» when a deletion ends meanwhile',
    async (window) => {
      const kept = entry({ id: 'e-2', date: '2026-03-11', activity: 'Resta' });
      const page = await open('STUDENT', register([entry(), kept]));
      await page.click(`Elimina ${DAY}`);
      await page.click('Elimina', page.dialog!);
      const deletion = await page.request('DELETE', `${URL}/entries/e-1`);
      await page.click(window);
      await page.fill('Attività svolta', 'Testo in corso');
      deletion.flush(null);
      await reload(page, register([kept]));
      expect(page.root.querySelectorAll('tbody tr')).toHaveLength(1);
      expect(page.dialog).not.toBeNull();
      expect(page.field('Attività svolta').value).toBe('Testo in corso');
    },
  );
});

describe('register: order of the days', () => {
  it('shows the latest first, also within a day', async () => {
    const page = await open(
      'STUDENT',
      register([
        entry({ id: 'e-1', date: '2026-03-09', activity: 'Prima' }),
        entry({ id: 'e-2', activity: 'Seconda' }),
        entry({ id: 'e-3', activity: 'Terza', startTime: '14:00', endTime: '18:00' }),
        entry({ id: 'e-4', date: '2026-03-11', activity: 'Quarta' }),
      ]),
    );
    const shown = [...page.root.querySelectorAll('tbody .activity')].map((cell) =>
      cell.textContent?.trim(),
    );
    expect(shown).toEqual(['Quarta', 'Terza', 'Seconda', 'Prima']);
  });
});

describe('register: days from the start of the internship', () => {
  // In Italy it is already the 10th.
  const START = { startedAt: '2026-03-09T23:30:00Z' };
  const OLD = 'Precedente all’inizio del tirocinio';
  const old = (data: Partial<RegisterEntry> = {}) =>
    entry({ id: 'e-old', date: '2026-03-09', activity: 'Vecchia', ...data });

  async function save(page: TestPage, date: string) {
    await page.fill('Data', date);
    await page.click('Salva');
  }

  for (const role of ['STUDENT', 'PROFESSOR'] as Role[]) {
    it(`lets ${role} add the first day, not the one before`, async () => {
      const page = await open(role, register([]), START);
      await page.click('Registra presenza');
      expect(page.field('Data').min).toBe('2026-03-10');
      expect(page.dialog!.textContent).toContain('Primo giorno ammesso: 10 marzo 2026');
      await page.fill('Orario di ingresso', '09:00');
      await page.fill('Orario di uscita', '13:00');
      await page.fill('Attività svolta', 'Sviluppo');
      await save(page, '2026-03-09');
      expect(page.alerts()).toEqual(['La data precede l’inizio del tirocinio.']);
      expect(page.pendingRequests()).toEqual([]);

      await save(page, '2026-03-10');
      const { request } = await page.request('POST', `${URL}/entries`);
      expect(request.body).toMatchObject({ date: '2026-03-10' });
    });

    it(`lets ${role} save an older day only with another date`, async () => {
      const page = await open(role, register([old(), entry()]), START);
      expect(page.block('Vecchia').textContent).toContain(OLD);
      expect(page.block('Analisi dei requisiti').textContent).not.toContain(OLD);
      await page.click(`Modifica ${OLD_DAY}`);
      expect(page.field('Data').min).toBe('2026-03-10');
      expect(page.field('Data').value).toBe('2026-03-09');
      expect(page.dialog!.textContent).toContain('per salvarla cambia la data');
      await page.click('Salva');
      expect(page.alerts()).toEqual(['La data precede l’inizio del tirocinio.']);
      expect(page.pendingRequests()).toEqual([]);

      await save(page, '2026-03-10');
      const { request } = await page.request('PUT', `${URL}/entries/e-old`);
      expect(request.body).toMatchObject({ date: '2026-03-10', activity: 'Vecchia' });
    });

    it(`lets ${role} delete an older day, unless approved`, async () => {
      const approved = old({ id: 'e-0', activity: 'Approvata prima', ...APPROVED });
      const page = await open(role, register([approved, old()]), START);
      const locked = page.block('Approvata prima');
      expect(locked.textContent).toContain(OLD);
      expect(page.buttons(/Modifica|Elimina/, locked)).toHaveLength(0);
      await page.click(`Elimina ${OLD_DAY}`);
      await page.click('Elimina', page.dialog!);
      await page.request('DELETE', `${URL}/entries/e-old`);
    });
  }

  it('takes the day in Italy just after midnight, when it is still yesterday elsewhere', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-09T23:30:00Z'));
    try {
      const page = await open('STUDENT', register([]), { startedAt: '2026-03-09T23:10:00Z' });
      await page.click('Registra presenza');
      expect(page.field('Data').value).toBe('2026-03-10');
      expect(page.field('Data').min).toBe('2026-03-10');
      await page.fill('Orario di ingresso', '09:00');
      await page.fill('Orario di uscita', '13:00');
      await page.fill('Attività svolta', 'Sviluppo');
      await save(page, '2026-03-11');
      expect(page.alerts()).toEqual(['La data è nel futuro.']);
      await save(page, '2026-03-10');
      expect(page.alerts()).toEqual([]);
      await page.request('POST', `${URL}/entries`);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not warn about the date of a day that can be kept', async () => {
    const page = await open('STUDENT', register([entry()]), START);
    await page.click(`Modifica ${DAY}`);
    expect(page.dialog!.textContent).not.toContain('per salvarla cambia la data');
  });

  it('lets the company approve and reject an older day, not write', async () => {
    const page = await open('COMPANY', register([old()]), START);
    expect(page.buttons(/Registra presenza|Modifica|Elimina/)).toHaveLength(0);
    await page.click(/^Seleziona tutte/);
    await page.click('Approva selezionate (1)');
    const { request } = await page.reply('POST', `${URL}/approvals`, null);
    expect(request.body).toEqual({ entries: [{ id: 'e-old', version: 1 }] });
    await reload(page, register([old({ version: 3 })]), START);

    await page.click(`Respingi ${OLD_DAY}`);
    await page.fill('Motivazione', 'Prima dell’inizio');
    await page.click('Conferma');
    const rejection = await page.request('POST', `${URL}/entries/e-old/reject`);
    expect(rejection.request.body).toEqual({ version: 3, reason: 'Prima dell’inizio' });
  });

  it('has no first day when the start is not known', async () => {
    const page = await open('STUDENT', register([old()]), { startedAt: null });
    expect(page.text).not.toContain(OLD);
    await page.click(`Modifica ${OLD_DAY}`);
    expect(page.field('Data').min).toBe('');
    expect(page.text).not.toContain('Primo giorno ammesso');
    await page.click('Salva');
    await page.request('PUT', `${URL}/entries/e-old`);
  });

  it('explains that the server refused the date, and keeps the data', async () => {
    const page = await open('STUDENT', register([entry()]), START);
    await page.click(`Modifica ${DAY}`);
    await page.click('Salva');
    await page.fail('PUT', `${URL}/entries/e-1`, 422, 'ENTRY_BEFORE_START');
    await page.see('Non puoi registrare giornate precedenti l’inizio del tirocinio.');
    expect(page.field('Attività svolta').value).toBe('Analisi dei requisiti');
  });
});

describe('register: approval of the days by the company', () => {
  const days = () =>
    register([
      entry({ id: 'e-1', activity: 'Prima' }),
      entry({ id: 'e-2', activity: 'Seconda', version: 7, startTime: '14:00', endTime: '18:00' }),
      entry({ id: 'e-3', activity: 'Terza', ...APPROVED }),
    ]);

  it('approves the chosen days', async () => {
    const page = await open('COMPANY', days());
    expect(page.button('Approva selezionate (0)').disabled).toBe(true);
    expect(page.root.querySelectorAll('input[type=checkbox]')).toHaveLength(2);
    page.block('Seconda').querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    await page.settle();
    await page.click('Approva selezionate (1)');
    const { request } = await page.reply('POST', `${URL}/approvals`, null);
    expect(request.body).toEqual({ entries: [{ id: 'e-2', version: 7 }] });
    await reload(page, days());
    expect(page.button('Approva selezionate (0)').disabled).toBe(true);
  });

  it('chooses all the pending days together, and only those', async () => {
    const page = await open('COMPANY', days());
    await page.click('Seleziona tutte le 2 da approvare');
    await page.click('Approva selezionate (2)');
    const { request } = await page.request('POST', `${URL}/approvals`);
    expect(request.body).toEqual({
      entries: [
        { id: 'e-1', version: 1 },
        { id: 'e-2', version: 7 },
      ],
    });
  });

  it('rejects a day with a reason', async () => {
    const page = await open('COMPANY', days());
    expect(page.buttons(/^Respingi la giornata/)).toHaveLength(2);
    await page.click(`Respingi ${DAY}`);
    await page.fill('Motivazione', '   ');
    expect(page.button('Conferma').disabled).toBe(true);
    await page.fill('Motivazione', ' Orario errato ');
    await page.click('Conferma');
    const { request } = await page.reply('POST', `${URL}/entries/e-1/reject`, null);
    expect(request.body).toEqual({ version: 1, reason: 'Orario errato' });
    await reload(page, days());
    expect(page.dialog).toBeNull();
  });
});

describe('register: a day changed while the company looks at it', () => {
  const MESSAGE = 'La giornata è cambiata nel frattempo: ricontrollala.';
  const changed = () => register([entry({ activity: 'Dopo la modifica', version: 2 })]);

  it('is not approved: it is shown again, to be chosen again with the new version', async () => {
    const page = await open('COMPANY', register([entry()]));
    await page.click(/^Seleziona tutte/);
    await page.click('Approva selezionate (1)');
    await page.fail('POST', `${URL}/approvals`, 409, 'ENTRY_CHANGED');
    await page.reply('GET', URL, changed());
    await page.settle();
    expect(page.alerts()).toEqual([MESSAGE]);
    expect(page.text).toContain('Dopo la modifica');
    expect(page.button('Approva selezionate (0)').disabled).toBe(true);
    expect(page.pendingRequests()).toEqual([]);

    await page.click(/^Seleziona tutte/);
    await page.click('Approva selezionate (1)');
    const { request } = await page.request('POST', `${URL}/approvals`);
    expect(request.body).toEqual({ entries: [{ id: 'e-1', version: 2 }] });
  });

  it('is not rejected either', async () => {
    const page = await open('COMPANY', register([entry()]));
    await page.click(`Respingi ${DAY}`);
    await page.fill('Motivazione', 'Orario errato');
    await page.click('Conferma');
    await page.fail('POST', `${URL}/entries/e-1/reject`, 409, 'ENTRY_CHANGED');
    await page.reply('GET', URL, changed());
    await page.settle();
    expect(page.alerts()).toEqual([MESSAGE]);
    expect(page.text).toContain('Dopo la modifica');
  });
});

describe('register: final approval by the professor', () => {
  const required = { requiredMinutes: 480 };
  const full = () =>
    register([entry({ id: 'e-1', ...APPROVED }), entry({ id: 'e-2', ...APPROVED })], required);

  it.each([
    [
      'a day is still to approve',
      [entry(APPROVED), entry({ id: 'e-2', ...APPROVED }), entry({ id: 'e-3' })],
    ],
    [
      'a day is rejected',
      [
        entry(APPROVED),
        entry({ id: 'e-2', ...APPROVED }),
        entry({ id: 'e-3', status: 'REJECTED' }),
      ],
    ],
    ['the hours are not reached', [entry(APPROVED)]],
    ['there are no days', []],
  ] as [string, RegisterEntry[]][])('is not available when %s', async (_, entries) => {
    const page = await open('PROFESSOR', register(entries, required));
    expect(page.button('Approva il registro').disabled).toBe(true);
    expect(page.text).toContain('Disponibile quando l’azienda ha approvato tutte le giornate');
  });

  it('concludes the internship after a confirmation', async () => {
    const page = await open('PROFESSOR', full());
    await page.click('Approva il registro');
    expect(page.pendingRequests()).toEqual([]);
    await page.click('Approva', page.dialog!);
    const { request } = await page.reply('POST', `${URL}/final-approval`, null);
    expect(request.body).toEqual({ approvedMinutes: 480 });
    await reload(
      page,
      { ...full(), finalApproval: { approvedAt: '2026-06-01T10:00:00Z', professorId: 'p-1' } },
      { status: 'COMPLETED' },
    );
    expect(page.text).toContain('Registro approvato dal professore');
    expect(page.buttons(/Approva il registro|Registra presenza/)).toHaveLength(0);
  });

  it('is stopped when the register has changed, which is shown again', async () => {
    const page = await open('PROFESSOR', full());
    await page.click('Approva il registro');
    await page.click('Approva', page.dialog!);
    await page.fail('POST', `${URL}/final-approval`, 409, 'REGISTER_CHANGED');
    await page.reply('GET', URL, register([...full().entries, entry({ id: 'e-3' })], required));
    await page.settle();
    expect(page.alerts()).toEqual(['Il registro è cambiato nel frattempo: ricontrollalo.']);
    expect(page.button('Approva il registro').disabled).toBe(true);
  });

  it('explains why the server refused it', async () => {
    const page = await open('PROFESSOR', full());
    await page.click('Approva il registro');
    await page.click('Approva', page.dialog!);
    await page.fail('POST', `${URL}/final-approval`, 409, 'REGISTER_NOT_APPROVABLE');
    await page.see('servono tutte le giornate approvate e il monte ore raggiunto');
  });

  for (const role of ['STUDENT', 'COMPANY'] as Role[]) {
    it(`is not offered to ${role}`, async () => {
      const page = await open(role, full());
      expect(page.buttons('Approva il registro')).toHaveLength(0);
    });
  }
});

describe('register: errors', () => {
  it('lets the user try again when the register cannot be read', async () => {
    const page = await TestPage.open('/tirocini/i-1/registro', 'STUDENT');
    await page.reply('GET', '/api/internships/i-1', internship());
    await page.fail('GET', URL, 503);
    await page.see('Server non raggiungibile.');
    expect(page.button('Esporta in Excel').disabled).toBe(true);
    await page.click('Riprova');
    await page.reply('GET', URL, register([entry()]));
    await page.see('4 h svolte');
  });

  it('says that the internship cannot be read, and lets the user try again', async () => {
    const page = await TestPage.open('/tirocini/i-1/registro', 'STUDENT');
    await page.reply('GET', URL, register([entry()]));
    await page.fail('GET', '/api/internships/i-1', 503);
    await page.settle();
    expect(page.alerts().join()).toContain('Server non raggiungibile.');
    expect(page.text).toContain('4 h svolte');

    await page.click('Riprova');
    // Only what had failed is read again.
    await page.reply('GET', '/api/internships/i-1', internship());
    await page.settle();
    expect(page.pendingRequests()).toEqual([]);
    expect(page.alerts()).toEqual([]);
    expect(page.buttons('Registra presenza')).toHaveLength(1);
    expect(page.button('Esporta in Excel').disabled).toBe(false);
  });

  it.each<[Role, (page: TestPage) => Promise<unknown>]>([
    [
      'PROFESSOR',
      async (page) => {
        await page.click(`Elimina ${DAY}`, page.block('Seconda'));
        await page.click('Elimina', page.dialog!);
        await page.reply('DELETE', `${URL}/entries/e-2`, null);
      },
    ],
    [
      'COMPANY',
      async (page) => {
        await page.click(/^Seleziona tutte/);
        await page.click(/^Approva selezionate/);
        await page.reply('POST', `${URL}/approvals`, null);
      },
    ],
  ])('keeps the register of %s when it cannot be read again', async (role, act) => {
    const page = await open(
      role,
      register([entry({ activity: 'Prima' }), entry({ id: 'e-2', activity: 'Seconda' })]),
    );
    await act(page);
    await page.fail('GET', URL, 503);
    await page.fail('GET', '/api/internships/i-1', 503);
    await page.settle();
    expect(page.root.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(page.text).toContain('Mario Rossi · Sviluppo web');
    expect(page.alerts()).toHaveLength(1);

    await page.click('Riprova');
    await reload(page, register([entry({ activity: 'Prima', ...APPROVED })]));
    expect(page.alerts()).toEqual([]);
    expect(page.root.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(page.block('Prima').textContent).toContain('Approvata');
  });

  it('shows nothing of an internship under another one, even if that cannot be read', async () => {
    const page = await open('PROFESSOR', register([entry()]));
    const shown = /Mario|Rossi|Analisi dei requisiti|svolte/;
    expect(page.text).toMatch(shown);
    page.goTo('/tirocini/i-2/registro');
    await page.arrive('/tirocini/i-2/registro');
    await page.settle();
    expect(page.text).not.toMatch(shown);
    await page.fail('GET', '/api/internships/i-2', 503);
    await page.fail('GET', '/api/internships/i-2/register', 503);
    await page.see('Server non raggiungibile.');
    expect(page.text).not.toMatch(shown);
    expect(page.buttons('Registra presenza')).toHaveLength(0);
  });

  it('reads both again when both failed', async () => {
    const page = await TestPage.open('/tirocini/i-1/registro', 'STUDENT');
    await page.fail('GET', '/api/internships/i-1', 503);
    await page.fail('GET', URL, 503);
    await page.see('Server non raggiungibile.');
    expect(page.buttons('Riprova')).toHaveLength(1);
    await page.click('Riprova');
    await page.reply('GET', '/api/internships/i-1', internship());
    await page.reply('GET', URL, register([entry()]));
    await page.see('4 h svolte');
    await page.settle();
    expect(page.alerts()).toEqual([]);
    expect(page.buttons('Registra presenza')).toHaveLength(1);
  });
});
