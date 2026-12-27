// What the engine may do with a file of the harvest. The class of the ground work says how the ground work read the
// statement of the holder. The engine reads the statement again with its own reader (licence.ts), and the two must agree:
// where they differ, nothing is copied and a person decides. The table is schema/manifest-classes.json; a museum cannot
// change it (docs/engineering/03-data-and-ingest.md, section 5).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENGINE } from '../../lib/paths.ts';
import { schema } from '../../lib/schema.ts';
import { bareIgo, normaliseLicence, type Licence } from './licence.ts';
import type { ManifestLine } from './manifest.ts';
import type { PdReason } from './pd-reason.ts';
import { closes, foldStatement, pattern } from './statement.ts';

export { closes, foldStatement };

export type Copied = 'yes' | 'data' | 'fonts' | 'no';
export type ClassRow = { engine: string; copied: Copied; reads: string[]; names?: string; names_what?: string; version?: boolean; law?: boolean; own_name?: string };
type Table = { classes: Record<string, ClassRow>; no_known_restrictions: string; metadata: string; not_the_picture: string; denied: string; closed: Record<string, string> };
export const CLASS_TABLE = JSON.parse(readFileSync(join(ENGINE, 'schema', 'manifest-classes.json'), 'utf8')) as Table;

/** The notice that the licence of Copernicus asks for, letter for letter (contracts/maps.md, section 3.0). */
const NOTICE = (JSON.parse(readFileSync(join(ENGINE, 'schema', 'copernicus-notice.json'), 'utf8')) as { notice: string }).notice;
/** What the lines of Copernicus say of its licence, letter for letter. Its articles 4 and 5 allow every use (contracts/maps.md, section 3.1), so these words limit nothing. */
const COPERNICUS_USE = 'any use incl. commercial and derivatives';
const NO_KNOWN = pattern(CLASS_TABLE.no_known_restrictions);
const METADATA = pattern(CLASS_TABLE.metadata);
/** The statement clears a text, or a work, and names the picture as something else ("CC0 1.0 for texts; photographs © the artist"). */
const NOT_THE_PICTURE = pattern(CLASS_TABLE.not_the_picture);
const DENIED = pattern(CLASS_TABLE.denied);

/** The scans of printed maps of the University of Texas: the maker of the map decides (contracts/maps.md, section 7a). */
const PCL = JSON.parse(readFileSync(join(ENGINE, 'schema', 'pcl-maps.json'), 'utf8')) as { source: string; folder: string; maker_after: string; agencies: string[]; historical: string; closed: Record<string, string> };
const PCL_AGENCY = new RegExp(`(?<![\\p{L}\\p{N}])(?:${PCL.agencies.map((a) => a.replace(/[.]/g, '\\.')).join('|')})(?![\\p{L}\\p{N}])`, 'u');

/** The first of the five tests of section 7a that a scan fails; undefined when it passes them all. */
function pclFault(line: Pick<ManifestLine, 'license' | 'license_class' | 'local_path'>): string | undefined {
  const series = line.local_path.startsWith(PCL.folder) && line.local_path.slice(PCL.folder.length).includes('/') ? line.local_path.slice(PCL.folder.length).split('/')[0]! : undefined;
  if (line.license_class !== 'us-gov') return `the class is "${line.license_class}", and only a map of an agency of the United States is accepted`;
  if (series === undefined) return `the file does not lie in a folder of a series under ${PCL.folder}`;
  if (series === PCL.historical) return 'the series "historical" waits until a person has looked at the sheet';
  const at = line.license.indexOf(PCL.maker_after);
  const maker = at < 0 ? '' : line.license.slice(at + PCL.maker_after.length);
  const named = maker.indexOf('Producer:');
  if (named < 0) return 'the line does not say who made the map ("Producer:")';
  if (!PCL_AGENCY.test(maker.slice(named + 'Producer:'.length))) return 'the maker that the line names is no agency of the United States of the list';
  if (/reproduced\s+by/iu.test(maker)) return 'the map is "reproduced by" an agency, so another survey made it';
  if (Object.hasOwn(PCL.closed, series)) return `the series "${series}" is closed: ${PCL.closed[series]}`;
  // No sixth test, but the rule of every line: what is said of this map itself must not close it.
  if (closes(maker)) return 'what the line says after the maker closes the map';
  return undefined;
}

/** What a file is wanted for. */
export type Use = 'picture' | 'text' | 'data' | 'font';
export type Verdict = {
  /** The class of schema/licences.json. */
  cls: string; version?: string; copied: Copied;
  /** Why a person must look at the line. A line with a reason is never copied. */
  look?: string;
  /** What sort of doubt it is, for the report. */
  sort?: Doubt;
  /** The statement speaks of the metadata, the data or the record: what it says of the picture is not certain. */
  metadata?: boolean;
};
export type Doubt = 'no known restrictions' | 'public domain without a reason' | 'a licence of the metadata' | 'the class and the statement disagree' | 'the statement closes the work' | 'a class that the engine does not know' | 'a detail is missing' | 'IGO licence without a version' | 'a scan of a printed map';

/**
 * The class of a line, and whether its file may be copied. `read` and `law` stand open for the tests. `named` is the reason of the public domain that a sidecar of
 * Wikimedia Commons names (pd-reason.ts): with it a line of the class `pd` passes the test that its own statement names one. Every other test stays.
 */
