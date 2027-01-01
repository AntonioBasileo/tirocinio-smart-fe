import {
  AppNotification,
  HostOrganization,
  Feedback,
  HourDefaults,
  Internship,
  ManagedUser,
  Offer,
  Proposal,
  RegisterEntry,
  TraineeProfile,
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
  hostOrganizationId: string | null = null,
): ManagedUser => ({
  id,
  role,
  firstName,
  lastName,
  email,
  hostOrganizationId,
  status: 'ACTIVE',
  mustChangePassword: false,
  temporaryPasswordExpiresAt: null,
});

const ref = ({ id, firstName, lastName }: ManagedUser) => ({ id, firstName, lastName });

const admin = user('u-admin', 'ADMIN', 'Sara', 'Greco', 'admin@ente.example');
const promoter = user('u-prof', 'PROMOTER_TUTOR', 'Anna', 'Bianchi', 'a.bianchi@ente.example');
const otherPromoter = user(
  'u-prof2',
  'PROMOTER_TUTOR',
  'Marco',
  'De Luca',
  'm.deluca@ente.example',
);
const host = user(
  'u-host',
  'HOST_TUTOR',
  'Paolo',
  'Esposito',
  'p.esposito@techsalerno.example',
  'h-1',
);
const colleague = user(
  'u-host3',
  'HOST_TUTOR',
  'Laura',
  'Fontana',
  'l.fontana@techsalerno.example',
  'h-1',
);
const otherHost = user(
  'u-host2',
  'HOST_TUTOR',
  'Elena',
  'Russo',
  'e.russo@cloudcampania.example',
  'h-2',
);
const mario = user('u-mario', 'TRAINEE', 'Mario', 'Rossi', 'demo-tirocinante-1@example.com');
const giulia = user('u-giulia', 'TRAINEE', 'Giulia', 'Ferrara', 'demo-tirocinante-2@example.com');
const luca = user('u-luca', 'TRAINEE', 'Luca', 'Marino', 'demo-tirocinante-3@example.com');

/** Added by an administrator, and not signed in yet. */
const chiara: ManagedUser = {
  ...user('u-chiara', 'TRAINEE', 'Chiara', 'Conte', 'demo-tirocinante-4@example.com'),
  mustChangePassword: true,
  temporaryPasswordExpiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
};

const trainee = (
  account: ManagedUser,
  traineeCode: string | null,
  hardSkills: string[],
  softSkills: string[],
): TraineeProfile => ({
  ...ref(account),
  email: account.email,
  traineeCode,
  hardSkills,
  softSkills,
  promoterTutor: ref(promoter),
});

const hostOrganizations: HostOrganization[] = [
  {
    id: 'h-1',
    name: 'Tech Salerno S.r.l.',
    vatNumber: '01234567890',
    city: 'Salerno',
    website: null,
    description: null,
    agreementStatus: 'ACTIVE',
  },
  {
    id: 'h-2',
    name: 'Cloud Campania S.p.A.',
    vatNumber: '09876543210',
    city: 'Fisciano',
    website: null,
    description: null,
    agreementStatus: 'ACTIVE',
  },
];

const offer = (
  id: string,
  hostOrganization: HostOrganization,
  tutor: ManagedUser,
  title: string,
  requiredHours: number,
  hardSkills: string[],
  softSkills: string[],
): Offer => ({
  id,
  hostOrganization: { id: hostOrganization.id, name: hostOrganization.name },
  hostTutor: ref(tutor),
  title,
  description: 'Affiancherai il team nello sviluppo di un prodotto reale, con un tutor dedicato.',
  requiredHours,
  hardSkills,
  softSkills,
  location: hostOrganization.city,
  status: 'OPEN',
});

const [tech, cloud] = hostOrganizations;
const offers: Offer[] = [
  offer(
    'o-1',
    tech,
    host,
    'Sviluppo web con Angular',
    300,
    ['Angular', 'TypeScript', 'HTML'],
    ['Lavoro di squadra'],
  ),
  offer('o-2', tech, host, 'Back end Java', 300, ['Java', 'SQL', 'Spring'], ['Problem solving']),
  offer(
    'o-3',
    cloud,
    otherHost,
    'Data engineering',
    450,
    ['Python', 'SQL', 'Cloud'],
    ['Comunicazione'],
  ),
  offer('o-4', cloud, otherHost, 'DevOps e automazione', 250, ['Linux', 'Docker'], ['Autonomia']),
];

const internship = (
  id: string,
  who: ManagedUser,
  choice: Offer,
  status: Internship['status'],
): Internship => ({
  id,
  status,
  trainee: { ...ref(who), email: who.email },
  promoterTutor: ref(promoter),
  hostTutor: choice.hostTutor,
  offer: { id: choice.id, title: choice.title },
  hostOrganization: choice.hostOrganization,
  requiredHours: choice.requiredHours,
  loggedMinutes: 0,
  approvedMinutes: 0,
  requestedAt: new Date(Date.now() - 90 * 86_400_000).toISOString(),
  startedAt: status === 'ACTIVE' ? new Date(Date.now() - 80 * 86_400_000).toISOString() : null,
  completedAt: null,
  rejectionReason: null,
  rejectedBy: null,
  interruptedAt: null,
  interruptionReason: null,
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
        createdBy: { ...ref(mario), role: 'TRAINEE' },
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
  offerTitle: null,
  hostOrganizationName: null,
  promoterTutor: null,
  hostTutor: null,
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
      promoter,
      otherPromoter,
      host,
      colleague,
      otherHost,
      mario,
      giulia,
      luca,
      chiara,
    ] as ManagedUser[],
    hostOrganizations,
    offers,
    defaults: { hours: 300 } as HourDefaults,
    trainees: [
      trainee(mario, '0512100001', ['Angular', 'TypeScript'], ['Lavoro di squadra']),
      trainee(giulia, '0522500002', ['Python', 'SQL'], ['Comunicazione']),
      trainee(luca, null, ['Java', 'SQL'], ['Problem solving']),
      { ...trainee(chiara, '0512100004', ['Angular'], []), promoterTutor: null },
    ],
    internships: [
      internship('i-1', mario, offers[0], 'ACTIVE'),
      internship('i-2', giulia, offers[2], 'PENDING_PROMOTER'),
      internship('i-3', luca, offers[1], 'PENDING_HOST'),
    ],
    entries: { 'i-1': pastEntries() } as Record<string, RegisterEntry[]>,
    finalApprovals: {} as Record<string, { approvedAt: string; promoterTutorId: string }>,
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
