// The importer of museum objects: the open data of twelve holders as records of the class `object`, each with its pictures. An object is
// filed by the place it comes from, never by the city of its holder, and the importer decides that again from the holder's own fields.
// Its contract is contracts/objects.md. It decides nothing that the gate decides: licences, flags, joins and the ledger are lib/gate.ts's.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { modernDeadWord } from '../check/depiction-modern.ts';
import { sourcesOfHost } from '../lib/holder-sources.ts';
import { ROOT } from '../lib/paths.ts';
import { museumSchema, schema } from '../lib/schema.ts';
import { siSlug } from '../media/lib/originals.ts';
import { chapterForYear, yearText } from './lib/chronology.ts';
import { capCoins, capOf, type Coin } from './lib/coin-cap.ts';
import { placesProblems, wordPattern } from './lib/commons-places.ts';
import { englishTitle } from './lib/english-titles.ts';
import { fixesFile, type HolderRelations } from './lib/fixes.ts';
import { flagsFor } from './lib/flags.ts';
import { Gate, type ImportRun } from './lib/gate.ts';
import { LEDGER } from './lib/harvest.ts';
import { holderDate, holderDates, type HolderDate } from './lib/holder-date.ts';
import { claimWord, holderWords } from './lib/holder-words.ts';
import {
  berlinMint, readAic, readBerlin, readCleveland, readCsv, readMet, readMia, readNga, readPenn, readPrinceton, readRijksmuseum,
  readSmithsonian, readWalters, readWellcome, type Fact, type HolderObject, type Where,
} from './lib/holders-read.ts';
import { readLedger } from './lib/ledger.ts';
import { asksMore } from './lib/licence.ts';
import type { ManifestLine } from './lib/manifest.ts';
import { importanceByRule, Importance } from './lib/object-importance.ts';
import { objectKind } from './lib/object-kind.ts';
import { DOUBT, NEAR, objectOrigin, type Decided, type OriginSettings, type PlaceRow } from './lib/object-origin.ts';
import { licenceFact, pictureBarred, pictureCredit, pictureFile, pictureText } from './lib/picture.ts';
import { slugify } from './lib/slug.ts';
import type { Rec, Rel } from './lib/types.ts';
import type { Importer } from './run.ts';

const V = 1;
const SETTINGS_FILE = 'ingest/objects.json';

type Holder = {
  /** The part of an id before the first hyphen; the key in `ext`. */
  prefix: string; ext: string;
  /** The record of the holder; of the Smithsonian there is one for each unit. */
  record?: string;
  /** The host by which the museum's source of the holder is looked up where no row of schema/holders.json names it. */
  host: string;
};
/** Section 5 of the contract. The id of a source is the museum's own, so none stands here. */
const HOLDERS: Record<string, Holder> = {
  met: { prefix: 'met', ext: 'met', record: 'holder/metropolitan-museum-of-art', host: 'metmuseum.org' },
  cleveland: { prefix: 'cleveland', ext: 'cleveland', record: 'holder/cleveland-museum-of-art', host: 'clevelandart.org' },
  rijksmuseum: { prefix: 'rijksmuseum', ext: 'rijksmuseum', record: 'holder/rijksmuseum', host: 'rijksmuseum.nl' },
  'berlin-muenzkabinett': { prefix: 'berlin', ext: 'berlin', record: 'holder/muenzkabinett-berlin', host: 'ikmk.smb.museum' },
  princeton: { prefix: 'princeton', ext: 'princeton', record: 'holder/princeton-university-art-museum', host: 'artmuseum.princeton.edu' },
  walters: { prefix: 'walters', ext: 'walters', record: 'holder/walters-art-museum', host: 'thewalters.org' },
  aic: { prefix: 'aic', ext: 'aic', record: 'holder/art-institute-of-chicago', host: 'artic.edu' },
  mia: { prefix: 'mia', ext: 'mia', record: 'holder/minneapolis-institute-of-art', host: 'artsmia.org' },
  nga: { prefix: 'nga', ext: 'nga', record: 'holder/national-gallery-of-art', host: 'nga.gov' },
  smithsonian: { prefix: 'si', ext: 'si', host: 'si.edu' },
  'penn-museum': { prefix: 'penn', ext: 'penn', record: 'holder/penn-museum', host: 'penn.museum' },
  wellcome: { prefix: 'wellcome', ext: 'wellcome', record: 'holder/wellcome-collection', host: 'wellcomecollection.org' },
};
const UNIT_HOLDERS: Record<string, string> = {
  nmah: 'holder/national-museum-of-american-history', nmnhanthro: 'holder/national-museum-of-natural-history', chndm: 'holder/cooper-hewitt',
  saam: 'holder/smithsonian-american-art-museum', fsg: 'holder/national-museum-of-asian-art',
};
const DEFAULT_HOLDERS = Object.keys(HOLDERS).filter((h) => h !== 'penn-museum');
const DEFAULT_UNITS = ['nmah', 'chndm', 'saam', 'fsg'];
/** Holders whose every line is a picture of the country and no object (section 4, rule 3). */
const VIEWS_ONLY = new Set(['nga', 'wellcome']);

export type Settings = OriginSettings & { holders: string[]; units: string[]; not_the_country: string[]; coins_per_mint_and_period: number };

