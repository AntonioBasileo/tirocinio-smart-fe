import { internship, pageOf } from '../../../testing/fixtures';
import { TestPage } from '../../../testing/page';
import { Feedback, Role } from '../../core/models';

const feedback = (text: string): Feedback => ({
  id: text,
  text,
  createdAt: '2026-04-01T10:00:00Z',
  author: { firstName: 'Paolo', lastName: 'Esposito' },
});

const giulia = internship({
  id: 'i-2',
  status: 'COMPLETED',
  student: { id: 's-2', firstName: 'Giulia', lastName: 'Ferrara', email: 'g@example.test' },
});

async function open(role: Role) {
  const page = await TestPage.open('/feedback', role);
  await page.reply(
    'GET',
    '/api/internships',
    pageOf([internship({ id: 'i-0', status: 'PENDING_COMPANY' }), internship(), giulia]),
  );
  return page;
}

describe('feedback', () => {
  it('is only read by the professor, for the student they choose', async () => {
    const page = await open('PROFESSOR');
    await page.reply('GET', '/api/internships/i-1/feedback', [feedback('Molto autonomo')]);
    await page.see('Molto autonomo');
    expect(page.text).toContain('Paolo Esposito · 1 apr 2026');
    expect(page.root.querySelector('textarea')).toBeNull();

    // A request not accepted yet has no feedback.
    expect(page.field('Studente').querySelectorAll('option')).toHaveLength(2);
    await page.fill('Studente', 'i-2');
    await page.reply('GET', '/api/internships/i-2/feedback', []);
    await page.see('Nessun feedback per questo tirocinio.');
    expect(page.text).not.toContain('Molto autonomo');
  });

  it('is written by the company', async () => {
    const page = await open('COMPANY');
    await page.reply('GET', '/api/internships/i-1/feedback', []);
    await page.fill('Nuovo feedback', '   ');
    expect(page.button('Invia').disabled).toBe(true);
    await page.fill('Nuovo feedback', ' Molto autonomo ');
    await page.click('Invia');
    const { request } = await page.reply(
      'POST',
      '/api/internships/i-1/feedback',
      feedback('Molto autonomo'),
    );
    expect(request.body).toEqual({ text: 'Molto autonomo' });
    await page.reply('GET', '/api/internships/i-1/feedback', [feedback('Molto autonomo')]);
    await page.see('Paolo Esposito');
    expect(page.field('Nuovo feedback').value).toBe('');
  });

  it('is not lost when the server refuses it, nor sent to another student', async () => {
    const page = await open('COMPANY');
    await page.reply('GET', '/api/internships/i-1/feedback', []);
    await page.fill('Nuovo feedback', 'Molto autonomo');
    await page.click('Invia');
    await page.fail('POST', '/api/internships/i-1/feedback', 503);
    await page.see('Server non raggiungibile.');
    await page.reply('GET', '/api/internships/i-1/feedback', []);
    expect(page.field('Nuovo feedback').value).toBe('Molto autonomo');
    await page.fill('Studente', 'i-2');
    expect(page.field('Nuovo feedback').value).toBe('');
    expect(page.alerts()).toEqual([]);

    // Back to the first one there are its text and its error, until it is sent.
    await page.fill('Studente', 'i-1');
    expect(page.field('Nuovo feedback').value).toBe('Molto autonomo');
    expect(page.alerts()).toEqual([
      'Server non raggiungibile. L’operazione potrebbe essere riuscita: ' +
        'controlla prima di riprovare.',
    ]);
    await page.reply('GET', '/api/internships/i-1/feedback', []);
    await page.settle();
    await page.click('Invia');
    expect(page.alerts()).toEqual([]);
    await page.reply('POST', '/api/internships/i-1/feedback', feedback('Molto autonomo'));
    await page.settle();
    expect(page.field('Nuovo feedback').value).toBe('');
    expect(page.alerts()).toEqual([]);
  });

  it('that fails after another student has been chosen is told only on its own', async () => {
    const page = await open('COMPANY');
    await page.settle();
    await page.fill('Nuovo feedback', 'Molto autonomo');
    await page.click('Invia');
    await page.fill('Studente', 'i-2');
    await page.fail('POST', '/api/internships/i-1/feedback', 409, 'INTERNSHIP_NOT_ACTIVE');
    await page.settle();
    expect(page.alerts()).toEqual([]);
    await page.fill('Studente', 'i-1');
    expect(page.alerts()).toEqual(['Il tirocinio non è attivo.']);
    expect(page.field('Nuovo feedback').value).toBe('Molto autonomo');
  });

  it.each(['COMPANY', 'PROFESSOR'] as Role[])(
    'of an interrupted internship is read by %s but not added',
    async (role) => {
      const page = await TestPage.open('/feedback', role);
      await page.reply(
        'GET',
        '/api/internships',
        pageOf([internship({ status: 'INTERRUPTED' }), giulia]),
      );
      await page.reply('GET', '/api/internships/i-1/feedback', [feedback('Molto autonomo')]);
      await page.see('Molto autonomo');
      expect(page.root.querySelector('textarea')).toBeNull();
      expect(page.text.includes('non si aggiungono nuovi feedback')).toBe(role === 'COMPANY');
      // It depends on the student who is chosen.
      await page.fill('Studente', 'i-2');
      expect(page.root.querySelectorAll('textarea')).toHaveLength(role === 'COMPANY' ? 1 : 0);
    },
  );

  it('looks for the internship on the server, among those that can have some', async () => {
    const page = await TestPage.open('/feedback', 'COMPANY');
    const first = await page.reply('GET', '/api/internships', pageOf([internship()], 45));
    expect(first.request.params.toString()).toBe(
      'status=ACTIVE&status=COMPLETED&status=INTERRUPTED&size=20',
    );
    await page.see('Mostrati 1 di 45: affina la ricerca.');

    await page.fill('Cerca tirocinio', 'ferrara giulia');
    const search = await page.reply('GET', '/api/internships', pageOf([giulia]));
    expect(search.request.params.get('q')).toBe('ferrara giulia');
    expect(search.request.params.getAll('status')).toEqual(['ACTIVE', 'COMPLETED', 'INTERRUPTED']);
    await page.settle();
    expect(page.choices('Studente')).toEqual({ values: ['i-2'], chosen: 'i-2' });
    expect(page.text).not.toContain('affina la ricerca');

    await page.fill('Cerca tirocinio', 'nessuno');
    await page.reply('GET', '/api/internships', pageOf([]));
    await page.see('Nessun risultato.');
    expect(page.text).not.toContain('Non ci sono tirocini attivi o conclusi.');
    expect(page.root.querySelector('form')).toBeNull();
  });

  it('has a text for each internship, which a search does not lose', async () => {
    const page = await open('COMPANY');
    await page.settle();
    await page.fill('Nuovo feedback', 'Per Mario');
    await page.fill('Studente', 'i-2');
    expect(page.field('Nuovo feedback').value).toBe('');
    await page.fill('Nuovo feedback', 'Per Giulia');

    await page.fill('Cerca tirocinio', 'nessuno');
    await page.reply('GET', '/api/internships', pageOf([]));
    await page.see('Nessun risultato.');
    await page.fill('Cerca tirocinio', '');
    await page.reply('GET', '/api/internships', pageOf([internship(), giulia]));
    await page.settle();
    expect(page.choices('Studente').chosen).toBe('i-1');
    expect(page.field('Nuovo feedback').value).toBe('Per Mario');
    await page.fill('Studente', 'i-2');
    expect(page.field('Nuovo feedback').value).toBe('Per Giulia');

    // Sending one leaves the other.
    await page.click('Invia');
    const { request } = await page.reply(
      'POST',
      '/api/internships/i-2/feedback',
      feedback('Per Giulia'),
    );
    expect(request.body).toEqual({ text: 'Per Giulia' });
    await page.settle();
    expect(page.field('Nuovo feedback').value).toBe('');
    await page.fill('Studente', 'i-1');
    expect(page.field('Nuovo feedback').value).toBe('Per Mario');
  });

  it('explains when there are no students to write about', async () => {
    const page = await TestPage.open('/feedback', 'COMPANY');
    await page.reply('GET', '/api/internships', pageOf([internship({ status: 'REJECTED' })]));
    await page.see('Non ci sono tirocini attivi o conclusi.');
    expect(page.root.querySelector('form')).toBeNull();
  });
});
