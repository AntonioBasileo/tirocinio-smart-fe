import { TestPage } from '../testing/page';

/** The whole path of an internship, through the pages of every role and the back end of the demo. */
describe('demo', () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => sessionStorage.clear());

  /** Chooses a profile, which fills the form in, and sends it. */
  async function signInAs(page: TestPage, account: string) {
    await page.see('Modalità dimostrativa');
    await page.pick('Modalità dimostrativa: entra come', account);
    await page.click('Accedi');
  }

  async function enter(page: TestPage, account: string) {
    await signInAs(page, account);
    await page.see('Registro presenze');
  }

  async function leave(page: TestPage) {
    await page.click('Esci');
    await page.arrive('/accedi');
    await page.settle();
  }

  async function openRegister(page: TestPage) {
    // The menu names the register too, before the internships are read.
    await vi.waitFor(() => {
      const link = page.root.querySelector<HTMLAnchorElement>('a[href="/tirocini/i-1/registro"]');
      expect(link).not.toBeNull();
      link!.click();
    });
    await page.see('monte ore');
  }

  it('goes from the request to the final approval of the register', async () => {
    const page = await TestPage.openDemo('/accedi');

    // The professor approves a request, but the register is not complete yet.
    await enter(page, 'Professore');
    await page.click('Approva la richiesta di Ferrara');
    await vi.waitFor(() => expect(page.block('Data engineering').textContent).toContain('azienda'));
    await openRegister(page);
    expect(page.button('Approva il registro').disabled).toBe(true);
    await leave(page);

    // The student logs the last 4 hours and is told that the hours are reached.
    await enter(page, 'Studente');
    await openRegister(page);
    expect(page.text).toContain('296 h svolte');
    await page.click('Registra presenza');
    await page.fill('Orario di ingresso', '09:00');
    await page.fill('Orario di uscita', '13:00');
    await page.fill('Attività svolta', 'Consegna finale');
    await page.click('Salva');
    await page.see('300 h svolte');
    await page.see('Hai registrato tutte le ore previste dal tuo tirocinio.');
    await leave(page);

    // The company accepts a request and approves the days left.
    await enter(page, 'Azienda');
    await page.click('Accetta la richiesta di Marino');
    await vi.waitFor(() => expect(page.block('Back end Java').textContent).toContain('Attivo'));
    await openRegister(page);
    await page.click(/^Seleziona tutte/);
    await page.click(/^Approva selezionate/);
    await page.see('300 h approvate dall’azienda');
    await leave(page);

    await enter(page, 'Professore');
    await openRegister(page);
    await page.click('Approva il registro');
    await page.click('Approva', page.dialog!);
    await page.see('Registro approvato dal professore');
    expect(page.buttons(/Registra presenza|Modifica|Elimina/)).toHaveLength(0);
    // Dozens of requests, each with the delay of the demo.
  }, 30_000);

  const PROFESSOR = 'Professore con cui fare il tirocinio';

  async function openProfile(page: TestPage, email: string) {
    await page.fill('Email', email);
    await page.fill('Password', 'prova-prova');
    await page.click('Accedi');
    // The menu appears a moment after the address changes.
    await page.see('Profilo');
    page.root.querySelector<HTMLAnchorElement>('a[href="/profilo"]')!.click();
    await page.see('Bianchi Anna');
  }

  it('locks the professor of a student with an open internship, but not the skills', async () => {
    const page = await TestPage.openDemo('/accedi');
    await openProfile(page, 'demo-studente-3@studenti.unisa.it');
    await page.fill(PROFESSOR, '');
    await page.click('Salva');
    await page.see('Non puoi cambiare professore con un tirocinio in corso o in attesa.');
    await page.fill(PROFESSOR, 'u-prof');
    await page.fill('Hard skill', 'Kotlin');
    await page.click('Salva');
    await page.see('Profilo salvato.');
    expect(page.buttons('Rimuovi Kotlin')).toHaveLength(1);
  });

  it('lets a student without internships choose and leave the professor', async () => {
    const page = await TestPage.openDemo('/accedi');
    await page.see('Modalità dimostrativa');
    await page.click('Primo accesso');
    await page.see('Scegli la tua password');
    await page.settle();
    await page.fill('Nuova password', 'prova-prova');
    await page.fill('Ripeti la nuova password', 'prova-prova');
    await page.click('Salva e accedi');
    await page.see('Chiara Conte');
    page.root.querySelector<HTMLAnchorElement>('a[href="/profilo"]')!.click();
    await page.see('Bianchi Anna');
    for (const professor of ['u-prof', '']) {
      await page.fill(PROFESSOR, professor);
      await page.click('Salva');
      await page.see('Profilo salvato.');
      expect(page.field(PROFESSOR).value).toBe(professor);
    }
  });

  it('takes a new student from the admin to the first access', async () => {
    const page = await TestPage.openDemo('/accedi');
    await page.see('Modalità dimostrativa');
    await signInAs(page, 'Admin');
    await page.see('Aziende');
    // The news of the start, among which one without who did it.
    page.root.querySelector<HTMLAnchorElement>('a[href="/notifiche"]')!.click();
    await page.see('Ugo Villa ha generato una nuova password per Carla Neri.');
    await page.see('Un amministratore ha disattivato l’amministratore Pia Sala.');
    await page.click('Segna tutte come lette');
    await page.see('Da leggere: 0');

    page.root.querySelector<HTMLAnchorElement>('a[href="/utenti"]')!.click();
    await page.see('demo-studente-1@studenti.unisa.it');
    await page.click('Nuovo utente');
    await page.see('Bianchi Anna');
    await page.fill('Nome', 'Prova');
    await page.fill('Cognome', 'Nuova');
    await page.fill('Email', 'demo-studente-5@studenti.unisa.it');
    await page.fill('Matricola', '0512100009');
    await page.fill('Professore (facoltativo)', 'u-prof');
    await page.click('Crea utente');
    await page.see('La vedi solo ora');
    const temporary = page.field('Password provvisoria').value;
    expect(temporary).toHaveLength(16);
    await page.click('Ho finito');
    // The users of the other tests may fill the first page.
    await page.fill('Cerca utenti', 'demo-studente-5');
    await vi.waitFor(() =>
      expect(page.block('demo-studente-5@studenti.unisa.it').textContent).toContain(
        'Password provvisoria',
      ),
    );
    await leave(page);

    await page.fill('Email', 'demo-studente-5@studenti.unisa.it');
    await page.fill('Password', temporary);
    await page.click('Accedi');
    await page.see('Scegli la tua password');
    await page.settle();
    await page.fill('Nuova password', 'prova-prova');
    await page.fill('Ripeti la nuova password', 'prova-prova');
    await page.click('Salva e accedi');
    await page.see('Prova Nuova');
    page.root.querySelector<HTMLAnchorElement>('a[href="/profilo"]')!.click();
    await page.see('Bianchi Anna');
    await vi.waitFor(() => expect(page.field(PROFESSOR).value).toBe('u-prof'));
  }, 30_000);
});
