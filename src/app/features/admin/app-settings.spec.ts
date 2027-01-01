import { installation, TestPage } from '../../../testing/page';
import { AppSettings } from '../../core/models';

const URL = '/api/settings/app';
const HOURS = 'Massimo di ore al giorno nel registro';
const DAYS = 'Giorni per inserire una giornata svolta';
const SAVED = 'Impostazioni salvate.';
const CONFLICT =
  'Un altro amministratore ha salvato le impostazioni: la tua modifica non è stata salvata.';
/** In the order of the page. */
const CHECKS = [
  'Feedback sui tirocinanti',
  'Proposte di offerte ai tirocinanti',
  'Offerte suggerite dall’IA',
  'Il codice identificativo del tirocinante è obbligatorio',
  'Si possono registrare giornate di sabato e di domenica',
];

const settings = (version = 3, rules: Partial<AppSettings['rules']> = {}): AppSettings => ({
  version,
  features: { feedback: true, proposals: false, recommendations: true },
  rules: {
    traineeCodeRequired: false,
    registerMaxHoursPerDay: 8,
    registerWeekendsAllowed: true,
    registerEntryDeadlineDays: null,
    ...rules,
  },
});

const check = (page: TestPage, label: string): HTMLInputElement =>
  [...page.root.querySelectorAll('label')]
    .find((item) => item.textContent!.trim() === label)!
    .querySelector<HTMLInputElement>('input[type=checkbox]')!;

async function open(data = settings()) {
  const page = await TestPage.open('/impostazioni', 'ADMIN');
  await page.reply('GET', URL, data);
  await page.see('Funzioni');
  await page.settle();
  return page;
}

