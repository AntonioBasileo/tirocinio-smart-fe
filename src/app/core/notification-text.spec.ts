import { notification } from '../../testing/fixtures';
import { AppNotification, Role } from './models';
import { notificationText } from './notification-text';

const GENERIC = { text: 'Hai una nuova notifica.' };
const promoterTutor = { id: 'p-1', firstName: 'Anna', lastName: 'Bianchi' };
const hostTutor = { id: 'h-1', firstName: 'Paolo', lastName: 'Esposito' };
const administrator = { id: 'a-1', firstName: 'Carla', lastName: 'Neri' };
const actor = { id: 'a-2', firstName: 'Ugo', lastName: 'Villa' };
const offer = { offerTitle: 'Sviluppo web', hostOrganizationName: 'Tech Salerno' };
const users = { label: 'Vai agli utenti', commands: ['/utenti'] };

const tell = (data: Partial<AppNotification>, role: Role) =>
  notificationText(notification(data), role);

describe('text of a notification', () => {
  it.each<[Role, Partial<AppNotification>, string, string[] | undefined]>([
    [
      'TRAINEE',
      { type: 'HOURS_REACHED', internshipId: 'i-1' },
      'Monte ore raggiunto. Hai registrato tutte le ore previste dal tuo tirocinio.',
      ['/tirocini', 'i-1', 'registro'],
    ],
    [
      'TRAINEE',
      { type: 'INTERNSHIP_REQUEST_REMOVED', ...offer },
      'La tua richiesta per Sviluppo web (Tech Salerno) è stata annullata. Puoi farne un’altra.',
      ['/offerte'],
    ],
    [
      'TRAINEE',
      { type: 'INTERNSHIP_INTERRUPTED', internshipId: 'i-1', ...offer },
      'Il tirocinio per Sviluppo web (Tech Salerno) è stato interrotto. Puoi chiederne un altro.',
      ['/tirocini'],
    ],
    [
      'HOST_TUTOR',
      { type: 'PASSWORD_RESET_BY_ADMIN' },
      'Un amministratore ha reimpostato la tua password. Se non l’hai chiesto, contatta un amministratore.',
      undefined,
    ],
    [
      'TRAINEE',
      { type: 'PROMOTER_TUTOR_CHANGED', promoterTutor },
      'Il tuo nuovo tutor promotore è Anna Bianchi.',
      undefined,
    ],
    [
      'PROMOTER_TUTOR',
      { type: 'TRAINEES_ASSIGNED', promoterTutor },
      'Ti sono stati assegnati i tirocinanti di Anna Bianchi.',
      ['/tirocinanti'],
    ],
    [
      'ADMIN',
      { type: 'PROMOTER_TUTOR_DEACTIVATED', promoterTutor },
      'Anna Bianchi è stato disattivato.',
      ['/utenti'],
    ],
    [
      'PROMOTER_TUTOR',
      { type: 'ACCOUNT_DEACTIVATED' },
      'Il tuo account era stato disattivato.',
      undefined,
    ],
    [
      'PROMOTER_TUTOR',
      { type: 'HOST_TUTOR_CHANGED', hostTutor, hostOrganizationName: 'Tech Salerno' },
      'Il nuovo tutor ospitante di Tech Salerno è Paolo Esposito.',
      undefined,
    ],
    [
      'HOST_TUTOR',
      { type: 'OFFERS_ASSIGNED', hostOrganizationName: 'Tech Salerno' },
      'Ti sono state assegnate nuove offerte di Tech Salerno.',
      ['/offerte'],
    ],
    [
      'ADMIN',
      { type: 'HOST_TUTOR_DEACTIVATED', hostTutor, hostOrganizationName: 'Tech Salerno' },
      'Il tutor ospitante Paolo Esposito di Tech Salerno è stato disattivato.',
      ['/utenti'],
    ],
    [
      'ADMIN',
      { type: 'ADMIN_DEACTIVATED', administrator, actor },
      'Ugo Villa ha disattivato l’amministratore Carla Neri.',
      ['/utenti'],
    ],
    [
      'ADMIN',
      { type: 'ADMIN_PASSWORD_RESET', administrator, actor },
      'Ugo Villa ha generato una nuova password per Carla Neri.',
      ['/utenti'],
    ],
  ])('for %s says %o', (role, data, text, commands) => {
    const told = tell(data, role);
    expect(told.text).toBe(text);
    expect(told.link?.commands).toEqual(commands);
  });

  it('ends with one full stop, also when a name has its own', () => {
    const initials = { id: 'x', firstName: 'Ada', lastName: 'B.' };
    const names: Partial<AppNotification> = {
      internshipId: 'i-1',
      offerTitle: 'Sviluppo web e app.',
      hostOrganizationName: 'Tech S.r.l.',
      promoterTutor: initials,
      hostTutor: initials,
      administrator: initials,
      actor: initials,
    };
    const types: Record<AppNotification['type'], string> = {
      HOURS_REACHED: 'dal tuo tirocinio.',
      INTERNSHIP_REQUEST_REMOVED: 'Puoi farne un’altra.',
      INTERNSHIP_INTERRUPTED: 'Puoi chiederne un altro.',
      PASSWORD_RESET_BY_ADMIN: 'contatta un amministratore.',
      PROMOTER_TUTOR_CHANGED: 'è Ada B.',
      TRAINEES_ASSIGNED: 'i tirocinanti di Ada B.',
      PROMOTER_TUTOR_DEACTIVATED: 'Ada B. è stato disattivato.',
      ACCOUNT_DEACTIVATED: 'era stato disattivato.',
      HOST_TUTOR_CHANGED: 'Il nuovo tutor ospitante di Tech S.r.l. è Ada B.',
      OFFERS_ASSIGNED: 'nuove offerte di Tech S.r.l.',
      HOST_TUTOR_DEACTIVATED: 'Ada B. di Tech S.r.l. è stato disattivato.',
      ADMIN_DEACTIVATED: 'l’amministratore Ada B.',
      ADMIN_PASSWORD_RESET: 'una nuova password per Ada B.',
    };
    for (const [type, end] of Object.entries(types)) {
      const { text } = tell({ type: type as AppNotification['type'], ...names }, 'ADMIN');
      expect(text.endsWith(end), `${type}: ${text}`).toBe(true);
      expect(text, type).not.toContain('..');
    }
  });

  it.each<[Partial<AppNotification>, string]>([
    [
      { type: 'ADMIN_DEACTIVATED', administrator },
      'Un amministratore ha disattivato l’amministratore Carla Neri.',
    ],
    [{ type: 'ADMIN_DEACTIVATED', actor }, 'Ugo Villa ha disattivato un amministratore.'],
    [{ type: 'ADMIN_DEACTIVATED' }, 'Un amministratore ha disattivato un amministratore.'],
    [
      { type: 'ADMIN_PASSWORD_RESET', administrator },
      'Un amministratore ha generato una nuova password per Carla Neri.',
    ],
    [
      { type: 'ADMIN_PASSWORD_RESET', actor },
      'Ugo Villa ha generato una nuova password per un altro amministratore.',
    ],
    [
      { type: 'ADMIN_PASSWORD_RESET' },
      'Un amministratore ha generato una nuova password per un altro amministratore.',
    ],
  ])('is still true without the missing names: %o', (data, text) => {
    expect(tell(data, 'ADMIN')).toEqual({ text, link: users });
  });

  it.each(['PROMOTER_TUTOR_CHANGED', 'TRAINEES_ASSIGNED', 'PROMOTER_TUTOR_DEACTIVATED'] as const)(
    'is generic for %s without the promoter tutor',
    (type) => {
      expect(tell({ type }, 'ADMIN')).toEqual(GENERIC);
      expect(tell({ type, promoterTutor: undefined }, 'ADMIN')).toEqual(GENERIC);
    },
  );

  it.each(['INTERNSHIP_REQUEST_REMOVED', 'INTERNSHIP_INTERRUPTED'] as const)(
    'is generic for %s when the offer or the host organization is missing',
    (type) => {
      for (const missing of [{ offerTitle: null }, { hostOrganizationName: null }]) {
        const told = tell({ type, internshipId: 'i-1', ...offer, ...missing }, 'TRAINEE');
        expect(told).toEqual(GENERIC);
      }
      expect(tell({ type }, 'TRAINEE')).toEqual(GENERIC);
    },
  );

  it('tells of a new host tutor, or of one deactivated, also with one name only', () => {
    const hostOrganizationName = 'Tech Salerno';
    expect(tell({ type: 'HOST_TUTOR_CHANGED', hostOrganizationName }, 'TRAINEE').text).toBe(
      'Tech Salerno ha un nuovo tutor ospitante.',
    );
    expect(tell({ type: 'HOST_TUTOR_DEACTIVATED', hostTutor }, 'ADMIN').text).toBe(
      'Il tutor ospitante Paolo Esposito è stato disattivato.',
    );
  });

  it('is generic for the news of a host tutor without what they are about', () => {
    expect(tell({ type: 'HOST_TUTOR_CHANGED', hostTutor }, 'PROMOTER_TUTOR')).toEqual(GENERIC);
    expect(tell({ type: 'OFFERS_ASSIGNED' }, 'HOST_TUTOR')).toEqual(GENERIC);
    const hostOrganizationName = 'Tech Salerno';
    expect(tell({ type: 'HOST_TUTOR_DEACTIVATED', hostOrganizationName }, 'ADMIN')).toEqual(
      GENERIC,
    );
  });

  it('does not lead to a register that is not known', () => {
    expect(tell({ type: 'HOURS_REACHED' }, 'TRAINEE').link).toBeUndefined();
  });

  it('is generic for a type this version does not know, even with all the data', () => {
    const type = 'NOT_KNOWN_YET' as AppNotification['type'];
    const data = { type, internshipId: 'i-1', promoterTutor, administrator, actor, ...offer };
    expect(tell(data, 'TRAINEE')).toEqual(GENERIC);
  });

  it.each(['TRAINEE', 'PROMOTER_TUTOR', 'HOST_TUTOR'] as Role[])(
    'does not lead %s to the page of the users, which is for the admins',
    (role) => {
      expect(
        tell({ type: 'PROMOTER_TUTOR_DEACTIVATED', promoterTutor }, role).link,
      ).toBeUndefined();
      expect(tell({ type: 'HOST_TUTOR_DEACTIVATED', hostTutor }, role).link).toBeUndefined();
      expect(tell({ type: 'ADMIN_DEACTIVATED', administrator, actor }, role).link).toBeUndefined();
    },
  );
});
