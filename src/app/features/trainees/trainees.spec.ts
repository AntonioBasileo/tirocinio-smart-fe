import { HttpTestingController } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { offer, pageOf, trainee } from '../../../testing/fixtures';
import { configure, TestPage } from '../../../testing/page';
import { Recommendations } from '../../core/models';
import { RecommendationsList } from './recommendations-list';

const PROMOTER_TUTORS = [
  { id: 'p-1', firstName: 'Anna', lastName: 'Bianchi' },
  { id: 'p-2', firstName: 'Ugo', lastName: 'Verdi' },
];

const ready = (): Recommendations => ({
  status: 'READY',
  generatedAt: '2026-03-01T10:00:00Z',
  items: [
    {
      offer: offer(),
      score: 87,
      matchedSkills: ['Angular'],
      missingSkills: ['Docker', 'SQL'],
      explanation: 'Conosci già Angular.',
    },
  ],
});
const withStatus = (status: Recommendations['status']): Recommendations => ({
  status,
  generatedAt: null,
  items: [],
});

describe('profile', () => {
  it('saves the promoter tutor and the skills, without repeated ones', async () => {
    const page = await TestPage.open('/profilo', 'TRAINEE');
    await page.reply('GET', '/api/me/trainee-profile', trainee({ promoterTutor: null }));
    await page.reply('GET', '/api/promoter-tutors', PROMOTER_TUTORS);
    await page.see('Verdi Ugo');
    expect(page.field('Il tuo tutor promotore').value).toBe('');
    await page.fill('Il tuo tutor promotore', 'p-2');
    for (const skill of ['ANGULAR', 'Java', '  ']) {
      await page.fill('Hard skill', skill);
      await page.click('Aggiungi', page.field('Hard skill').parentElement!);
    }
    await page.click('Rimuovi Angular');
    await page.click('Salva');
    const { request } = await page.reply(
      'PUT',
      '/api/me/trainee-profile',
      trainee({ promoterTutor: PROMOTER_TUTORS[1], hardSkills: ['Java'] }),
    );
    expect(request.body).toEqual({ promoterTutorId: 'p-2', hardSkills: ['Java'], softSkills: [] });
    await page.see('Profilo salvato.');
    expect(page.field('Il tuo tutor promotore').value).toBe('p-2');
  });

  it('adds a skill with Enter, without saving, up to 30', async () => {
    const page = await TestPage.open('/profilo', 'TRAINEE');
    const skills = Array.from({ length: 29 }, (_, index) => `Skill ${index}`);
    await page.reply('GET', '/api/me/trainee-profile', trainee({ hardSkills: skills }));
    await page.reply('GET', '/api/promoter-tutors', PROMOTER_TUTORS);
    await page.see('Skill 28');
    for (const skill of ['Trentesima', 'Di troppo']) {
      const input = page.field('Hard skill');
      input.value = skill;
      input.dispatchEvent(new Event('input'));
      const enter = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
      input.dispatchEvent(enter);
      expect(enter.defaultPrevented).toBe(true);
      await page.settle();
    }
    expect(page.text).toContain('Trentesima');
    expect(page.text).not.toContain('Di troppo');
    expect(page.pendingRequests()).toEqual([]);
  });
});

