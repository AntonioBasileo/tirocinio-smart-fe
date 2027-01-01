import {
  AppNotification,
  Company,
  Feedback,
  HourDefaults,
  Internship,
  ManagedUser,
  Offer,
  Proposal,
  RegisterEntry,
  StudentProfile,
} from '../app/core/models';
import { today } from '../app/shared/format';

/** Fake data of the demo, kept in memory: a reload of the page restores it. */

/** Of the account that shows the first access: made up, and good only in the demo. */
export const DEMO_TEMPORARY_PASSWORD = 'demo-provvisoria';

const user = (
  id: string,
  role: ManagedUser['role'],
  firstName: string,
  lastName: string,
  email: string,
  companyId: string | null = null,
): ManagedUser => ({
  id,
  role,
  firstName,
  lastName,
  email,
  companyId,
  status: 'ACTIVE',
  mustChangePassword: false,
  temporaryPasswordExpiresAt: null,
});

const ref = ({ id, firstName, lastName }: ManagedUser) => ({ id, firstName, lastName });

const admin = user('u-admin', 'ADMIN', 'Sara', 'Greco', 'admin@unisa.example');
const professor = user('u-prof', 'PROFESSOR', 'Anna', 'Bianchi', 'a.bianchi@unisa.example');
const otherProfessor = user('u-prof2', 'PROFESSOR', 'Marco', 'De Luca', 'm.deluca@unisa.example');
const delegate = user('u-company', 'COMPANY', 'Paolo', 'Esposito', 'hr@techsalerno.example', 'c-1');
const otherDelegate = user(
  'u-company2',
  'COMPANY',
  'Elena',
  'Russo',
  'hr@cloudcampania.example',
  'c-2',
);
const mario = user('u-mario', 'STUDENT', 'Mario', 'Rossi', 'demo-studente-1@studenti.unisa.it');
const giulia = user(
  'u-giulia',
  'STUDENT',
  'Giulia',
  'Ferrara',
  'demo-studente-2@studenti.unisa.it',
);
const luca = user('u-luca', 'STUDENT', 'Luca', 'Marino', 'demo-studente-3@studenti.unisa.it');

/** Added by an administrator, and not signed in yet. */
const chiara: ManagedUser = {
  ...user('u-chiara', 'STUDENT', 'Chiara', 'Conte', 'demo-studente-4@studenti.unisa.it'),
  mustChangePassword: true,
  temporaryPasswordExpiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
};

const student = (
  account: ManagedUser,
  studentNumber: string,
  degreeLevel: StudentProfile['degreeLevel'],
  hardSkills: string[],
  softSkills: string[],
): StudentProfile => ({
  ...ref(account),
  email: account.email,
  studentNumber,
  degreeLevel,
  hardSkills,
  softSkills,
  professor: ref(professor),
});

const companies: Company[] = [
  {
    id: 'c-1',
    name: 'Tech Salerno S.r.l.',
    vatNumber: '01234567890',
    city: 'Salerno',
    website: null,
    description: null,
    agreementStatus: 'ACTIVE',
    delegate,
  },
  {
    id: 'c-2',
    name: 'Cloud Campania S.p.A.',
    vatNumber: '09876543210',
    city: 'Fisciano',
    website: null,
    description: null,
    agreementStatus: 'ACTIVE',
    delegate: otherDelegate,
  },
];

const offer = (
  id: string,
  company: Company,
  title: string,
  degreeLevel: Offer['degreeLevel'],
  hardSkills: string[],
  softSkills: string[],
): Offer => ({
  id,
  company: { id: company.id, name: company.name },
  title,
  description: 'Affiancherai il team nello sviluppo di un prodotto reale, con un tutor dedicato.',
  degreeLevel,
  requiredHours: degreeLevel === 'MASTER' ? 450 : 300,
  hardSkills,
  softSkills,
  location: company.city,
  status: 'OPEN',
});

const offers: Offer[] = [
  offer(
    'o-1',
    companies[0],
    'Sviluppo web con Angular',
    'BACHELOR',
    ['Angular', 'TypeScript', 'HTML'],
    ['Lavoro di squadra'],
  ),
  offer(
    'o-2',
    companies[0],
    'Back end Java',
    'BACHELOR',
    ['Java', 'SQL', 'Spring'],
    ['Problem solving'],
  ),
  offer(
    'o-3',
    companies[1],
    'Data engineering',
    'MASTER',
    ['Python', 'SQL', 'Cloud'],
    ['Comunicazione'],
  ),
  offer(
    'o-4',
    companies[1],
    'DevOps e automazione',
    'BACHELOR',
    ['Linux', 'Docker'],
    ['Autonomia'],
  ),
];

