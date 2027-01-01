import { TestBed } from '@angular/core/testing';
import { entry, internship, register } from '../../../testing/fixtures';
import { TestPage } from '../../../testing/page';
import { exportRegister } from './export-register';

/** Reads the parts of an xlsx file, which is a zip archive, from its central directory. */
async function unzip(blob: Blob): Promise<Map<string, string>> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const parts = new Map<string, string>();
  let end = bytes.length - 22;
  while (view.getUint32(end, true) !== 0x06054b50) {
    end--;
  }
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left--) {
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const header = view.getUint32(at + 42, true);
    const start =
      header + 30 + view.getUint16(header + 26, true) + view.getUint16(header + 28, true);
    const data = bytes.slice(start, start + view.getUint32(at + 20, true));
    const content =
      view.getUint16(at + 10, true) === 8
        ? new Response(data).body!.pipeThrough(new DecompressionStream('deflate-raw'))
        : data;
    parts.set(name, await new Response(content).text());
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return parts;
}

interface Cell {
  type: string | null;
  value: string;
  formula: boolean;
}

/** The cells of the only sheet, by row. */
async function readSheet(blob: Blob): Promise<Cell[][]> {
  const parts = await unzip(blob);
  const parse = (name: string) =>
    new DOMParser().parseFromString(parts.get(name) ?? '<none/>', 'application/xml');
  const shared = [...parse('xl/sharedStrings.xml').getElementsByTagName('si')].map(
    (item) => item.textContent ?? '',
  );
  const sheet = [...parts.keys()].find((name) => /^xl\/worksheets\/[^/]+\.xml$/.test(name))!;
  return [...parse(sheet).getElementsByTagName('row')].map((row) =>
    [...row.getElementsByTagName('c')].map((cell) => {
      const type = cell.getAttribute('t');
      const value = cell.textContent ?? '';
      return {
        type,
        value: type === 's' ? shared[Number(value)] : value,
        formula: cell.getElementsByTagName('f').length > 0,
      };
    }),
  );
}

describe('exportRegister', () => {
  let file: Blob | undefined;
  let fileName: string;

  beforeEach(() => {
    file = undefined;
    // jsdom has neither object URLs nor downloads: the file stops here.
    URL.createObjectURL = (blob) => {
      file = blob as Blob;
      return 'blob:test';
    };
    URL.revokeObjectURL = () => undefined;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      fileName = this.download;
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it('writes every day with the totals in hours', async () => {
    await exportRegister(
      internship(),
      register([
        entry({ status: 'APPROVED' }),
        entry({ id: 'e-2', startTime: '14:00', endTime: '15:30', minutes: 90 }),
      ]),
    );
    expect(fileName).toBe('registro-Rossi.xlsx');
    const rows = (await readSheet(file!)).map((row) => row.map(({ value }) => value));
    expect(rows.filter((row) => row.length)).toEqual([
      ['Tirocinante', 'Mario Rossi'],
      ['Tirocinio', 'Sviluppo web'],
      ['Soggetto ospitante', 'Tech Salerno'],
      ['Data', 'Ingresso', 'Uscita', 'Attività svolta', 'Ore', 'Stato'],
      ['10/03/2026', '09:00', '13:00', 'Analisi dei requisiti', '4', 'Approvata'],
      ['10/03/2026', '14:00', '15:30', 'Analisi dei requisiti', '1.5', 'Da approvare'],
      ['Ore svolte', '5.5'],
      ['Ore approvate', '4'],
      ['Monte ore', '300'],
    ]);
  });

  it('writes the days from the first one, unlike the page', async () => {
    const page = await TestPage.open('/tirocini/i-1/registro', 'TRAINEE');
    await page.reply('GET', '/api/internships/i-1', internship());
    await page.reply(
      'GET',
      '/api/internships/i-1/register',
      register([
        entry({ id: 'e-1', activity: 'Prima' }),
        entry({ id: 'e-2', activity: 'Seconda', startTime: '14:00', endTime: '18:00' }),
        entry({ id: 'e-3', activity: 'Terza', date: '2026-03-11' }),
      ]),
    );
    await page.see('Terza');
    expect(page.root.querySelector('tbody tr')!.textContent).toContain('Terza');
    await page.click('Esporta in Excel');
    await vi.waitFor(() => expect(file).toBeDefined());
    const activities = (await readSheet(file!)).map((row) => row[3]?.value).filter(Boolean);
    expect(activities).toEqual(['Attività svolta', 'Prima', 'Seconda', 'Terza']);
  });

  describe('from the page', () => {
    const NAME = 'Esporta in Excel';

    async function open() {
      const page = await TestPage.open('/tirocini/i-1/registro', 'TRAINEE');
      await page.reply('GET', '/api/internships/i-1', internship());
      await page.reply('GET', '/api/internships/i-1/register', register([entry()]));
      await page.see('Analisi dei requisiti');
      return page;
    }

    it('makes one file, however many times the button is pressed', async () => {
      const page = await open();
      const button = page.button(NAME);
      const create = vi.spyOn(URL, 'createObjectURL');
      button.click();
      button.click();
      button.click();
      await vi.waitFor(() => expect(create).toHaveBeenCalled());
      await vi.waitFor(() => expect(button.getAttribute('aria-busy')).toBeNull());
      await page.settle();
      expect(create).toHaveBeenCalledTimes(1);
      // And another one when it is asked again.
      await page.click(NAME);
      await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    });

    it('says that it is being made, without losing the focus', async () => {
      const page = await open();
      const button = page.button(NAME);
      button.focus();
      button.click();
      TestBed.tick();
      expect(button.getAttribute('aria-busy')).toBe('true');
      expect(document.activeElement).toBe(button);
      await vi.waitFor(() => expect(button.getAttribute('aria-busy')).toBeNull());
      expect(page.alerts()).toEqual([]);
    });

    it('explains that it has failed, and can be tried again', async () => {
      const page = await open();
      const create = vi.spyOn(URL, 'createObjectURL').mockImplementationOnce(() => {
        throw new Error('no space');
      });
      await page.click(NAME);
      await page.see('Esportazione non riuscita. Riprova.');
      expect(page.button(NAME).getAttribute('aria-busy')).toBeNull();
      await page.click(NAME);
      await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(2));
      await vi.waitFor(() => expect(page.alerts()).toEqual([]));
    });
  });

  it('never writes the text of a user as a formula', async () => {
    const formula = '=HYPERLINK("https://example.com";"x")';
    const base = internship();
    await exportRegister(
      {
        ...base,
        trainee: { ...base.trainee, firstName: '=1+1', lastName: '@SUM(A1)' },
        offer: { ...base.offer, title: '+cmd' },
        hostOrganization: { ...base.hostOrganization, name: '-2+3' },
      },
      register([entry({ activity: formula }), entry({ id: 'e-2', activity: '<b>&"\n1' })]),
    );
    const cells = (await readSheet(file!)).flat();
    expect(cells.some((cell) => cell.formula)).toBe(false);
    for (const text of ['=1+1 @SUM(A1)', '+cmd', '-2+3', formula, '<b>&"\n1']) {
      expect(cells.find((cell) => cell.value === text)?.type, text).toMatch(/^(s|inlineStr)$/);
    }
    // The name of the trainee ends up in the name of the file.
    expect(fileName).toBe('registro--SUM-A1-.xlsx');
  });
});
