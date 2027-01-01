import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { form } from '@angular/forms/signals';
import { entry } from '../../testing/fixtures';
import { DEFAULT_CONFIG } from './app-config';
import { DayContext, entryRules, firstAllowedDay } from './input-rules';
import { AppRules, RegisterEntry, RegisterEntryInput } from './models';

const WEEKEND = 'Non si registrano giornate di sabato o di domenica.';
const LIMIT = 'Si possono registrare al massimo 8 ore al giorno.';
const START = 'La data precede l’inizio del tirocinio.';

const rules = (data: Partial<AppRules>): AppRules => ({ ...DEFAULT_CONFIG.rules, ...data });

/** What is said of a day written on 16 March 2026, a Monday, unless another time is given. */
function refusals(
  written: Partial<RegisterEntryInput>,
  chosen: Partial<AppRules>,
  context: Partial<DayContext> = {},
): string[] {
  const model = signal({
    date: '2026-03-16',
    startTime: '09:00',
    endTime: '13:00',
    activity: 'Sviluppo',
    ...written,
  });
  return TestBed.runInInjectionContext(() => {
    const day = form(model, (path) =>
      entryRules(path, () => ({
        firstDay: '2026-03-02',
        rules: rules(chosen),
        current: null,
        entries: [],
        ...context,
      })),
    );
    return [day.date, day.startTime, day.endTime, day.activity].flatMap((field) =>
      field()
        .errors()
        .map(({ message }) => message!),
    );
  });
}

const now = (instant: string) => vi.setSystemTime(new Date(instant));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  now('2026-03-16T10:00:00Z');
});
afterEach(() => vi.useRealTimers());

describe('register without rules of the organization', () => {
  it.each([
    ['a Saturday', { date: '2026-03-14' }],
    ['the whole day', { startTime: '00:00', endTime: '23:59' }],
    ['the first day, long ago', { date: '2026-03-02' }],
  ])('takes %s', (_, written) => {
    expect(refusals(written, {})).toEqual([]);
  });
});

describe('maximum of hours a day', () => {
  const MAX = { registerMaxHoursPerDay: 8 };
  /** Six hours of the same day. */
  const six = (data: Partial<RegisterEntry> = {}) =>
    entry({
      id: 'e-6',
      date: '2026-03-16',
      startTime: '12:00',
      endTime: '18:00',
      minutes: 360,
      ...data,
    });

  it.each([
    ['09:00', '17:00', []],
    ['09:00', '17:01', [LIMIT]],
    ['00:00', '08:00', []],
  ])('is exact to the minute for one entry: %s-%s', (startTime, endTime, expected) => {
    expect(refusals({ startTime, endTime }, MAX)).toEqual(expected);
  });

  it('may be one hour or the whole day', () => {
    const written = { startTime: '09:00', endTime: '10:01' };
    expect(refusals(written, { registerMaxHoursPerDay: 1 })).toHaveLength(1);
    const whole = { startTime: '00:00', endTime: '23:59' };
    expect(refusals(whole, { registerMaxHoursPerDay: 24 })).toEqual([]);
  });

  it('is on all the entries of the day, pending or approved, but not on the rejected ones', () => {
    const two = { startTime: '09:00', endTime: '11:00' };
    const more = { startTime: '09:00', endTime: '11:01' };
    for (const status of ['PENDING', 'APPROVED'] as const) {
      expect(refusals(two, MAX, { entries: [six({ status })] })).toEqual([]);
      expect(refusals(more, MAX, { entries: [six({ status })] })).toEqual([LIMIT]);
    }
    expect(refusals(more, MAX, { entries: [six({ status: 'REJECTED' })] })).toEqual([]);
    expect(refusals(more, MAX, { entries: [six({ date: '2026-03-13' })] })).toEqual([]);
  });

  it('does not stop who corrects a day already over it, unless it gets longer', () => {
    const current = entry({ date: '2026-03-16', startTime: '08:00', endTime: '12:00' });
    const context = { current, entries: [current, six()] };
    const edit = (endTime: string) => refusals({ startTime: '08:00', endTime }, MAX, context);
    expect(edit('11:59')).toEqual([]);
    expect(edit('12:00')).toEqual([]);
    expect(edit('12:01')).toEqual([LIMIT]);
    // At another time, as long as before.
    expect(refusals({ startTime: '07:00', endTime: '11:00' }, MAX, context)).toEqual([]);
  });

  it('counts a rejected entry again once corrected, even if shortened', () => {
    const current = entry({
      date: '2026-03-16',
      startTime: '08:00',
      endTime: '12:00',
      status: 'REJECTED',
    });
    const context = { current, entries: [current, six()] };
    const edit = (endTime: string) => refusals({ startTime: '08:00', endTime }, MAX, context);
    expect(edit('11:00')).toEqual([LIMIT]);
    expect(edit('10:01')).toEqual([LIMIT]);
    expect(edit('10:00')).toEqual([]);
  });

  it('is that of the day where the entry is moved, and the day it leaves does not matter', () => {
    const current = entry({ date: '2026-03-13', startTime: '08:00', endTime: '12:00' });
    const moved = { startTime: '08:00', endTime: '12:00' };
    const full = six({ id: 'e-7', date: '2026-03-13' });
    expect(refusals(moved, MAX, { current, entries: [current, full] })).toEqual([]);
    expect(refusals(moved, MAX, { current, entries: [current, six()] })).toEqual([LIMIT]);
  });

  it('is not said with times missing or the wrong way round, which have their own message', () => {
    expect(refusals({ startTime: '' }, MAX)).toEqual(['Inserisci l’orario di ingresso.']);
    expect(refusals({ startTime: '20:00', endTime: '08:00' }, MAX)).toEqual([
      'L’uscita deve essere successiva all’ingresso.',
    ]);
  });

  it.each(['2026-03-29', '2026-10-25'])(
    'counts the hours written, also on %s, when the clocks change',
    (date) => {
      now(`${date}T20:00:00Z`);
      expect(refusals({ date, startTime: '00:00', endTime: '08:00' }, MAX)).toEqual([]);
      expect(refusals({ date, startTime: '00:00', endTime: '08:01' }, MAX)).toEqual([LIMIT]);
    },
  );
});

