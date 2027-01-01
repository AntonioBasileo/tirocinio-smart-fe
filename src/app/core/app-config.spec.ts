import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { internship, offer, pageOf, trainee } from '../../testing/fixtures';
import { configure, installation, nameOf, signIn, TestPage, userOf } from '../../testing/page';
import { AppConfig, DEFAULT_CONFIG } from './app-config';
import { AppFeatures, Role } from './models';

const URL = '/api/app-config';
const OFF: AppFeatures = { feedback: false, proposals: false, recommendations: false };
const RULES = {
  traineeCodeRequired: true,
  registerMaxHoursPerDay: 8,
  registerWeekendsAllowed: false,
  registerEntryDeadlineDays: 7,
};

afterEach(() => vi.useRealTimers());

const known = (config: AppConfig) => ({ features: config.features(), rules: config.rules() });

describe('features and rules of the installation', () => {
  /** Its first request is still to be answered. */
  function start() {
    configure({}, true);
    const config = TestBed.inject(AppConfig);
    const http = TestBed.inject(HttpTestingController);
    return { config, http, first: http.expectOne(URL) };
  }

  it('are asked without a token, and are the usual ones until the answer', () => {
    const { config, first } = start();
    expect(first.request.headers.has('Authorization')).toBe(false);
    expect(known(config)).toEqual(DEFAULT_CONFIG);
    first.flush({ features: OFF, rules: RULES });
    expect(known(config)).toEqual({ features: OFF, rules: RULES });
  });

  it.each<[string, unknown]>([
    ['empty', {}],
    ['null', null],
    ['text', 'ok'],
    ['a list', []],
    ['without content', { features: null, rules: null }],
    [
      'of the wrong types',
      {
        features: { feedback: 'false', proposals: 0, recommendations: null },
        rules: {
          traineeCodeRequired: 'true',
          registerMaxHoursPerDay: '8',
          registerWeekendsAllowed: 0,
          registerEntryDeadlineDays: '7',
        },
      },
    ],
  ])('stay the usual ones when the answer is %s', (_, body) => {
    const { config, first } = start();
    first.flush(body as object);
    expect(known(config)).toEqual(DEFAULT_CONFIG);
  });

  it('take what is right of an answer, and leave out what is unknown', () => {
    const { config, first } = start();
    first.flush({
      features: { feedback: false, chat: true },
      rules: { registerMaxHoursPerDay: 8, registerHolidays: false },
      theme: 'dark',
    });
    expect(known(config)).toEqual({
      features: { ...DEFAULT_CONFIG.features, feedback: false },
      rules: { ...DEFAULT_CONFIG.rules, registerMaxHoursPerDay: 8 },
    });
  });

  it.each([
    [0, null],
    [1, 1],
    [24, 24],
    [25, null],
    [7.5, null],
  ])('have a maximum of hours from 1 to 24: %f', (registerMaxHoursPerDay, expected) => {
    const { config, first } = start();
    first.flush({ rules: { registerMaxHoursPerDay } });
    expect(config.rules().registerMaxHoursPerDay).toBe(expected);
  });

  it.each([
    [-1, null],
    [0, 0],
    [365, 365],
    [366, null],
  ])('have a term from 0 to 365 days: %i', (registerEntryDeadlineDays, expected) => {
    const { config, first } = start();
    first.flush({ rules: { registerEntryDeadlineDays } });
    expect(config.rules().registerEntryDeadlineDays).toBe(expected);
  });

  it('stay the last ones known when they cannot be read again', () => {
    const { config, http, first } = start();
    first.flush({ features: OFF, rules: RULES });
    config.reload();
    http.expectOne(URL).flush({}, { status: 503, statusText: 'Error' });
    expect(known(config)).toEqual({ features: OFF, rules: RULES });
    config.reload();
    http.expectOne(URL).flush({});
    expect(known(config)).toEqual(DEFAULT_CONFIG);
  });

  it('are not waited for more than four seconds', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    const { config, http, first } = start();
    let opened: boolean | undefined;
    config.enabled('feedback').subscribe((on) => (opened = on));
    await vi.advanceTimersByTimeAsync(3999);
    expect(opened).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(opened).toBe(true);
    expect(first.cancelled).toBe(true);
    // And it can be read at the next occasion.
    config.reload();
    http.expectOne(URL).flush({ features: OFF });
    expect(config.features()).toEqual(OFF);
  });
});

/** The pages in the menu, by their address. */
const menu = (page: TestPage) =>
  [...page.root.querySelectorAll('nav[aria-label=Principale] a')].map((link) =>
    link.getAttribute('href'),
  );