export function readSettings(text: string): Settings {
  const stop = (why: string): never => { throw new Error(`${SETTINGS_FILE}: ${why}`); };
  if (!text) stop('the museum has no such file (contracts/objects.md, section 11)');
  let s: Partial<Settings> & { v?: number };
  try { s = JSON.parse(text) as Settings; } catch (e) { return stop((e as Error).message); }
  if (s.v !== 1) stop('"v" is 1');
  const faults = placesProblems(s);
  if (faults.length) stop(faults.join('; '));
  const holders = s.holders ?? DEFAULT_HOLDERS;
  const unknown = holders.filter((h) => !Object.hasOwn(HOLDERS, h));
  if (unknown.length) stop(`no such holder: ${unknown.join(', ')}`);
  const units = s.units ?? DEFAULT_UNITS;
  const none = units.filter((u) => !Object.hasOwn(UNIT_HOLDERS, u));
  if (none.length) stop(`no such unit of the Smithsonian: ${none.join(', ')}`);
  const places = s.places ?? [];
  for (const p of places) if (![p.word, p.name, p.id, p.line].every((x) => typeof x === 'string' && x)) stop('a row of "places" is { "word", "name", "id", "line" }');
  const beside = s.beside ?? [];
  if (!Array.isArray(beside) || !beside.every((w) => typeof w === 'string' && w === w.trim().toLowerCase() && w.replace(/\*$/, '').length > 2)) stop('"beside" is a list of words in small letters, each of three letters or more');
  // A doubt or another land that a person teaches here would become a certain edge.
  const wrong = beside.filter((w) => DOUBT.test(w) || NEAR.test(w) || s.elsewhere!.includes(w));
  if (wrong.length) stop(`"beside" holds a word of doubt or of another land: ${wrong.join(', ')}`);
  return {
    holders, units, places, home: s.home!, elsewhere: s.elsewhere!, cultures: s.cultures ?? [], beside, not_the_country: s.not_the_country ?? [],
    coins_per_mint_and_period: capOf(s.coins_per_mint_and_period),
  };
}

type Lines = {
  /** The record files (or tables) and the pictures of a holder, by their manifest paths. */
  data: string[]; pictures: Map<string, string[]>;
  /** Pictures that are never copied (`no_pictures_from`). */
  barred: number;
};

/** The unit of a file of the Smithsonian. */
const unitOf = (path: string): string => /(?:^|\/)smithsonian\/([^/]+)\//.exec(path)?.[1] ?? '';
/** The number by which a picture belongs to its record. */
const keyOfPicture = (source: string, path: string): string => {
  const at = path.split('/');
  if (source === 'berlin-muenzkabinett' || source === 'nga') return at.at(-2)!;
  return at.at(-1)!.replace(/\.[^.]+$/, '');
};
const keyOfData = (path: string): string => path.split('/').at(-1)!.replace(/\.[^.]+$/, '');

/** The lines of the harvest and of the museum's own manifest that a holder's step reads. */
function linesOf(run: ImportRun, settings: Settings): Map<string, Lines> {
  const out = new Map(settings.holders.map((h): [string, Lines] => [h, { data: [], pictures: new Map(), barred: 0 }]));
  for (const part of run.harvest.parts) for (const [path, line] of part.read.lines) {
    const of = out.get(line.source);
    if (!of || run.harvest.isWithdrawn(path)) continue;
    if (line.kind === 'image') {
      // Mia, the Walters, Chicago and Penn have no pictures here; a picture of the Smithsonian was taken back.
      if (['walters', 'aic', 'mia', 'penn-museum', 'smithsonian'].includes(line.source)) continue;
      if (pictureBarred(line)) { of.barred++; continue; }
      const key = keyOfPicture(line.source, path);
      of.pictures.set(key, [...(of.pictures.get(key) ?? []), path]);
    } else if (line.source === 'nga') {
      if (line.kind === 'dataset-file' && path.endsWith('/objects.csv')) of.data.push(path);
    } else if (line.source === 'penn-museum') {
      if (line.kind === 'dataset-file') of.data.push(path);
    } else if (line.kind === 'metadata') {
      // Each coin of Berlin has two record files: the .json is the richer one. The Smithsonian's library books are no objects.
      if (line.source === 'berlin-muenzkabinett' && !path.endsWith('.json')) continue;
      if (line.source === 'smithsonian' && !settings.units.includes(unitOf(path))) continue;
      of.data.push(path);
    }
  }
  for (const of of out.values()) { of.data.sort(); for (const p of of.pictures.values()) p.sort(); }
  return out;
}
const pathsOf = (l: Lines): string[] => [...l.data, ...[...l.pictures.values()].flat()];

// ── The report ────────────────────────────────────────────────────────────────────────────────────────────

