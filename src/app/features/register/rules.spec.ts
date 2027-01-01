import { entry, internship, register } from '../../../testing/fixtures';
import { installation, TestPage } from '../../../testing/page';
import { AppRules, RegisterEntry } from '../../core/models';

const URL = '/api/internships/i-1/register';
const ENTRIES = `${URL}/entries`;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  // A Monday.
  vi.setSystemTime(new Date('2026-03-16T10:00:00Z'));
});
afterEach(() => vi.useRealTimers());

async function open(rules: Partial<AppRules>, entries: RegisterEntry[] = []) {
  const page = await TestPage.open('/tirocini/i-1/registro', 'TRAINEE', undefined, { rules });
  await page.reply('GET', '/api/internships/i-1', internship());
  await page.reply('GET', URL, register(entries));
  await page.see('monte ore');
  await page.settle();
  return page;
}

async function write(page: TestPage, date: string, start = '09:00', end = '13:00') {
  await page.fill('Data', date);
  await page.fill('Orario di ingresso', start);
  await page.fill('Orario di uscita', end);
  await page.fill('Attività svolta', 'Sviluppo');
  await page.click('Salva');
}

describe('register: rules of the organization', () => {
  it('says them where a day is written, and sends nothing against them', async () => {
    const page = await open({
      registerMaxHoursPerDay: 8,
      registerWeekendsAllowed: false,
      registerEntryDeadlineDays: 7,
    });
    await page.click('Registra presenza');
    expect(page.dialog!.textContent).toContain('Non si registrano il sabato e la domenica.');
    expect(page.dialog!.textContent).toMatch(
      /Primo giorno ammesso: 9 marzo 2026, per il termine di inserimento\. Ultimo: oggi\./,
    );
    expect(page.field('Data').min).toBe('2026-03-09');

    await write(page, '2026-03-14');
    expect(page.alerts()).toEqual(['Non si registrano giornate di sabato o di domenica.']);
    await write(page, '2026-03-06');
    expect(page.alerts()).toEqual([
      'Il termine è scaduto: una giornata si inserisce entro 7 giorni dalla sua data.',
    ]);
    await write(page, '2026-03-09', '09:00', '17:01');
    expect(page.alerts()).toEqual(['Si possono registrare al massimo 8 ore al giorno.']);
    expect(page.pendingRequests()).toEqual([]);

    await write(page, '2026-03-09', '09:00', '17:00');
    expect(page.alerts()).toEqual([]);
    await page.request('POST', ENTRIES);
  });

  it('says nothing of rules that are not there', async () => {
    const page = await open({});
    await page.click('Registra presenza');
    expect(page.dialog!.textContent).not.toContain('sabato');
    expect(page.dialog!.textContent).toMatch(/5 marzo 2026, inizio del tirocinio/);
    await write(page, '2026-03-14', '00:00', '23:59');
    await page.request('POST', ENTRIES);
  });

  it('adds the hours already written on that day', async () => {
    const page = await open({ registerMaxHoursPerDay: 8 }, [
      entry({ date: '2026-03-10', startTime: '14:00', endTime: '18:00' }),
    ]);
    await page.click('Registra presenza');
    await write(page, '2026-03-10', '09:00', '13:01');
    expect(page.alerts()).toEqual(['Si possono registrare al massimo 8 ore al giorno.']);
    await write(page, '2026-03-10', '09:00', '13:00');
    await page.request('POST', ENTRIES);
  });

  it('lets a rejected Saturday be corrected, although out of every term', async () => {
    const saturday = entry({ date: '2026-03-07', status: 'REJECTED', rejectionReason: 'Orario' });
    const page = await open({ registerWeekendsAllowed: false, registerEntryDeadlineDays: 0 }, [
      saturday,
    ]);
    await page.click(/^Modifica la giornata del 7 marzo/);
    // The browser too must let its date be.
    expect(page.field('Data').min).toBe('2026-03-07');
    await page.fill('Orario di uscita', '12:00');
    await page.click('Salva');
    const { request } = await page.request('PUT', `${ENTRIES}/e-1`);
    expect(request.body).toMatchObject({ date: '2026-03-07', endTime: '12:00' });
  });

  it('follows the rules as they are when the window opens', async () => {
    const page = await open({});
    installation.rules = { registerWeekendsAllowed: false };
    await page.click('Registra presenza');
    await page.see('Non si registrano il sabato e la domenica.');
    await write(page, '2026-03-14');
    expect(page.alerts()).toHaveLength(1);
    expect(page.pendingRequests()).toEqual([]);
  });

  it.each<[string, object, Partial<AppRules>, string]>([
    [
      'ENTRY_ON_WEEKEND',
      {},
      { registerWeekendsAllowed: false },
      'Non si registrano giornate di sabato o di domenica.',
    ],
    [
      'ENTRY_DAILY_LIMIT_EXCEEDED',
      { limit: 3 },
      { registerMaxHoursPerDay: 3 },
      'Si possono registrare al massimo 3 ore al giorno.',
    ],
    [
      'ENTRY_DEADLINE_EXPIRED',
      { limit: 1 },
      { registerEntryDeadlineDays: 1 },
      'entro 1 giorno dalla sua data.',
    ],
  ])('explains %s of the server, keeps the data and learns the rule', async (...row) => {
    const [code, more, rules, text] = row;
    const page = await open({});
    await page.click('Registra presenza');
    await write(page, '2026-03-14');
    // Chosen by the admin while the window was open.
    installation.rules = rules;
    const { reads } = installation;
    (await page.request('POST', ENTRIES)).flush(
      { status: 422, code, ...more },
      { status: 422, statusText: 'Error' },
    );
    await page.see(text);
    expect(installation.reads).toBe(reads + 1);
    expect(page.field('Attività svolta').value).toBe('Sviluppo');
    // From now on it is known here too.
    await page.settle();
    await page.click('Salva');
    expect(page.pendingRequests()).toEqual([]);
  });
});