describe('rules and features', () => {
  it('are shown as they are', async () => {
    const page = await open();
    expect(CHECKS.map((label) => check(page, label).checked)).toEqual([
      true,
      false,
      true,
      false,
      true,
    ]);
    expect(page.field(HOURS).value).toBe('8');
    expect(page.field(DAYS).value).toBe('');
  });

  it('are saved all together with their version, and what is empty is no limit', async () => {
    const page = await open();
    for (const label of CHECKS) {
      check(page, label).click();
      await page.settle();
    }
    await page.fill(HOURS, '');
    await page.fill(DAYS, '0');
    await page.click('Salva');
    const sent: AppSettings = {
      version: 3,
      features: { feedback: false, proposals: true, recommendations: false },
      rules: {
        traineeCodeRequired: true,
        registerMaxHoursPerDay: null,
        registerWeekendsAllowed: false,
        registerEntryDeadlineDays: 0,
      },
    };
    const { request } = await page.reply('PUT', URL, { ...sent, version: 4 });
    expect(request.body).toEqual(sent);
    await page.see(SAVED);

    // The next one is on the version just saved.
    await page.fill(DAYS, '10');
    await page.click('Salva');
    const next = await page.request('PUT', URL);
    expect(next.request.body).toMatchObject({
      version: 4,
      rules: { registerEntryDeadlineDays: 10 },
    });
    expect(page.text).not.toContain(SAVED);
  });

  it('are followed at once by the rest of the application', async () => {
    const page = await open();
    const { reads } = installation;
    await page.click('Salva');
    expect(installation.reads).toBe(reads);
    await page.reply('PUT', URL, settings(4));
    await page.see(SAVED);
    expect(installation.reads).toBe(reads + 1);
  });

  it.each([
    [HOURS, ['1', '24'], ['0', '25', '-1', '7.5'], 'da 1 a 24'],
    [DAYS, ['0', '365'], ['-1', '366', '1.5'], 'da 0 a 365'],
  ])('have limits: %s', async (label, good, bad, range) => {
    const page = await open();
    for (const value of bad) {
      await page.fill(label, value);
      await page.click('Salva');
      expect(page.alerts(), value).toEqual([`Scrivi un numero intero ${range}, o lascia vuoto.`]);
      expect(page.pendingRequests(), value).toEqual([]);
    }
    for (const value of good) {
      await page.fill(label, value);
      expect(page.alerts(), value).toEqual([]);
      await page.click('Salva');
      const { request } = await page.reply('PUT', URL, settings());
      const { rules } = request.body as AppSettings;
      const sent = label === HOURS ? rules.registerMaxHoursPerDay : rules.registerEntryDeadlineDays;
      expect(sent).toBe(Number(value));
      await page.settle();
    }
  });

  it('changed by another admin are read again and shown, to be changed again', async () => {
    const page = await open();
    await page.fill(HOURS, '6');
    await page.click('Salva');
    await page.fail('PUT', URL, 409, 'SETTINGS_CHANGED');
    const again = await page.request('GET', URL);
    await page.settle();
    // What is on screen is old: nothing can be written there until the answer.
    expect(page.alerts()).toEqual([`${CONFLICT} Rileggo i valori.`]);
    expect(page.field(HOURS).matches(':disabled')).toBe(true);
    expect(page.button('Salva').matches(':disabled')).toBe(true);

    again.flush(settings(4, { registerMaxHoursPerDay: 10 }));
    await page.settle();
    expect(page.field(HOURS).value).toBe('10');
    expect(page.field(HOURS).matches(':disabled')).toBe(false);
    expect(page.alerts()).toEqual([
      `${CONFLICT} Qui ora ci sono i valori nuovi: ripeti la modifica.`,
    ]);
    expect(page.text).not.toContain(SAVED);

    await page.fill(HOURS, '6');
    await page.click('Salva');
    const { request } = await page.reply('PUT', URL, settings(5, { registerMaxHoursPerDay: 6 }));
    expect(request.body).toMatchObject({ version: 4, rules: { registerMaxHoursPerDay: 6 } });
    await page.see(SAVED);
    expect(page.alerts()).toEqual([]);
  });

  it('changed by another admin are not said to be there until they are read', async () => {
    const page = await open();
    await page.fill(HOURS, '6');
    await page.click('Salva');
    await page.fail('PUT', URL, 409, 'SETTINGS_CHANGED');
    await page.fail('GET', URL, 503);
    await page.settle();
    expect(page.text).toContain(CONFLICT);
    expect(page.text).toContain('Server non raggiungibile');
    expect(page.text).not.toContain('valori nuovi');
    expect(page.buttons('Salva')).toEqual([]);

    await page.click('Riprova');
    await page.reply('GET', URL, settings(4, { registerMaxHoursPerDay: 10 }));
    await page.settle();
    expect(page.field(HOURS).value).toBe('10');
    expect(page.alerts()).toEqual([
      `${CONFLICT} Qui ora ci sono i valori nuovi: ripeti la modifica.`,
    ]);
    await page.click('Salva');
    const { request } = await page.request('PUT', URL);
    expect(request.body).toMatchObject({ version: 4, rules: { registerMaxHoursPerDay: 10 } });
  });

  it('do not speak of another admin after a failure of another kind', async () => {
    const page = await open();
    await page.click('Salva');
    await page.fail('PUT', URL, 409, 'SETTINGS_CHANGED');
    await page.reply('GET', URL, settings(4));
    await page.settle();
    await page.click('Salva');
    await page.fail('PUT', URL, 422, 'VALIDATION_ERROR');
    await page.settle();
    expect(page.alerts()).toEqual(['Controlla i dati inseriti.']);
  });

  it('keep what was written when saving fails', async () => {
    const page = await open();
    await page.fill(HOURS, '6');
    await page.click('Salva');
    await page.fail('PUT', URL, 422, 'VALIDATION_ERROR');
    await page.see('Controlla i dati inseriti.');
    expect(page.field(HOURS).value).toBe('6');
    expect(page.pendingRequests()).toEqual([]);
    expect(page.button('Salva').disabled).toBe(false);
  });

  it('cannot be changed while they are being saved', async () => {
    const page = await open();
    await page.click('Salva');
    expect(page.button('Salva').disabled).toBe(true);
    expect(page.field(HOURS).matches(':disabled')).toBe(true);
    await page.reply('PUT', URL, settings(4));
    await page.see(SAVED);
    expect(page.field(HOURS).matches(':disabled')).toBe(false);
  });

  it('can be read again after a failure', async () => {
    const page = await TestPage.open('/impostazioni', 'ADMIN');
    await page.fail('GET', URL, 503);
    await page.settle();
    expect(page.buttons('Salva')).toEqual([]);
    await page.click('Riprova');
    await page.reply('GET', URL, settings());
    await page.see('Funzioni');
  });
});