const MOST = 50;
class Report {
  readonly counts = new Map<string, number>();
  readonly lists = new Map<string, string[]>();
  readonly words = new Map<string, number>();
  /** Places that were not joined, with the words beside them that are not understood. */
  readonly beside = new Map<string, number>();
  count(what: string, n = 1): void { this.counts.set(what, (this.counts.get(what) ?? 0) + n); }
  list(name: string, row: string): void { const of = this.lists.get(name) ?? []; this.lists.set(name, of); of.push(row); }
  /** The sections of one holder. */
  sections(source: string): Map<string, string[]> {
    const out = new Map<string, string[]>();
    out.set(`${source}: counts`, [...this.counts].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}: ${v}`));
    for (const [title, words] of [['place words with no row in "places"', this.words], ['places not joined, because a word beside them is not understood: a person reads it, and writes it into "home", "places" or "beside" where it takes nothing from the place', this.beside]] as const) {
      if (!words.size) continue;
      const all = [...words].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1));
      out.set(`${source}: ${title} (${all.length})`, all.slice(0, MOST).map(([w, n]) => `${w}: ${n}`));
    }
    for (const [name, rows] of [...this.lists].sort(([a], [b]) => (a < b ? -1 : 1))) out.set(`${source}: ${name} (${rows.length})`, rows.slice(0, MOST));
    return out;
  }
}

// ── One holder ────────────────────────────────────────────────────────────────────────────────────────────

const GRAVE_THINGS = /\b(?:coffins?|sarcophag(?:us|i|uses)|shrouds?|urns?|tomb reliefs?)\b/i;
const REMAINS_WORDS = /\b(?:skeletons?|skulls?|crani(?:um|a|ums)|mumm(?:y|ies)|human (?:bones?|tooth|teeth|hair)|cremat\w*)\b/i;
const BURIAL_WORDS = /\b(?:graves?|burials?|buried|tombs?|cemeter(?:y|ies)|coffins?|sarcophag(?:us|i|uses)|funerary|mortuar(?:y|ies)|necropol(?:is|es)|death pits?|PG\s?\/?\s?\d+)\b/i;

/** One thing of a holder with what was read of it. */
type Thing = { o: HolderObject; path: string; raw: unknown; date: HolderDate; mint?: string };
/** Bind each curated statement to a source, preserving the holder's original source at index zero. */
export function addHolderRelations(rec: Rec, row: HolderRelations, lookup: (id: string) => Rec | undefined) {
  const where = 'schema/record-fixes.json (holderRelations): ' + row.id;
  if (rec.id !== row.id || !row.accession?.trim() || rec.src[0]?.loc !== row.accession) throw new Error(where + ': accession does not match');
  if (!row.links?.length) throw new Error(where + ': no relations');
  for (const date of [rec.start, rec.end]) if (date) date.s ??= 0;
  const classes = new Map([['in_period', 'period'], ['in_area', 'area'], ['in_reign_of', 'person'], ['under_state', 'state']]);
  for (const { pred, target, label, source, why } of row.links) {
    const dest = lookup(target);
    if (!classes.has(pred) || !target.startsWith(classes.get(pred) + '/') || !dest || dest.label !== label) throw new Error(where + ': check ' + pred + ' and the label of ' + target);
    if (!why?.trim() || !source?.loc?.trim() || !source.id.startsWith('source/') || !lookup(source.id)) throw new Error(where + ': a source, locator and reason are required');
    if (rec.rel?.some(([p, id]) => p === pred && id === target)) throw new Error(where + ': duplicate ' + pred + ' to ' + target);
    let s = rec.src.findIndex((entry) => entry.id === source.id && entry.loc === source.loc && entry.url === source.url);
    if (s < 0) { s = rec.src.length; rec.src.push(source); }
    (rec.rel ??= []).push([pred, target, { s }]);
  }
}

type Ctx = {
  relations: Map<string, HolderRelations>;
  run: ImportRun; gate: Gate; settings: Settings; report: Report; source: string; holder: Holder;
  /** The ids of the holder's record and of the museum's source for it. */
  holderId: (o: HolderObject) => string; src: (o: HolderObject) => string;
  joined: Map<string, string | undefined>;
  importance: Importance;
  /** Lines of `same`: their pictures are not read again. */
  same: Set<string>;
  /** Given again from the run before: ids of records whose file is away for the moment. */
  given: Set<string>;
};

/** Whether the place of one row lies in that of another, by the records of the museum (`located_in`, `part_of`). */
function lies(c: Ctx, id: string, a: PlaceRow, b: PlaceRow): boolean {
  const [from, to] = [placeOf(c, id, a), placeOf(c, id, b)];
  if (!from || !to || from === to) return false;
  const seen = new Set([from]);
  for (const at of seen) for (const [p, up] of c.run.record(at)?.rel ?? []) if (p === 'located_in' || p === 'part_of') { if (up === to) return true; seen.add(up); }
  return false;
}
/** The place record of a row of the table: asked once for each row, for all holders (each asking unpacks a large file). */
function placeOf(c: Ctx, id: string, row: PlaceRow): string | undefined {
  const key = `${row.word} | ${row.id}`;
  if (!c.joined.has(key)) c.joined.set(key, c.gate.join(`\`${id}\`, from_place`, { name: row.name, ext: { wikidata: { id: row.id, line: row.line } } }, ['place', 'monument', 'area']));
  return c.joined.get(key);
}

const FACT_ORDER = ['accession number', 'object name', 'classification', 'place of origin', 'find place', 'place used', 'place collected', 'culture', 'period', 'medium', 'technique', 'dimensions', 'inscription', 'date in the words of the holder', 'credit line', 'provenance', 'previous owner', 'acquisition', 'native name'];
const factsOf = (o: HolderObject, d: Decided): NonNullable<Rec['facts']> => {
  const have = new Set(o.facts.map((f) => f.k));
  const all: Fact[] = [...o.facts, ...d.facts.filter((f) => !(f.k === 'culture' && have.has('culture')))];
  return all.map((f, i): [Fact, number] => [f, i]).sort((a, b) => FACT_ORDER.indexOf(a[0].k) - FACT_ORDER.indexOf(b[0].k) || a[1] - b[1]).map(([f]) => ({ k: f.k, v: f.v, s: 0 }));
};
const fact = (facts: NonNullable<Rec['facts']>, ...keys: string[]): string | undefined => keys.map((k) => facts.find((f) => f.k === k)?.v).find((v) => v !== undefined) as string | undefined;

const CUT = 90;
/** A title of at most 90 letters, cut at a word. */
export function cutTitle(t: string): string {
  if (t.length <= CUT) return t;
  const at = t.lastIndexOf(' ', CUT - 1);
  return `${t.slice(0, at > CUT / 2 ? at : CUT - 1).replace(/[\s,;:.]+$/, '')}…`;
}
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

function labelOf(c: Ctx, o: HolderObject, kind: string, date: HolderDate, placeId: string | undefined): string {
  const english = o.titles.find((t) => t.lang === 'en');
  if (english) return cutTitle(english.t);
  if ((c.source === 'smithsonian' || c.source === 'penn-museum') && o.kind.name) return cutTitle(capital(o.kind.name));
  const word = capital((schema('kinds').kinds.object as Record<string, string[]>)[kind]?.[0] ?? kind);
  if (o.titles.length) {
    const place = placeId ? c.run.record(placeId)?.label : undefined;
    const { start, end } = date.span;
    const years = start && end && start.y !== end.y ? `${yearText(start.y)} to ${yearText(end.y)}` : (start ?? end) ? yearText((start ?? end)!.y) : undefined;
    return cutTitle([place ? `${word} from ${place}` : word, years].filter(Boolean).join(', '));
  }
  return [word, o.accession ?? o.number].filter(Boolean).join(', ');
}

