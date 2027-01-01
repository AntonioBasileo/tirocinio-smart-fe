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

    // The promoter tutor activates a request accepted before, but the register is not complete yet.
    await enter(page, 'Tutor promotore');
    // The other one still waits for the host tutor.
    await page.see('Back end Java');
    expect(page.buttons(/Marino$/)).toEqual([]);
    await page.click('Attiva la richiesta di Ferrara');
    await vi.waitFor(() => expect(page.block('Data engineering').textContent).toContain('Attivo'));
    await openRegister(page);
    expect(page.button('Approva il registro').disabled).toBe(true);
    await leave(page);

    // The trainee logs the last 4 hours and is told that the hours are reached.
    await enter(page, 'Tirocinante');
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

    // The host tutor accepts a request and approves the days left.
    await enter(page, 'Tutor ospitante');
    await page.click('Accetta la richiesta di Marino');
    await vi.waitFor(() =>
      expect(page.block('Back end Java').textContent).toContain('tutor promotore'),
    );
    await openRegister(page);
    await page.click(/^Seleziona tutte/);
    await page.click(/^Approva selezionate/);
    await page.see('300 h approvate dal tutor ospitante');
    await leave(page);

    // Now it is the turn of the promoter tutor, who ends the other one too.
    await enter(page, 'Tutor promotore');
    await page.see('Attiva la richiesta di Marino');
    await openRegister(page);
    await page.click('Approva il registro');
    await page.click('Approva', page.dialog!);
    await page.see('Registro approvato dal tutor promotore');
    expect(page.buttons(/Registra presenza|Modifica|Elimina/)).toHaveLength(0);
    // Dozens of requests, each with the delay of the demo.
  }, 30_000);

  const PROMOTER_TUTOR = 'Il tuo tutor promotore';

  async function openProfile(page: TestPage, email: string) {
    await page.fill('Email', email);
    await page.fill('Password', 'prova-prova');
    await page.click('Accedi');
    // The menu appears a moment after the address changes.
    await page.see('Profilo');
    page.root.querySelector<HTMLAnchorElement>('a[href="/profilo"]')!.click();
    await page.see('Bianchi Anna');
  }

  it('locks the promoter tutor of a trainee with an open internship, but not the skills', async () => {
    const page = await TestPage.openDemo('/accedi');
    await openProfile(page, 'demo-tirocinante-3@example.com');
    await page.fill(PROMOTER_TUTOR, '');
    await page.click('Salva');
    await page.see('Non puoi cambiare tutor promotore con un tirocinio in corso o in attesa.');
    await page.fill(PROMOTER_TUTOR, 'u-prof');
    await page.fill('Hard skill', 'Kotlin');
    await page.click('Salva');
    await page.see('Profilo salvato.');
    expect(page.buttons('Rimuovi Kotlin')).toHaveLength(1);
  });

  it('lets a trainee without internships choose and leave the promoter tutor', async () => {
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
    for (const promoterTutor of ['u-prof', '']) {
      await page.fill(PROMOTER_TUTOR, promoterTutor);
      await page.click('Salva');
      await page.see('Profilo salvato.');
      expect(page.field(PROMOTER_TUTOR).value).toBe(promoterTutor);
    }
  });

  it('takes a new trainee from the admin to the first access', async () => {
    const page = await TestPage.openDemo('/accedi');
    await page.see('Modalità dimostrativa');
    await signInAs(page, 'Admin');
    await page.see('Soggetti ospitanti');
    // The news of the start, among which one without who did it.
    page.root.querySelector<HTMLAnchorElement>('a[href="/notifiche"]')!.click();
    await page.see('Ugo Villa ha generato una nuova password per Carla Neri.');
    await page.see('Un amministratore ha disattivato l’amministratore Pia Sala.');
    await page.click('Segna tutte come lette');
    await page.see('Da leggere: 0');

    page.root.querySelector<HTMLAnchorElement>('a[href="/utenti"]')!.click();
    await page.see('demo-tirocinante-1@example.com');
    await page.click('Nuovo utente');
    await page.see('Bianchi Anna');
    await page.fill('Nome', 'Prova');
    await page.fill('Cognome', 'Nuova');
    await page.fill('Email', 'demo-tirocinante-5@example.com');
    await page.fill('Codice identificativo (facoltativo)', '0512100009');
    await page.fill('Tutor promotore (facoltativo)', 'u-prof');
    await page.click('Crea utente');
    await page.see('La vedi solo ora');
    const temporary = page.field('Password provvisoria').value;
    expect(temporary).toHaveLength(16);
    await page.click('Ho finito');
    // The users of the other tests may fill the first page.
    await page.fill('Cerca utenti', 'demo-tirocinante-5');
    await vi.waitFor(() =>
      expect(page.block('demo-tirocinante-5@example.com').textContent).toContain(
        'Password provvisoria',
      ),
    );
    await leave(page);

    await page.fill('Email', 'demo-tirocinante-5@example.com');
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
    await vi.waitFor(() => expect(page.field(PROMOTER_TUTOR).value).toBe('u-prof'));
  }, 30_000);
});