describe('weekends left out', () => {
  const NONE = { registerWeekendsAllowed: false };

  it.each([
    ['2026-03-13', []],
    ['2026-03-14', [WEEKEND]],
    ['2026-03-15', [WEEKEND]],
    ['2026-03-16', []],
  ])('are the Saturday and the Sunday of the calendar: %s', (date, expected) => {
    expect(refusals({ date }, NONE)).toEqual(expected);
  });

  it('let a day already there be corrected, also rejected, but not moved to another one', () => {
    for (const status of ['PENDING', 'REJECTED'] as const) {
      const current = entry({ date: '2026-03-14', status });
      const context = { current, entries: [current] };
      expect(refusals({ date: '2026-03-14', endTime: '12:00' }, NONE, context)).toEqual([]);
      expect(refusals({ date: '2026-03-15' }, NONE, context)).toEqual([WEEKEND]);
      expect(refusals({ date: '2026-03-13' }, NONE, context)).toEqual([]);
    }
  });
});

describe('term to add a day', () => {
  const within = (registerEntryDeadlineDays: number) => ({ registerEntryDeadlineDays });
  const expired = (days: string) =>
    `Il termine è scaduto: una giornata si inserisce entro ${days} dalla sua data.`;

  it.each([
    [0, '2026-03-16', []],
    [0, '2026-03-15', ['Si può inserire solo la giornata di oggi.']],
    [1, '2026-03-15', []],
    [1, '2026-03-14', [expired('1 giorno')]],
    [7, '2026-03-09', []],
    [7, '2026-03-08', [expired('7 giorni')]],
    [365, '2026-03-02', []],
  ])('of %i days, for %s', (days, date, expected) => {
    expect(refusals({ date }, within(days))).toEqual(expected);
  });

  it('never lets in a day before the start, which is what is said', () => {
    expect(refusals({ date: '2026-03-01' }, within(365))).toEqual([START]);
    expect(refusals({ date: '2026-03-01' }, within(7))).toEqual([START]);
  });

  it('does not stop who corrects an old day, unless it is moved to another old one', () => {
    const current = entry({ date: '2026-03-04', status: 'REJECTED' });
    const context = { current, entries: [current] };
    expect(refusals({ date: '2026-03-04' }, within(2), context)).toEqual([]);
    expect(refusals({ date: '2026-03-05' }, within(2), context)).toEqual([expired('2 giorni')]);
    expect(refusals({ date: '2026-03-14' }, within(2), context)).toEqual([]);
  });

  it.each([
    // Around midnight in Italy, which is one hour ahead of Greenwich in winter and two in summer.
    ['2026-03-15T22:59:59Z', '2026-03-15', '2026-03-14'],
    ['2026-03-15T23:00:00Z', '2026-03-16', '2026-03-15'],
    ['2026-07-15T21:59:59Z', '2026-07-15', '2026-07-14'],
    ['2026-07-15T22:00:00Z', '2026-07-16', '2026-07-15'],
  ])('starts from the day it is in Italy at %s', (instant, day, before) => {
    now(instant);
    expect(refusals({ date: day }, within(0))).toEqual([]);
    expect(refusals({ date: before }, within(0))).toHaveLength(1);
    expect(firstAllowedDay(null, rules(within(1)))).toBe(before);
  });

  it.each([
    // Across the days of 23 and of 25 hours, in the first and in the last minutes of the day.
    ['2026-03-29T22:00:00Z', '2026-03-28'],
    ['2026-03-30T21:59:00Z', '2026-03-28'],
    ['2026-10-25T23:00:00Z', '2026-10-24'],
    ['2026-10-26T22:59:00Z', '2026-10-24'],
  ])('counts days of the calendar when the clocks change: %s', (instant, first) => {
    now(instant);
    expect(firstAllowedDay(null, rules(within(2)))).toBe(first);
  });

  it('gives as first day the later between it and the start', () => {
    expect(firstAllowedDay('2026-03-02', rules(within(7)))).toBe('2026-03-09');
    expect(firstAllowedDay('2026-03-12', rules(within(7)))).toBe('2026-03-12');
    expect(firstAllowedDay('2026-03-12', rules({}))).toBe('2026-03-12');
    expect(firstAllowedDay(null, rules({}))).toBeNull();
    now('2027-01-02T10:00:00Z');
    expect(firstAllowedDay(null, rules(within(3)))).toBe('2026-12-30');
  });
});