/** Every text that may say what a thing is or shows: its titles, its kind, its tags and subjects, and the longer texts. Not the medium: "bone" is a material. */
const textsOf = (o: HolderObject): string[] => [...o.titles.map((t) => t.t), o.kind.name, o.kind.classification, ...o.flagWords.flatMap((w) => [w.title, w.name, w.desc])].filter((t): t is string => Boolean(t));

/**
 * The flags that the importer must give itself: the harvest's marks and the words of the holders' languages. The engine's words are read by the
 * gate. `picture`: the words of saints and angels hold back the picture alone, until two readers have looked: the thing itself says nothing wrong.
 */
function ownFlags(c: Ctx, id: string, o: HolderObject, line: ManifestLine, kind: string): { flags: string[]; picture: string[] } {
  const out = new Map<string, string>();
  const marks = { ...o.marks };
  if (line.human_remains === true || line.sensitive === 'human-remains') marks.human_remains = true;
  else if (line.sensitive) marks.sensitive = String(line.sensitive);
  if (line.image_withheld) marks.image_withheld = String(line.image_withheld);
  if (marks.human_remains || marks.sensitive === 'human-remains') out.set('human-remains', 'the mark of the harvest');
  else if (marks.sensitive && !/^(?:false|no|0)$/i.test(marks.sensitive)) out.set('image-withheld', `the field sensitive ("${marks.sensitive}")`);
  if (marks.image_withheld === 'depicts-prophet-or-companion') out.set('prophet-depiction', 'the field image_withheld');
  // Another reason than the one that the engine knows: a person reads it before the picture is shown.
  else if (marks.image_withheld && !/^(?:false|no|0)$/i.test(marks.image_withheld)) out.set('image-withheld', `the field image_withheld ("${marks.image_withheld}")`);
  const said = holderWords(...textsOf(o));
  if (said.remains) out.set('human-remains', `the word "${said.remains}"`);
  if (said.prophet) out.set('prophet-depiction', `the word "${said.prophet}"`);
  if (kind === 'human-remains') out.set('human-remains', 'the kind');
  for (const [flag, why] of out) c.report.list('records with a flag', `\`${id}\`: ${flag}, by ${why}`);
  for (const flag of o.flagWords.flatMap(flagsFor)) if (!out.has(flag)) c.report.list('records with a flag', `\`${id}\`: ${flag}, by the words of the engine`);
  const holy = said.holy && !out.has('image-withheld') && o.pictures.length ? ['image-withheld'] : [];
  if (holy.length) c.report.list('pictures that wait for two readers: a saint, an angel or a halo', `\`${id}\`: the word "${said.holy}"`);
  return { flags: [...out.keys()].sort(), picture: [...out.keys(), ...holy].sort() };
}

/** The word by which a picture may show the modern dead, the wounded or the detained, when its date does not say that it is older: then it has no record. */
export function ofModernDead(o: HolderObject, date: HolderDate): string | undefined {
  const year = (date.span.end ?? date.span.start)?.y;
  if (year !== undefined && year < 1900) return undefined;
  const all = textsOf(o);
  return all.map(modernDeadWord).find(Boolean) ?? holderWords(...all).dead;
}

/** The word before the name of a person: "mamzelle palmyre", "Saint John of Damascus". */
const PERSON_BEFORE = /(?:^|[^\p{L}])(?:mamzelle|mademoiselle|mlle|madame|mme|monsieur|mrs?|miss|lady|lord|sir|saint|st|san|santa|sankt|sint)\.?\s+(?:\p{L}+\s+(?:of|de|von|van|di)\s+)?$/iu;
/**
 * What ties a view to the country (section 4, rule 3): a place that the holder names as the subject, or else a word of the country in the title. A
 * word in small letters, a word after "Miss" or "Saint John of", and a word of the name of a person of the subjects are names of persons.
 */
export function tieOfView(o: HolderObject, home: string[]): string | undefined {
  const word = wordPattern(home);
  const subject = o.places.filter((p) => p.says === 'depicted').map((p) => p.text).find((t) => word.test(t));
  if (subject) return subject;
  const people = (o.people ?? []).join(' | ').toLowerCase();
  for (const { t } of o.titles) for (const m of t.matchAll(new RegExp(word.source, 'giu'))) {
    if (m[0][0] === m[0][0]!.toLowerCase() || PERSON_BEFORE.test(t.slice(0, m.index)) || people.includes(m[0].toLowerCase())) continue;
    return m[0];
  }
  return undefined;
}

type Picture = { rec: Rec; path: string };
type Make = { id: string; label: string; o: HolderObject; kind: 'photograph' | 'image'; rel: Rel[]; place?: string; dateWords?: string; flags: string[]; dates?: HolderDate; set: string };

const dateOf = (o: HolderObject): HolderDate => (o.dates.texts ? holderDates(o.dates.texts) : holderDate(o.dates.text, o.dates.begin, o.dates.end));

