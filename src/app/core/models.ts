/** Shapes of the data exchanged with the back end, under /api. */

export type Role = 'TRAINEE' | 'PROMOTER_TUTOR' | 'HOST_TUTOR' | 'ADMIN';

export interface Page<T> {
  items: T[];
  page: number;
  size: number;
  total: number;
}

export interface PersonRef {
  id: string;
  firstName: string;
  lastName: string;
}

/** A promoter tutor to choose from. The email is given to the admin only. */
export type PromoterTutorChoice = PersonRef & { email?: string | null };

export interface User extends PersonRef {
  email: string;
  role: Role;
  /** Only of host tutors. */
  hostOrganizationId: string | null;
}

export type ManagedUser = User & {
  status: 'ACTIVE' | 'DISABLED';
  /** Only of trainees, who may have none. */
  traineeCode?: string | null;
  /** Only of host tutors who belong to an organization. */
  hostOrganizationName?: string | null;
  /** The password is a temporary one, still to be replaced. */
  mustChangePassword: boolean;
  /** When that one stops being good; in the past once it has. */
  temporaryPasswordExpiresAt: string | null;
};

export interface NewPerson {
  email: string;
  firstName: string;
  lastName: string;
}

/** Host tutors are not here: they are added to their organization. */
export type NewUser = NewPerson &
  (
    | { role: 'ADMIN' | 'PROMOTER_TUTOR' }
    | {
        role: 'TRAINEE';
        traineeCode?: string | null;
        hardSkills: string[];
        softSkills: string[];
        promoterTutorId?: string | null;
      }
  );

/** The temporary password is in this answer only. */
export interface UserWithPassword {
  user: ManagedUser;
  temporaryPassword: string;
  expiresAt: string;
}

export type AgreementStatus = 'ACTIVE' | 'INACTIVE';

export interface HostOrganization {
  id: string;
  name: string;
  vatNumber: string;
  city: string | null;
  website: string | null;
  description: string | null;
  agreementStatus: AgreementStatus;
}

export interface HostOrganizationWithPassword {
  hostOrganization: HostOrganization;
  temporaryPassword: string;
  expiresAt: string;
}

export interface HostOrganizationInput {
  name: string;
  vatNumber: string;
  city: string | null;
  website: string | null;
  description: string | null;
  /** The first tutor. */
  tutor: NewPerson;
}

export interface OfferInput {
  /** Chosen by the admin; that of a host tutor is themselves, and null is sent. */
  hostTutorId: string | null;
  title: string;
  description: string;
  requiredHours: number;
  hardSkills: string[];
  softSkills: string[];
  location: string | null;
  status: 'OPEN' | 'CLOSED';
}

export type Offer = Omit<OfferInput, 'hostTutorId'> & {
  id: string;
  hostOrganization: { id: string; name: string };
  hostTutor: PersonRef;
};

export interface HourDefaults {
  hours: number;
}

export interface TraineeProfile extends PersonRef {
  email: string;
  traineeCode: string | null;
  hardSkills: string[];
  softSkills: string[];
  promoterTutor: PersonRef | null;
}

export interface Proposal {
  id: string;
  trainee: PersonRef;
  promoterTutor: PersonRef;
  offer: Offer;
  message: string | null;
  createdAt: string;
}

export type InternshipStatus =
  | 'PENDING_HOST'
  | 'PENDING_PROMOTER'
  | 'ACTIVE'
  | 'REJECTED'
  | 'CANCELLED'
  | 'COMPLETED'
  | 'INTERRUPTED';

export interface Internship {
  id: string;
  status: InternshipStatus;
  trainee: PersonRef & { email: string };
  promoterTutor: PersonRef;
  hostTutor: PersonRef;
  offer: { id: string; title: string };
  hostOrganization: { id: string; name: string };
  requiredHours: number;
  loggedMinutes: number;
  approvedMinutes: number;
  requestedAt: string;
  startedAt: string | null;
  completedAt: string | null;
  rejectionReason: string | null;
  rejectedBy: 'PROMOTER' | 'HOST' | null;
  interruptedAt?: string | null;
  interruptionReason?: string | null;
}

export interface RegisterEntryInput {
  date: string;
  startTime: string;
  endTime: string;
  activity: string;
}

export type EntryStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export type RegisterEntry = RegisterEntryInput & {
  id: string;
  /** Grows at every change: sent back with approvals and refusals, never interpreted. */
  version: number;
  minutes: number;
  status: EntryStatus;
  rejectionReason: string | null;
  createdBy: PersonRef & { role: 'TRAINEE' | 'PROMOTER_TUTOR' };
  approvedAt: string | null;
};

export interface Register {
  internshipId: string;
  requiredMinutes: number;
  loggedMinutes: number;
  approvedMinutes: number;
  finalApproval: { approvedAt: string; promoterTutorId: string } | null;
  entries: RegisterEntry[];
}

export interface AppNotification {
  id: string;
  /** A newer back end may send a type unknown here. */
  type:
    | 'HOURS_REACHED'
    | 'INTERNSHIP_REQUEST_REMOVED'
    | 'INTERNSHIP_INTERRUPTED'
    | 'PASSWORD_RESET_BY_ADMIN'
    | 'PROMOTER_TUTOR_CHANGED'
    | 'TRAINEES_ASSIGNED'
    | 'PROMOTER_TUTOR_DEACTIVATED'
    | 'ACCOUNT_DEACTIVATED'
    | 'HOST_TUTOR_CHANGED'
    | 'OFFERS_ASSIGNED'
    | 'HOST_TUTOR_DEACTIVATED'
    | 'ADMIN_DEACTIVATED'
    | 'ADMIN_PASSWORD_RESET';
  internshipId: string | null;
  offerTitle?: string | null;
  hostOrganizationName?: string | null;
  /** The new promoter tutor of a trainee, or the one deactivated. */
  promoterTutor?: PersonRef | null;
  /** The new tutor of the offers, or the one deactivated. */
  hostTutor?: PersonRef | null;
  /** The administrator deactivated or given a new password, and who did it. */
  administrator?: PersonRef | null;
  actor?: PersonRef | null;
  createdAt: string;
  readAt: string | null;
}

export interface Feedback {
  id: string;
  text: string;
  createdAt: string;
  author: { firstName: string; lastName: string };
}

export interface Recommendations {
  status: 'READY' | 'PENDING' | 'UNAVAILABLE';
  generatedAt: string | null;
  items: {
    offer: Offer;
    score: number;
    matchedSkills: string[];
    missingSkills: string[];
    explanation: string;
  }[];
}

export interface AppFeatures {
  feedback: boolean;
  proposals: boolean;
  recommendations: boolean;
}

export interface AppRules {
  traineeCodeRequired: boolean;
  /** 1 to 24, null for no limit. */
  registerMaxHoursPerDay: number | null;
  registerWeekendsAllowed: boolean;
  /** Calendar days from the day worked, 0 to 365, null for no limit. */
  registerEntryDeadlineDays: number | null;
}

/** What the admin reads and writes, whole. */
export interface AppSettings {
  version: number;
  features: AppFeatures;
  rules: AppRules;
}
