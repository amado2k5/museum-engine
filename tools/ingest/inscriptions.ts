// The importer of inscriptions: one object for each inscription of the open editions, with its text, its date, its place and its edition. Its
// contract is contracts/inscriptions.md. The readers stand in lib/inscriptions-read.ts; this file finds the lines of the harvest, stops
// where something is missing, joins the places, tests the find-spots against the country, and hands the records to the gate.
//
//   museum ingest inscriptions --on <day>       after `places`: a find-spot joins to a place by its number in Pleiades
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENGINE, ROOT } from '../lib/paths.ts';
import { Gate, type ImportRun } from './lib/gate.ts';
import {
  DHARMA_LICENCE, dharmaLicence, EDH_COLUMNS, factsOf, iaphLicence, PALMYRA_COLUMNS, readDharma, readEdh, readIaph, readPalmyra, type Stone, type Words,
} from './lib/inscriptions-read.ts';
import { needColumns, tableRows } from './lib/table.ts';
import type { DateV, Rec, Rel, Src } from './lib/types.ts';
import { readXml } from './lib/inscription-xml.ts';
import { zipFiles } from './lib/zip.ts';
import { outlineOf } from './places.ts';
import type { Importer } from './run.ts';

const V = 1;
const SETTINGS_FILE = 'ingest/inscriptions.json';
const PLACES_FILE = 'ingest/inscription-places.json';
/** How far outside the shape of the country a point may lie: a coast town stands on the line (contract, section 5). */
const NEAR_KM = 5;

type Site = { place: string; pleiades: string };
export type Settings = { off: string[]; sites: Record<string, Site>; holders: Record<string, string>; keep: string[] };
/** The words of a title and the place that a person says they mean, with the source that says so. */
export type PlaceRow = { words: string; place: string; from: string; loc?: string; note?: string };

