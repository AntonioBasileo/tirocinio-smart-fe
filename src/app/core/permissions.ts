import { InternshipStatus, Role } from './models';

/**
 * Flow, permissions and pages by role, in one place. It only hides what a user cannot use: the back
 * end applies the rules.
 *
 * The flow of an internship: the trainee asks for an offer, its host tutor accepts, the promoter
 * tutor of the trainee activates.
 */

const ALL: Role[] = ['TRAINEE', 'PROMOTER_TUTOR', 'HOST_TUTOR', 'ADMIN'];

/** Who reaches each page: read by both the routes and the menu. */
export const PAGES = {
  notifications: ALL,
  internships: ALL,
  offers: ALL,
  register: ['TRAINEE', 'PROMOTER_TUTOR', 'HOST_TUTOR'],
  myRegister: ['TRAINEE'],
  forYou: ['TRAINEE'],
  profile: ['TRAINEE'],
  proposals: ['TRAINEE', 'PROMOTER_TUTOR'],
  trainees: ['PROMOTER_TUTOR'],
  feedback: ['PROMOTER_TUTOR', 'HOST_TUTOR'],
  hostOrganizations: ['ADMIN'],
  users: ['ADMIN'],
  settings: ['ADMIN'],
} satisfies Record<string, Role[]>;

export const HOME_PAGE: Record<Role, string> = {
  TRAINEE: '/tirocini',
  PROMOTER_TUTOR: '/tirocini',
  HOST_TUTOR: '/tirocini',
  ADMIN: '/soggetti-ospitanti',
};

export const canManageOffers = (role: Role): boolean => role === 'HOST_TUTOR' || role === 'ADMIN';

export const canWriteRegister = (role: Role): boolean =>
  role === 'TRAINEE' || role === 'PROMOTER_TUTOR';

export const canApproveDays = (role: Role): boolean => role === 'HOST_TUTOR';

/** The request is still waiting for one of the two tutors. */
export const isWaiting = (status: InternshipStatus): boolean =>
  status === 'PENDING_HOST' || status === 'PENDING_PROMOTER';

/** Whose turn it is to accept or reject a request. */
export const canDecide = (role: Role, status: InternshipStatus): boolean =>
  (role === 'HOST_TUTOR' && status === 'PENDING_HOST') ||
  (role === 'PROMOTER_TUTOR' && status === 'PENDING_PROMOTER');

/** The internship has started, so it has a register. */
export const hasStarted = (status: InternshipStatus): boolean =>
  status === 'ACTIVE' || status === 'COMPLETED' || status === 'INTERRUPTED';
