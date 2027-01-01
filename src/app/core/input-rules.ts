import { maxLength, required, SchemaPath, SchemaPathTree, validate } from '@angular/forms/signals';
import { today } from '../shared/format';
import { requiredText } from '../shared/forms';
import { AppRules, RegisterEntry, RegisterEntryInput } from './models';
import {
  CODE_REQUIRED_MESSAGE,
  dailyLimitMessage,
  deadlineMessage,
  WEEKEND_MESSAGE,
} from './rule-messages';

/**
 * What a day of the register and the code of a trainee must be, each in one place. The rules of the
 * organization only help who writes: the back end applies them in any case.
 */

/** What a day of the register is checked against. */
export interface DayContext {
  /** The one the internship started, YYYY-MM-DD, null when not known. */
  firstDay: string | null;
  rules: AppRules;
  /** The entry being corrected, null for a new one. */
  current: RegisterEntry | null;
  /** All the entries of the register. */
  entries: readonly RegisterEntry[];
}

const DAY_MS = 86_400_000;

const daysBefore = (day: string, days: number): string =>
  new Date(Date.parse(day) - days * DAY_MS).toISOString().slice(0, 10);

const isWeekend = (day: string): boolean => [0, 6].includes(new Date(day).getUTCDay());

const minutesOf = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** The first day that can be given to an entry that does not already have it. */
export function firstAllowedDay(firstDay: string | null, rules: AppRules): string | null {
  const days = rules.registerEntryDeadlineDays;
  const deadline = days === null ? null : daysBefore(today(), days);
  return deadline !== null && (firstDay === null || deadline > firstDay) ? deadline : firstDay;
}

/**
 * Weekends and the term apply to a new entry and to a change of date: an entry that keeps its date
 * can be corrected.
 */
function dateRefusal(date: string, { rules, current, firstDay }: DayContext): string | null {
  if (!date || date === current?.date) {
    return null;
  }
  if (!rules.registerWeekendsAllowed && isWeekend(date)) {
    return WEEKEND_MESSAGE;
  }
  const days = rules.registerEntryDeadlineDays;
  // Before the start of the internship it is that to be said.
  return days !== null && date < daysBefore(today(), days) && !(firstDay && date < firstDay)
    ? deadlineMessage(days)
    : null;
}

/**
 * The maximum of a day is on the sum of its entries, the rejected ones apart. A write is refused only
 * if after it the day is over the maximum and longer than before: a day already over it can still be
 * corrected, and a rejected entry counts again once corrected.
 */
function overDailyLimit(
  date: string,
  startTime: string,
  endTime: string,
  { rules, current, entries }: DayContext,
): number | null {
  const max = rules.registerMaxHoursPerDay;
  if (max === null || !date || !startTime || !endTime || endTime <= startTime) {
    return null;
  }
  const others = entries
    .filter((e) => e.date === date && e.id !== current?.id && e.status !== 'REJECTED')
    .reduce((total, e) => total + e.minutes, 0);
  const own = current?.date === date && current.status !== 'REJECTED' ? current.minutes : 0;
  const after = others + minutesOf(endTime) - minutesOf(startTime);
  return after > max * 60 && after > others + own ? max : null;
}

export function entryRules(
  path: SchemaPathTree<RegisterEntryInput>,
  context: () => DayContext,
): void {
  required(path.date, { message: 'Inserisci la data.' });
  validate(path.date, ({ value }) =>
    value() > today() ? { kind: 'future', message: 'La data è nel futuro.' } : undefined,
  );
  validate(path.date, ({ value }) => {
    const first = context().firstDay;
    return first && value() && value() < first
      ? { kind: 'before-start', message: 'La data precede l’inizio del tirocinio.' }
      : undefined;
  });
  validate(path.date, ({ value }) => {
    const message = dateRefusal(value(), context());
    return message ? { kind: 'rule', message } : undefined;
  });
  required(path.startTime, { message: 'Inserisci l’orario di ingresso.' });
  required(path.endTime, { message: 'Inserisci l’orario di uscita.' });
  validate(path.endTime, ({ value, valueOf }) =>
    value() && value() <= valueOf(path.startTime)
      ? { kind: 'range', message: 'L’uscita deve essere successiva all’ingresso.' }
      : undefined,
  );
  validate(path.endTime, ({ value, valueOf }) => {
    const max = overDailyLimit(valueOf(path.date), valueOf(path.startTime), value(), context());
    return max === null ? undefined : { kind: 'daily-limit', message: dailyLimitMessage(max) };
  });
  requiredText(path.activity, 'Descrivi l’attività svolta.');
  maxLength(path.activity, 1000, { message: 'Al massimo 1000 caratteri.' });
}

/** The code has no format. Whether it is mandatory is chosen by the admin. */
export function traineeCodeRules(
  path: SchemaPath<string>,
  mandatory: () => boolean,
  applies: () => boolean = () => true,
): void {
  maxLength(path, 20, { message: 'Al massimo 20 caratteri.', when: applies });
  validate(path, ({ value }) =>
    applies() && mandatory() && !value().trim()
      ? { kind: 'required', message: CODE_REQUIRED_MESSAGE }
      : undefined,
  );
}
