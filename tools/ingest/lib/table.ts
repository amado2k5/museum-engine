// A table of the harvest as rows with the names of their columns: a table with commas, or the first sheet of an Excel file. An empty cell of
// a sheet is absent from its XML, so a value is found by the letter of its column, never by its position (xlsxSheets in tables.ts). Pure.
import { readCsv } from './holders-read.ts';
import { xlsxSheets } from './tables.ts';

export type Row = Record<string, string>;

/** The rows of the first sheet by the heads of its columns. A head is trimmed ("Medium "), a cell stays as it is. Two columns with one head stop the reading: nobody can say which is meant. */
export function sheetRows(bytes: Buffer): Row[] {
  const [first] = xlsxSheets(bytes);
  if (!first?.length) throw new Error('its first sheet is empty');
  const heads = Array.from(first[0]!, (h) => (h ?? '').trim());
  const twice = heads.find((h, i) => h && heads.indexOf(h) !== i);
  if (twice) throw new Error(`its first sheet has two columns with the head "${twice}"`);
  return first.slice(1).filter((r) => r.some((c) => c?.trim())).map((r) => Object.fromEntries(heads.flatMap((h, i) => (h ? [[h, r[i] ?? '']] : []))));
}

/** The rows of a table by the ending of its name. */
export function tableRows(path: string, bytes: Buffer): Row[] {
  if (path.endsWith('.xlsx')) return sheetRows(bytes);
  if (path.endsWith('.csv')) return readCsv(bytes.toString('utf8'));
  throw new Error(`${path}: no reader for a table of this kind`);
}

/** Stops when a table has not the columns that its reader asks for: a missing column would read as an empty cell in each row. */
export function needColumns(path: string, rows: readonly Row[], columns: readonly string[]): void {
  const lacking = rows.length ? columns.filter((c) => !Object.hasOwn(rows[0]!, c)) : ['any row'];
  if (lacking.length) throw new Error(`${path} has no ${lacking.join(', ')}: its form has changed, and nothing of it is read`);
}