describe('profile: skills written but not added', () => {
  async function open(hardSkills: string[]) {
    const page = await TestPage.open('/profilo', 'TRAINEE');
    await page.reply('GET', '/api/me/trainee-profile', trainee({ hardSkills }));
    await page.reply('GET', '/api/promoter-tutors', PROMOTER_TUTORS);
    await page.see('Verdi Ugo');
    return page;
  }

  it('are saved, unless already in the list', async () => {
    const page = await open(['Angular']);
    await page.fill('Hard skill', 'angular');
    await page.fill('Soft skill', ' Ascolto ');
    await page.click('Salva');
    const { request } = await page.request('PUT', '/api/me/trainee-profile');
    expect(request.body).toEqual({
      promoterTutorId: 'p-1',
      hardSkills: ['Angular'],
      softSkills: ['Ascolto'],
    });
  });

  it('stay in the field with a warning when there are already 30', async () => {
    const page = await open(Array.from({ length: 29 }, (_, index) => `Skill ${index}`));
    const warning = 'Hai raggiunto il massimo di 30 voci';
    const add = async (skill: string) => {
      await page.fill('Hard skill', skill);
      await page.click('Aggiungi', page.field('Hard skill').parentElement!);
    };
    expect(page.text).not.toContain(warning);
    await add('Trentesima');
    expect(page.text).toContain(warning);
    await add('Di troppo');
    expect(page.field('Hard skill').value).toBe('Di troppo');
    const lost = 'Il testo nel campo non è tra le voci e non verrà salvato';
    expect(page.text).toContain(lost);
    await page.fill('Hard skill', 'trentesima');
    expect(page.text).not.toContain(lost);
    await page.fill('Hard skill', 'Di troppo');
    expect(page.buttons('Rimuovi Di troppo')).toHaveLength(0);

    await page.click('Rimuovi Skill 0');
    expect(page.text).not.toContain(warning);
    await page.click('Aggiungi', page.field('Hard skill').parentElement!);
    expect(page.buttons('Rimuovi Di troppo')).toHaveLength(1);
    expect(page.field('Hard skill').value).toBe('');
  });
});

describe('profile: promoter tutor', () => {
  it('cannot be changed during an internship, and the page says why', async () => {
    const page = await TestPage.open('/profilo', 'TRAINEE');
    await page.reply('GET', '/api/me/trainee-profile', trainee());
    await page.reply('GET', '/api/promoter-tutors', PROMOTER_TUTORS);
    await page.see('Verdi Ugo');
    await page.fill('Il tuo tutor promotore', 'p-2');
    await page.click('Salva');
    await page.fail('PUT', '/api/me/trainee-profile', 409, 'PROMOTER_TUTOR_LOCKED');
    await page.see('Non puoi cambiare tutor promotore con un tirocinio in corso o in attesa.');
    expect(page.text).not.toContain('Profilo salvato.');
    expect(page.button('Salva').disabled).toBe(false);
  });
});

describe('proposals', () => {
  const proposal = {
    id: 'pr-1',
    trainee: { id: 's-1', firstName: 'Mario', lastName: 'Rossi' },
    promoterTutor: PROMOTER_TUTORS[0],
    offer: offer(),
    message: 'Fa per te',
    createdAt: '2026-03-01T10:00:00Z',
  };

  it('let the trainee choose the offer', async () => {
    const page = await TestPage.open('/proposte', 'TRAINEE');
    await page.reply('GET', '/api/proposals', [proposal]);
    await page.see('Da Anna Bianchi');
    expect(page.text).toContain('Fa per te');
    await page.click('Scegli Sviluppo web, Tech Salerno');
    await page.click('Invia richiesta');
    const { request } = await page.request('POST', '/api/internships');
    expect(request.body).toEqual({ offerId: 'o-1' });
  });

  it('are only listed for the promoter tutor', async () => {
    const page = await TestPage.open('/proposte', 'PROMOTER_TUTOR');
    await page.reply('GET', '/api/proposals', [proposal]);
    await page.see('Per Mario Rossi');
    expect(page.buttons(/^Scegli/)).toHaveLength(0);
  });
});

describe('trainees of the promoter tutor', () => {
  it('are shown with their skills and the suggestions of the AI', async () => {
    const page = await TestPage.open('/tirocinanti', 'PROMOTER_TUTOR');
    await page.reply('GET', '/api/trainees', pageOf([trainee()]));
    await page.see('demo-tirocinante-1@example.com · codice 0512100001');
    await page.click('Offerte suggerite dall’IA per Mario Rossi');
    await page.reply('GET', '/api/trainees/s-1/recommendations', ready());
    await page.see('Affinità 87%');
    // The promoter tutor does not choose for the trainee.
    expect(page.buttons(/^Scegli/)).toHaveLength(0);
  });
});

