// What the engine may do with a file of the harvest. The class of the ground work says how the ground work read the
// statement of the holder. The engine reads the statement again with its own reader (licence.ts), and the two must agree:
// where they differ, nothing is copied and a person decides. The table is schema/manifest-classes.json; a museum cannot
// change it (docs/engineering/03-data-and-ingest.md, section 5).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENGINE } from '../../lib/paths.ts';
import { schema } from '../../lib/schema.ts';
import { bareIgo, normaliseLicence, type Licence } from './licence.ts';
import { mapRules, noteOfScan, type MapRules } from './map-notes.ts';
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
/**
 * The whole statement of a line of Copernicus, in the two forms that the harvests have (GLO-30 and GLO-90). Its licence allows every use, in articles 4 and 5
 * (contracts/maps.md, section 3.1), so "any use incl. commercial and derivatives" limits nothing; but only as the statement on use of such a line, and never as a
 * piece of another sentence.
 */
const COPERNICUS_USE = 'any use incl. commercial and derivatives';
const literal = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const COPERNICUS_LINE = new RegExp(`^Copernicus DEM GLO-(30|90) licence \\((?:(?:free of charge|worldwide|free, with attribution|any use(?: incl\\. commercial and derivatives)?)(?:, (?=\\w)|(?=;)))+; required credit: '(?:produced using Copernicus WorldDEM™-\\1 )?${literal(NOTICE)}'\\)(?:; copy on the AWS Open Data Registry bucket copernicus-dem-\\1m)?$`, 'u');
/** The names of the two sets that the museums may use. EEA-10 is another set, under another licence. */
const COPERNICUS_SET = /^Copernicus DEM GLO-(?:30|90) licence\b/;
const NO_KNOWN = pattern(CLASS_TABLE.no_known_restrictions);
const METADATA = pattern(CLASS_TABLE.metadata);
/** The statement clears a text, or a work, and names the picture as something else ("CC0 1.0 for texts; photographs © the artist"). */
const NOT_THE_PICTURE = pattern(CLASS_TABLE.not_the_picture);
const DENIED = pattern(CLASS_TABLE.denied);

/** The scans of printed maps of the University of Texas: the maker of the map decides (contracts/maps.md, section 7a). */
const PCL = JSON.parse(readFileSync(join(ENGINE, 'schema', 'pcl-maps.json'), 'utf8')) as { sources: string[]; host: string; folder: string; library: string; agencies: string[]; with_the_work: string[]; after_the_maker: string[]; historical: string; closed: Record<string, string> };
const AGENCY = `(?:${PCL.agencies.map(literal).join('|')})`;
const PCL_AGENCY = new RegExp(`(?<![\\p{L}\\p{N}])${AGENCY}(?![\\p{L}\\p{N}])`, 'u');
/** "Producer: <agency>, <title> (U.S. government work)." and nothing else but the words of the list. */
const PCL_MAKER = new RegExp(`^\\. Producer: (?:U\\.S\\. )?${AGENCY}(?: / (?:U\\.S\\. )?${AGENCY})?(?: Aerospace Center)?(?:, (?<title>.+?))? \\(U\\.S\\. government work(?:; (?:${PCL.with_the_work.map(literal).join('|')}))?\\)(?:\\.(?: Sheet [A-Z]-\\d\\d [A-Z]\\.)?|${PCL.after_the_maker.map(literal).join('|')})$`, 'u');
/** Words that no title of such a map needs. Each may name another owner, another maker, or a doubt: a person reads the line. */
const PCL_DOUBT = /[©®™]|\(c\)|\b(?:copyright\w*|copr|licen[cs]\w*|rights?|reserved|permi\w+|restrict\w*|prohibit\w*|proprietary|unknown|unclear|uncertain|unsure|not|non|no|only|without|cc|by|from|after|courtesy|odbl|gfdl|nc|nd|sa|cop(?:y|ied|ying)|read|reprint\w*|reproduc\w*|distribut\w*|publish\w*|print(?:ed|er)|issued|supplied|based|base map|producer|crown|survey of|war office|ordnance)\b/iu;

