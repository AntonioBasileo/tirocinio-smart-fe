/**
 * Every button has the same look because it is one of the two components of `button.ts`. The
 * templates are read as they are written, so that also what no test opens is checked.
 */

// The types of Node are not among the dependencies: just what is used of it.
declare const process: { getBuiltinModule(name: 'node:fs'): Files };
interface Files {
  readdirSync(path: string, options: { recursive: true }): string[];
  readFileSync(path: string, encoding: 'utf8'): string;
}

const ROOT = 'src/app';
const files = process.getBuiltinModule('node:fs');
const sources = files
  .readdirSync(ROOT, { recursive: true })
  .filter((name) => /\.(html|ts)$/.test(name) && !name.endsWith('.spec.ts'))
  .map((name) => ({
    name,
    text: files.readFileSync(`${ROOT}/${name}`, 'utf8').replace(/<!--[\s\S]*?-->/g, ''),
  }));

/** The opening tags with this name: a value may contain «>». */
function tags(text: string, name: string): string[] {
  return text.match(new RegExp(`<${name}\\b(?:"[^"]*"|'[^']*'|[^'">])*>`, 'g')) ?? [];
}

/** The only exception: the small cross inside the label of a skill, which is part of the label. */
const CHIP_CROSS = `<button type="button" [attr.aria-label]="'Rimuovi ' + skill" (click)="remove(skill)">`;

const isShared = (tag: string) => /\s\[?app(Icon)?Button\]?(=|\s|>)/.test(tag);

describe('buttons', () => {
  it('are found by this check', () => {
    const all = sources.flatMap(({ text }) => tags(text, 'button'));
    expect(all.length).toBeGreaterThan(50);
    expect(tags('<button (click)="a > b" type="button">x</button>', 'button')).toEqual([
      '<button (click)="a > b" type="button">',
    ]);
    expect(isShared('<button type="button" class="appButton">')).toBe(false);
    expect(isShared('<button type="button" [appButton]="x">')).toBe(true);
    expect(isShared('<button appIconButton icon="x">')).toBe(true);
  });

  it.each(sources)('are only the shared ones in $name', ({ name, text }) => {
    const others = tags(text, 'button').filter((tag) => !isShared(tag));
    expect(others).toEqual(name === 'shared/ui.ts' ? [CHIP_CROSS] : []);
    // Nor something else that plays the part of a button.
    expect(text.match(/role="button"/g)).toBeNull();
    const inputs = tags(text, 'input').filter((tag) =>
      /type="(button|submit|reset|image)"/.test(tag),
    );
    expect(inputs).toEqual([]);
    const links = tags(text, 'a').filter((tag) => /class="[^"]*(btn|button)/.test(tag));
    expect(links).toEqual([]);
  });

  it.each(sources)('say in $name whether they send the form', ({ text }) => {
    const unsaid = tags(text, 'button').filter((tag) => !/\stype="(button|submit)"/.test(tag));
    expect(unsaid).toEqual([]);
  });
});
