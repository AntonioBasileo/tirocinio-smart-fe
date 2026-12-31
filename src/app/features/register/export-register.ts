import { Internship, Register } from '../../core/models';
import { ENTRY_STATUS } from '../../shared/format';

/**
 * Downloads the register as an Excel file. Every text is a `String` cell, so that what a user wrote
 * can never be run as a formula.
 */
export async function exportRegister(internship: Internship, register: Register): Promise<void> {
  // Loaded only when needed: it is not part of the first download of the page.
  const { default: writeXlsxFile } = await import('write-excel-file/browser');

  const text = (value: string) => ({ value, type: String });
  const title = (value: string) => ({ value, type: String, fontWeight: 'bold' as const });
  const hours = (minutes: number) => ({ value: minutes / 60, type: Number, format: '0.00' });
  const { student, offer, company } = internship;

  const rows = [
    [title('Studente'), text(`${student.firstName} ${student.lastName}`)],
    [title('Tirocinio'), text(offer.title)],
    [title('Azienda'), text(company.name)],
    [],
    ['Data', 'Ingresso', 'Uscita', 'Attività svolta', 'Ore', 'Stato'].map(title),
    ...register.entries.map((entry) => [
      text(entry.date.split('-').reverse().join('/')),
      text(entry.startTime),
      text(entry.endTime),
      { ...text(entry.activity), wrap: true },
      hours(entry.minutes),
      text(ENTRY_STATUS[entry.status].label),
    ]),
    [],
    [title('Ore svolte'), hours(register.loggedMinutes)],
    [title('Ore approvate'), hours(register.approvedMinutes)],
    [title('Monte ore'), hours(register.requiredMinutes)],
  ];

  const columns = [14, 10, 10, 60, 8, 14].map((width) => ({ width }));
  const name = student.lastName.replace(/[^\p{L}\p{N}]+/gu, '-');
  await writeXlsxFile(rows, { columns, sheet: 'Registro' }).toFile(`registro-${name}.xlsx`);
}
