import {
  entry,
  internship,
  managed,
  offer,
  pageOf,
  register,
  trainee,
} from '../../testing/fixtures';
import { nameOf, TestPage } from '../../testing/page';
import { Internship, InternshipStatus, Role } from '../core/models';

/**
 * Who listens to the page often goes from button to button: the ones of different rows must not
 * have the same name. Those of the notifications are in their own tests.
 */

type Reading = [path: string, body: unknown];

const offers = [
  offer(),
  offer({ id: 'o-2', title: 'Cloud' }),
  // The same title may be of two organizations.
  offer({ id: 'o-3', hostOrganization: { id: 'c-2', name: 'Cloud Campania' } }),
];
const HOURS: Reading = ['/api/settings/internship-hours', { hours: 310 }];

const giulia = {
  id: 's-2',
  firstName: 'Giulia',
  lastName: 'Ferrara',
  email: 'demo-tirocinante-2@example.com',
};
const internships = (status: InternshipStatus): Internship[] => [
  internship({ status }),
  internship({ status, id: 'i-2', trainee: giulia }),
];
/** Those of a trainee, who may have had more than one. */
const own: Internship[] = [
  internship({ status: 'COMPLETED' }),
  internship({ id: 'i-2', offer: { id: 'o-2', title: 'Cloud' } }),
];
const days = register([
  entry(),
  // Two on the same day, and one at the same time of another day.
  entry({ id: 'e-2', startTime: '14:00', endTime: '18:00' }),
  entry({ id: 'e-3', date: '2026-03-11' }),
]);
const recommendations = {
  status: 'READY',
  generatedAt: '2026-03-01T10:00:00Z',
  items: offers.map((item) => ({
    offer: item,
    score: 80,
    matchedSkills: [],
    missingSkills: [],
    explanation: '',
  })),
};
const proposals = offers.map((item, index) => ({
  id: `pr-${index}`,
  trainee: { id: 's-1', firstName: 'Mario', lastName: 'Rossi' },
  promoterTutor: { id: 'p-1', firstName: 'Anna', lastName: 'Bianchi' },
  offer: item,
  message: null,
  createdAt: '2026-03-01T10:00:00Z',
}));
const organization = (id: string, name: string) => ({
  id,
  name,
  vatNumber: '01234567890',
  city: null,
  website: null,
  description: null,
  agreementStatus: 'ACTIVE',
});

const PAGES: [name: string, url: string, role: Role, read: Reading[], perRow: number][] = [
  ['offers', '/offerte', 'TRAINEE', [['/api/offers', pageOf(offers)], HOURS], 1],
  ['offers', '/offerte', 'PROMOTER_TUTOR', [['/api/offers', pageOf(offers)], HOURS], 1],
  ['offers', '/offerte', 'ADMIN', [['/api/offers', pageOf(offers)], HOURS], 1],
  ['suggestions', '/per-te', 'TRAINEE', [['/api/me/recommendations', recommendations]], 1],
  ['proposals', '/proposte', 'TRAINEE', [['/api/proposals', proposals]], 1],
  [
    'trainees',
    '/tirocinanti',
    'PROMOTER_TUTOR',
    [['/api/trainees', pageOf([trainee(), trainee(giulia)])]],
    1,
  ],
  [
    'requests to approve',
    '/tirocini',
    'PROMOTER_TUTOR',
    [['/api/internships', pageOf(internships('PENDING_PROMOTER'))]],
    2,
  ],
  [
    'internships in progress',
    '/tirocini',
    'PROMOTER_TUTOR',
    [['/api/internships', pageOf(internships('ACTIVE'))]],
    1,
  ],
  ['own internships', '/tirocini', 'TRAINEE', [['/api/internships', pageOf(own)]], 1],
  [
    'internships to interrupt',
    '/tirocini',
    'ADMIN',
    [['/api/internships', pageOf(internships('ACTIVE'))]],
    1,
  ],
  [
    'days to change',
    '/tirocini/i-1/registro',
    'TRAINEE',
    [
      ['/api/internships/i-1/register', days],
      ['/api/internships/i-1', internship()],
    ],
    2,
  ],
  [
    'days to approve',
    '/tirocini/i-1/registro',
    'HOST_TUTOR',
    [
      ['/api/internships/i-1/register', days],
      ['/api/internships/i-1', internship()],
    ],
    1,
  ],
  [
    'users',
    '/utenti',
    'ADMIN',
    [
      [
        '/api/users',
        pageOf([
          managed('PROMOTER_TUTOR', { id: 'p-1', email: 'anna@example.test' }),
          managed('PROMOTER_TUTOR', { id: 'p-2', email: 'ugo@example.test' }),
        ]),
      ],
    ],
    2,
  ],
  [
    'host organizations',
    '/soggetti-ospitanti',
    'ADMIN',
    [
      [
        '/api/host-organizations',
        pageOf([organization('c-1', 'Tech Salerno'), organization('c-2', 'Cloud Campania')]),
      ],
    ],
    2,
  ],
];

describe('names of what can be pressed', () => {
  it.each(PAGES)('differ from row to row: %s, %s, %s', async (_, url, role, read, perRow) => {
    const page = await TestPage.open(url, role);
    for (const [path, body] of read) {
      await page.reply('GET', path, body);
    }
    await page.settle();
    const names = [...page.root.querySelectorAll('main button, main a, main input[type=checkbox]')]
      .filter((control) => control.closest('.card, tbody tr'))
      .map(nameOf);
    expect(names.length).toBeGreaterThanOrEqual(2 * perRow);
    expect(names).not.toContain('');
    expect(new Set(names).size, names.join('\n')).toBe(names.length);
  });
});

describe('focus after a skill has been removed', () => {
  async function open(hardSkills: string[]) {
    const page = await TestPage.open('/profilo', 'TRAINEE');
    await page.reply(
      'GET',
      '/api/me/trainee-profile',
      trainee({ hardSkills, softSkills: ['Ascolto'] }),
    );
    await page.reply('GET', '/api/promoter-tutors', []);
    await page.see('Ascolto');
    await page.settle();
    return page;
  }

  it.each([
    ['the first', ['Java', 'SQL', 'CSS'], 'Java', 'Rimuovi SQL'],
    ['one in the middle', ['Java', 'SQL', 'CSS'], 'SQL', 'Rimuovi CSS'],
    ['the last', ['Java', 'SQL', 'CSS'], 'CSS', 'Rimuovi SQL'],
  ])('goes to the one that takes its place: %s', async (_, skills, removed, focused) => {
    const page = await open(skills);
    page.button(`Rimuovi ${removed}`).focus();
    await page.click(`Rimuovi ${removed}`);
    expect(page.buttons(`Rimuovi ${removed}`)).toEqual([]);
    expect(document.activeElement).toBe(page.button(focused));
  });

  it('goes to the field of the same list when it was the only one', async () => {
    const page = await open(['Java']);
    page.button('Rimuovi Java').focus();
    await page.click('Rimuovi Java');
    expect(document.activeElement).toBe(page.field('Hard skill'));
    // The other list has not been touched.
    expect(page.buttons('Rimuovi Ascolto')).toHaveLength(1);
  });
});