const PALMYRA = 'zenodo:18934260', IAPH = 'iaph2007', EDH = 'edh', DHARMA = 'dharma';
/** The data sets that the step reads: the name in the settings and in the report, the record of the source, and the class of its licence. */
const SETS = {
  [PALMYRA]: { title: 'Palmyra', source: 'source/palmyra-public-inscriptions', site: true },
  [IAPH]: { title: 'Aphrodisias (IAph)', source: 'source/iaph2007', site: true },
  [EDH]: { title: 'EDH', source: 'source/edh', site: false },
  [DHARMA]: { title: 'DHARMA', source: 'source/dharma-nusantara', site: false },
} as const;
type SetName = keyof typeof SETS;
const NAMES = Object.keys(SETS) as SetName[];

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const ID = (cls: string) => new RegExp(`^${cls}/[a-z0-9]+(?:-[a-z0-9]+)*$`);
/** ingest/inscriptions.json, or a stop that names every fault. */
export function readSettings(text: string): Settings {
  if (!text) throw new Error(`the museum has no ${SETTINGS_FILE} (contracts/inscriptions.md, section 8)`);
  let s: unknown;
  try { s = JSON.parse(text); } catch (e) { throw new Error(`${SETTINGS_FILE}: ${(e as Error).message}`); }
  if (!isObject(s)) throw new Error(`${SETTINGS_FILE} is an object`);
  const faults: string[] = [];
  const unknown = Object.keys(s).filter((k) => !['v', 'about', 'off', 'sites', 'holders', 'keep'].includes(k));
  if (unknown.length) faults.push(`unknown key(s): ${unknown.join(', ')}`);
  if (s.v !== 1) faults.push('"v" is 1');
  const { off = [], sites = {}, holders = {}, keep = [] } = s;
  if (!Array.isArray(off) || off.some((x) => !(NAMES as unknown[]).includes(x))) faults.push(`"off" lists names of ${NAMES.join(', ')}`);
  if (!isObject(sites)) faults.push('"sites" is an object');
  else for (const [k, v] of Object.entries(sites)) {
    if (!Object.hasOwn(SETS, k) || !SETS[k as SetName].site) faults.push(`"sites": ${k} is no data set about one site`);
    else if (!isObject(v) || !ID('place').test(String(v.place)) || !/^\d+$/.test(String(v.pleiades)) || Object.keys(v).length !== 2) faults.push(`"sites": ${k} is { "place": "place/…", "pleiades": "<number>" }`);
  }
  if (!isObject(holders) || Object.entries(holders).some(([k, v]) => !k.trim() || !ID('holder').test(String(v)))) faults.push('"holders" gives the id of a holder for the words of a location');
  if (!Array.isArray(keep) || keep.some((x) => typeof x !== 'string' || !/^HD\d{6}$/.test(x))) faults.push('"keep" lists numbers of EDH ("HD044000")');
  if (faults.length) throw new Error(`${SETTINGS_FILE}:\n  ${faults.join('\n  ')}`);
  return { off, sites, holders, keep } as Settings;
}
/** ingest/inscription-places.json: the places of the titles of DHARMA, written by a person. A museum without the file has none. */
export function readPlaceRows(text: string): PlaceRow[] {
  if (!text) return [];
  let s: unknown;
  try { s = JSON.parse(text); } catch (e) { throw new Error(`${PLACES_FILE}: ${(e as Error).message}`); }
  const rows = isObject(s) && s.v === 1 && Array.isArray(s.places) ? s.places as unknown[] : undefined;
  if (!rows) throw new Error(`${PLACES_FILE} is { "v": 1, "places": [{ "words", "place", "from" }] }`);
  rows.forEach((r, i) => {
    const ok = isObject(r) && typeof r.words === 'string' && r.words.trim().length > 2 && (r.place === 'out' || ID('place').test(String(r.place))) && ID('source').test(String(r.from))
      && [r.loc, r.note].every((x) => x === undefined || typeof x === 'string') && Object.keys(r).every((k) => ['words', 'place', 'from', 'loc', 'note'].includes(k));
    if (!ok) throw new Error(`${PLACES_FILE}: row ${i + 1} is { "words", "place": "place/…" or "out", "from": "source/…", "loc"?, "note"? }: a place without a source is a guess`);
  });
  return rows as PlaceRow[];
}

type Files = { sets: Map<SetName, string[]>; /** Lines of Oracc and eCUT, which no reader reads yet, by their source. */ waiting: Map<string, string[]> };
/** The lines of the harvest that belong to the step. */
function filesOf(run: ImportRun): Files {
  const sets = new Map<SetName, string[]>(NAMES.map((n) => [n, []])), waiting = new Map<string, string[]>();
  for (const part of run.harvest.parts) for (const [path, line] of part.read.lines) {
    if (run.harvest.isWithdrawn(path)) continue;
    const set: SetName | undefined = line.source === 'edh' && path.endsWith('/edh_data_text.csv') ? EDH
      : line.source === 'zenodo' && line.source_id === '18934260/Palmyra_Public_Inscriptions.xlsx' ? PALMYRA
        : line.source === 'iaph2007' && path.endsWith('/IAph2007inscriptionsXML.zip') ? IAPH
          : line.source === 'dharma' && /\/nusantara-epigraphy\/xml\/DHARMA_INSIDENK[^/]+\.xml$/.test(path) ? DHARMA : undefined;
    if (set) sets.get(set)!.push(path);
    else if (/^(?:oracc|ecut)$/.test(line.source) && /(?:^|\/)texts\/oracc\/[^/]+\.zip$/.test(path)) waiting.set(line.source, [...(waiting.get(line.source) ?? []), path]);
  }
  for (const of of [...sets.values(), ...waiting.values()]) of.sort();
  for (const n of [PALMYRA, IAPH, EDH] as const) if (sets.get(n)!.length > 1) throw new Error(`${SETS[n].title}: the harvest has ${sets.get(n)!.length} lines for one table: ${sets.get(n)!.join(', ')}`);
  return { sets, waiting };
}
/** Whether a data set is read in this museum: it has a line, and it is not turned off; one about a site needs its place in the settings. */
const isRead = (set: Settings, name: SetName, files: Files): boolean => files.sets.get(name)!.length > 0 && !set.off.includes(name) && (!SETS[name].site || Object.hasOwn(set.sites, name));
const geoFiles = (): string[] => { const dir = join(ROOT, 'schema', 'geo'); return existsSync(dir) ? readdirSync(dir).filter((f) => /^units-.*\.json$/.test(f)).sort().map((f) => `schema/geo/${f}`) : []; };