/** The media record of one picture line, or nothing: counted. */
async function picture(c: Ctx, p: HolderObject['pictures'][number], m: Make): Promise<Picture | undefined> {
  const { gate, run, report } = c;
  const { path } = p;
  if (!gate.usable(path)) return undefined;
  const lic = gate.licence(path, 'picture');
  if (!lic.copy) { report.count('pictures refused by the licence'); return undefined; }
  // The stricter of the two holds: the licence line of the harvest, and what the holder's own file says.
  if (m.o.closed) { report.count('pictures left out: the holder says that the work is not free'); report.list('pictures that the holder closes', `\`${m.id}\`: ${m.o.closed}`); return undefined; }
  const more = m.o.licences?.find((s) => asksMore(lic, s));
  if (more) { report.count('pictures left out: the holder asks for more than the licence line'); report.list('pictures that the holder closes', `\`${m.id}\`: the licence line reads "${lic.cls}${lic.version ? ` ${lic.version}` : ''}", the holder says "${more}"`); return undefined; }
  const dead = ofModernDead(m.o, m.dates ?? dateOf(m.o));
  if (dead) { report.count('pictures left out: modern dead, wounded or detained'); report.list('pictures left out: modern dead, wounded or detained', `\`${m.id}\`: "${dead}"`); return undefined; }
  if (!m.o.page) { report.count('pictures left out: no page of the holder'); gate.hold(`\`${m.id}\``, 'the file of the holder gives no page for visitors, and a picture needs one'); return undefined; }
  const line = gate.line(path);
  const old = run.record(m.id);
  const kept = old && old.x?.original === path ? old : undefined;
  let file = c.same.has(path) ? kept?.file : undefined;
  let base: unknown;
  if (!file) {
    const bytes = gate.look(path);
    if (!bytes) {
      // Its file is away for the moment: the picture stays as it was imported.
      if (!kept) return undefined;
      file = kept.file;
      base = kept.x?.base;
    } else {
      const got = await pictureFile(m.id, bytes);
      if ('why' in got) { report.count('pictures too small or unreadable'); gate.hold(`\`${m.id}\``, `\`${path}\` ${got.why}`); return undefined; }
      file = got.file;
    }
  }
  const creditLine = m.o.facts.find((f) => f.k === 'credit line')?.v;
  const rec: Rec = {
    id: m.id, kind: m.kind, label: m.label, desc: pictureText(m.label, m.place, m.dateWords),
    ...(m.dates?.span.start ? { start: m.dates.span.start } : {}), ...(m.dates?.span.end ? { end: m.dates.span.end } : {}),
    ...(m.rel.length ? { rel: m.rel } : {}), facts: [licenceFact(lic.cls, lic.version), ...(m.kind === 'image' ? m.o.facts.filter((f) => f.k === 'provenance' || f.k === 'previous owner').map((f) => ({ ...f, s: 0 })) : [])],
    ...(file ? { file } : {}),
    credit: pictureCredit(line, { label: run.record(c.holderId(m.o))?.label, creditLine, accession: m.o.accession, photographer: p.photographer }),
    page: m.o.page,
    x: { set: m.set, original: path, ...(base ? { base } : {}) },
    src: [{ id: c.src(m.o), loc: m.o.accession ?? m.o.number, url: line.source_url, at: gate.dayOf(path) }],
    prov: { by: gate.by, v: V },
    ...(m.kind === 'image' ? { ext: { [c.holder.ext]: m.o.number } } : {}),
    ...(m.flags.length ? { flags: m.flags } : {}),
  };
  englishTitle(rec);
  report.count('pictures made');
  return { rec, path };
}

/** A view of the country that is no object of it (rule 3). */
async function view(c: Ctx, t: Thing): Promise<void> {
  const { o, date } = t;
  if (!o.pictures.length) { c.report.count('views without a picture: no record'); return; }
  if (c.settings.not_the_country.length && wordPattern(c.settings.not_the_country).test([...o.titles.map((x) => x.t), ...o.flagWords.map((w) => w.title)].join(' | '))) { c.report.count('left out: a phrase of not_the_country'); return; }
  if (!tieOfView(o, c.settings.home)) { c.report.count('views without a tie to the country: no record'); c.report.list('views without a tie to the country', `${o.number}: ${o.titles[0]?.t ?? ''}`); return; }
  const kind = objectKind(o.kind);
  const rel: Rel[] = [];
  const reads: string[] = [];
  const slug = `${c.holder.prefix}-${c.source === 'smithsonian' ? siSlug(o.number) : slugify(o.number)}`;
  // Only a subject field of the holder that names a place of the table makes an edge; a word of a title makes none.
  for (const p of o.places.filter((x) => x.says === 'depicted')) {
    const row = c.settings.places.find((r) => wordPattern([r.word]).test(p.text));
    const to = row && placeOf(c, `media/${slug}`, row);
    if (to && !rel.some((e) => e[1] === to)) { rel.push(['depicts', to, { s: 0 }]); if (c.gate.usable(row.line)) reads.push(row.line); }
  }
  const label = labelOf(c, o, kind, date, undefined);
  const dateWords = o.facts.find((f) => f.k === 'date in the words of the holder')?.v;
  const place = o.places.filter((p) => p.says !== 'depicted').map((p) => p.text).join('; ') || undefined;
  for (const [n, p] of o.pictures.entries()) {
    const id = `media/${slug}${p.suffix ? `-${p.suffix}` : n ? `-${n + 1}` : ''}`;
    const flags = ownFlags(c, id, o, c.gate.line(p.path), kind);
    const made = await picture(c, p, { id, label, o, kind: 'image', rel, place, dateWords, flags: flags.picture, dates: date, set: `views-${c.source}` });
    if (made && c.gate.add(made.rec, { lines: [[made.path]], reads, words: o.flagWords })) c.report.count('views made');
  }
}

/** The five steps of section 11 for Penn and the anthropology of the Smithsonian: the number of the first that a row does not pass. */
function leftOut(t: Thing, d: Decided, joins: boolean): number | undefined {
  const { o } = t;
  if (!o.titles.length && !o.kind.name) return 1;
  if (!o.accession) return 2;
  if (!d.exact || !joins) return 3;
  const all = JSON.stringify(t.raw);
  if (o.marks?.human_remains || o.flagWords.flatMap(flagsFor).includes('human-remains')
    || holderWords(...textsOf(o)).remains || REMAINS_WORDS.test(all)) return 4;
  return BURIAL_WORDS.test(all) ? 5 : undefined;
}

