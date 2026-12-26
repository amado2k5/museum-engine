// What the engine may do with a file of the harvest. The class of the ground work says how the ground work read the
// statement of the holder. The engine reads the statement again with its own reader (licence.ts), and the two must agree:
// where they differ, nothing is copied and a person decides. The table is schema/manifest-classes.json; a museum cannot
// change it (docs/engineering/03-data-and-ingest.md, section 5).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENGINE } from '../../lib/paths.ts';
import { schema } from '../../lib/schema.ts';
import { normaliseLicence, type Licence } from './licence.ts';
import type { ManifestLine } from './manifest.ts';

export type Copied = 'yes' | 'data' | 'fonts' | 'no';
export type ClassRow = { engine: string; copied: Copied; reads: string[]; names?: string; names_what?: string; version?: boolean; law?: boolean; own_name?: string };
type Table = { classes: Record<string, ClassRow>; no_known_restrictions: string; closed: Record<string, string> };
export const CLASS_TABLE = JSON.parse(readFileSync(join(ENGINE, 'schema', 'manifest-classes.json'), 'utf8')) as Table;
const NO_KNOWN = new RegExp(CLASS_TABLE.no_known_restrictions, 'iu');
const CLOSED = Object.values(CLASS_TABLE.closed).map((p) => new RegExp(p, 'iu'));

/** What a file is wanted for. */
export type Use = 'picture' | 'text' | 'data' | 'font';
export type Verdict = {
  /** The class of schema/licences.json. */
  cls: string; version?: string; copied: Copied;
  /** Why a person must look at the line. A line with a reason is never copied. */
  look?: string;
};

/** True when a statement closes the work, in any of the languages of the table. */
export const closes = (statement: string): boolean => CLOSED.some((re) => re.test(statement.normalize('NFC')));

/** The class of a line, and whether its file may be copied. `read` and `law` stand open for the tests. */
export function classOfLine(
  line: Pick<ManifestLine, 'license' | 'license_class'>, read: (statement: string) => Licence = normaliseLicence,
  law: boolean = Boolean((schema('licences').classes.official as { law?: string }).law?.trim()),
): Verdict {
  if (line.license_class === 'withdrawn') return { cls: 'withdrawn', copied: 'no' };
  let said = read(line.license);
  const stop = (cls: string, look: string): Verdict => ({ cls, copied: 'no', look });
  // Whatever the class of the line says.
  if (NO_KNOWN.test(line.license) || said.cls === 'no-known-restrictions') return stop('no-known-restrictions', 'the holder knows of no restrictions, which is no licence');
  const row = Object.hasOwn(CLASS_TABLE.classes, line.license_class) ? CLASS_TABLE.classes[line.license_class]! : undefined;
  if (!row) return stop('link-only', `the class "${line.license_class}" is not in schema/manifest-classes.json`);
  // A licence that the reader has no word for: the statement must begin with its name, and the reader must find no doubt and no
  // restriction in the rest. The rest is read with the name of a licence that it knows in the place of this one.
  if (row.own_name && said.cls === 'unknown') {
    const rest = line.license.replace(new RegExp(`^\\s*(?:${row.own_name})`, 'iu'), 'CC BY 4.0 ');
    if (rest !== line.license && read(rest).cls === 'cc-by') said = { cls: row.engine, copy: false };
  }
  if (row.copied !== 'no' && closes(line.license)) return stop('link-only', `the class is "${line.license_class}", and the statement closes the work`);
  if (!row.reads.includes(said.cls)) return stop('link-only', `the class is "${line.license_class}", and the engine reads "${said.cls}" in the statement`);
  if (row.copied === 'no') return { cls: row.engine, copied: 'no' };
  if (row.names && !new RegExp(row.names, 'iu').test(line.license)) return stop('link-only', `the class is "${line.license_class}", and the statement does not name ${row.names_what}`);
  if (row.version && !said.version) return stop('link-only', 'the statement names no version of the licence');
  if (row.law && !law) return stop('link-only', 'the schema of the museum names no law for official works (classes.official.law in schema/licences.json)');
  return { cls: row.engine, ...(said.version ? { version: said.version } : {}), copied: row.copied };
}

/** Whether a file of this verdict may be copied for a use. */
export const mayCopy = (v: Verdict, use: Use): boolean => !v.look && (v.copied === 'yes' ? use !== 'font' : v.copied === 'data' ? use === 'data' : v.copied === 'fonts' ? use === 'font' : false);
