import { stubWidth, TestPage } from '../testing/page';

/** The choice of a role, which only the demo adds to the login page. */
describe('login of the demo', () => {
  const GROUP = 'Modalità dimostrativa: entra come';
  const ROLES = ['Tirocinante', 'Tutor promotore', 'Tutor ospitante', 'Admin'];
  const EMAILS = [
    'demo-tirocinante-1@example.com',
    'a.bianchi@ente.example',
    'p.esposito@techsalerno.example',
    'admin@ente.example',
  ];

  beforeEach(() => sessionStorage.clear());
  afterEach(() => {
    sessionStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function open(phone: boolean) {
    const width = stubWidth(phone);
    const page = await TestPage.openDemo('/accedi');
    await page.settle();
    return { page, width };
  }
  /** What is chosen, in either form. */
  const chosen = (page: TestPage) =>
    page.root.querySelector('select')
      ? page.choices(GROUP).chosen
      : page
          .radios(GROUP)
          .filter(({ checked }) => checked)
          .map(({ value }) => value)
          .join();
  const choose = (page: TestPage, index: number) =>
    page.root.querySelector('select')
      ? page.fill(GROUP, EMAILS[index])
      : page.pick(GROUP, ROLES[index]);

  it('has a single choice among four options, above the form', async () => {
    const { page } = await open(false);
    const radios = page.radios(GROUP);
    expect(radios.map((radio) => radio.closest('label')!.textContent!.trim())).toEqual(ROLES);
    // With the same name the browser keeps one, and moves with the arrows.
    expect(new Set(radios.map(({ name }) => name)).size).toBe(1);
    expect(radios.map(({ disabled, tabIndex }) => [disabled, tabIndex])).toEqual(
      Array(4).fill([false, 0]),
    );
    expect(chosen(page)).toBe('');
    expect(page.root.querySelector('select')).toBeNull();
    const after = radios[3].compareDocumentPosition(page.field('Email'));
    expect(after & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The first access is not a role.
    expect(radios[0].closest('fieldset')!.contains(page.button('Primo accesso'))).toBe(false);
  });

  it('has a list on the phone, which starts from none', async () => {
    const { page } = await open(true);
    expect(page.root.querySelectorAll('[type=radio]')).toHaveLength(0);
    const list = page.root.querySelector('select')!;
    expect([...list.options].map(({ text }) => text.trim())).toEqual(['Scegli un ruolo', ...ROLES]);
    expect(list.options[0].disabled).toBe(true);
    expect(chosen(page)).toBe('');
  });

  describe.each([
    ['options', false],
    ['list', true],
  ])('with the %s', (_, phone) => {
    it('fills the form in, without entering', async () => {
      const { page } = await open(phone);
      for (const [index, email] of EMAILS.entries()) {
        await choose(page, index);
        expect(page.field('Email').value).toBe(email);
        expect(page.field('Password').value).not.toBe('');
        expect(chosen(page)).toBe(email);
        expect(page.url).toBe('/accedi');
      }
      await page.click('Accedi');
      await page.arrive('/soggetti-ospitanti');
    });

    it('follows the email written by hand', async () => {
      const { page } = await open(phone);
      await choose(page, 1);
      await page.fill('Email', 'altra@example.test');
      expect(chosen(page)).toBe('');
      await page.fill('Email', EMAILS[2]);
      expect(chosen(page)).toBe(EMAILS[2]);
      await page.fill('Email', '');
      expect(chosen(page)).toBe('');
      // The same as before can be chosen again.
      await choose(page, 1);
      expect(page.field('Email').value).toBe(EMAILS[1]);
    });

    it('takes away the error of the attempt before', async () => {
      const { page } = await open(phone);
      await page.fill('Email', 'nessuno@example.test');
      await page.fill('Password', 'sbagliata');
      await page.click('Accedi');
      await vi.waitFor(() => expect(page.alerts()).toHaveLength(1));
      await choose(page, 0);
      expect(page.alerts()).toEqual([]);
    });
  });

  it('keeps the choice when the window becomes narrow or wide', async () => {
    const { page, width } = await open(false);
    await choose(page, 2);
    for (const phone of [true, false]) {
      width.change(phone);
      await page.settle();
      expect(!!page.root.querySelector('select')).toBe(phone);
      expect(page.root.querySelectorAll('[type=radio]')).toHaveLength(phone ? 0 : 4);
      expect(chosen(page)).toBe(EMAILS[2]);
      expect(page.field('Email').value).toBe(EMAILS[2]);
    }
  });

  it('listens to the width only while it is on screen', async () => {
    const heard = new Set<unknown>();
    const media = {
      matches: false,
      addEventListener: (_: string, listener: unknown) => heard.add(listener),
      removeEventListener: (_: string, listener: unknown) => heard.delete(listener),
    };
    vi.stubGlobal('matchMedia', (query: string) =>
      query === '(max-width: 600px)' ? media : new EventTarget(),
    );
    const page = await TestPage.openDemo('/accedi');
    expect(heard.size).toBe(1);
    page.goTo('/cambia-password');
    await page.arrive('/cambia-password');
    await page.settle();
    expect(heard.size).toBe(0);
  });

  it('opens the first access already filled in, except for the new password', async () => {
    const { page } = await open(false);
    await page.click('Primo accesso');
    await page.see('Scegli la tua password');
    expect(page.field('Email').value).toBe('demo-tirocinante-4@example.com');
    expect(page.field('Password provvisoria').value).not.toBe('');
    expect(page.field('Nuova password').value).toBe('');
    expect(page.field('Ripeti la nuova password').value).toBe('');
  });
});