async function object(c: Ctx, t: Thing): Promise<void> {
  const { gate, report, run, source, holder, settings } = c;
  const { o, path, date } = t;
  const careful = source === 'penn-museum' || o.unit === 'nmnhanthro';
  const d = objectOrigin(o, settings, { inside: (a, b) => lies(c, `${source} ${o.number}`, a, b) });
  const claim = claimWord(...o.facts.map((f) => f.v), ...textsOf(o));
  if (claim) report.list('words of loot, of a taking or of a claim', `${source} ${o.number}: "${claim}"`);
  if (VIEWS_ONLY.has(source)) return view(c, t);
  if (careful) {
    const joins = d.edges.length > 0;
    const step = leftOut(t, d, joins);
    if (step !== undefined) { report.count(`${o.unit ?? source}: left out at step ${step} of section 11`); return; }
  }
  report.count(d.origin === 'held' ? 'neither' : d.origin);
  if (d.origin === 'elsewhere') {
    const examples = c.report.lists.get('made elsewhere, ten examples') ?? [];
    if (examples.length < 10) report.list('made elsewhere, ten examples', `${o.number}: ${o.places.map((p) => p.text).join('; ') || o.cultures.join('; ')}`);
    return view(c, t);
  }
  if (d.origin === 'held') {
    const what = `${source} ${o.number}: ${o.places.map((p) => p.text).join('; ') || o.cultures.join('; ') || 'no place and no culture'}`;
    report.list('lines that name no place that the lists know', what);
    gate.hold(`\`${path}\` (${o.number})`, 'names no place that the lists know');
    return;
  }
  for (const w of d.unknown) report.words.set(w, (report.words.get(w) ?? 0) + 1);
  for (const w of d.beside) report.beside.set(w, (report.beside.get(w) ?? 0) + 1);

  const key = o.ext[holder.ext] ?? o.number;
  const slug = source === 'smithsonian' ? siSlug(o.number) : slugify(o.number);
  if (!slug) { gate.hold(`\`${path}\``, 'it has no number that an id can be made of'); return; }
  const id = gate.registry.mint('object', [`${holder.prefix}-${slug}`], [`${holder.ext}:${key}`]);
  if (id !== `object/${holder.prefix}-${slug}`) report.list('two numbers that give one id', `${o.number}: \`${id}\``);

  const rel: Rel[] = [];
  const reads: string[] = [];
  let placeId: string | undefined;
  for (const [predicate, row] of d.edges) {
    const to = placeOf(c, id, row);
    if (!to) { report.list('rows of "places" that join no record', `${row.word}: ${row.id}`); continue; }
    rel.push([predicate, to, { s: 0 }]);
    placeId ??= to;
    if (gate.usable(row.line)) reads.push(row.line);
  }
  report.count(rel.length ? 'with a place edge' : 'without a place edge');
  rel.push(['held_by', c.holderId(o), { s: 0 }]);
  report.count(`dates: ${date.how}`);
  if (['unread', 'several', 'against the numbers', 'refused'].includes(date.how)) report.list(`date texts that give no date: ${date.how}`, `${o.number}: ${o.dates.text ?? ''}`);
  if (!o.page) report.count('without a page of the holder');
  if (!o.titles.length) report.count('without a title');
  if (!o.accession) report.count('without an accession number');

  const kind = objectKind(o.kind);
  const label = labelOf(c, o, kind, date, placeId);
  const facts = factsOf(o, d);
  const flags = ownFlags(c, id, o, gate.line(path), kind);
  if (GRAVE_THINGS.test(`${o.titles.map((x) => x.t).join(' ')} ${o.kind.name ?? ''} ${o.kind.classification ?? ''}`)) report.list('things from graves', `\`${id}\`: ${label}`);

  const placeWords = fact(facts, 'place of origin', 'find place', 'culture');
  const pictures: Picture[] = [];
  for (const [n, p] of o.pictures.entries()) {
    const pid = `media/${id.slice('object/'.length)}${p.suffix ? `-${p.suffix}` : n ? `-${n + 1}` : ''}`;
    // The picture of an object carries no date of its own: the rule of the pictures judges it by its object.
    const made = await picture(c, p, { id: pid, label, o, kind: 'photograph', rel: [['depicts', id, { s: 0 }]], place: placeWords, dateWords: fact(facts, 'date in the words of the holder'), flags: flags.picture, set: `objects-${source}` });
    if (made) pictures.push(made);
  }
  const names = o.titles.filter((x) => x.lang !== 'en').map((x) => ({ t: x.t, lang: x.lang, s: 0 }));
  const imp = c.importance.of(id) ?? importanceByRule({ highlight: o.highlight, picture: pictures.length > 0, spot: rel.some(([p]) => p === 'found_at') });
  const rec: Rec = {
    id, kind, label, ...(names.length ? { names } : {}),
    ...(date.span.start ? { start: date.span.start } : {}), ...(date.span.end ? { end: date.span.end } : {}),
    rel, facts, ext: o.ext,
    ...(pictures.length ? { img: pictures.map((p) => p.rec.id) } : {}),
    src: [{ id: c.src(o), loc: o.accession ?? o.number, url: o.page || gate.line(path).source_url, at: gate.dayOf(path) }],
    prov: { by: gate.by, v: V }, imp,
    ...(flags.flags.length ? { flags: flags.flags } : {}),
  };
  if (!Object.keys(rec.ext!).length) delete rec.ext;
  const extra = c.relations.get(id);
  if (extra) {
    addHolderRelations(rec, extra, (key) => run.record(key));
    c.relations.delete(id);
  }
  englishTitle(rec);
  if (!gate.add(rec, { lines: [[path]], reads, words: o.flagWords })) return;
  report.count('records made');
  for (const p of pictures) gate.add(p.rec, { lines: [[p.path]] });
}

