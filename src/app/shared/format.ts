import { Pipe, PipeTransform } from '@angular/core';
import { EntryStatus, InternshipStatus, Role } from '../core/models';

export const ROLES: Record<Role, string> = {
  TRAINEE: 'Tirocinante',
  PROMOTER_TUTOR: 'Tutor promotore',
  HOST_TUTOR: 'Tutor ospitante',
  ADMIN: 'Amministratore',
};

export const INTERNSHIP_STATUS: Record<InternshipStatus, { label: string; tone: string }> = {
  PENDING_HOST: { label: 'In attesa del tutor ospitante', tone: 'amber' },
  PENDING_PROMOTER: { label: 'In attesa del tutor promotore', tone: 'amber' },
  ACTIVE: { label: 'Attivo', tone: 'green' },
  REJECTED: { label: 'Rifiutato', tone: 'red' },
  CANCELLED: { label: 'Annullato', tone: '' },
  COMPLETED: { label: 'Concluso', tone: 'violet' },
  INTERRUPTED: { label: 'Interrotto', tone: 'red' },
};

export const ENTRY_STATUS: Record<EntryStatus, { label: string; tone: string }> = {
  PENDING: { label: 'Da approvare', tone: 'amber' },
  APPROVED: { label: 'Approvata', tone: 'green' },
  REJECTED: { label: 'Respinta', tone: 'red' },
};

export function formatMinutes(minutes: number): string {
  const rest = minutes % 60;
  const hours = `${Math.floor(minutes / 60)} h`;
  return rest ? `${hours} ${rest} min` : hours;
}

@Pipe({ name: 'duration' })
export class DurationPipe implements PipeTransform {
  transform(minutes: number): string {
    return formatMinutes(minutes);
  }
}

const ITALY = new Intl.DateTimeFormat('en', {
  timeZone: 'Europe/Rome',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** The date, YYYY-MM-DD, that an instant has in Italy. */
export function dayInItaly(instant: string): string {
  const parts = Object.fromEntries(
    ITALY.formatToParts(new Date(instant)).map(({ type, value }) => [type, value]),
  );
  return `${parts['year']}-${parts['month']}-${parts['day']}`;
}

/** Today in Italy, where the back end reads the date, wherever the computer is. */
export function today(): string {
  return dayInItaly(new Date().toISOString());
}
