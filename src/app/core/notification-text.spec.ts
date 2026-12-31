import { notification } from '../../testing/fixtures';
import { AppNotification, Role } from './models';
import { notificationText } from './notification-text';

const GENERIC = { text: 'Hai una nuova notifica.' };
const professor = { id: 'p-1', firstName: 'Anna', lastName: 'Bianchi' };
const administrator = { id: 'a-1', firstName: 'Carla', lastName: 'Neri' };
const actor = { id: 'a-2', firstName: 'Ugo', lastName: 'Villa' };
const offer = { offerTitle: 'Sviluppo web', companyName: 'Tech Salerno' };
const users = { label: 'Vai agli utenti', commands: ['/utenti'] };

const tell = (data: Partial<AppNotification>, role: Role) =>
  notificationText(notification(data), role);

describe('text of a notification', () => {
  it.each<[Role, Partial<AppNotification>, string, string[] | undefined]>([
    [
      'STUDENT',
      { type: 'HOURS_REACHED', internshipId: 'i-1' },
      'Monte ore raggiunto. Hai registrato tutte le ore previste dal tuo tirocinio.',
      ['/tirocini', 'i-1', 'registro'],
    ],
    [
      'STUDENT',
      { type: 'INTERNSHIP_REQUEST_REMOVED', ...offer },
      'La tua richiesta per Sviluppo web (Tech Salerno) è stata annullata. Puoi farne un’altra.',
      ['/offerte'],
    ],
    [
      'STUDENT',
      { type: 'INTERNSHIP_INTERRUPTED', internshipId: 'i-1', ...offer },
      'Il tirocinio per Sviluppo web (Tech Salerno) è stato interrotto. Puoi chiederne un altro.',
      ['/tirocini'],
    ],
    [
      'COMPANY',
      { type: 'PASSWORD_RESET_BY_ADMIN' },
      'Un amministratore ha reimpostato la tua password. Se non l’hai chiesto, contatta l’ateneo.',
      undefined,
    ],
    [
      'STUDENT',
      { type: 'PROFESSOR_CHANGED', professor },
      'Il tuo nuovo professore è Anna Bianchi.',
      undefined,
    ],
    [
      'PROFESSOR',
      { type: 'STUDENTS_ASSIGNED', professor },
      'Ti sono stati assegnati gli studenti di Anna Bianchi.',
      ['/studenti'],
    ],
    [
      'ADMIN',
      { type: 'PROFESSOR_DEACTIVATED', professor },
      'Anna Bianchi è stato disattivato.',
      ['/utenti'],
    ],
    [
      'PROFESSOR',
      { type: 'ACCOUNT_DEACTIVATED' },
      'Il tuo account era stato disattivato.',
      undefined,
    ],
    [
      'PROFESSOR',
      { type: 'DELEGATE_REPLACED', companyName: 'Tech Salerno' },
      'Tech Salerno ha un nuovo delegato.',
      undefined,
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

  it.each(['PROFESSOR_CHANGED', 'STUDENTS_ASSIGNED', 'PROFESSOR_DEACTIVATED'] as const)(
    'is generic for %s without the professor',
    (type) => {
      expect(tell({ type }, 'ADMIN')).toEqual(GENERIC);
      expect(tell({ type, professor: undefined }, 'ADMIN')).toEqual(GENERIC);
    },
  );

  it.each(['INTERNSHIP_REQUEST_REMOVED', 'INTERNSHIP_INTERRUPTED'] as const)(
    'is generic for %s when the offer or the company is missing',
    (type) => {
      for (const missing of [{ offerTitle: null }, { companyName: null }]) {
        const told = tell({ type, internshipId: 'i-1', ...offer, ...missing }, 'STUDENT');
        expect(told).toEqual(GENERIC);
      }
      expect(tell({ type }, 'STUDENT')).toEqual(GENERIC);
    },
  );

  it('is generic for a replaced delegate when the company is missing', () => {
    expect(tell({ type: 'DELEGATE_REPLACED' }, 'PROFESSOR')).toEqual(GENERIC);
  });

  it('does not lead to a register that is not known', () => {
    expect(tell({ type: 'HOURS_REACHED' }, 'STUDENT').link).toBeUndefined();
  });

  it('is generic for a type this version does not know, even with all the data', () => {
    const type = 'NOT_KNOWN_YET' as AppNotification['type'];
    const data = { type, internshipId: 'i-1', professor, administrator, actor, ...offer };
    expect(tell(data, 'STUDENT')).toEqual(GENERIC);
  });

  it.each(['STUDENT', 'PROFESSOR', 'COMPANY'] as Role[])(
    'does not lead %s to the page of the users, which is for the admins',
    (role) => {
      expect(tell({ type: 'PROFESSOR_DEACTIVATED', professor }, role).link).toBeUndefined();
      expect(tell({ type: 'ADMIN_DEACTIVATED', administrator, actor }, role).link).toBeUndefined();
    },
  );
});