const READERS: Record<string, (file: unknown, at: Where) => HolderObject> = {
  met: readMet, cleveland: readCleveland, rijksmuseum: readRijksmuseum, 'berlin-muenzkabinett': readBerlin, princeton: readPrinceton,
  walters: readWalters, aic: readAic, mia: readMia, wellcome: readWellcome,
};

/** The things of one file of the harvest. */
function thingsOf(c: Ctx, lines: Lines, path: string, bytes: Buffer): Thing[] {
  const { gate, source } = c;
  const line = gate.line(path);
  const pictures = (number: string) => (lines.pictures.get(number) ?? []).map((p) => {
    const suffix = source === 'berlin-muenzkabinett' ? /_(vs|rs)\.[^.]+$/.exec(p)?.[1] : undefined;
    return { path: p, ...(suffix ? { suffix } : {}) };
  }).sort((a, b) => Number(a.suffix === 'rs') - Number(b.suffix === 'rs'));
  const at = (number: string): Where => ({ record: path, pictures: pictures(number) });
  const thing = (o: HolderObject, raw: unknown, mint?: string): Thing => ({ o, path, raw, date: dateOf(o), ...(mint ? { mint } : {}) });
  const text = bytes.toString('utf8');
  if (source === 'penn-museum') return readCsv(text).map((row) => thing(readPenn(row, { record: path }), row));
  // The table of the National Gallery has one row for each object; its pictures stand in a folder with the object's number.
  if (source === 'nga') return readCsv(text).map((row) => thing(readNga(row, at(row.objectid ?? '')), row));
  if (source === 'smithsonian') {
    const unit = unitOf(path);
    return text.split('\n').flatMap((l, i): Thing[] => {
      if (!l.trim()) return [];
      let row: unknown;
      try { row = JSON.parse(l); } catch { gate.hold(`\`${path}\``, `line ${i + 1} is no JSON`); return []; }
      return [thing(readSmithsonian(row, { record: path }, unit), row)];
    });
  }
  let file: unknown;
  try { file = JSON.parse(text); } catch { gate.hold(`\`${path}\``, 'it is no JSON (the holder may have sent a page of an error)'); return []; }
  const o = READERS[source]!(file, at(source === 'berlin-muenzkabinett' ? path.split('/').at(-2)! : keyOfData(path)));
  if (!o.number) { gate.hold(`\`${path}\``, 'it holds no record of the holder'); return []; }
  return [thing(o, file, source === 'berlin-muenzkabinett' ? berlinMint(file) : undefined)];
}

/** The records that a file gave in the run before, given again: the file is away for the moment. */
function again(c: Ctx, path: string, made: readonly string[]): void {
  for (const id of made) {
    const rec = c.run.record(id);
    if (!rec || c.given.has(id) || !id.startsWith('object/')) continue;
    c.given.add(id);
    const clean = (r: Rec): Rec => { const x = { ...r.x }; delete x.alt; delete x.chapter_none; return r.x ? { ...r, x } : r; };
    if (!c.gate.add(clean(rec), { lines: [[path]] })) continue;
    for (const pid of rec.img ?? []) {
      const p = c.run.record(pid);
      const original = p?.x?.original as string | undefined;
      if (p && original && c.gate.usable(original)) c.gate.add(clean(p), { lines: [[original]] });
    }
  }
}

async function holderStep(run: ImportRun, step: string, settings: Settings, source: string, lines: Lines, report: Report, ledger: Map<string, readonly string[]>, joined: Ctx['joined'], relations: Ctx['relations']) {
  const holder = HOLDERS[source]!;
  const gate = new Gate(run, { by: `ingest/objects-${source}`, v: V, step, shard: `objects-${source}`, whole: true });
  const table = museumSchema<{ holders: { id: string; source?: string }[] }>('holders', { holders: [] }).holders;
  const holderId = (o: Pick<HolderObject, 'unit'>): string => (o.unit ? UNIT_HOLDERS[o.unit]! : holder.record!);
  const src = (o: Pick<HolderObject, 'unit'>): string => table.find((h) => h.id === holderId(o))?.source ?? [...sourcesOfHost(holder.host)][0]!;
  // The rows of places are asked for with the lines of the holder: the file of an identifier is a line too.
  const rows = lines.data.length || lines.pictures.size ? settings.places.map((p) => p.line) : [];
  const compared = gate.want([...pathsOf(lines), ...rows]);
  const c: Ctx = { run, gate, relations, settings, report, source, holder, holderId, src, joined, importance: Importance.load(), same: new Set(compared.same), given: new Set() };
  if (lines.barred) report.count('pictures left out by no_pictures_from', lines.barred);

  const things: Thing[] = [];
  for (const path of lines.data) {
    if (!gate.usable(path)) continue;
    report.count('lines read');
    // Facts and a link of a line of a link-only class would pass the gate; the contract holds such a line (section 8).
    if (!gate.licence(path, 'data').copy) { report.list('records whose licence line stops them', `\`${path}\``); continue; }
    const bytes = gate.look(path);
    if (!bytes) { again(c, path, ledger.get(`ingest/objects-${source} ${path}`) ?? []); continue; }
    things.push(...thingsOf(c, lines, path, bytes));
  }
  for (const p of [...lines.pictures.values()].flat()) if (gate.usable(p)) report.count('lines read');

  // The coins of Berlin: at most so many for each pair of mint and period, chosen before any record is made.
  let chosen = things;
  if (source === 'berlin-muenzkabinett') {
    const home = things.filter((t) => objectOrigin(t.o, settings).origin === 'home');
    const coins: Coin[] = home.map((t) => ({ number: t.o.number, mint: t.mint!, date: t.date.span, pictures: t.o.pictures.length }));
    const capped = capCoins(coins, settings.coins_per_mint_and_period, chapterForYear);
    const out = new Set(home.filter((t) => !capped.chosen.has(t.o.number)));
    chosen = things.filter((t) => !out.has(t));
    for (const [group, n] of capped.beyond) report.list('coins beyond the cap, by mint and period', `${group}: ${n}`);
    if (out.size) report.count('coins beyond the cap', out.size);
  }
  for (const t of chosen) await object(c, t);
  return gate.finish();
}

