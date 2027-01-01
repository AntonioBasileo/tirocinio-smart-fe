/** Said both by the checks of the forms and by the refusals of the back end. */

export const CODE_REQUIRED_MESSAGE = 'Il codice identificativo è obbligatorio.';

export const WEEKEND_MESSAGE = 'Non si registrano giornate di sabato o di domenica.';

export const dailyLimitMessage = (hours: number): string =>
  hours === 1
    ? 'Si può registrare al massimo 1 ora al giorno.'
    : `Si possono registrare al massimo ${hours} ore al giorno.`;

export const deadlineMessage = (days: number): string =>
  days === 0
    ? 'Si può inserire solo la giornata di oggi.'
    : `Il termine è scaduto: una giornata si inserisce entro ${days} ${days === 1 ? 'giorno' : 'giorni'} dalla sua data.`;
