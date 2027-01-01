import {
  AppNotification,
  Internship,
  ManagedUser,
  Offer,
  Page,
  Register,
  RegisterEntry,
  Role,
  TraineeProfile,
} from '../app/core/models';
import { userOf } from './page';

/** Sample data of the tests, in the shapes of the API contract. */

export const pageOf = <T>(items: T[], total = items.length): Page<T> => ({
  items,
  page: 0,
  size: 20,
  total,
});

export const offer = (data: Partial<Offer> = {}): Offer => ({
  id: 'o-1',
  hostOrganization: { id: 'c-1', name: 'Tech Salerno' },
  hostTutor: { id: 'h-1', firstName: 'Paolo', lastName: 'Esposito' },
  title: 'Sviluppo web',
  description: 'Un prodotto reale.',
  requiredHours: 300,
  hardSkills: ['Angular'],
  softSkills: ['Lavoro di squadra'],
  location: 'Salerno',
  status: 'OPEN',
  ...data,
});

export const internship = (data: Partial<Internship> = {}): Internship => ({
  id: 'i-1',
  status: 'ACTIVE',
  trainee: {
    id: 's-1',
    firstName: 'Mario',
    lastName: 'Rossi',
    email: 'demo-tirocinante-1@example.com',
  },
  promoterTutor: { id: 'p-1', firstName: 'Anna', lastName: 'Bianchi' },
  hostTutor: { id: 'h-1', firstName: 'Paolo', lastName: 'Esposito' },
  offer: { id: 'o-1', title: 'Sviluppo web' },
  hostOrganization: { id: 'c-1', name: 'Tech Salerno' },
  requiredHours: 300,
  loggedMinutes: 600,
  approvedMinutes: 90,
  requestedAt: '2026-03-01T09:00:00Z',
  startedAt: '2026-03-05T09:00:00Z',
  completedAt: null,
  rejectionReason: null,
  rejectedBy: null,
  ...data,
});

export const entry = (data: Partial<RegisterEntry> = {}): RegisterEntry => ({
  id: 'e-1',
  version: 1,
  date: '2026-03-10',
  startTime: '09:00',
  endTime: '13:00',
  activity: 'Analisi dei requisiti',
  minutes: 240,
  status: 'PENDING',
  rejectionReason: null,
  createdBy: { id: 's-1', firstName: 'Mario', lastName: 'Rossi', role: 'TRAINEE' },
  approvedAt: null,
  ...data,
});

/** The totals follow the entries, as the back end does. */
export function register(entries: RegisterEntry[], data: Partial<Register> = {}): Register {
  const sum = (items: RegisterEntry[]) => items.reduce((total, item) => total + item.minutes, 0);
  return {
    internshipId: 'i-1',
    requiredMinutes: 18_000,
    loggedMinutes: sum(entries.filter(({ status }) => status !== 'REJECTED')),
    approvedMinutes: sum(entries.filter(({ status }) => status === 'APPROVED')),
    finalApproval: null,
    entries,
    ...data,
  };
}

export const trainee = (data: Partial<TraineeProfile> = {}): TraineeProfile => ({
  id: 's-1',
  firstName: 'Mario',
  lastName: 'Rossi',
  email: 'demo-tirocinante-1@example.com',
  traineeCode: '0512100001',
  hardSkills: ['Angular'],
  softSkills: [],
  promoterTutor: { id: 'p-1', firstName: 'Anna', lastName: 'Bianchi' },
  ...data,
});

/** A user as the admin sees it, who has already chosen a password. */
export const managed = (role: Role, data: Partial<ManagedUser> = {}): ManagedUser => ({
  ...userOf(role),
  status: 'ACTIVE',
  mustChangePassword: false,
  temporaryPasswordExpiresAt: null,
  ...data,
});

/** Made up, in the shape of those of the back end. */
export const TEMPORARY = 'Kx7pQm2RtVw9LzHd';
export const EXPIRES_AT = '2026-01-20T12:30:00Z';

/** Whose password has just been generated. */
export const withTemporary = (user: ManagedUser): ManagedUser => ({
  ...user,
  status: 'ACTIVE',
  mustChangePassword: true,
  temporaryPasswordExpiresAt: EXPIRES_AT,
});

export const notification = (data: Partial<AppNotification> = {}): AppNotification => ({
  id: 'n-1',
  type: 'HOURS_REACHED',
  internshipId: null,
  offerTitle: null,
  hostOrganizationName: null,
  promoterTutor: null,
  administrator: null,
  actor: null,
  createdAt: '2026-05-01T10:00:00Z',
  readAt: null,
  ...data,
});
