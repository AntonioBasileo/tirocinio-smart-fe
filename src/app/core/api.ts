import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { API_URL, query } from './http';
import { ifUnknown } from './writes';
import {
  AgreementStatus,
  Company,
  CompanyInput,
  CompanyWithPassword,
  DegreeLevel,
  Feedback,
  HourDefaults,
  Internship,
  InternshipStatus,
  ManagedUser,
  NewUser,
  Offer,
  OfferInput,
  Page,
  ProfessorChoice,
  Proposal,
  Recommendations,
  Register,
  RegisterEntry,
  RegisterEntryInput,
  Role,
  StudentProfile,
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

  deactivateUser(userId: string, replacementProfessorId?: string) {
    return this.http.post<ManagedUser>(
      `${API_URL}/users/${encodeURIComponent(userId)}/deactivate`,
      replacementProfessorId ? { replacementProfessorId } : {},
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

  /** Deletes a student and everything about them, for good. */
  eraseUser(userId: string, confirmEmail: string) {
    const url = `${API_URL}/users/${encodeURIComponent(userId)}/erase`;
    return this.http.post<void>(url, { confirmEmail });
  }

  setStudentNumber(userId: string, studentNumber: string) {
    const url = `${API_URL}/users/${encodeURIComponent(userId)}/student-number`;
    return this.http.put<ManagedUser>(url, { studentNumber });
  }

  /** How many waiting requests would be removed. */
  companyPendingRequests(companyId: string) {
    return this.get<{ count: number }>(
      `/companies/${encodeURIComponent(companyId)}/pending-requests`,
    );
  }

  offerPendingRequests(offerId: string) {
    return this.get<{ count: number }>(`/offers/${encodeURIComponent(offerId)}/pending-requests`);
  }

  companies(filter: PageQuery & { agreementStatus?: AgreementStatus | '' }) {
    return this.get<Page<Company>>('/companies', { ...filter });
  }

  createCompany(data: CompanyInput) {
    const context = ifUnknown(
      'se l’azienda è nell’elenco, la password provvisoria è persa: genera una nuova password ' +
        'per il delegato da Utenti.',
    );
    return this.http.post<CompanyWithPassword>(`${API_URL}/companies`, data, { context });
  }

  replaceDelegate(companyId: string, delegate: CompanyInput['delegate']) {
    const context = ifUnknown(
      'se il delegato risulta sostituito, la password provvisoria è persa: genera una nuova ' +
        'password da Utenti.',
    );
    return this.http.put<CompanyWithPassword>(
      `${API_URL}/companies/${encodeURIComponent(companyId)}/delegate`,
      delegate,
      { context },
    );
  }

  setAgreement(companyId: string, status: AgreementStatus) {
    return this.http.put<Company>(
      `${API_URL}/companies/${encodeURIComponent(companyId)}/agreement`,
      { status },
    );
  }

  offers(filter: PageQuery & { degreeLevel?: string }) {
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

  /** All the active professors, without pages. */
  professors() {
    return this.get<ProfessorChoice[]>('/professors');
  }

  myProfile() {
    return this.get<StudentProfile>('/me/student-profile');
  }

  saveProfile(data: { professorId: string | null; hardSkills: string[]; softSkills: string[] }) {
    return this.http.put<StudentProfile>(`${API_URL}/me/student-profile`, data);
  }

  students(filter: PageQuery & { degreeLevel?: DegreeLevel }) {
    return this.get<Page<StudentProfile>>('/students', { ...filter });
  }

  proposals() {
    return this.get<Proposal[]>('/proposals');
  }

  propose(data: { studentId: string; offerId: string; message: string | null }) {
    return this.http.post<Proposal>(`${API_URL}/proposals`, data);
  }

  /** Of the logged-in student, or of the given one for their professor. */
  recommendations(studentId?: string) {
    const path = studentId ? `/students/${encodeURIComponent(studentId)}` : '/me';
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
}