describe('a page whose feature may be off', () => {
  const PAGES: [string, Role, keyof AppFeatures][] = [
    ['/feedback', 'HOST_TUTOR', 'feedback'],
    ['/feedback', 'PROMOTER_TUTOR', 'feedback'],
    ['/proposte', 'TRAINEE', 'proposals'],
    ['/proposte', 'PROMOTER_TUTOR', 'proposals'],
    ['/per-te', 'TRAINEE', 'recommendations'],
  ];

  it.each(PAGES)('%s for %s does not open from its address', async (url, role, name) => {
    const page = await TestPage.open(url, role, undefined, { features: { [name]: false } });
    expect(page.url).toBe('/tirocini');
    await vi.waitFor(() => expect(menu(page)).not.toContain(url));
    // The others are there.
    expect(menu(page)).toEqual(expect.arrayContaining(['/tirocini', '/offerte']));
  });

  it.each(PAGES)('%s for %s opens when the other ones are off', async (url, role, name) => {
    const features = { ...OFF, [name]: true };
    const page = await TestPage.open(url, role, undefined, { features });
    expect(page.url).toBe(url);
    expect(menu(page)).toContain(url);
  });

  /** The user is known, and the configuration is still to come. */
  async function waiting(url: string, role: Role) {
    configure({}, true);
    signIn();
    TestBed.inject(AppConfig);
    const page = await TestPage.create();
    const first = await page.request('GET', URL);
    page.goTo(url);
    await page.reply('GET', '/api/me', userOf(role));
    await page.settle();
    return { page, first };
  }

  it('waits for the first answer, and is not shown in the meantime', async () => {
    const { page, first } = await waiting('/feedback', 'HOST_TUTOR');
    expect(page.url).toBe('/');
    first.flush({ features: OFF });
    await page.request('GET', URL);
    await page.arrive('/tirocini');
  });

  it('opens if the configuration cannot be read: the server decides', async () => {
    const { page, first } = await waiting('/feedback', 'HOST_TUTOR');
    first.flush({}, { status: 500, statusText: 'Error' });
    await page.arrive('/feedback');
  });

  it('is asked for again when it was off, so that it opens as soon as it is on', async () => {
    const page = await TestPage.open('/tirocini', 'HOST_TUTOR', undefined, { features: OFF });
    await vi.waitFor(() => expect(menu(page)).not.toContain('/feedback'));
    installation.features = {};
    await TestBed.inject(Router).navigateByUrl('/feedback');
    expect(page.url).toBe('/feedback');
  });

  it('leaves the menu at the first change of page after it has been switched off', async () => {
    const page = await TestPage.open('/tirocini', 'PROMOTER_TUTOR');
    await vi.waitFor(() => expect(menu(page)).toContain('/feedback'));
    installation.features = OFF;
    await TestBed.inject(Router).navigateByUrl('/offerte');
    await vi.waitFor(() => expect(menu(page)).not.toContain('/feedback'));
    expect(menu(page)).not.toContain('/proposte');
  });

  it('switched off while it was open tells so and leaves the menu', async () => {
    const page = await TestPage.open('/proposte', 'TRAINEE');
    expect(menu(page)).toContain('/proposte');
    installation.features = OFF;
    await page.fail('GET', '/api/proposals', 403, 'FEATURE_DISABLED');
    await vi.waitFor(() => expect(menu(page)).not.toContain('/proposte'));
    expect(page.text).toContain('Questa funzione non è attiva.');
  });

  it('is not read again after any other refusal', async () => {
    const page = await TestPage.open('/proposte', 'TRAINEE');
    await page.settle();
    const { reads } = installation;
    await page.fail('GET', '/api/proposals', 403, 'FORBIDDEN');
    await page.settle();
    expect(installation.reads).toBe(reads);
  });
});

describe('a button whose feature may be off', () => {
  it.each([true, false])('proposes an offer to a trainee, proposals on: %s', async (proposals) => {
    const page = await TestPage.open('/offerte', 'PROMOTER_TUTOR', undefined, {
      features: { proposals },
    });
    await page.reply('GET', '/api/offers', pageOf([offer()]));
    await page.see('Sviluppo web');
    await page.settle();
    expect(page.buttons(/^Proponi /)).toHaveLength(proposals ? 1 : 0);
  });

  it.each([true, false])('suggests offers for a trainee, suggestions on: %s', async (on) => {
    const page = await TestPage.open('/tirocinanti', 'PROMOTER_TUTOR', undefined, {
      features: { recommendations: on },
    });
    await page.reply('GET', '/api/trainees', pageOf([trainee()]));
    await page.see('Mario Rossi');
    await page.settle();
    expect(page.buttons(/suggerite/)).toHaveLength(on ? 1 : 0);
  });

  it.each(['TRAINEE', 'HOST_TUTOR', 'PROMOTER_TUTOR'] as Role[])(
    'is not left in the internships of %s',
    async (role) => {
      const page = await TestPage.open('/tirocini', role, undefined, { features: OFF });
      await page.reply('GET', '/api/internships', pageOf([internship()]));
      await page.see('Sviluppo web');
      await page.settle();
      const controls = [...page.root.querySelectorAll('a, button')].map(nameOf);
      expect(controls.filter((name) => /feedback|propo|per te|suggeri/i.test(name))).toEqual([]);
    },
  );
});
