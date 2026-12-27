// The reports of an import. A report lies in the repository, which is public, so no row of one may name a listed organisation: every
// row goes through `safeRow`, the same reading as the check `safety`. What was held back is said in a file outside every repository.
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { entriesOf } from '../../check/hard-block.ts';
import { ENGINE, ROOT, WORK } from '../../lib/paths.ts';
import { redact } from '../../safety/blocked.ts';

const one = (s: string): string => s.replace(/\s+/g, ' ').trim();
/** The entries that a row names. What stands in quotes is read as a title too, and what looks like a path or an id as an id. */
function entriesOfRow(row: string): number[] {
  const quoted = [...row.matchAll(/["“]([^"”]+)["”]/g)].map((m) => m[1]!);
  const paths = (row.match(/[^\s`"“”(),;]+/g) ?? []).filter((w) => /[/_-]/.test(w)).flatMap((w) => [w, ...w.split('/')]).filter(Boolean);
  return entriesOf([row, ...quoted.map((title) => ({ title, url: 'x' })), ...paths.map((id) => ({ id: id.replace(/[:.]+$/, '') }))]);
}
export type HeldRow = { report: string; entries: number[]; row: string };

/** The one way of a row into a report of the repository. A row that the hard block catches is replaced, and `held` hears of it. */
export function safeRow(row: string, report: string, held: (h: HeldRow) => void): string {
  const text = one(row);
  const entries = entriesOfRow(text);
  if (!entries.length) return text;
  // Also outside the repository no name is written: the row stands there with the number in the place of the name, or as its hash.
  const said = redact(text);
  held({ report, entries, row: entriesOfRow(said).length ? `sha256 ${createHash('sha256').update(text).digest('hex')}` : said });
  return `a line that the content-safety rule holds back (entry ${entries.join(', ')})`;
}

/** The sections of a report by their names. */
function sectionsOf(file: string): Map<string, string[]> {
  const sections = new Map<string, string[]>();
  let at: string[] | undefined;
  if (existsSync(file)) for (const l of readFileSync(file, 'utf8').split('\n')) {
    const name = /^## (.+)$/.exec(l)?.[1];
    if (name) { at = []; sections.set(name, at); } else if (l.startsWith('- ')) { if (!at) { at = []; sections.set('', at); } at.push(l.slice(2)); }
  }
  return sections;
}

export type Report = {
  file: string; title: string; about?: string;
  /** The rows by section; '' is a report without sections. */
  rows: ReadonlyMap<string, readonly string[]>;
  /** The order of the sections. A section that is not in it goes; without it every section stays. */
  order?: readonly string[];
  /** Keep the rows that are there and add the new ones, instead of replacing the section. */
  add?: boolean;
  /** With `add`: how many records went of which nothing is said. One row of the file gives the sum, whatever run and step added to it. */
  left?: number;
  /** Keep the order of the rows. */
  asGiven?: boolean;
};
/** Writes one report. A section that no step wrote in this run keeps its rows. */
const LEFT = /^(\d+) record\(s\) left the museum, and nothing more is said of them; at their addresses nothing stands$/;
export function writeReport({ file, title, about, rows, order, add, left = 0, asGiven }: Report, held: (h: HeldRow) => void): void {
  const sections = sectionsOf(file);
  for (const [name, fresh] of rows) sections.set(name, [...(add ? sections.get(name) ?? [] : []), ...fresh]);
  if (left) {
    const old = sections.get('') ?? [];
    const sum = old.reduce((n, r) => n + Number(LEFT.exec(r)?.[1] ?? 0), left);
    sections.set('', [...old.filter((r) => !LEFT.test(r)), `${sum} record(s) left the museum, and nothing more is said of them; at their addresses nothing stands`]);
  }
  const names = (order?.length ? order : [...sections.keys()]).filter((s) => sections.get(s)?.length);
  if (!existsSync(file) && !names.length) return;
  const body = names.map((s) => {
    const clean = [...new Set(sections.get(s)!.map((r) => safeRow(r, basename(file), held)))];
    return `${s ? `\n## ${s}\n` : ''}\n${(asGiven || add ? clean : clean.sort()).map((r) => `- ${r}\n`).join('')}`;
  }).join('');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `# ${title}\n${about ? `\n${about}\n` : ''}${body || '\nNothing.\n'}`);
}

/** Stops when a file lies in the museum or in the engine, or in any repository. */
export function outsideRepository(file: string): void {
  let dir = dirname(resolve(file));
  if (!existsSync(dir)) throw new Error(`${dir} is no folder`);
  dir = realpathSync(dir);
  for (const root of [ROOT, ENGINE].map((r) => realpathSync(r))) if (dir === root || dir.startsWith(root + sep)) throw new Error(`the report of blocked lines stays out of the repository: ${file} lies in ${root}`);
  for (let d = dir; ; d = dirname(d)) {
    if (existsSync(join(d, '.git'))) throw new Error(`the report of blocked lines stays out of every repository: ${file} lies in ${d}`);
    if (d === dirname(d)) return;
  }
}

/** Where the counts are kept when nobody names a file: the work folder of the museum. */
export const BLOCKED_FILE = join(WORK, 'ingest', 'blocked.json');
/** What the private lists held back in a step: the number of the item, or the id of a record that only shares a name, and why. */
export type PrivateRow = { item: string; why: string };
type Blocked = { steps: Record<string, Record<string, number>>; rows: HeldRow[]; private: Record<string, PrivateRow[]>; look: Record<string, string[]> };
const readBlocked = (file: string): Blocked => { const b = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as Partial<Blocked> : {}; return { steps: b.steps ?? {}, rows: b.rows ?? [], private: b.private ?? {}, look: b.look ?? {} }; };
/** How many records the private lists hold back, in all steps and lists together: what this run found, and for a step that did not run what is kept outside the repository. */
export function privateCount(steps: ReadonlyMap<string, readonly PrivateRow[]>, all: readonly string[], asked?: string): number {
  const kept: Record<string, readonly PrivateRow[]> = Object.assign({}, ...[BLOCKED_FILE, ...(asked ? [resolve(asked)] : [])].map((f) => readBlocked(f).private));
  for (const [step, rows] of steps) kept[step] = rows;
  return new Set(Object.entries(kept).flatMap(([step, rows]) => (all.length && !all.includes(step) ? [] : rows.map((r) => r.item)))).size;
}
/** Where `museum private:check` writes the places that it found. */
export const PRIVATE_PLACES = join(WORK, 'ingest', 'private-places.json');
/** Writes them outside every repository. False: there is no such place. */
export function keepPlaces(places: readonly object[]): boolean {
  try { mkdirSync(dirname(PRIVATE_PLACES), { recursive: true }); outsideRepository(PRIVATE_PLACES); } catch { return false; }
  writeFileSync(PRIVATE_PLACES, JSON.stringify({ v: 1, about: 'Where a Wikidata number of a private list stands in the museum. Never copy anything of this file into a repository.', places }, null, 1) + '\n');
  return true;
}
/**
 * Keeps the counts of what the hard block held at the door, by step and by the number of the entry, and the rows that a report left
 * out. It never says a name. A run that names no file keeps them in the work folder, and the next one that names a file gives all.
 * False: they could be kept nowhere.
 */
export function keepBlocked(on: string, steps: ReadonlyMap<string, ReadonlyMap<number, ReadonlySet<string>>>, rows: readonly HeldRow[], asked?: string, hidden: ReadonlyMap<string, readonly PrivateRow[]> = new Map(), touched: ReadonlyMap<string, ReadonlySet<string>> = new Map()): boolean {
  let own = true;
  try { mkdirSync(dirname(BLOCKED_FILE), { recursive: true }); outsideRepository(BLOCKED_FILE); } catch { own = false; }
  const files = [...(own ? [BLOCKED_FILE] : []), ...(asked ? [resolve(asked)] : [])];
  if (!files.length) return false;
  const all = files.map(readBlocked);
  const counts = Object.assign({}, ...all.map((b) => b.steps)) as Blocked['steps'];
  for (const [step, of] of steps) counts[step] = Object.fromEntries([...of].sort((a, b) => a[0] - b[0]).map(([n, what]) => [String(n), what.size]));
  const privately = Object.assign({}, ...all.map((b) => b.private)) as Blocked['private'];
  for (const [step, of] of hidden) privately[step] = [...new Map(of.map((r) => [r.item, r])).values()].sort((a, b) => (a.item < b.item ? -1 : 1));
  const look = Object.assign({}, ...all.map((b) => b.look)) as Blocked['look'];
  for (const [step, of] of touched) look[step] = [...new Set([...(look[step] ?? []), ...of])].sort();
  const held = new Map([...all.flatMap((b) => b.rows), ...rows].map((r) => [JSON.stringify(r), r]));
  const text = JSON.stringify({ v: 1, on, about: 'How many lines and records the content-safety rule held back, by step and by the number of the entry in the list, and the rows that a report left out, without the names. "private" is what the private lists held back: the number of the item, or the id of a record that shares a name. "look" are the records that lost a connection to one of them: a person reads their titles and texts for the name.', steps: counts, private: privately, look, rows: [...held.values()] }, null, 1) + '\n';
  for (const f of files) writeFileSync(f, text);
  return true;
}
