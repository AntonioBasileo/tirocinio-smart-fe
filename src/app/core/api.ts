import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { API_URL, query } from './http';
import { ifUnknown } from './writes';
import {
  AppSettings,
  AgreementStatus,
  HostOrganization,
  HostOrganizationInput,
  HostOrganizationWithPassword,
  Feedback,
  HourDefaults,
  Internship,
  InternshipStatus,
  ManagedUser,
  NewPerson,
  NewUser,
  Offer,
  OfferInput,
  Page,
  PromoterTutorChoice,
  Proposal,
  Recommendations,
  Register,
  RegisterEntry,
  RegisterEntryInput,
  Role,
  TraineeProfile,
  UserWithPassword,
} from './models';

export interface PageQuery {
  page?: number;
  size?: number;
  q?: string;
}

/** The requests to the back end, one method for each endpoint. */
@Service()
export class Api {
  private readonly http = inject(HttpClient);

  users(filter: PageQuery & { role?: Role | '' }) {
    return this.get<Page<ManagedUser>>('/users', { ...filter });
  }

  createUser(data: NewUser) {
    const context = ifUnknown(
      'se l’utente è nell’elenco, la password provvisoria è persa: generane una nuova da Utenti.',
    );
    return this.http.post<UserWithPassword>(`${API_URL}/users`, data, { context });
  }

  /** A new temporary password: the old one is no longer good. */
  temporaryPassword(userId: string) {
    const url = `${API_URL}/users/${encodeURIComponent(userId)}/temporary-password`;
    const context = ifUnknown(
      'controlla l’elenco prima di generarne un’altra, perché vale solo l’ultima.',
    );
    return this.http.post<UserWithPassword>(url, null, { context });
  }

  /**
   * Null if the account is gone: a host tutor who never signed in is deleted instead of
   * deactivated.
   */
  deactivateUser(
    userId: string,
    replacements: { replacementPromoterTutorId?: string; replacementHostTutorId?: string } = {},
  ) {
    return this.http.post<ManagedUser | null>(
      `${API_URL}/users/${encodeURIComponent(userId)}/deactivate`,
      replacements,
    );
  }

  reactivateUser(userId: string) {
    const context = ifUnknown(
      'se l’utente risulta riattivato, la password provvisoria è persa: generane una nuova.',
    );
    return this.http.post<UserWithPassword>(
      `${API_URL}/users/${encodeURIComponent(userId)}/reactivate`,
      null,
      { context },
    );
  }

  /** Deletes a trainee and everything about them, for good. */
  eraseUser(userId: string, confirmEmail: string) {
    const url = `${API_URL}/users/${encodeURIComponent(userId)}/erase`;
    return this.http.post<void>(url, { confirmEmail });
  }

  setTraineeCode(userId: string, traineeCode: string | null) {
    const url = `${API_URL}/users/${encodeURIComponent(userId)}/trainee-code`;
    return this.http.put<ManagedUser>(url, { traineeCode });
  }

  /** How many waiting requests would be removed. */
  hostOrganizationPendingRequests(hostOrganizationId: string) {
    return this.get<{ count: number }>(
      `/host-organizations/${encodeURIComponent(hostOrganizationId)}/pending-requests`,
    );
  }

  offerPendingRequests(offerId: string) {
    return this.get<{ count: number }>(`/offers/${encodeURIComponent(offerId)}/pending-requests`);
  }

  hostOrganizations(filter: PageQuery & { agreementStatus?: AgreementStatus | '' }) {
    return this.get<Page<HostOrganization>>('/host-organizations', { ...filter });
  }

  createHostOrganization(data: HostOrganizationInput) {
    const context = ifUnknown(
      'se il soggetto ospitante è nell’elenco, la password provvisoria è persa: genera una nuova ' +
        'password per il tutor da Utenti.',
    );
    const url = `${API_URL}/host-organizations`;
    return this.http.post<HostOrganizationWithPassword>(url, data, { context });
  }

  /** The deactivated ones too. */
  hostTutors(hostOrganizationId: string) {
    return this.get<ManagedUser[]>(
      `/host-organizations/${encodeURIComponent(hostOrganizationId)}/tutors`,
    );
  }

  addHostTutor(hostOrganizationId: string, tutor: NewPerson) {
    const context = ifUnknown(
      'se il tutor è nell’elenco, la password provvisoria è persa: generane una nuova da Utenti.',
    );
    return this.http.post<UserWithPassword>(
      `${API_URL}/host-organizations/${encodeURIComponent(hostOrganizationId)}/tutors`,
      tutor,
      { context },
    );
  }

  setAgreement(hostOrganizationId: string, status: AgreementStatus) {
    return this.http.put<HostOrganization>(
      `${API_URL}/host-organizations/${encodeURIComponent(hostOrganizationId)}/agreement`,
      { status },
    );
  }

  offers(filter: PageQuery) {
    return this.get<Page<Offer>>('/offers', { ...filter });
  }