export function classOfLine(
  line: Pick<ManifestLine, 'license' | 'license_class'> & Partial<Pick<ManifestLine, 'source' | 'local_path'>>, read: (statement: string) => Licence = normaliseLicence,
  law: boolean = Boolean((schema('licences').classes.official as { law?: string }).law?.trim()), named?: PdReason,
): Verdict {
  if (line.license_class === 'withdrawn') return { cls: 'withdrawn', copied: 'no' };
  // Copernicus asks for a notice with the words "all rights reserved". Once, letter for letter and in this class alone they close nothing: the rest is read as ever.
  if (line.license_class === 'copernicus') {
    if (!line.license.includes(NOTICE)) return { cls: 'link-only', copied: 'no', look: 'the notice of Copernicus is missing or changed', sort: 'a detail is missing' };
    line = { ...line, license: line.license.replace(NOTICE, ' notice ').replace(COPERNICUS_USE, 'any use') };
  }
  let said = read(line.license);
  const folded = foldStatement(line.license);
  const metadata = METADATA.test(folded) || NOT_THE_PICTURE.test(folded) ? { metadata: true } : {};
  const stop = (sort: Doubt, look: string, cls = 'link-only'): Verdict => ({ cls, copied: 'no', look, sort, ...metadata });
  // The library's own words are the same for every scan and close it. The founder accepted the series of the agencies of the United States, by their maker.
  if (line.source === PCL.source && (line.license_class === 'us-gov' || line.license_class === 'pd')) {
    const fault = pclFault({ ...line, local_path: line.local_path ?? '' });
    return fault ? stop('a scan of a printed map', `a scan of the University of Texas: ${fault}`) : { cls: 'us-gov', copied: 'yes', ...metadata };
  }
  // Whatever the class of the line says.
  if (NO_KNOWN.test(folded) || said.cls === 'no-known-restrictions') return stop('no known restrictions', 'the holder knows of no restrictions, which is no licence', 'no-known-restrictions');
  const row = Object.hasOwn(CLASS_TABLE.classes, line.license_class) ? CLASS_TABLE.classes[line.license_class]! : undefined;
  if (!row) return stop('a class that the engine does not know', `the class "${line.license_class}" is not in schema/manifest-classes.json`);
  // It names no licence, so it is read as the class `unknown`: facts and a link. No person has to look, and the report counts it.
  if (said.cls === 'unknown' && row.reads.some((r) => r === 'cc-by' || r === 'cc-by-sa' || r === 'unknown') && !closes(line.license) && !DENIED.test(folded) && bareIgo(line.license)) {
    return { cls: 'link-only', copied: 'no', sort: 'IGO licence without a version', ...metadata };
  }
  // A licence that the reader has no word for: the statement must begin with its name, and the reader must find no doubt and no
  // restriction in the rest. The rest is read with the name of a licence that it knows in the place of this one.
  if (row.own_name && said.cls === 'unknown') {
    const rest = line.license.replace(new RegExp(`^\\s*(?:${row.own_name})`, 'iu'), 'CC BY 4.0 ');
    if (rest !== line.license && read(rest).cls === 'cc-by') said = { cls: row.engine, copy: false };
  }
  if (row.copied !== 'no' && closes(line.license)) return stop('the statement closes the work', `the class is "${line.license_class}", and the statement closes the work`);
  if (row.copied !== 'no' && DENIED.test(folded.replace(/\bu\. ?s\.?(?= )/g, 'us'))) return stop('the class and the statement disagree', `the class is "${line.license_class}", and the statement denies what would make the work free`);
  if (!row.reads.includes(said.cls)) return stop('the class and the statement disagree', `the class is "${line.license_class}", and the engine reads "${said.cls}" in the statement`);
  if (row.copied === 'no') return { cls: row.engine, copied: 'no', ...metadata };
  // An address and a number are no reason: the class pd needs words.
  const reason = row.engine === 'pd' && line.license_class === 'pd' ? line.license.replace(/https?:\/\/\S+/gi, ' ') : line.license;
  const wordless = row.engine === 'pd' && line.license_class === 'pd' && !/\p{L}{2,}/u.test(reason.replace(/public ?domain|domaine public|\b(?:the|in|is|work|image)\b/giu, ' '));
  if (row.names && !(named && line.license_class === 'pd') && (wordless || !new RegExp(row.names, 'iu').test(reason))) return stop(row.engine === 'pd' ? 'public domain without a reason' : 'a detail is missing', `the class is "${line.license_class}", and the statement does not name ${row.names_what}`);
  if (row.version && !said.version) return stop('a detail is missing', 'the statement names no version of the licence');
  if (row.law && !law) return stop('a detail is missing', 'the schema of the museum names no law for official works (classes.official.law in schema/licences.json)');
  return { cls: row.engine, ...(said.version ? { version: said.version } : {}), copied: row.copied, ...metadata };
}

/**
 * A line of a link-only class (`unknown`, `read-only`) gives facts and a link: identifiers, dates, numbers, names. Nothing of its file is
 * copied. Holds also where its statement reads as open, because the class is the narrower of the two; not for "no known restrictions".
 * A line whose statement names an IGO licence without a version is read as `unknown`, whatever its class says.
 */
export const linkOnly = (line: Pick<ManifestLine, 'license_class'>, v: Verdict): boolean =>
  v.cls === 'link-only' && v.copied === 'no' && (v.sort === 'IGO licence without a version'
    || (Object.hasOwn(CLASS_TABLE.classes, line.license_class) && CLASS_TABLE.classes[line.license_class]!.engine === 'link-only'));

/** Whether a file of this verdict may be copied for a use. A statement on the metadata never lets a picture through. */
export const mayCopy = (v: Verdict, use: Use): boolean => !v.look && !(use === 'picture' && v.metadata) && (v.copied === 'yes' ? use !== 'font' : v.copied === 'data' ? use === 'data' : v.copied === 'fonts' ? use === 'font' : false);
