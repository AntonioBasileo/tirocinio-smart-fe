/**
 * The colours that follow the one of the organization. Those of errors, successes, warnings and the
 * coral do not change. The values of theme.css are the ones without an organization colour.
 */

export const DEFAULT_COLOR = '#0e5a5c';

/** Of the text on the colour: white on it has at least this contrast. */
const ON_WHITE = 7;
const SURFACE = '#fffdf9';
const ON_BAR = '#fbf7f0';

type Rgb = [number, number, number];

const parse = (hex: string): Rgb =>
  [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb;

const format = (rgb: Rgb): string =>
  `#${rgb.map((part) => Math.round(part).toString(16).padStart(2, '0')).join('')}`;

/** `share` of the first colour over the second. */
const mix = (first: Rgb, second: Rgb, share: number): Rgb =>
  first.map((part, i) => part * share + second[i] * (1 - share)) as Rgb;

const darker = (rgb: Rgb, by: number): Rgb => mix(rgb, [0, 0, 0], by);

/** Relative luminance, as in WCAG. */
function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((part) => {
    const value = Math.round(part) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(first: string, second: string): number {
  const [high, low] = [luminance(parse(first)), luminance(parse(second))].sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
}

/** Only `#rrggbb` is taken. */
export const isColor = (value: unknown): value is string =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

/** The custom properties to set, darkening a colour too light to carry white text. */
export function brandTokens(color: string): Record<string, string> {
  let base = parse(color);
  while (contrast(format(base), '#ffffff') < ON_WHITE) {
    base = darker(base, 0.96);
  }
  const bar = darker(base, 0.9);
  return {
    '--primary': format(base),
    '--primary-hover': format(darker(base, 0.75)),
    '--accent-soft': format(mix(base, parse(SURFACE), 0.14)),
    '--accent-ink': format(darker(base, 0.85)),
    '--bar': format(bar),
    '--on-bar-muted': format(mix(bar, parse(ON_BAR), 0.22)),
  };
}