// ── The report ────────────────────────────────────────────────────────────────────────────────────────────

/** Counts and lists of one data set. A list that is long stands with its first rows; its head says how many there are. */
class Report {
  static readonly MOST = 200;
  readonly counts = new Map<string, number>();
  readonly #lists = new Map<string, Map<string, number>>();
  count(what: string, n = 1): void { this.counts.set(what, (this.counts.get(what) ?? 0) + n); }
  list(name: string, row: string): void { const of = this.#lists.get(name) ?? new Map<string, number>(); this.#lists.set(name, of.set(row, (of.get(row) ?? 0) + 1)); }
  sections(title: string, out: Map<string, string[]>): void {
    out.set(`${title}: counts`, [...this.counts].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}: ${v}`));
    for (const [name, rows] of [...this.#lists].sort(([a], [b]) => (a < b ? -1 : 1))) {
      const all = [...rows].sort(([a, n], [b, m]) => m - n || (a < b ? -1 : 1)), total = all.reduce((n, [, m]) => n + m, 0);
      out.set(`${title}: ${name} (${total})`, [...all.slice(0, Report.MOST).map(([row, n]) => (n > 1 ? `${row} (${n} times)` : row)), ...(all.length > Report.MOST ? [`and ${all.length - Report.MOST} more`] : [])]);
    }
  }
}

// ── From a stone to a record ──────────────────────────────────────────────────────────────────────────────

type Ctx = {
  run: ImportRun; gate: Gate; settings: Settings; rows: PlaceRow[]; outline: ReturnType<typeof outlineOf>;
  /** The place of a name with its number in Pleiades, asked once for each pair. */
  joined: Map<string, string | undefined>; reports: Map<SetName, Report>; given: Set<string>; used: Set<PlaceRow>;
};
type From = { name: SetName; path: string; url: string; site?: string };

/** The place that EDH names, joined by its number in Pleiades and never by its name alone. */
function placeOf(c: Ctx, s: Stone, path: string, report?: Report): string | undefined {
  const { name, pleiades } = s.place ?? { name: '' };
  if (!name) { report?.count('without the name of a place'); return undefined; }
  if (!pleiades) { report?.list('places that did not join: the edition gives them no number', name); return undefined; }
  const key = `${name}\n${pleiades}`;
  if (!c.joined.has(key)) {
    const id = c.gate.join(`\`object/${s.slug}\``, { name, ext: { pleiades: { id: pleiades, line: path } } }, ['place']);
    // The gate also proposes by a name alone. Here the number decides.
    c.joined.set(key, id && c.run.record(id)?.ext?.pleiades === pleiades ? id : undefined);
  }
  const id = c.joined.get(key);
  if (!id) report?.list('places that did not join: the museum has no place with their number', `${name} (Pleiades ${pleiades})`);
  return id;
}