describe('suggestions of the AI', () => {
  it('show why an offer fits, and let the trainee choose it', async () => {
    const page = await TestPage.open('/per-te', 'TRAINEE');
    await page.reply('GET', '/api/me/recommendations', ready());
    await page.see('Affinità 87%');
    expect(page.text).toContain('Conosci già Angular.');
    expect(page.text).toContain('Da approfondire: Docker, SQL');
    await page.click('Scegli Sviluppo web, Tech Salerno');
    await page.click('Invia richiesta');
    await page.request('POST', '/api/internships');
  });

  it('invite to fill in the skills when there are none', async () => {
    const page = await TestPage.open('/per-te', 'TRAINEE');
    await page.reply('GET', '/api/me/recommendations', withStatus('READY'));
    await page.see('servono le competenze nel profilo');
    expect(page.root.querySelector('app-recommendations a[href="/profilo"]')).not.toBeNull();
  });

  it('can be asked again when the AI is not available', async () => {
    const page = await TestPage.open('/per-te', 'TRAINEE');
    await page.reply('GET', '/api/me/recommendations', withStatus('UNAVAILABLE'));
    await page.see('I suggerimenti non sono disponibili in questo momento.');
    await page.click('Riprova');
    await page.reply('GET', '/api/me/recommendations', ready());
    await page.see('Affinità 87%');
  });
});

describe('suggestions of the AI while they are being computed', () => {
  const URL = '/api/me/recommendations';
  let server: HttpTestingController;
  let fixture: ComponentFixture<RecommendationsList>;

  beforeEach(async () => {
    vi.useFakeTimers();
    configure();
    server = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RecommendationsList);
    fixture.autoDetectChanges();
    await vi.advanceTimersByTimeAsync(100);
  });

  afterEach(() => vi.useRealTimers());

  async function answer(body: Recommendations) {
    server.expectOne(URL).flush(body);
    await vi.advanceTimersByTimeAsync(100);
  }

  it('are asked again after 5 seconds until they are ready', async () => {
    await answer(withStatus('PENDING'));
    expect(fixture.nativeElement.textContent).toContain('analisi delle competenze è in corso');
    await vi.advanceTimersByTimeAsync(4_500);
    server.expectNone(URL);
    await vi.advanceTimersByTimeAsync(500);
    await answer(ready());
    expect(fixture.nativeElement.textContent).toContain('Affinità 87%');
    await vi.advanceTimersByTimeAsync(60_000);
    server.expectNone(URL);
  });

  it('are not asked forever', async () => {
    await answer(withStatus('PENDING'));
    for (let retry = 0; retry < 6; retry++) {
      await vi.advanceTimersByTimeAsync(5_000);
      await answer(withStatus('PENDING'));
    }
    expect(fixture.nativeElement.textContent).toContain('richiede più tempo del previsto');
    await vi.advanceTimersByTimeAsync(60_000);
    server.expectNone(URL);
  });

  it('are not asked any more when the page is left', async () => {
    await answer(withStatus('PENDING'));
    fixture.destroy();
    await vi.advanceTimersByTimeAsync(60_000);
    server.expectNone(URL);
  });

  it('wait for an answer that takes more than 5 seconds, without cancelling it', async () => {
    await answer(withStatus('PENDING'));
    await vi.advanceTimersByTimeAsync(5_000);
    const slow = server.expectOne(URL);
    await vi.advanceTimersByTimeAsync(6_000);
    expect(slow.cancelled).toBe(false);
    slow.flush(ready());
    await vi.advanceTimersByTimeAsync(100);
    expect(fixture.nativeElement.textContent).toContain('Affinità 87%');
  });
});