const internship = (
  id: string,
  who: ManagedUser,
  choice: Offer,
  status: Internship['status'],
): Internship => ({
  id,
  status,
  student: { ...ref(who), email: who.email },
  professor: ref(professor),
  offer: { id: choice.id, title: choice.title, degreeLevel: choice.degreeLevel },
  company: choice.company,
  requiredHours: choice.requiredHours,
  loggedMinutes: 0,
  approvedMinutes: 0,
  requestedAt: new Date(Date.now() - 90 * 86_400_000).toISOString(),
  startedAt: status === 'ACTIVE' ? new Date(Date.now() - 80 * 86_400_000).toISOString() : null,
  completedAt: null,
  rejectionReason: null,
  rejectedBy: null,
});

/** 37 working days of 8 hours, up to yesterday: 4 hours short of the 300 of the offer. */
function pastEntries(): RegisterEntry[] {
  const entries: RegisterEntry[] = [];
  const day = new Date(`${today()}T12:00:00`);
  while (entries.length < 37) {
    day.setDate(day.getDate() - 1);
    if (day.getDay() % 6 !== 0) {
      entries.unshift({
        id: `e-${entries.length}`,
        version: 1,
        date: day.toISOString().slice(0, 10),
        startTime: '09:00',
        endTime: '17:00',
        minutes: 480,
        activity: 'Sviluppo di componenti e revisione del codice con il tutor.',
        status: 'PENDING',
        rejectionReason: null,
        createdBy: { ...ref(mario), role: 'STUDENT' },
        approvedAt: null,
      });
    }
  }
  for (const entry of entries.slice(0, 32)) {
    entry.status = 'APPROVED';
    entry.approvedAt = new Date().toISOString();
  }
  return entries;
}

const news = (
  id: string,
  userId: string,
  data: Pick<AppNotification, 'type' | 'administrator' | 'actor'>,
): AppNotification & { userId: string } => ({
  ...data,
  id,
  userId,
  internshipId: null,
  createdAt: new Date().toISOString(),
  readAt: null,
});

export function demoData() {
  return structuredClone({
    users: [
      admin,
      professor,
      otherProfessor,
      delegate,
      otherDelegate,
      mario,
      giulia,
      luca,
      chiara,
    ] as ManagedUser[],
    companies,
    offers,
    defaults: { bachelor: 300, master: 450 } as HourDefaults,
    students: [
      student(mario, '0512100001', 'BACHELOR', ['Angular', 'TypeScript'], ['Lavoro di squadra']),
      student(giulia, '0522500002', 'MASTER', ['Python', 'SQL'], ['Comunicazione']),
      student(luca, '0512100003', 'BACHELOR', ['Java', 'SQL'], ['Problem solving']),
      { ...student(chiara, '0512100004', 'BACHELOR', ['Angular'], []), professor: null },
    ],
    internships: [
      internship('i-1', mario, offers[0], 'ACTIVE'),
      internship('i-2', giulia, offers[2], 'PENDING_PROFESSOR'),
      internship('i-3', luca, offers[1], 'PENDING_COMPANY'),
    ],
    entries: { 'i-1': pastEntries() } as Record<string, RegisterEntry[]>,
    finalApprovals: {} as Record<string, { approvedAt: string; professorId: string }>,
    feedback: {} as Record<string, Feedback[]>,
    proposals: [] as Proposal[],
    notifications: [
      news('d-1', admin.id, {
        type: 'ADMIN_PASSWORD_RESET',
        administrator: { id: 'u-x', firstName: 'Carla', lastName: 'Neri' },
        actor: { id: 'u-y', firstName: 'Ugo', lastName: 'Villa' },
      }),
      news('d-2', admin.id, {
        type: 'ADMIN_DEACTIVATED',
        administrator: { id: 'u-z', firstName: 'Pia', lastName: 'Sala' },
        actor: null,
      }),
    ],
  });
}
