/** Shapes of the data exchanged with the back end, under /api. */

export type Role = 'STUDENT' | 'PROFESSOR' | 'COMPANY' | 'ADMIN';
export type DegreeLevel = 'BACHELOR' | 'MASTER';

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

/** A professor to choose from. The email is given to the admin only. */
export type ProfessorChoice = PersonRef & { email?: string | null };

export interface User extends PersonRef {
  email: string;
  role: Role;
  companyId: string | null;
}

export type ManagedUser = User & {
  status: 'ACTIVE' | 'DISABLED';
  /** Only of students. */
  studentNumber?: string | null;
  /** The password is a temporary one, still to be replaced. */
  mustChangePassword: boolean;
  /** When that one stops being good; in the past once it has. */
  temporaryPasswordExpiresAt: string | null;
};

export type NewUser = { email: string; firstName: string; lastName: string } & (
  | { role: 'ADMIN' | 'PROFESSOR' }
  | {
      role: 'STUDENT';
      studentNumber: string;
      degreeLevel: DegreeLevel;
      hardSkills: string[];
      softSkills: string[];
      professorId?: string | null;
    }
);

/** The temporary password is in this answer only. */
export interface UserWithPassword {
  user: ManagedUser;
  temporaryPassword: string;
  expiresAt: string;
}

export type AgreementStatus = 'ACTIVE' | 'INACTIVE';

export interface Company {
  id: string;
  name: string;
  vatNumber: string;
  city: string | null;
  website: string | null;
  description: string | null;
  agreementStatus: AgreementStatus;
  delegate: ManagedUser;
}

export interface CompanyWithPassword {
  company: Company;
  temporaryPassword: string;
  expiresAt: string;
}

export interface CompanyInput {
  name: string;
  vatNumber: string;
  city: string | null;
  website: string | null;
  description: string | null;
  delegate: { email: string; firstName: string; lastName: string };
}

export interface OfferInput {
  companyId: string | null;
  title: string;
  description: string;
  degreeLevel: DegreeLevel;
  requiredHours: number;
  hardSkills: string[];
  softSkills: string[];
  location: string | null;
  status: 'OPEN' | 'CLOSED';
}

export type Offer = Omit<OfferInput, 'companyId'> & {
  id: string;
  company: { id: string; name: string };
};

export interface HourDefaults {
  bachelor: number;
  master: number;
}

export interface StudentProfile extends PersonRef {
  email: string;
  studentNumber: string;
  degreeLevel: DegreeLevel;
  hardSkills: string[];
  softSkills: string[];
  professor: PersonRef | null;
}

export interface Proposal {
  id: string;
  student: PersonRef;
  professor: PersonRef;
  offer: Offer;
  message: string | null;
  createdAt: string;
}

export type InternshipStatus =
  | 'PENDING_PROFESSOR'
  | 'PENDING_COMPANY'
  | 'ACTIVE'
  | 'REJECTED'
  | 'CANCELLED'
  | 'COMPLETED'
  | 'INTERRUPTED';

export interface Internship {
  id: string;
  status: InternshipStatus;
  student: PersonRef & { email: string };
  professor: PersonRef;
  offer: { id: string; title: string; degreeLevel: DegreeLevel };
  company: { id: string; name: string };
  requiredHours: number;
  loggedMinutes: number;
  approvedMinutes: number;
  requestedAt: string;
  startedAt: string | null;
  completedAt: string | null;
  rejectionReason: string | null;
  rejectedBy: 'PROFESSOR' | 'COMPANY' | null;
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
  createdBy: PersonRef & { role: 'STUDENT' | 'PROFESSOR' };
  approvedAt: string | null;
};

export interface Register {
  internshipId: string;
  requiredMinutes: number;
  loggedMinutes: number;
  approvedMinutes: number;
  finalApproval: { approvedAt: string; professorId: string } | null;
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
    | 'PROFESSOR_CHANGED'
    | 'STUDENTS_ASSIGNED'
    | 'PROFESSOR_DEACTIVATED'
    | 'ACCOUNT_DEACTIVATED'
    | 'DELEGATE_REPLACED'
    | 'ADMIN_DEACTIVATED'
    | 'ADMIN_PASSWORD_RESET';
  internshipId: string | null;
  offerTitle?: string | null;
  companyName?: string | null;
  /** The new professor of a student, or the one deactivated. */
  professor?: PersonRef | null;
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
