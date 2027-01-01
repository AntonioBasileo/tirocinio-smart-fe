import {
  CODE_REQUIRED_MESSAGE,
  dailyLimitMessage,
  deadlineMessage,
  WEEKEND_MESSAGE,
} from './rule-messages';
import { HttpErrorResponse, HttpParams } from '@angular/common/http';

/** Same origin as the front end, so that the browser sends the sign-in cookie. */
export const API_URL = '/api';

const MESSAGES: Record<string, string> = {
  WRONG_PASSWORD: 'La password attuale non è corretta.',
  EMAIL_ALREADY_USED: 'Esiste già un utente con questa email.',
  VAT_NUMBER_ALREADY_USED: 'Esiste già un soggetto ospitante con questa partita IVA.',
  TRAINEE_CODE_TAKEN: 'Il codice identificativo è già di un altro tirocinante.',
  PASSWORD_CHANGE_REQUIRED: 'Devi prima scegliere la tua password.',
  TEMPORARY_PASSWORD_EXPIRED:
    'La password provvisoria è scaduta: chiedine una nuova all’amministratore.',
  PASSWORD_ALREADY_CHOSEN: 'Hai già scelto la tua password: accedi con quella.',
  CANNOT_RESET_SELF: 'Per la tua password usa «Cambia password».',
  USER_DEACTIVATED: 'L’utente è disattivato.',
  USER_NOT_DEACTIVATED: 'L’utente non è disattivato.',
  CANNOT_DEACTIVATE_SELF: 'Non puoi disattivare il tuo account.',
  REPLACEMENT_HOST_TUTOR_REQUIRED:
    'Il tutor ha delle offerte: scegli un sostituto. Se non ce ne sono, aggiungi prima un altro tutor.',
  HOST_TUTOR_REQUIRED: 'Scegli il tutor ospitante.',
  TRAINEE_MUST_BE_ERASED: 'Un tirocinante non si disattiva: si può solo eliminare.',
  REPLACEMENT_PROMOTER_TUTOR_REQUIRED:
    'Il tutor promotore ha tirocinanti o tirocini aperti: scegli un sostituto.',
  CONFIRMATION_MISMATCH: 'L’email non coincide.',
  NOT_A_TRAINEE: 'Si possono eliminare solo i tirocinanti.',
  TRAINEE_HAS_ACTIVE_INTERNSHIP: 'Il tirocinante ha un tirocinio attivo e non si può eliminare.',
  AGREEMENT_INACTIVE: 'La convenzione con il soggetto ospitante è disattivata.',
  PROMOTER_TUTOR_REQUIRED: 'Prima scegli il tutor promotore nel tuo profilo.',
  PROMOTER_TUTOR_LOCKED: 'Non puoi cambiare tutor promotore con un tirocinio in corso o in attesa.',
  INTERNSHIP_ALREADY_OPEN: 'Hai già un tirocinio in corso o in attesa di approvazione.',
  INTERNSHIP_STATE_INVALID: 'La richiesta è cambiata nel frattempo.',
  OFFER_NOT_AVAILABLE: 'L’offerta non è più disponibile.',
  ENTRY_OVERLAP: 'L’orario si sovrappone a un’altra voce dello stesso giorno.',
  ENTRY_IN_FUTURE: 'Non puoi registrare giornate future.',
  ENTRY_BEFORE_START: 'Non puoi registrare giornate precedenti l’inizio del tirocinio.',
  ENTRY_LOCKED: 'La voce è stata approvata e non si può più modificare.',
  INVALID_TIME_RANGE: 'L’orario di uscita deve essere successivo a quello di ingresso.',
  INTERNSHIP_NOT_ACTIVE: 'Il tirocinio non è attivo.',
  ENTRY_CHANGED: 'La giornata è cambiata nel frattempo: ricontrollala.',
  REGISTER_CHANGED: 'Il registro è cambiato nel frattempo: ricontrollalo.',
  SKILL_TOO_LONG: 'Ogni skill può avere al massimo 50 caratteri.',
  TOO_MANY_SKILLS: 'Puoi indicare al massimo 30 skill per tipo.',
  INVALID_CREDENTIALS: 'Email o password non corretti.',
  UNAUTHENTICATED: 'La sessione è scaduta: accedi di nuovo.',
  AUTHORIZATION_REFUSED: 'Richiesta di accesso rifiutata.',
  CSRF_FAILED: 'Richiesta rifiutata dal server. Ricarica la pagina e riprova.',
  FORBIDDEN: 'Non hai i permessi per questa operazione.',
  NOT_FOUND: 'Elemento non trovato.',
  VALIDATION_ERROR: 'Controlla i dati inseriti.',
  BAD_REQUEST: 'Controlla i dati inseriti.',
  PAYLOAD_TOO_LARGE: 'I dati inviati sono troppo grandi.',
  TOO_MANY_REQUESTS: 'Troppi tentativi. Riprova più tardi.',
  UNSUPPORTED_MEDIA_TYPE: 'Operazione non riuscita. Riprova.',
  METHOD_NOT_ALLOWED: 'Operazione non riuscita. Riprova.',
  HTTP_ERROR: 'Operazione non riuscita. Riprova.',
  INTERNAL_ERROR: 'Errore del server. Riprova più tardi.',
  REGISTER_NOT_APPROVABLE:
    'Per approvare il registro servono tutte le giornate approvate e il monte ore raggiunto.',
};