/** The rows of the Smithsonian and of Penn that the settings leave out, as their lines state their number. No file is read for this. */
function rowsLeftOut(run: ImportRun, settings: Settings): string[] {
  const out = new Map<string, number>();
  for (const part of run.harvest.parts) for (const [path, line] of part.read.lines) {
    if (run.harvest.isWithdrawn(path)) continue;
    const of = line.source === 'smithsonian' && line.kind === 'metadata' && !(settings.holders.includes('smithsonian') && settings.units.includes(unitOf(path))) ? `smithsonian, unit ${unitOf(path)}`
      : line.source === 'penn-museum' && line.kind === 'dataset-file' && !settings.holders.includes('penn-museum') ? 'penn-museum' : undefined;
    const said = line as { records?: unknown; filtered?: unknown };
    if (of) out.set(of, Number(said.records ?? /^\d+/.exec(String(said.filtered ?? ''))?.[0] ?? 0));
  }
  return [...out].sort(([a], [b]) => (a < b ? -1 : 1)).map(([of, n]) => `${of}: ${n}`);
}

/** What the step needs of the museum's own tables: every record of a holder with lines, and of its source. */
function needs(run: ImportRun, settings: Settings, lines: Map<string, Lines>): void {
  const table = museumSchema<{ holders: { id: string; source?: string }[] }>('holders', { holders: [] }).holders;
  const missing = new Set<string>();
  for (const [source, l] of lines) {
    if (!l.data.length) continue;
    const holders = source === 'smithsonian' ? [...new Set(l.data.map(unitOf))].map((u) => UNIT_HOLDERS[u]!) : [HOLDERS[source]!.record!];
    for (const id of holders) {
      if (!run.record(id)) missing.add(id);
      const own = table.find((h) => h.id === id)?.source;
      const sources = own ? [own] : [...sourcesOfHost(HOLDERS[source]!.host)];
      if (!sources.length) missing.add(`the source of ${id} (${HOLDERS[source]!.host}) in schema/sources.json`);
      else if (!run.record(sources[0]!)) missing.add(sources[0]!);
    }
  }
  if (missing.size) throw new Error(`the museum lacks what the objects need (schema/holders.json, schema/sources.json, then the step "base"):\n  ${[...missing].sort().join('\n  ')}`);
}

export const importer: Importer = {
  v: V,
  inputs({ run, fileText }) {
    const text = fileText(SETTINGS_FILE);
    const settings = readSettings(text);
    const lines = linesOf(run, settings);
    const all = [...new Set([...[...lines.values()].flatMap(pathsOf), ...settings.places.map((p) => p.line)])].sort();
    // What the manifests say of the lines, not when they said it; and the barred pictures, which are counted.
    return [text, fileText('schema/record-fixes.json'), ...rowsLeftOut(run, settings), ...[...lines].map(([s, l]) => `${s} ${l.barred}`), ...all.map((p) => {
      const at = run.harvest.find(p);
      if (!at) return `${p} ${run.harvest.isWithdrawn(p) ? 'withdrawn' : 'none'}`;
      return JSON.stringify({ ...at.line, timestamp_utc: undefined, finished: at.state === 'finished' });
    })];
  },
  async run(run, step) {
    const settings = readSettings(readFileSync(join(ROOT, SETTINGS_FILE), 'utf8'));
    const lines = linesOf(run, settings);
    needs(run, settings, lines);
    const ledger = new Map<string, readonly string[]>();
    const had = new Set<string>();
    for (const { line } of readLedger(LEDGER)) { ledger.set(`${line.by} ${line.path}`, line.made); had.add(line.by); }
    // A holder that the settings turned off since the last import gives nothing any more: its records go.
    const off = Object.keys(HOLDERS).filter((s) => !lines.has(s) && had.has(`ingest/objects-${s}`));
    const results = [];
    const joined: Ctx['joined'] = new Map();
    const rows = fixesFile().holderRelations ?? [];
    const relations = new Map(rows.map((r) => [r.id, r]));
    if (relations.size !== rows.length) throw new Error('schema/record-fixes.json (holderRelations): repeated object');
    const parts = new Map<string, string[]>();
    for (const source of [...Object.keys(HOLDERS).filter((s) => lines.has(s) || off.includes(s))]) {
      const report = new Report();
      results.push(await holderStep(run, step.name, settings, source, lines.get(source) ?? { data: [], pictures: new Map(), barred: 0 }, report, ledger, joined, relations));
      if (report.counts.size || report.lists.size) for (const [name, rows] of report.sections(source)) parts.set(name, rows);
    }
    if (relations.size) throw new Error('schema/record-fixes.json (holderRelations): no imported object for ' + [...relations.keys()].join(', '));
    const leftOutRows = rowsLeftOut(run, settings);
    if (leftOutRows.length) parts.set('rows that the settings leave out', leftOutRows);
    // A plan writes nothing but the report of the manifests.
    if (!run.plan) run.report('objects.md', 'The objects of open museum collections', 'Written by `museum ingest` (contracts/objects.md, section 12). Each list shows at most 50 rows, and the number of all.', parts);
    return results;
  },
};