/** The first of the five tests of section 7a that a scan fails; undefined when it passes them all. */
function pclFault(line: Pick<ManifestLine, 'license' | 'license_class' | 'local_path'>): string | undefined {
  const series = line.local_path.startsWith(PCL.folder) && line.local_path.slice(PCL.folder.length).includes('/') ? line.local_path.slice(PCL.folder.length).split('/')[0]! : undefined;
  if (line.license_class !== 'us-gov') return `the class is "${line.license_class}", and only a map of an agency of the United States is accepted`;
  if (series === undefined) return `the file does not lie in a folder of a series under ${PCL.folder}`;
  if (series === PCL.historical) return 'the series "historical" waits until a person has looked at the sheet';
  const maker = makerOf(line);
  const named = maker.indexOf('Producer:');
  if (named < 0) return 'the line does not say who made the map ("Producer:")';
  if (!line.license.startsWith(PCL.library)) return 'the statement of the library is not the one that was read and accepted';
  if (!PCL_AGENCY.test(maker.slice(named + 'Producer:'.length))) return 'the maker that the line names is no agency of the United States of the list';
  if (/reproduced\s+by/iu.test(maker)) return 'the map is "reproduced by" an agency, so another survey made it';
  if (Object.hasOwn(PCL.closed, series)) return `the series "${series}" is closed: ${PCL.closed[series]}`;
  // No sixth test, but the rule of every line: what is said of this map itself must be clear. What is unclear is closed.
  if (closes(maker)) return 'what the line says after the maker closes the map';
  const form = PCL_MAKER.exec(maker);
  if (!form) return 'the agency does not stand directly after "Producer:", or the line says more than the maker, the title and "U.S. government work": a person reads it';
  const title = form.groups!.title ?? '';
  if (PCL_DOUBT.test(title) || normaliseLicence(title).cls !== 'unknown') return 'the title of the map holds words on rights or on another maker: a person reads it';
  return undefined;
}

/** Whether a line is a scan of that library: by the name of its source, and by its address, because a harvest may give the source another name. */
export const ofTheLibrary = (line: Partial<Pick<ManifestLine, 'source' | 'source_url'>>): boolean => PCL.sources.includes(line.source ?? '')
  || new RegExp(`^https?://(?:[^/]+\\.)?${literal(PCL.host)}(?:[:/]|$)`, 'i').test(line.source_url ?? '');

/** What a line says of the maker: the words after the statement of the library, which ends with its credit. */
const makerOf = (line: Pick<ManifestLine, 'license'>): string => {
  const end = PCL.library.slice(PCL.library.lastIndexOf('credit '));
  const at = line.license.indexOf(end);
  return at < 0 ? '' : line.license.slice(at + end.length);
};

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
  /** The note of the museum that stands with this map wherever it is shown (contracts/maps.md, section 7b). */
  note?: string;
};
export type Doubt = 'no known restrictions' | 'public domain without a reason' | 'a licence of the metadata' | 'the class and the statement disagree' | 'the statement closes the work' | 'a class that the engine does not know' | 'a detail is missing' | 'IGO licence without a version' | 'a scan of a printed map' | 'a map that needs a note';

/**
 * The class of a line, and whether its file may be copied. `read`, `law` and `maps` stand open for the tests. `named` is the reason of the public domain that a sidecar of
 * Wikimedia Commons names (pd-reason.ts): with it a line of the class `pd` passes the test that its own statement names one. Every other test stays.
 */
export function classOfLine(
  line: Pick<ManifestLine, 'license' | 'license_class'> & Partial<Pick<ManifestLine, 'source' | 'source_url' | 'local_path'>>, read: (statement: string) => Licence = normaliseLicence,
  law: boolean = Boolean((schema('licences').classes.official as { law?: string }).law?.trim()), named?: PdReason,
  maps: () => MapRules = mapRules,
): Verdict {
  if (line.license_class === 'withdrawn') return { cls: 'withdrawn', copied: 'no' };
  // Copernicus asks for a notice with the words "all rights reserved". Once, letter for letter and in this class alone they close nothing: the rest is read as ever.
  if (line.license_class === 'copernicus') {
    if (!line.license.includes(NOTICE)) return { cls: 'link-only', copied: 'no', look: 'the notice of Copernicus is missing or changed', sort: 'a detail is missing' };
    if (!COPERNICUS_SET.test(line.license)) return { cls: 'link-only', copied: 'no', look: 'the statement does not begin with the name of GLO-30 or GLO-90, the two sets that may be used', sort: 'the class and the statement disagree' };
    if (!COPERNICUS_LINE.test(line.license)) return { cls: 'link-only', copied: 'no', look: 'the statement on use is none of those that were read and accepted', sort: 'the class and the statement disagree' };
    line = { ...line, license: line.license.replace(COPERNICUS_USE, 'any use').replace(NOTICE, ' notice ') };
  }
  let said = read(line.license);
  const folded = foldStatement(line.license);
  const metadata = METADATA.test(folded) || NOT_THE_PICTURE.test(folded) ? { metadata: true } : {};
  const stop = (sort: Doubt, look: string, cls = 'link-only'): Verdict => ({ cls, copied: 'no', look, sort, ...metadata });
  // The library's own words are the same for every scan and close it. The founder accepted the series of the agencies of the United States, by their maker.
  if (ofTheLibrary(line) && (line.license_class === 'us-gov' || line.license_class === 'pd')) {
    const fault = pclFault({ ...line, local_path: line.local_path ?? '' });
    if (fault) return stop('a scan of a printed map', `a scan of the University of Texas: ${fault}`);
    const said = noteOfScan({ license: line.license, local_path: line.local_path ?? '' }, makerOf(line), maps());
    if (said && 'waits' in said) return stop('a map that needs a note', `a scan of the University of Texas: ${said.waits}`);
    return { cls: 'us-gov', copied: 'yes', ...(said ? { note: said.note } : {}), ...metadata };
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
