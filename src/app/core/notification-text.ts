import { AppNotification, PersonRef, Role } from './models';

export interface NotificationText {
  text: string;
  /** Where to go about it, if anywhere. */
  link?: { label: string; commands: string[] };
}

const nameOf = (person: PersonRef | null | undefined) =>
  person ? `${person.firstName} ${person.lastName}` : '';

/**
 * What a notification says to a user of the given role. A type this version does not know, or one
 * without the data it needs, must not pass for another one.
 */
export function notificationText(item: AppNotification, role: Role): NotificationText {
  const professor = nameOf(item.professor);
  const administrator = nameOf(item.administrator);
  // Who acted may be missing: the news is still true without the name.
  const actor = nameOf(item.actor) || 'Un amministratore';
  const offer =
    item.offerTitle && item.companyName ? `${item.offerTitle} (${item.companyName})` : '';
  const users = role === 'ADMIN' ? { label: 'Vai agli utenti', commands: ['/utenti'] } : undefined;
  switch (item.type) {
    case 'HOURS_REACHED':
      return {
        text: 'Monte ore raggiunto. Hai registrato tutte le ore previste dal tuo tirocinio.',
        link: item.internshipId
          ? { label: 'Apri il registro', commands: ['/tirocini', item.internshipId, 'registro'] }
          : undefined,
      };
    case 'INTERNSHIP_REQUEST_REMOVED':
      if (offer) {
        return {
          text: `La tua richiesta per ${offer} è stata annullata. Puoi farne un’altra.`,
          link: { label: 'Vai alle offerte', commands: ['/offerte'] },
        };
      }
      break;
    case 'INTERNSHIP_INTERRUPTED':
      if (offer) {
        return {
          text: `Il tirocinio per ${offer} è stato interrotto. Puoi chiederne un altro.`,
          link: { label: 'Leggi il motivo', commands: ['/tirocini'] },
        };
      }
      break;
    case 'PASSWORD_RESET_BY_ADMIN':
      return {
        text:
          'Un amministratore ha reimpostato la tua password. Se non l’hai chiesto, contatta ' +
          'l’ateneo.',
      };
    case 'PROFESSOR_CHANGED':
      if (professor) {
        return { text: `Il tuo nuovo professore è ${professor}.` };
      }
      break;
    case 'STUDENTS_ASSIGNED':
      if (professor) {
        return {
          text: `Ti sono stati assegnati gli studenti di ${professor}.`,
          link: { label: 'Vedi gli studenti', commands: ['/studenti'] },
        };
      }
      break;
    case 'PROFESSOR_DEACTIVATED':
      if (professor) {
        return { text: `${professor} è stato disattivato.`, link: users };
      }
      break;
    case 'ACCOUNT_DEACTIVATED':
      return { text: 'Il tuo account era stato disattivato.' };
    case 'DELEGATE_REPLACED':
      if (item.companyName) {
        return { text: `${item.companyName} ha un nuovo delegato.` };
      }
      break;
    case 'ADMIN_DEACTIVATED':
      return {
        text: `${actor} ha disattivato ${
          administrator ? `l’amministratore ${administrator}` : 'un amministratore'
        }.`,
        link: users,
      };
    case 'ADMIN_PASSWORD_RESET':
      return {
        text: `${actor} ha generato una nuova password per ${
          administrator || 'un altro amministratore'
        }.`,
        link: users,
      };
  }
  return { text: 'Hai una nuova notifica.' };
}