/** The rows of ingest/inscription-places.json whose words stand in a title, as whole words. */
function rowsIn(rows: readonly PlaceRow[], title: string): PlaceRow[] {
  const found = rows.filter((r) => new RegExp(`(?<![\\p{L}\\p{N}])${r.words.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u').test(title));
  // "Muara Jambi" says more than "Jambi".
  return found.filter((r) => !found.some((o) => o !== r && o.words.length > r.words.length && o.words.includes(r.words)));
}

/** A person whom the edition names by a number of Wikidata, when the museum has that person and a word of the name stands in the text or in the columns of names. */
function personOf(c: Ctx, q: string, row: string): string | undefined {
  const id = c.gate.registry.lookup([`wikidata:${q}`]), rec = id?.startsWith('person/') ? c.run.record(id) : undefined;
  if (!rec) return undefined;
  const plain = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[()[\]{}<>]/g, '').toLowerCase(), text = plain(row);
  const words = [rec.label, ...(rec.names ?? []).map((n) => n.t)].flatMap((n) => plain(n).split(/[^\p{L}]+/u)).filter((w) => /^\p{Script=Latin}{4,}$/u.test(w));
  return words.some((w) => new RegExp(`(?<!\\p{L})${w}`, 'u').test(text)) ? id : undefined;
}

/** One inscription. It says why when no record is written. */
function write(c: Ctx, s: Stone, from: From, row: string): void {
  const report = c.reports.get(from.name)!, { gate, settings } = c;
  for (const [list, of] of s.says) report.list(list, of);
  const rel: Rel[] = [], src: Src[] = [{ id: SETS[from.name].source, loc: s.loc, url: from.url, at: gate.dayOf(from.path) }];
  let geo: [number, number] | undefined;
  const found = (predicate: string, place: string, more: Record<string, unknown> = {}): void => { rel.push([predicate, place, { s: 0, ...more }]); };
  const { spot } = s, doubt = 'doubt' in spot && spot.doubt ? { note: spot.doubt } : {};

  if (from.site) {
    if (spot.is === 'elsewhere') report.list('found at another place than the site: written without a place', `${s.number}: ${spot.words}`);
    else found('found_at', from.site, doubt);
    const at = s.point && c.run.record(from.site)?.geo;
    if (at && s.point && km(at, s.point) > 10) report.list('points that lie far from the site: not used', `${s.number}: ${Math.round(km(at, s.point))} km`);
  } else if (from.name === EDH) {
    const keep = settings.keep.includes(s.loc);
    const away = s.point ? c.outline!.away(...s.point) : undefined, out = away !== undefined && away > NEAR_KM && !keep;
    // The place of a row outside is asked for one line of the report alone: when the museum has it, a person looks whether the point is wrong ("keep").
    const place = spot.is === 'at' || spot.is === 'from' ? placeOf(c, s, from.path, out ? undefined : report) : undefined;
    if (out) {
      report.count('outside the country, not written');
      report.list('outside the country of today, by place', s.place?.name ?? 'no name');
      report.list('outside the country of today, by number', `${s.number}: ${s.place?.name ?? 'no name'}, ${Math.round(away!)} km${place ? `; the museum has the place as \`${place}\`` : ''}`);
      return;
    }
    if (spot.is === 'between') report.list('found between two places: written with the point alone', `${s.number}: ${spot.words}`);
    if (away === undefined && !place) { report.count('without a point and without a joined place, not written'); report.list('without a point and without a joined place, not written', `${s.number}: ${s.place?.name ?? 'no name'}`); return; }
    if (away && !keep) report.count(`up to ${NEAR_KM} km outside the shape of the country, written`);
    if (keep) report.list('kept by the settings: its point is not used', s.number);
    if (place) found(spot.is === 'from' ? 'from_place' : 'found_at', place, doubt);
    else if (s.point && !keep) geo = s.point;
  } else {
    const rows = rowsIn(c.rows, s.place!.name), places = [...new Set(rows.map((r) => r.place))];
    for (const r of rows) c.used.add(r);
    if (places.length === 1 && places[0] === 'out') { report.count('outside the country, not written'); report.list('outside the country, by the table of places', `${s.number}: ${s.place!.name}`); return; }
    if (places.length === 1) {
      const r = rows[0]!, unsure = /said to be|\b(?:probably|perhaps|possibly)\b|\?/i.test(s.place!.name) ? `the edition is not sure: "${s.place!.name}"` : undefined, note = [r.note, unsure].filter(Boolean).join('; ');
      src.push({ id: r.from, ...(r.loc ? { loc: r.loc } : {}) });
      rel.push(['found_at', r.place, { s: 1, ...(note ? { note } : {}) }]);
    } else report.list(places.length ? 'titles with the words of two places: written without a place' : 'titles whose words are in no row of the table of places: written without a place', `${s.number}: ${s.place!.name}`);
  }
  const holder = s.where ? Object.entries(settings.holders).find(([words]) => s.where === words || s.where!.replace(/ \(\d{4}\)\.?$/, '') === words)?.[1] : undefined;
  if (holder) rel.push(['held_by', holder, { s: 0 }]);
  for (const q of s.people) {
    const person = personOf(c, q, row);
    if (person) rel.push(['features', person, { s: 0 }]);
    else report.list('persons with a number of Wikidata that did not join', q);
  }

  const id = gate.registry.mint('object', [s.slug], [`${s.slug.split('-')[0]}:${s.loc}`]);
  if (c.given.has(id)) { report.list('a number that stands twice: the first one is written', s.number); return; }
  c.given.add(id);
  const cited = (d: DateV): DateV => ({ ...d, s: 0 });
  const facts = factsOf(s);
  const rec: Rec = {
    id, kind: 'inscription', label: s.label,
    ...(s.date.start ? { start: cited(s.date.start) } : {}), ...(s.date.end ? { end: cited(s.date.end) } : {}),
    ...(geo ? { geo, geop: 'approx' as const } : {}), ...(rel.length ? { rel } : {}), ...(facts.length ? { facts } : {}),
    ...(Object.keys(s.ext).length ? { ext: s.ext } : {}), src, prov: { by: gate.by, v: V }, imp: 3,
    ...(s.texts.length || geo ? { x: { ...(s.texts.length ? { text: s.texts.map((t) => ({ ...t, s: 0 })) } : {}), ...(geo ? { s: { geo: 0 } } : {}) } } : {}),
  };
  const value = (k: string): string | undefined => facts.find((f) => f.k === k)?.v as string | undefined;
  if (!gate.add(rec, { lines: [[from.path]], words: [{ name: value('object type'), title: s.label, medium: value('material') }] })) return;

  report.count('records');
  report.count(`language: ${s.language}`);
  if (!s.date.start) { report.count(`without a date${s.date.why ? `: ${s.date.why}` : ': the edition gives none'}`); if (s.date.words) report.list('dates that were refused; their words stand as a fact', `${s.number}: ${s.date.words} (${s.date.why})`); } else report.count(`century: ${centuryOf(s.date.start.y)}`);
  if (!rel.some(([p]) => p === 'found_at' || p === 'from_place')) report.count(geo ? 'without a place, with a point' : 'without a place and without a point');
  if (Object.keys(doubt).length && rel.some(([p]) => p === 'found_at' || p === 'from_place')) report.count('with a place and a doubt beside it');
  if (!s.texts.some((t) => t.role !== 'translation')) report.count('without a text');
  if (s.texts.some((t) => t.role === 'translation')) report.count('with a translation');
  if (!s.hasType) report.count('without an object type');
  if (s.signs.includes('[[ ]]')) report.list('texts with words that were erased or struck out', s.number);
}
const centuryOf = (y: number): string => (y > 0 ? `${String(Math.ceil(y / 100)).padStart(2, '0')} CE` : `${String(Math.ceil(-y / 100)).padStart(2, '0')} BCE`);
/** Kilometres between two points, near enough for a test of "far". */
const km = ([a, b]: readonly [number, number], [c, d]: readonly [number, number]): number => Math.hypot(a - c, (b - d) * Math.cos((a * Math.PI) / 180)) * 111.2;

/** Two inscriptions of IAph and DHARMA can bear one title ("Fragment"): then each gets its number. */
function apart(stones: Stone[]): void {
  const n = new Map<string, number>();
  for (const s of stones) n.set(s.label, (n.get(s.label) ?? 0) + 1);
  for (const s of stones) if (n.get(s.label)! > 1) s.label += ` (${s.number})`;
}

export const importer: Importer = {
  v: V,
  inputs({ run, fileText }) {
    const text = fileText(SETTINGS_FILE), settings = readSettings(text), files = filesOf(run);
    return [text, fileText(PLACES_FILE), ...geoFiles().map((f) => fileText(f)), ...[...files.waiting].map(([k, v]) => `${k} ${v.length}`),
      ...NAMES.filter((n) => isRead(settings, n, files)).flatMap((n) => files.sets.get(n)!).map((p) => { const found = run.harvest.find(p)!; return JSON.stringify({ ...found.line, timestamp_utc: undefined, finished: found.state === 'finished' }); })];
  },
  run(run, step) {
    const text = (f: string): string => { const at = join(ROOT, f); return existsSync(at) ? readFileSync(at, 'utf8') : ''; };
    const settings = readSettings(text(SETTINGS_FILE)), rows = readPlaceRows(text(PLACES_FILE));
    const words = JSON.parse(readFileSync(join(ENGINE, 'schema', 'inscriptions.json'), 'utf8')) as Words;
    const files = filesOf(run), read = NAMES.filter((n) => isRead(settings, n, files));

    // What the step needs is asked before anything is read.
    const sources = [...new Set([...read.map((n) => SETS[n].source), ...(read.includes(DHARMA) ? rows.map((r) => r.from) : [])])];
    const lacking = sources.filter((id) => !run.record(id));
    if (lacking.length) throw new Error(`schema/sources.json has no ${lacking.join(', ')}: a record names it as its source`);
    // The files of IAph say CC BY 2.5, and the place that offers them says 4.0: the file wins, so the source must say which licence it is.
    for (const [n, terms] of [[IAPH, 'CC BY 2.5'], [EDH, 'CC BY-SA 4.0'], [DHARMA, 'CC BY-SA 4.0']] as const) if (read.includes(n) && run.record(SETS[n].source)!.x?.terms !== terms) throw new Error(`schema/sources.json: ${SETS[n].source} needs "terms": "${terms}" (contracts/inscriptions.md, section 2)`);
    for (const n of read) if (SETS[n].site) {
      const { place, pleiades } = settings.sites[n]!, rec = run.record(place);
      if (!rec) throw new Error(`${SETTINGS_FILE}: the museum has no ${place} for ${n}`);
      if (rec.ext?.pleiades !== pleiades) throw new Error(`${SETTINGS_FILE}: ${place} does not have the Pleiades number ${pleiades}, so nobody can say that it is the site of ${n}`);
    }
    const outline = read.includes(EDH) ? outlineOf() : undefined;
    if (read.includes(EDH) && !outline) throw new Error('schema/geo/ has no shape of the country (units-….json): nobody can say which find-spots of EDH lie in it');

    const gate = new Gate(run, { by: 'ingest/inscriptions', v: V, step: step.name, shard: 'inscriptions', whole: true });
    gate.want(read.flatMap((n) => files.sets.get(n)!));
    const c: Ctx = { run, gate, settings, rows, outline, joined: new Map(), reports: new Map(read.map((n) => [n, new Report()])), given: new Set(), used: new Set() };

    /** The bytes of a file whose words may be copied. */
    const bytes = (path: string): Buffer | undefined => {
      if (!gate.usable(path)) return undefined;
      if (!gate.licence(path, 'text').copy) { gate.hold(`\`${path}\``, 'not read: its licence does not let its text be copied'); return undefined; }
      const read = gate.look(path);
      // The step gives all its records in each run. When a file that was imported is away, or is not that of its line, its records would go: the step stops, and nothing is changed.
      if (!read && gate.usable(path)) throw new Error(`${path}: its file is away, or is not that of its line, and the museum has records of it. Nothing was changed`);
      return read;
    };

    for (const n of read) {
      const report = c.reports.get(n)!, { url: _none, ...at } = { name: n, url: '', ...(SETS[n].site ? { site: settings.sites[n]!.place } : {}) };
      const stones: { s: Stone; from: From; /** The text and the names of the row. */ row: string }[] = [];
      /** One row or file. What cannot be read is held, and the others go on. */
      const take = (what: string, from: From, make: () => Stone | undefined, row = ''): void => {
        report.count('rows or files');
        try { const s = make(); if (s) stones.push({ s, from, row }); else report.count('without a number, not written'); } catch (e) { report.list('not read', `${what}: ${(e as Error).message}`); gate.hold(`\`${what}\``, `not read: ${(e as Error).message}`); }
      };
      for (const path of files.sets.get(n)!) {
        const b = bytes(path);
        if (!b) continue;
        if (n === EDH) {
          const table = tableRows(path, b);
          needColumns(path, table, EDH_COLUMNS);
          for (const r of table) take(r.hd_nr!, { ...at, path, url: `https://edh.ub.uni-heidelberg.de/edh/inschrift/${r.hd_nr}` }, () => { if (!/^HD\d{6}$/.test(r.hd_nr!)) throw new Error('its number is none of EDH'); return readEdh(r, words); }, ['atext', 'name', 'nomen', 'cognomen'].map((k) => r[k] ?? '').join(' '));
        } else if (n === PALMYRA) {
          const table = tableRows(path, b);
          needColumns(path, table, PALMYRA_COLUMNS);
          table.forEach((r, i) => take(`row ${i + 2}`, { ...at, path, url: 'https://zenodo.org/records/18934260' }, () => {
            const s = readPalmyra(r, words);
            // A row number is no identifier, so the row is listed with what it says.
            if (!s) report.list('rows without a number: no record', `row ${i + 2}: ${[r.object_type, r.Language, r.building_name, r.CIS && `CIS ${r.CIS}`].filter(Boolean).join(', ')}`);
            return s;
          }));
        } else if (n === IAPH) {
          for (const [name, open] of [...zipFiles(b)].filter(([f]) => f.endsWith('.xml')).sort(([a], [z]) => (a < z ? -1 : 1))) take(name, { ...at, path, url: 'http://insaph.kcl.ac.uk/' }, () => {
            const file = open().toString('utf8');
            if (!iaphLicence(file)) throw new Error('it does not state the licence CC BY 2.5 of the edition');
            return readIaph(name.split('/').at(-1)!, file, words);
          });
        } else take(path.split('/').at(-1)!, { ...at, path, url: gate.line(path).source_url }, () => {
          const x = readXml(b.toString('utf8'));
          if (dharmaLicence(x) !== DHARMA_LICENCE) throw new Error('it does not state the licence CC BY-SA 4.0');
          return readDharma(path, x, words);
        });
      }
      if (n === IAPH || n === DHARMA) apart(stones.map((x) => x.s));
      for (const { s, from, row } of stones) write(c, s, from, row);
    }

    const result = gate.finish();
    const sections = new Map<string, string[]>();
    for (const n of read) c.reports.get(n)!.sections(SETS[n].title, sections);
    const held = [
      ...NAMES.filter((n) => files.sets.get(n)!.length && !read.includes(n)).map((n) => `${SETS[n].title}: ${settings.off.includes(n) ? '"off" names it' : `no entry "${n}" in "sites": the step does not know which place it is about`}`),
      ...[...files.waiting].sort(([a], [b]) => (a < b ? -1 : 1)).map(([source, paths]) => `${source}: ${paths.length} archive(s) of cuneiform texts wait for a decision (docs/work-orders/QUESTIONS.md, E-11)`),
    ];
    if (held.length) sections.set('Data sets that are held', held);
    const idle = read.includes(DHARMA) ? rows.filter((r) => !c.used.has(r)) : [];
    if (idle.length) sections.set(`Rows of ${PLACES_FILE} that fit no title`, idle.map((r) => r.words));
    run.report('inscriptions.md', 'Inscriptions: what came in, and what a person must look at', 'Written by the importer of inscriptions (contracts/inscriptions.md, section 9). A word in it is as the edition writes it.', sections);
    return [result];
  },
};
