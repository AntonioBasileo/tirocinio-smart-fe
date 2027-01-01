import { TestBed } from '@angular/core/testing';
import { configure, stubWidth, TestPage } from '../../testing/page';
import { Branding } from './branding';
import { brandTokens, contrast, DEFAULT_COLOR, isColor } from './theme-colors';

const style = () => document.documentElement.style;

async function read(organization: unknown): Promise<Branding> {
  configure({ organization });
  const branding = TestBed.inject(Branding);
  // The answer, if any, has come.
  await new Promise((resolve) => setTimeout(resolve, 5));
  return branding;
}

describe('colours of the organization', () => {
  const STEPS = [0, 51, 102, 153, 204, 255].map((part) => part.toString(16).padStart(2, '0'));
  const COLOURS = STEPS.flatMap((r) => STEPS.flatMap((g) => STEPS.map((b) => `#${r}${g}${b}`)));
  const ON_BAR = '#fbf7f0';

  it('can always be read, however light is the one chosen', () => {
    const unreadable = COLOURS.filter((color) => {
      const t = brandTokens(color);
      return (
        contrast(t['--primary'], '#ffffff') < 7 ||
        contrast(t['--primary-hover'], '#ffffff') < 7 ||
        contrast(t['--accent-ink'], t['--accent-soft']) < 4.5 ||
        contrast(ON_BAR, t['--bar']) < 7 ||
        contrast(t['--on-bar-muted'], t['--bar']) < 4.5
      );
    });
    expect(unreadable).toEqual([]);
  });

  it('keep a dark one as it is, and darken a light one keeping its hue', () => {
    expect(brandTokens('#1A237E')['--primary']).toBe('#1a237e');
    const [r, g, b] = [1, 3, 5].map((at) =>
      parseInt(brandTokens('#ffcc00')['--primary'].slice(at, at + 2), 16),
    );
    expect(r).toBeLessThan(255);
    expect(g / r).toBeCloseTo(0.8, 1);
    expect(b).toBe(0);
  });

  it('measure the contrast as the guidelines do', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
    expect(contrast('#ffffff', '#777777')).toBeCloseTo(4.48, 2);
  });

  it.each([
    'red',
    '#123',
    '#12345',
    '#1234567',
    '#12345678',
    '#12345g',
    ' #123456',
    '#123456\n',
    '#123456;--bar:red',
    'rgb(1,2,3)',
    'url(https://example.test/a.png)',
    '',
    0x123456,
    null,
    undefined,
    ['#123456'],
  ])('are only in the form #rrggbb: %j', async (color) => {
    expect(isColor(color)).toBe(false);
    const branding = await read({ name: 'Ente di prova', color });
    expect(style().length).toBe(0);
    // The name does not depend on it.
    expect(branding.name()).toBe('Ente di prova');
  });

  it('are set on the page and on the bar of the browser', async () => {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.content = '#0e4f52';
    document.head.append(meta);
    try {
      await read({ name: 'Ente', color: '#7A1F2B' });
      expect(style().getPropertyValue('--primary')).toBe('#7a1f2b');
      expect(meta.content).toBe(brandTokens('#7a1f2b')['--bar']);
    } finally {
      meta.remove();
    }
  });

  it.each([DEFAULT_COLOR, DEFAULT_COLOR.toUpperCase()])(
    'are those of the theme for %s',
    async (color) => {
      await read({ name: '', color });
      expect(style().length).toBe(0);
    },
  );
});

describe('name of the organization', () => {
  it.each<[string, unknown, string]>([
    ['the file is missing', null, ''],
    ['the file is empty', {}, ''],
    ['the file is not an object', 'Ente', ''],
    ['it is empty', { name: '' }, ''],
    ['it is made of spaces', { name: '   ' }, ''],
    ['it is a number', { name: 42 }, ''],
    ['it has spaces around', { name: '  Ente  ' }, 'Ente'],
    ['it is as long as it can be', { name: 'a'.repeat(100) }, 'a'.repeat(100)],
    ['it is too long', { name: 'a'.repeat(101) }, ''],
    ['it has hidden characters', { name: 'En\u202Ete\u0000\u200B' }, 'Ente'],
  ])('when %s', async (_, organization, expected) => {
    expect((await read(organization)).name()).toBe(expected);
  });
});

describe('organization on the pages', () => {
  /** As long as it can be. */
  const LONG = 'Ente per la formazione e il lavoro '.repeat(3).slice(0, 99) + 'z';
  const marks = (page: TestPage) => [...page.root.querySelectorAll('app-organization')];
  const logos = (page: TestPage) => [
    ...page.root.querySelectorAll<HTMLImageElement>('app-organization img'),
  ];
  const choose = (name: unknown) => ({ organization: { name, color: '#7a1f2b' } });

  it.each(['/accedi', '/cambia-password', '/auth/callback'])(
    'is on %s, before the sign-in',
    async (url) => {
      const page = await TestPage.open(url, null, undefined, choose('Ente di prova'));
      await page.see('Ente di prova');
      expect(logos(page).map((logo) => logo.getAttribute('src'))).toEqual(['branding/logo.png']);
      // The name is next to it.
      expect(logos(page)[0].alt).toBe('');
      expect(page.text).toContain('TirocinioSmart');
    },
  );

  it.each([false, true])('is in the frame of the pages, narrow window: %s', async (narrow) => {
    stubWidth(narrow);
    try {
      const page = await TestPage.open('/tirocini', 'TRAINEE', undefined, choose(LONG));
      await page.settle();
      if (narrow) {
        await page.click(/menu/i);
        expect(page.dialog!.textContent).toContain(LONG);
      }
      // The whole name is there also where it is cut.
      const titles = marks(page).map((mark) => mark.querySelector('[title]')!);
      expect(titles.length).toBeGreaterThan(0);
      expect(titles.map((item) => item.getAttribute('title'))).toEqual(titles.map(() => LONG));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('leaves no trace without a name, not even the logo', async () => {
    const page = await TestPage.open('/tirocini', 'TRAINEE', undefined, choose(''));
    await page.settle();
    expect(logos(page)).toEqual([]);
    expect(marks(page).filter((mark) => mark.textContent!.trim())).toEqual([]);
  });

  it('keeps the name when the logo is missing', async () => {
    const page = await TestPage.open('/accedi', null, undefined, choose('Ente di prova'));
    await page.see('Ente di prova');
    logos(page)[0].dispatchEvent(new Event('error'));
    await page.settle();
    expect(logos(page)).toEqual([]);
    expect(page.text).toContain('Ente di prova');
  });

  it('shows markup in the name as the text it is', async () => {
    const name = '<img src=x onerror=alert(1)><b>Ente</b>';
    const page = await TestPage.open('/accedi', null, undefined, choose(name));
    await page.see(name);
    expect(logos(page)).toHaveLength(1);
    expect(page.root.querySelector('app-organization b')).toBeNull();
  });
});