/** Why a field was refused, where the user cannot guess it from the form. */
const FIELD_MESSAGES: Record<string, string> = {
  PASSWORD_TOO_SHORT: 'La password deve avere almeno 8 caratteri.',
  PASSWORD_TOO_COMMON: 'La password è troppo comune: scegline un’altra.',
  PASSWORD_TOO_LONG: 'La password può avere al massimo 128 caratteri.',
  STRING_TOO_LONG: 'Un testo è troppo lungo.',
  PASSWORD_UNCHANGED: 'Scegli una password diversa da quella provvisoria.',
};

function fieldMessage(errors: unknown): string | undefined {
  const codes = Array.isArray(errors) ? errors.map((item) => String(item?.code)) : [];
  const known = codes.find((code) => Object.hasOwn(FIELD_MESSAGES, code));
  return known && FIELD_MESSAGES[known];
}

/** A failure whose message is already the one for the user. */
export class Refusal extends Error {}

/**
 * A write that was not answered: given up, lost on the way or failed on the server, which may have
 * done it all the same. A refusal (4xx) is certain; this is not. Never repeated by itself.
 */
export class UnknownOutcome extends Refusal {}

/** A refusal because what was on screen has changed or is gone. */
export function isOutOfDate(error: unknown): boolean {
  return error instanceof HttpErrorResponse && (error.status === 409 || error.status === 404);
}

/** The `code` of a refusal of the back end. */
export function errorCode(error: unknown): unknown {
  return error instanceof HttpErrorResponse ? error.error?.code : undefined;
}

/** The refusals of the rules that the admin chooses, some with their number. */
function ruleMessage(code: unknown, limit: unknown): string {
  const number = typeof limit === 'number' ? limit : null;
  switch (code) {
    case 'ENTRY_DAILY_LIMIT_EXCEEDED':
      return number === null
        ? 'La giornata supera il massimo di ore al giorno.'
        : dailyLimitMessage(number);
    case 'ENTRY_DEADLINE_EXPIRED':
      return number === null
        ? 'Il termine per inserire questa giornata è scaduto.'
        : deadlineMessage(number);
    case 'ENTRY_ON_WEEKEND':
      return WEEKEND_MESSAGE;
    case 'TRAINEE_CODE_REQUIRED':
      return CODE_REQUIRED_MESSAGE;
    case 'FEATURE_DISABLED':
      return 'Questa funzione non è attiva.';
    case 'SETTINGS_CHANGED':
      return 'Un altro amministratore ha salvato le impostazioni: la tua modifica non è stata salvata.';
  }
  return '';
}

/** What to tell the user about a request that failed. */
export function errorMessage(error: unknown): string {
  if (error instanceof Refusal) {
    return error.message;
  }
  if (error instanceof HttpErrorResponse) {
    const code: unknown = error.error?.code;
    const rule = ruleMessage(code, error.error?.limit);
    if (rule) {
      return rule;
    }
    const field = fieldMessage(error.error?.errors);
    if (field) {
      return field;
    }
    if (typeof code === 'string' && Object.hasOwn(MESSAGES, code)) {
      return MESSAGES[code];
    }
    // For a code unknown to this front end, the back end offers `detail` as a readable fallback.
    const detail: unknown = error.error?.detail;
    if (typeof code === 'string' && typeof detail === 'string' && detail && error.status < 500) {
      return detail;
    }
    switch (error.status) {
      case 0:
      case 502:
      case 503:
      case 504:
        return 'Server non raggiungibile. Riprova più tardi.';
      case 401:
        return 'Accesso non riuscito: controlla le credenziali.';
      case 403:
        return 'Non hai i permessi per questa operazione.';
      case 404:
        return 'Elemento non trovato.';
      case 422:
      case 400:
        return 'Controlla i dati inseriti.';
      case 429:
        return 'Troppi tentativi. Riprova più tardi.';
    }
  }
  return 'Operazione non riuscita. Riprova.';
}

/** Query parameters, leaving out the empty ones. */
export function query(
  values: Record<string, string | number | readonly string[] | null | undefined>,
): HttpParams {
  let params = new HttpParams();
  for (const [key, value] of Object.entries(values)) {
    // A list repeats the parameter.
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== null && item !== undefined && item !== '') {
        params = params.append(key, item);
      }
    }
  }
  return params;
}
