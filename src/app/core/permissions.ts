import { InternshipStatus, Role } from './models';

/**
 * What each role may do, in one place. It only hides what a user cannot use: the back end applies
 * the rules.
 */
export const canManageOffers = (role: Role): boolean => role === 'COMPANY' || role === 'ADMIN';

export const canWriteRegister = (role: Role): boolean => role === 'STUDENT' || role === 'PROFESSOR';

export const canApproveDays = (role: Role): boolean => role === 'COMPANY';

/** Whose turn it is to accept or reject a request: first the professor, then the company. */
export const canDecide = (role: Role, status: InternshipStatus): boolean =>
  (role === 'PROFESSOR' && status === 'PENDING_PROFESSOR') ||
  (role === 'COMPANY' && status === 'PENDING_COMPANY');

export const HOME_PAGE: Record<Role, string> = {
  STUDENT: '/tirocini',
  PROFESSOR: '/tirocini',
  COMPANY: '/tirocini',
  ADMIN: '/aziende',
};