  saveOffer(data: OfferInput, id?: string) {
    return id
      ? this.http.put<Offer>(`${API_URL}/offers/${encodeURIComponent(id)}`, data)
      : this.http.post<Offer>(`${API_URL}/offers`, data);
  }

  hourDefaults() {
    return this.get<HourDefaults>('/settings/internship-hours');
  }

  saveHourDefaults(data: HourDefaults) {
    return this.http.put<HourDefaults>(`${API_URL}/settings/internship-hours`, data);
  }

  /** All the active promoter tutors, without pages. */
  promoterTutors() {
    return this.get<PromoterTutorChoice[]>('/promoter-tutors');
  }

  myProfile() {
    return this.get<TraineeProfile>('/me/trainee-profile');
  }

  saveProfile(data: {
    promoterTutorId: string | null;
    hardSkills: string[];
    softSkills: string[];
  }) {
    return this.http.put<TraineeProfile>(`${API_URL}/me/trainee-profile`, data);
  }

  trainees(filter: PageQuery) {
    return this.get<Page<TraineeProfile>>('/trainees', { ...filter });
  }

  proposals() {
    return this.get<Proposal[]>('/proposals');
  }

  propose(data: { traineeId: string; offerId: string; message: string | null }) {
    return this.http.post<Proposal>(`${API_URL}/proposals`, data);
  }

  /** Of the logged-in trainee, or of the given one for their promoter tutor. */
  recommendations(traineeId?: string) {
    const path = traineeId ? `/trainees/${encodeURIComponent(traineeId)}` : '/me';
    return this.get<Recommendations>(`${path}/recommendations`);
  }

  internships(filter: PageQuery & { status?: InternshipStatus | '' | InternshipStatus[] }) {
    return this.get<Page<Internship>>('/internships', { ...filter });
  }

  internship(id: string) {
    return this.get<Internship>(`/internships/${encodeURIComponent(id)}`);
  }

  requestInternship(offerId: string) {
    return this.http.post<Internship>(`${API_URL}/internships`, { offerId });
  }

  decideInternship(id: string, decision: 'approve' | 'reject' | 'cancel', reason?: string) {
    return this.http.post<Internship>(
      `${API_URL}/internships/${encodeURIComponent(id)}/${decision}`,
      reason ? { reason } : null,
    );
  }

  /** Ends an internship in progress. The reason is read by all those involved. */
  interruptInternship(id: string, reason: string) {
    const url = `${API_URL}/internships/${encodeURIComponent(id)}/interrupt`;
    return this.http.post<Internship>(url, { reason });
  }

  register(internshipId: string) {
    return this.get<Register>(`/internships/${encodeURIComponent(internshipId)}/register`);
  }

  saveEntry(internshipId: string, data: RegisterEntryInput, entryId?: string) {
    const url = `${API_URL}/internships/${encodeURIComponent(internshipId)}/register/entries`;
    return entryId
      ? this.http.put<RegisterEntry>(`${url}/${encodeURIComponent(entryId)}`, data)
      : this.http.post<RegisterEntry>(url, data);
  }

  deleteEntry(internshipId: string, entryId: string) {
    return this.http.delete<void>(
      `${API_URL}/internships/${encodeURIComponent(internshipId)}/register/entries/${encodeURIComponent(entryId)}`,
    );
  }

  approveEntries(internshipId: string, entries: { id: string; version: number }[]) {
    const url = `${API_URL}/internships/${encodeURIComponent(internshipId)}/register/approvals`;
    return this.http.post<void>(url, { entries });
  }

  rejectEntry(internshipId: string, { id, version }: RegisterEntry, reason: string) {
    const url = `${API_URL}/internships/${encodeURIComponent(internshipId)}/register/entries/${encodeURIComponent(id)}/reject`;
    return this.http.post<void>(url, { version, reason });
  }

  approveRegister(internshipId: string, approvedMinutes: number) {
    const url = `${API_URL}/internships/${encodeURIComponent(internshipId)}/register/final-approval`;
    return this.http.post<void>(url, { approvedMinutes });
  }

  feedback(internshipId: string) {
    return this.get<Feedback[]>(`/internships/${encodeURIComponent(internshipId)}/feedback`);
  }

  addFeedback(internshipId: string, text: string) {
    return this.http.post<Feedback>(
      `${API_URL}/internships/${encodeURIComponent(internshipId)}/feedback`,
      { text },
    );
  }

  private get<T>(
    path: string,
    params: Record<string, string | number | readonly string[] | undefined> = {},
  ) {
    return this.http.get<T>(`${API_URL}${path}`, { params: query(params) });
  }

  appSettings() {
    return this.http.get<AppSettings>(`${API_URL}/settings/app`);
  }

  saveAppSettings(settings: AppSettings) {
    return this.http.put<AppSettings>(`${API_URL}/settings/app`, settings);
  }
}
