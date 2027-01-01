import { AppNotification, PersonRef, Role } from './models';

export interface NotificationText {
  text: string;
  /** Where to go about it, if anywhere. */
  link?: { label: string; commands: string[] };
}

const nameOf = (person: PersonRef | null | undefined) =>
  person ? `${person.firstName} ${person.lastName}` : '';

/** Ends a sentence whose last word may be a name that has its own full stop, such as «S.r.l.». */
const ended = (sentence: string) => (sentence.endsWith('.') ? sentence : `${sentence}.`);

/**
 * What a notification says to a user of the given role. A type this version does not know, or one
 * without the data it needs, must not pass for another one.
 */
export function notificationText(item: AppNotification, role: Role): NotificationText {
  const promoterTutor = nameOf(item.promoterTutor);
  const hostTutor = nameOf(item.hostTutor);
  const administrator = nameOf(item.administrator);
  // Who acted may be missing: the news is still true without the name.
  const actor = nameOf(item.actor) || 'Un amministratore';
  const offer =
    item.offerTitle && item.hostOrganizationName
      ? `${item.offerTitle} (${item.hostOrganizationName})`
      : '';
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
          'un amministratore.',
      };
    case 'PROMOTER_TUTOR_CHANGED':
      if (promoterTutor) {
        return { text: ended(`Il tuo nuovo tutor promotore è ${promoterTutor}`) };
      }
      break;
    case 'TRAINEES_ASSIGNED':
      if (promoterTutor) {
        return {
          text: ended(`Ti sono stati assegnati i tirocinanti di ${promoterTutor}`),
          link: { label: 'Vedi i tirocinanti', commands: ['/tirocinanti'] },
        };
      }
      break;
    case 'PROMOTER_TUTOR_DEACTIVATED':
      if (promoterTutor) {
        return { text: `${promoterTutor} è stato disattivato.`, link: users };
      }
      break;
    case 'ACCOUNT_DEACTIVATED':
      return { text: 'Il tuo account era stato disattivato.' };
    case 'HOST_TUTOR_CHANGED':
      if (item.hostOrganizationName) {
        return {
          text: hostTutor
            ? ended(`Il nuovo tutor ospitante di ${item.hostOrganizationName} è ${hostTutor}`)
            : `${item.hostOrganizationName} ha un nuovo tutor ospitante.`,
        };
      }
      break;
    case 'OFFERS_ASSIGNED':
      if (item.hostOrganizationName) {
        return {
          text: ended(`Ti sono state assegnate nuove offerte di ${item.hostOrganizationName}`),
          link: { label: 'Vai alle offerte', commands: ['/offerte'] },
        };
      }
      break;
    case 'HOST_TUTOR_DEACTIVATED':
      if (hostTutor) {
        const where = item.hostOrganizationName ? ` di ${item.hostOrganizationName}` : '';
        return {
          text: `Il tutor ospitante ${hostTutor}${where} è stato disattivato.`,
          link: users,
        };
      }
      break;
    case 'ADMIN_DEACTIVATED':
      return {
        text: ended(
          `${actor} ha disattivato ${
            administrator ? `l’amministratore ${administrator}` : 'un amministratore'
          }`,
        ),
        link: users,
      };
    case 'ADMIN_PASSWORD_RESET':
      return {
        text: ended(
          `${actor} ha generato una nuova password per ${
            administrator || 'un altro amministratore'
          }`,
        ),
        link: users,
      };
  }
  return { text: 'Hai una nuova notifica.' };
}
