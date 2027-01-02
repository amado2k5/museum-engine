// The rules of the records of islam.museum (contracts/im.md, sections 3 to 5): which records belong to the country, which of them are copied, and what
// of each comes over. Pure: the importer (../im.ts) reads the commit, the outline and the museum, and hands the records to the gate.
//
// A copy is never corrected here. What looks wrong goes into the rows for islam.museum, and the record stands as it is there.
import { wordsOf } from './words-of.ts';
import { slugify, isSlug } from './slug.ts';
import { firstSentence } from './sentence.ts';
import { languageOf, nearYear, readDate, saysDate, unverifiedLifeDate, type KeptNote, type ReadDate } from './im-dates.ts';
import { HOME, imSource, shortOf, type ImRec, type ImSettings } from './im-read.ts';
import { lineOfWork } from './living.ts';
import { notAtOneTime } from '../../check/lives.ts';
import { blockReader, namesIn, type BlockReader, type NameLanguages } from './names-in.ts';
import type { Outline } from './places-build.ts';
import type { DateV, Name, Rec, Rel, Src } from './types.ts';

const MOST_SOURCES = 12;

// ---- The tables ---------------------------------------------------------------------------------------------------------------------------

/** The classes of islam.museum and ours. */
export const CLASS: Record<string, string> = { person: 'person', event: 'event', building: 'monument', polity: 'state', group: 'group', object: 'object', place: 'place', work: 'work', source: 'source' };
/** The kinds that have another name here. A kind that stands neither here nor in schema/kinds.json stops the run. */
export const KIND: Record<string, Record<string, string>> = {
  person: { '': 'person' }, place: { other: 'place' },
  event: { other: 'event', 'law-enacted': 'law', campaign: 'military-operation', 'civil-war': 'war', skirmish: 'battle', 'naval-battle': 'battle', mutiny: 'revolt', truce: 'ceasefire', competition: 'tournament', conference: 'gathering',
    'pilgrimage-season': 'pilgrimage', 'heritage-month': 'festival', 'disaster-relief': 'event', revelation: 'event', defection: 'event', schism: 'event' },
  monument: { other: 'building', fort: 'fortress', khan: 'funduq', bazaar: 'souk', hammam: 'bath', bimaristan: 'hospital', observatory: 'building', museum: 'museum-building' },
  state: { polity: 'state', nation: 'state' },
  group: { group: 'institution', organization: 'institution', 'standards-body': 'institution', certifier: 'institution', 'relief-agency': 'institution', council: 'institution', 'community-organisation': 'institution', bank: 'company',
    band: 'musical-group', sect: 'religious-community', denomination: 'religious-community', madhhab: 'religious-community', faction: 'movement', population: 'people' },
  object: { object: 'artefact', other: 'artefact', relic: 'artefact', folio: 'manuscript', sword: 'weapon' },
  work: { other: 'work', lecture: 'speech', sermon: 'speech', 'tafsir-volume': 'tafsir', 'online-library': 'work', diwan: 'literary-work', charter: 'text' },
  source: { web: 'web-page', webpage: 'web-page', website: 'web-page', weblog: 'web-page', source: 'document', report: 'document', 'research-summary': 'document', curriculum: 'document', catalogue: 'reference', 'article-journal': 'article',
    'journal-article': 'article', 'encyclopedia-article': 'encyclopedia', 'journal-archive': 'archive', chapter: 'book', video: 'film', broadcast: 'audio', legislation: 'document' },
};
/** Kinds of the class work that belong to no country. */
const NO_COPY = new Set(['fatwa', 'lecture-series', 'website']);
/** Kinds whose one point says little of where they lie: another sign must bring them in, and their position is a middle point. */
const WIDE = new Set(['region', 'river', 'sea']);

/** Our predicate for each of theirs. `turn`: the statement stands on the other record. What is not here is dropped and counted. */
export const PRED: Record<string, { p: string; turn?: true }> = {
  ...Object.fromEntries(['born_in', 'died_in', 'buried_in', 'lived_in', 'located_in', 'part_of', 'occurred_at', 'child_of', 'spouse_of', 'sibling_of', 'successor_of', 'student_of', 'teacher_of', 'member_of', 'founder_of', 'founded_by',
    'patron_of', 'built', 'commissioned_by', 'participated_in', 'had_participant', 'about', 'depicts', 'capital_of', 'had_capital', 'ruler_of', 'made_in', 'commissioned', 'influenced_by'].map((p) => [p, { p }])),
  ruled_over: { p: 'ruler_of' }, authored: { p: 'author_of' }, authored_by: { p: 'written_by' }, during_reign: { p: 'in_reign_of' }, traveled_to: { p: 'travelled_to' },
  parent_of: { p: 'child_of', turn: true }, influenced: { p: 'influenced_by', turn: true }, site_of: { p: 'occurred_at', turn: true }, built_by: { p: 'built', turn: true },
};
const KIN = new Set(['child_of', 'spouse_of', 'sibling_of']);
/** The relations that bring a record in, by its class: they lead to a place, a building or a polity of the country. */
const TIES: Record<string, readonly string[]> = {
  person: ['born_in', 'died_in', 'buried_in', 'lived_in', 'built', 'patron_of', 'ruler_of', 'ruled_over'], event: ['occurred_at', 'located_in'], group: ['located_in', 'lived_in'],
  object: ['made_in', 'found_in', 'found_at', 'discovered_in', 'located_in', 'held_in', 'held_by', 'kept_in'], work: ['about'],
};
/** The words of the line `tie`: what connects the record with the country. */
const TIE_WORDS: Record<string, string> = {
  born_in: 'born in', died_in: 'died in', buried_in: 'buried in', lived_in: 'lived in', built: 'built', patron_of: 'patron of', ruler_of: 'ruled', ruled_over: 'ruled',
  occurred_at: 'it took place at', located_in: 'at', made_in: 'made in', found_in: 'found in', found_at: 'found at', discovered_in: 'found in', held_in: 'kept in', held_by: 'kept in', kept_in: 'kept in', about: 'about',
};
/** A later year, or in one year and calendar a later month or day, stands before an earlier one. */
const endsFirst = (a: DateV, b: DateV): boolean => {
  if (a.y !== b.y) return b.y < a.y;
  const exact = [a, b].every((d) => d.p === 'day' || d.p === 'month') && a.cal === b.cal;
  return exact && (b.m! < a.m! || (b.m === a.m && a.d !== undefined && b.d !== undefined && b.d < a.d));
};
/** Where each class has its dates. */
const DATES: Record<string, readonly [string, string?]> = { person: ['born', 'died'], building: ['built'], event: ['date'], polity: ['start', 'end'], group: ['founded', 'dissolved'], work: ['composed'], object: ['made'], place: ['founded'] };
const NAME_TYPE: Record<string, string> = { kunya: 'kunya', nisba: 'nisba' };
const EXT: Record<string, RegExp> = { wikidata: /^Q\d+$/, pleiades: /^\d+$/, geonames: /^\d+$/, viaf: /^\d+$/, nomisma: /^[\w.-]+$/ };

// ---- Input and output -----------------------------------------------------------------------------------------------------------------------

export type ImInput = {
  /** The name of the country, for the line `tie`. */
  country: string;
  settings: ImSettings; languages: NameLanguages;
  /** The records of the eight classes. */
  records: Iterable<ImRec>;
  /** Some records of any class, by id: sources, and what a relation names in another class. */
  some: (ids: Iterable<string>) => ImRec[];
  /** Whether the country is one of those that the item with this number names today (P17). */
  ofCountry: (q: string) => boolean;
  outline: Pick<Outline, 'inside'>;
  /** The numbers of schema/states.json. */
  states: ReadonlySet<string>;
  /** Items for which the museum requires a frame, even when the record comes from islam.museum. */
  contested?: ReadonlySet<string>;
  /** The record of the museum, of any other step, that has a Wikidata number. */
  museum: (q: string) => string | undefined;
  /** Whether another step's record has an id. */
  taken: (id: string) => boolean;
  /** The kinds of each class, and the predicates, as the schema has them. */
  kinds: Record<string, Record<string, unknown>>; predicates: ReadonlySet<string>; flags: Record<string, { classes: string[] }>;
  /** The occupation in the museum's words, or nothing. */
  occupation: (role: string, id: string) => string | undefined;
  born_from: number;
  /** The years of birth and death that the item with a number gives, to compare: each year that it states. */
  years?: (q: string) => { born: number[]; died: number[] } | undefined;
  reader?: BlockReader;
  /** A name may be kept on a linked record even when it cannot be used in the museum's prose. */
  canNameInTie?: (name: string) => boolean;
};
export type ImBuilt = {
  rec: Rec; /** The record as it stands there; none for a source. */ im?: ImRec;
  caught: number[]; /** What the report outside the repository calls it, where the id itself holds a caught name. */ item: string;
};
export type ImResult = {
  records: ImBuilt[]; /** Whole records that stay out for a caught name. */ held: { id: string; item: string; caught: number[] }[];
  /** Of the records that belong to the country: copied, and joined to a record that the museum has. */
  counts: { belong: number; copied: number; joined: number; living: number; dropped: Record<string, number> };
  report: Map<string, string[]>; suggestions: string[];
};

// ---- Small readers ------------------------------------------------------------------------------------------------------------------------

type ImRel = { type?: string; target?: string; confidence?: string; start?: unknown; end?: unknown; sources?: unknown };
const strings = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const relsOf = (r: ImRec): ImRel[] => (Array.isArray(r.relations) ? r.relations.filter((x): x is ImRel => x !== null && typeof x === 'object') : []);
const numberOf = (r: ImRec): string | undefined => { const q = (r.external_ids as Record<string, unknown> | undefined)?.wikidata; return typeof q === 'string' && EXT.wikidata!.test(q) ? q : undefined; };
/** Text without the marks of direction, which stand around brackets in many labels there. */
const plain = (v: unknown): string => (typeof v === 'string' ? v.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim() : '');
const english = (r: ImRec): string => plain(r.label?.en);
const clsOf = (id: string): string => id.slice(0, id.indexOf('/'));
const published = (r: ImRec): boolean => r.status?.review === 'published';
const pointOf = (r: ImRec): [number, number] | undefined => {
  const c = r.coordinates;
  return Array.isArray(c) && c.length === 2 && c.every((n) => typeof n === 'number' && Number.isFinite(n)) && Math.abs(c[0]) <= 90 && Math.abs(c[1]) <= 180 ? [c[0] as number, c[1] as number] : undefined;
};
const add = (o: Record<string, number>, k: string): void => { o[k] = (o[k] ?? 0) + 1; };

/** True when a person can be alive: no death, and born in or after `from`, or with no date at all (contracts/im.md, section 5). A year in which somebody was at work counts as a date. */
export function canBeLiving(r: ImRec, from: number): boolean {
  if (clsOf(r.id) !== 'person') return false;
  if (r.died && typeof r.died === 'object' && !unverifiedLifeDate(r.died, r.summary)) return false;
  const year = (v: unknown): number | undefined => { const d = readDate(v); return d?.v?.y ?? nearYear((v as { hijri?: unknown } | undefined)?.hijri); };
  const birth = unverifiedLifeDate(r.born, r.summary) ? undefined : year(r.born);
  const y = birth ?? year(r.floruit);
  return y === undefined || y >= from;
}

// ---- Which records belong to the country ---------------------------------------------------------------------------------------------------

/** Each record of the country with the sign that brought it in; drafts too, because a person can belong through one. */
export function belonging(all: ReadonlyMap<string, ImRec>, find: (id: string) => ImRec | undefined, input: Pick<ImInput, 'ofCountry' | 'outline' | 'states' | 'settings'>): Map<string, string> {
  const why = new Map<string, string>();
  const of = (cls: string): ImRec[] => [...all.values()].filter((r) => clsOf(r.id) === cls);
  const lands = [...of('place'), ...of('building')];
  const waiting: ImRec[] = [];
  for (const r of lands) {
    const q = numberOf(r), at = pointOf(r);
    if (q && input.ofCountry(q)) why.set(r.id, 'its Wikidata number');
    else if (at && !WIDE.has(r.kind ?? '') && input.outline.inside(...at)) why.set(r.id, 'its point');
    else if (!at) waiting.push(r);
  }
  const up = (r: ImRec): string[] => [...relsOf(r).filter((x) => x.type === 'located_in' || x.type === 'part_of').map((x) => x.target ?? ''), ...strings(r.location), ...strings(r.part_of)];
  for (let more = true; more;) {
    more = false;
    for (const r of waiting) if (!why.has(r.id) && up(r).some((t) => { const x = find(t); return x && why.has(x.id) && /^(?:place|building)\//.test(x.id); })) { why.set(r.id, 'the place that it lies in'); more = true; }
  }
  const inLand = (t: string | undefined): boolean => { const x = t === undefined ? undefined : find(t); return x !== undefined && why.has(x.id); };
  const land = new Set(why.keys());
  const onLand = (t: string | undefined): boolean => { const x = t === undefined ? undefined : find(t); return x !== undefined && land.has(x.id); };

  const capitals = new Set([...land].flatMap((id) => relsOf(all.get(id)!).filter((x) => x.type === 'capital_of').map((x) => find(x.target ?? '')?.id ?? '')));
  for (const r of of('polity')) {
    const q = numberOf(r), rels = relsOf(r);
    const seats = [...rels.filter((x) => x.type === 'had_capital').map((x) => x.target), ...(Array.isArray(r.capitals) ? r.capitals : []).map((c) => (typeof c === 'string' ? c : (c as { place?: string } | null)?.place))];
    if (q && input.states.has(q)) why.set(r.id, 'schema/states.json');
    else if (capitals.has(r.id) || seats.some(onLand)) why.set(r.id, 'its capital');
    else if (rels.some((x) => (x.type === 'ruled_over' || x.type === 'ruler_of') && onLand(x.target))) why.set(r.id, 'a place that it ruled');
  }
  const reach = new Set(why.keys());
  for (const cls of ['person', 'event', 'group', 'object', 'work']) for (const r of of(cls)) {
    const by = TIES[cls]!.find((t) => (t !== 'lived_in' || cls !== 'person' || input.settings.lived_in) && relsOf(r).some((x) => x.type === t && (cls === 'person' ? inLand(x.target) && reach.has(find(x.target!)!.id) : onLand(x.target))));
    if (by) why.set(r.id, by);
  }
  return why;
}

// ---- The records --------------------------------------------------------------------------------------------------------------------------

export function buildIm(input: ImInput): ImResult {
  const { settings, languages, reader = blockReader } = input;
  const at = shortOf(settings.commit);
  const all = new Map<string, ImRec>(), older = new Map<string, string>();
  for (const r of input.records) { all.set(r.id, r); for (const a of strings(r.aliases)) if (/^[a-z]+\/[a-z0-9-]+$/.test(a)) older.set(a, r.id); }
  const find = (id: string): ImRec | undefined => all.get(id) ?? all.get(older.get(id) ?? '');

  const why = belonging(all, find, input);
  const faults: string[] = [];
  /** The rows of the settings, each with the label that a person read. */
  const row = (key: 'keep' | 'leave_out'): Map<string, string> => new Map(settings[key].flatMap(([id, label, reason]) => {
    const r = all.get(id!);
    if (!r) { faults.push(`"${key}": the commit has no record ${id}`); return []; }
    if (english(r) !== label) { faults.push(`"${key}" expects the label "${label}" for ${id}; islam.museum has "${english(r)}"`); return []; }
    if (key === 'keep' && !published(r)) { faults.push(`"keep": ${id} is a draft, and a draft is never copied`); return []; }
    return [[id!, reason!]];
  }));
  const [keep, out] = [row('keep'), row('leave_out')];
  const descriptions = new Map<string, string>();
  const relations = new Map<string, string>();
  for (const [id, label, reason] of settings.hold_descriptions ?? []) {
    if (english(all.get(id!) ?? { id: '' }) !== label || descriptions.has(id!)) faults.push(`hold_descriptions: check the label and uniqueness of ${id}`);
    descriptions.set(id!, reason!);
  }
  for (const [id, label, type, target, reason] of settings.hold_relations ?? []) {
    const source = all.get(id!);
    const key = JSON.stringify([id, type, target]);
    if (!source || english(source) !== label || !relsOf(source).some((e) => e.type === type && e.target === target) || relations.has(key)) faults.push(`hold_relations: check the label and the ${type} statement of ${id}`);
    relations.set(key, reason!);
  }
  if (faults.length) throw new Error(`ingest/im.json:\n  ${faults.join('\n  ')}`);
  for (const id of keep.keys()) if (!why.has(id)) why.set(id, 'ingest/im.json (keep)');

  // What may be copied of them.
  const left: Record<string, number> = {}, joined = new Map<string, string>(), chosen: ImRec[] = [], leftRows: string[] = [];
  const drafts: Record<string, number> = {};
  for (const id of [...why.keys()].sort()) {
    const r = all.get(id)!, q = numberOf(r);
    if (!published(r)) { add(left, 'a draft'); add(drafts, clsOf(id)); continue; }
    if (NO_COPY.has(r.kind ?? '') && clsOf(id) === 'work') { add(left, `the kind ${r.kind}`); continue; }
    if (!english(r)) { add(left, 'no English label'); leftRows.push(`\`${id}\`: no English label`); continue; }
    if (out.has(id)) { add(left, 'ingest/im.json (leave_out)'); leftRows.push(`\`${id}\` "${english(r)}": ${out.get(id)}`); continue; }
    const theirs = q && input.museum(q);
    if (theirs) { joined.set(id, theirs); continue; }
    chosen.push(r);
  }
  const belong = chosen.length + joined.size;
  const { records: expected, within } = settings.expect;
  if (Math.abs(belong - expected) > expected * within) throw new Error(`${belong} records of islam.museum belong to the country, and ingest/im.json expects ${expected}, ${Math.round(within * 100)} percent more or less: look why, then change "expect"`);
  if (belong > settings.max_records) throw new Error(`${belong} records of islam.museum belong to the country, more than "max_records" (${settings.max_records})`);

  // The address of each copy.
  const idOf = new Map<string, string>(), renamed: string[] = [];
  for (const r of chosen) {
    const cls = CLASS[clsOf(r.id)]!, slug = r.id.slice(r.id.indexOf('/') + 1), good = isSlug(slug) ? slug : slugify(slug);
    let id = `${cls}/${good}`;
    if (input.taken(id)) { id = `${cls}/${good}-im`; renamed.push(`\`${r.id}\` is \`${id}\` here: the museum has the address for another thing`); }
    idOf.set(r.id, id);
  }
  const unknown = new Map<string, string>();
  const kindOf = (cls: string, kind: string, id: string): string => {
    const k = KIND[cls]?.[kind] ?? kind;
    if (!input.kinds[cls]?.[k]) unknown.set(`${cls} "${kind}"`, id);
    return k;
  };

  // The sources that the copies cite. A source that the museum has stays the museum's own; one with a caught name is not named at all.
  const cited = new Set(chosen.flatMap((r) => strings(r.sources).slice(0, MOST_SOURCES)));
  const wanted = [...cited].filter((id) => !input.taken(id)).sort();
  const got = new Map(input.some(wanted).map((r) => [r.id, r]));
  const sources = new Map<string, Rec>();
  let [noSource, caughtSource] = [0, 0];
  for (const id of wanted) {
    const r = got.get(id), slug = id.slice(id.indexOf('/') + 1);
    const rec = r && isSlug(slug) ? sourceRec(r, settings.commit, kindOf) : undefined;
    if (!rec) noSource++; else if (textsOf(rec).some((t) => reader(t).length)) caughtSource++; else sources.set(id, rec);
  }
  const hasSource = (id: string): boolean => sources.has(id) || input.taken(id);

  // The records without their relations.
  const living = new Set([...all.values()].filter((r) => canBeLiving(r, input.born_from)).map((r) => r.id));
  const drop: Record<string, number> = {}, dropRows: Record<string, Record<string, number>> = {};
  const counts = { belong, copied: 0, joined: joined.size, living: 0, dropped: drop };
  const [held, dateRows, suggestions, hijriRows, forWriter, noRole]: [ImResult['held'], string[], string[], string[], string[], Record<string, number>] = [[], [], [], [], [], {}];
  type Work = ImBuilt & { im: ImRec; rows: string[]; rel: Rel[] };
  const made = new Map<string, Work>();
  let longLabel = 0;
  for (const r of chosen) {
    const w = build(r);
    if ('hold' in w) held.push({ id: r.id, item: w.item, caught: w.caught }); else made.set(r.id, w);
  }
  if (unknown.size) throw new Error(`the importer of islam.museum has no kind for ${unknown.size} kind(s) there; add each to KIND in tools/ingest/lib/im-build.ts:\n${[...unknown].map(([k, id]) => `  ${k} on ${id}`).join('\n')}`);

  function build(r: ImRec): Work | { hold: true; item: string; caught: number[] } {
    const cls = clsOf(r.id), ours = CLASS[cls]!, id = idOf.get(r.id)!, alive = living.has(r.id), q = numberOf(r);
    const src: Src[] = [imSource(r.id, settings.commit)];
    // A label of more than a few words is a text (words-of.ts), and a label has no number of a source. So such a record names the one source that it was copied
    // from: beside the books that islam.museum cites, whose licence nobody read, the label would count as their words.
    const long = wordsOf({ src, label: english(r) }).length > 0;
    if (long && strings(r.sources).length) longLabel++;
    if (!long) for (const s of strings(r.sources).slice(0, MOST_SOURCES)) if (hasSource(s) && !src.some((x) => x.id === s)) src.push({ id: s });
    const rows = src.map((s) => s.id), many = rows.length > 1;
    const s = (from: readonly string[] = []): { s?: number } => (many ? { s: Math.max(0, rows.indexOf(from.find((x) => rows.includes(x)) ?? HOME)) } : {});

    // The dates.
    const [a, b] = DATES[cls]!;
    const span = (v: unknown): [unknown, unknown] => (v && typeof v === 'object' && ('start' in v || 'end' in v) ? [(v as { start?: unknown }).start, (v as { end?: unknown }).end] : [v, undefined]);
    const first = span(r[a]), given = { start: first[0], end: b ? span(r[b])[0] : first[1] };
    if (cls === 'person') {
      for (const k of ['start', 'end'] as const) {
        if (!unverifiedLifeDate(given[k], r.summary)) continue;
        dateRows.push(`\`${r.id}\`, ${k}: unverified date from the automated enrichment pass`);
        given[k] = undefined;
      }
    }
    const dates: { start?: DateV; end?: DateV } = {}, kept: Record<string, KeptNote> = {};
    const facts: NonNullable<Rec['facts']> = [];
    for (const k of ['start', 'end'] as const) {
      const d: ReadDate | undefined = readDate(given[k], { bare: alive });
      if (!d) continue;
      if (d.v) dates[k] = { ...d.v, ...s(d.sources) };
      if (d.kept) kept[k] = d.kept;
      if (d.fault) dateRows.push(`\`${r.id}\`, ${k}: "${d.fault}"`);
      if (d.kept?.words) { facts.push({ k: 'date', v: `${cls === 'person' ? (k === 'start' ? 'born ' : 'died ') : k === 'end' ? 'until ' : ''}${d.kept.words}`, ...s(d.sources) }); hijriRows.push(`\`${r.id}\`, ${k}: ${d.kept.words}`); }
    }
    // One of the two is wrong, and nobody here can say which: neither stands in the record, nor what islam.museum notes of them.
    const said = { ...dates }, wrong = Boolean(said.start && said.end && endsFirst(said.start, said.end));
    if (wrong) {
      const row = (k: 'start' | 'end'): string => { const g = given[k] as { edtf?: unknown; sources?: unknown }, of = strings(g.sources).length ? strings(g.sources) : strings(r.sources); return `"${String(g.edtf)}" (${of.length ? of.join(', ') : 'no source named'})`; };
      suggestions.push(`\`${r.id}\`: it ends in ${said.end!.y}, before it begins in ${said.start!.y}, so neither date is in the copy. Begin: ${row('start')}; end: ${row('end')}; https://islam.museum/en/${r.id}/`);
      for (const k of ['start', 'end'] as const) { delete dates[k]; delete kept[k]; }
    }
    const work = cls === 'person' ? readDate(r.floruit, { bare: alive }) : undefined;
    // With dates that cannot be right nobody knows that it ended before 1900: a caught name then holds the whole record.
    const last = wrong ? undefined : dates.end?.y ?? (saysDate(given.end) ? nearYear((given.end as { hijri?: unknown }).hijri) : cls === 'event' ? dates.start?.y : undefined);

    // The names, each asked of the hard block alone.
    const more = [...(Array.isArray(r.names) ? r.names as { kind?: string; lang?: string; value?: string }[] : []).map((n) => ({ t: plain(n.value), lang: n.lang, type: NAME_TYPE[n.kind ?? ''] ?? 'variant' })),
      ...(Array.isArray(r.historical_names) ? r.historical_names as ({ lang?: string; value?: string } | string)[] : []).map((n) => ({ t: plain(typeof n === 'string' ? n : n.value), lang: typeof n === 'string' ? undefined : n.lang, type: 'old' }))]
      .filter((n) => n.t).map((n) => ({ ...n, lang: n.lang ?? languageOf(n.t) }));
    const found = namesIn({ labels: Object.fromEntries(Object.entries(r.label ?? {}).map(([l, t]) => [l, plain(t)])), more, languages, cls: ours, ...(last !== undefined ? { last } : {}), reader });
    const caught = new Set(found.caught);
    const item = reader(id).length || reader(r.id).length ? q ?? `${ours}/one-record` : id;
    const old = ours === 'place' || (last !== undefined && last < 1900);
    /** A text that a kept record may hold. A caught one goes alone from a record that ended before 1900; else the record stays out. */
    const free = (t: string): boolean => { const hits = reader(t); for (const n of hits) caught.add(n); return !hits.length; };
    const names: Name[] = [...found.names.map((n) => ({ ...n, ...s() })), ...found.more.flatMap((n): Name[] => {
      const type = more.find((m) => m.t.normalize('NFC') === n.t && m.lang === n.lang)?.type ?? 'variant';
      return n.t === found.label?.t || found.names.some((x) => x.t === n.t && x.lang === n.lang) ? [] : [{ ...n, type, ...s() }];
    })];

    for (const role of strings(r.roles)) {
      const v = input.occupation(role, r.id);
      if (!v) { add(noRole, role); continue; }
      if (!facts.some((f) => f.k === 'occupation' && f.v === v)) facts.push({ k: 'occupation', v, ...s() });
    }
    const fact = (k: string, v: string): void => { if (v && free(v)) facts.push({ k, v, ...s() }); };
    fact('material', strings(r.materials).map((m) => plain(m).replace(/-/g, ' ')).join(', '));
    if (cls === 'object') { fact('accession number', plain(r.accession_number)); fact('present location', plain(r.holding_institution)); }

    const sensitive = strings(r.sensitivity);
    const localFrame = input.contested?.has(numberOf(r) ?? '') ?? false;
    const disputed = localFrame || (Array.isArray(r.perspectives) && r.perspectives.length > 0);
    let desc: string | undefined;
    if (alive) desc = lineOfWork(facts.filter((f) => f.k === 'occupation').map((f) => String(f.v)));
    else if (!disputed && !descriptions.has(r.id)) {
      const summary = plain((r.summary as { en?: unknown } | undefined)?.en);
      if (!/^draft card for\b/i.test(summary)) desc = firstSentence(summary) || undefined;
    }
    if (desc && !free(desc)) desc = undefined;
    if (!alive && work) { const w: KeptNote = { ...(work.v ? { words: [work.v.p === 'circa' ? `about ${work.v.y}` : String(work.v.y), work.v.note].filter(Boolean).join('; ') } : {}), ...work.kept }; if (Object.keys(w).length) kept.floruit = w; }
    for (const [k, n] of Object.entries(kept)) if (n.note && !free(n.note)) { delete n.note; delete n.lang; if (!Object.keys(n).length) delete kept[k]; }
    const issue = plain(typeof r.issue === 'string' ? r.issue : (r.issue as { en?: unknown } | undefined)?.en);
    const x = {
      ...(sensitive.length ? { sensitivity: sensitive.length === 1 ? sensitive[0] : sensitive } : {}), ...(issue && !alive && free(issue) ? { issue } : {}), ...(Array.isArray(r.perspectives) && r.perspectives.length > 0 ? { perspectives: true } : {}),
      ...(r.kind && kindOf(ours, r.kind, r.id) !== r.kind ? { kind: r.kind } : {}), ...(Object.keys(kept).length ? { dates: kept } : {}),
    };
    const geo = pointOf(r);
    const theirs = (r.external_ids ?? {}) as Record<string, unknown>;
    const ext = { im: r.id, ...Object.fromEntries(Object.entries(EXT).flatMap(([k, form]) => { const v = String(theirs[k] ?? '').trim(); return form.test(v) ? [[k, v]] : []; })) };
    const flags = [...(localFrame || sensitive.some((f) => f === 'contested' || f === 'polemical') ? ['contested'] : []), ...(sensitive.includes('human-remains') ? ['human-remains'] : []), ...(sensitive.includes('figurative-prophet') ? ['no-depiction'] : [])]
      .filter((f) => input.flags[f]?.classes.includes(ours));
    const imp = [1, 2, 3].includes(r.importance as number) ? r.importance as 1 | 2 | 3 : 3;
    const kind = kindOf(ours, r.kind ?? '', r.id);
    const numbers = [...caught].sort((m, n) => m - n);
    if (!found.label || (numbers.length && !old)) return { hold: true, item, caught: numbers };

    if (cls === 'person' && q) {
      const theirYears = input.years?.(q);
      for (const [what, mine, other] of [['birth', said.start, theirYears?.born], ['death', said.end, theirYears?.died]] as const) if (mine && other?.length && other.every((y) => Math.abs(mine.y - y) > 2)) suggestions.push(`\`${r.id}\`: its year of ${what} is ${mine.y}, and the item ${q} of Wikidata says ${other.join(' or ')}`);
    }
    if (disputed) forWriter.push(`\`${id}\`: islam.museum sets out several positions, so its first sentence is not copied. Write one, with the link https://islam.museum/en/${r.id}/`);
    if (alive) counts.living++;
    const rec: Rec = {
      id, kind, label: found.label.t, ...(names.length ? { names } : {}), ...(desc ? { desc } : {}), tie: tieOf(r), ...dates, ...(geo ? { geo, geop: WIDE.has(r.kind ?? '') ? 'centroid' as const : r.coordinate_precision === 'site' ? 'exact' as const : 'approx' as const } : {}),
      ...(facts.length ? { facts } : {}), ext, x: { ...(Object.keys(x).length ? { im: x } : {}), ...(many ? { s: { ...(desc ? { desc: 0 } : {}), tie: 0, ...(geo ? { geo: 0 } : {}), ext: 0 } } : {}) },
      src, prov: { by: 'ingest/im', v: 1 }, own: 'im', imp, ...(flags.length ? { flags } : {}),
    };
    // islam.museum wrote the words of x.im itself; the sources that it cites gave it the facts.
    if (many && Object.keys(x).length) Object.assign(rec.x!.s as object, { im: 0 });
    if (!Object.keys(rec.x!).length) delete rec.x;
    return { rec, im: r, caught: numbers, item, rows, rel: [] };
  }

  /** What connects a record with the country, in one line made from its own statements. A statement that islam.museum is not sure of says so. */
  function tieOf(r: ImRec): string {
    const cls = clsOf(r.id), sign = why.get(r.id)!;
    if (cls === 'place' || cls === 'building') return `It lies in ${input.country}`;
    if (keep.has(r.id) && !TIES[cls]?.includes(sign)) return keep.get(r.id)!;
    if (cls === 'polity') return `One of the states of ${input.country}: ${sign === 'its capital' ? 'its capital lay here' : sign === 'a place that it ruled' ? 'it ruled a place here' : 'it stands in the list of this museum'}`;
    // Two statements on one place are one: "Born and died in Baghdad".
    const said: { words: string[]; name: string }[] = [];
    for (const t of TIES[cls]!) {
      if (living.has(r.id) && t === 'lived_in') continue;
      const x = relsOf(r).find((y) => y.type === t && y.target && why.has(find(y.target)?.id ?? ''));
      const name = x && english(find(x.target!)!), at = name && `${name}${x.confidence === 'medium' || x.confidence === 'low' ? ' (not certain)' : ''}`;
      if (!at || reader(name).length || input.canNameInTie?.(name) === false) continue;
      const words = TIE_WORDS[t]!, same = said.find((y) => y.name === at && / in$/.test(y.words.at(-1)!) && / in$/.test(words));
      if (same) { if (!same.words.includes(words)) same.words.push(words); } else if (!said.some((y) => y.name === at && y.words.includes(words))) said.push({ words: [words], name: at });
    }
    const text = said.slice(0, 2).map(({ words, name }) => `${words.slice(0, 2).map((x, i, all) => (i < all.length - 1 ? x.replace(/ in$/, '') : x)).join(' and ')} ${name}`).join('; ');
    return text ? text[0]!.toUpperCase() + text.slice(1) : `islam.museum connects this ${cls} with ${input.country}`;
  }

  // The relations. What a relation names and the eight classes do not have is read by its id.
  const foreign = new Map(input.some(new Set([...made.values()].flatMap((w) => relsOf(w.im).filter((x) => x.type && PRED[x.type] && x.target && !find(x.target)).map((x) => x.target!)))).map((r) => [r.id, r]));
  const dropped = (type: string, reason: string): void => { add(drop, reason); add(dropRows[reason] ??= {}, type); };
  let waiting = 0;
  for (const w of made.values()) {
    const field = (type: string, v: unknown): ImRel[] => strings(v).filter((t) => t.includes('/') && !relsOf(w.im).some((x) => x.type === type && x.target === t)).map((target) => ({ type, target }));
    for (const x of [...relsOf(w.im), ...field('located_in', w.im.location), ...field('part_of', w.im.part_of)]) {
      const type = x.type ?? '', p = PRED[type];
      const reason = relations.get(JSON.stringify([w.im.id, type, x.target]));
      if (reason) {
        dropped(type, 'a reader held this statement');
        suggestions.push(`\`${w.im.id}\`: ${type} \`${x.target}\` needs review. ${reason}`);
        continue;
      }
      if (!p || !input.predicates.has(p.p)) { dropped(type, 'the predicate is in no table'); continue; }
      const target = find(x.target ?? '') ?? foreign.get(x.target ?? '');
      const to = target && made.get(target.id);
      if (target && living.has(w.im.id) && type === 'lived_in') { dropped(type, 'the person may be living'); continue; }
      if (KIN.has(p.p) && (living.has(w.im.id) || (target && living.has(target.id)))) { dropped(type, 'the person may be living'); continue; }
      const q = target && numberOf(target);
      // The record that stands here, or the number under which a later step makes one: the gate resolves it at the end of the run.
      const id = to?.rec.id ?? (q ? input.museum(q) ?? `wikidata:${q}` : undefined);
      if (!id) { dropped(type, target ? (held.some((h) => h.id === target.id) ? 'the other record stays out' : 'the other record is not copied and has no Wikidata number') : 'islam.museum has no such record'); continue; }
      if (p.turn && !to) { dropped(type, 'it belongs on a record that is not copied'); continue; }
      const [on, other] = p.turn ? [to!, w.rec.id] : [w, id];
      if (other === on.rec.id) { dropped(type, 'it leads to the record itself'); continue; }
      if (on.rel.some((e) => e[0] === p.p && e[1] === other)) { dropped(type, 'it stands there already'); continue; }
      if (to && (p.p === 'student_of' || p.p === 'teacher_of')) {
        const [pupil, teacher] = p.p === 'student_of' ? [w.rec, to.rec] : [to.rec, w.rec];
        const conflict = notAtOneTime('student_of', pupil, teacher);
        if (conflict) {
          dropped(type, 'the dates contradict direct teaching');
          suggestions.push(`\`${w.im.id}\`: ${type} \`${target!.id}\` needs review. ${pupil.label} ${conflict}. https://islam.museum/en/${w.im.id}/`);
          continue;
        }
      }
      // Who learned from whom is a judgement: it stands here with the source that says so, or not at all. A relation from the other record brings its source with it.
      // A record that names islam.museum alone gets none: its words would then count as those of the book.
      if (p.p === 'influenced_by' && !strings(x.sources).some((s) => on.rows.includes(s))) {
        const s = on.rows.length > 1 ? strings(x.sources).find(hasSource) : undefined;
        if (!s) { dropped(type, 'no source for it can be named'); continue; }
        on.rec.src.push({ id: s });
        on.rows.push(s);
      }
      const quals = qualifiers(x, on);
      on.rel.push(Object.keys(quals).length ? [p.p, other, quals] : [p.p, other]);
      if (other.startsWith('wikidata:')) waiting++;
    }
  }
  /** From and to are years. What makes them less sure goes into the note, like the note of a date. */
  function qualifiers(x: ImRel, on: Work): Record<string, unknown> {
    const q: Record<string, unknown> = {}, notes: string[] = [];
    for (const [k, key, coarse] of [['start', 'from', 'fromd'], ['end', 'to', 'tod']] as const) {
      const d = readDate(x[k]);
      if (!d) continue;
      if (d.v?.p === 'decade' || d.v?.p === 'century') q[coarse] = { y: d.v.y, p: d.v.p }; else if (d.v) { q[key] = d.v.y; if (d.v.p === 'circa') q.circa = true; }
      const said = d.v?.note ?? d.kept?.words;
      if (said) notes.push(`${key} ${said}`);
    }
    if (notes.length) q.note = notes.join('; ');
    if (x.confidence === 'medium' || x.confidence === 'low') q.cert = x.confidence;
    if (on.rows.length > 1) q.s = Math.max(0, on.rows.indexOf(strings(x.sources).find((s) => on.rows.includes(s)) ?? HOME));
    return q;
  }

  const records: ImBuilt[] = [...made.values()].map(({ rec, im, caught, item, rel, rows }) => {
    // The notes of its dates and relations are its words too.
    if (rows.length > 1 && (rec.start?.note || rec.end?.note || rel.some((e) => e[2]?.note))) Object.assign(rec.x!.s as object, { notes: 0 });
    return { rec: rel.length ? { ...rec, rel } : rec, im, caught, item };
  });
  counts.copied = records.length;
  // Only the sources that a copy names.
  const named = new Set(records.flatMap((r) => r.rec.src.map((s) => s.id)));
  const cites = [...sources.values()].filter((r) => named.has(r.id));
  return { records: [...records, ...cites.map((rec) => ({ rec, caught: [], item: rec.id }))], held, counts, suggestions: suggestions.sort(), report: report() };

  function report(): Map<string, string[]> {
    const table = (o: Record<string, number>, says = ''): string[] => Object.entries(o).sort((m, n) => n[1] - m[1] || (m[0] < n[0] ? -1 : 1)).map(([k, n]) => `${k}${says}: ${n}`);
    const by = (list: Iterable<string>, key: (id: string) => string): Record<string, number> => { const o: Record<string, number> = {}; for (const id of list) add(o, key(id)); return o; };
    return new Map<string, string[]>([
      ['The commit', [`islam.museum at ${at}, ${belong} published records belong to the country: ${chosen.length} to copy, ${joined.size} joined to a record of the museum. ${expected} were expected`]],
      ['What belongs to the country, by class', table(by([...chosen.map((r) => r.id), ...joined.keys()], clsOf))],
      ['What brought them in', table(by([...chosen.map((r) => r.id), ...joined.keys()], (id) => `${clsOf(id)}, ${why.get(id)}`))],
      ['Left out, by reason', [...table(left), ...table(drafts).map((x) => `of the drafts, ${x}`), ...leftRows]],
      ['Joined to a record that the museum has', [...joined].map(([id, to]) => `\`${id}\` is \`${to}\``)],
      ['Another address', renamed],
      ['Relations that were dropped, by reason', Object.entries(dropRows).sort().flatMap(([reason, of]) => [`${reason}: ${drop[reason]}`, ...table(of).map((x) => `${reason}, ${x}`)])],
      ['Relations that wait for a later step', waiting ? [`${waiting} relation(s) lead to a Wikidata number that no step before this one has a record for`] : []],
      ['Dates that no rule reads', dateRows],
      ['Dates in the Hijri calendar alone: no year of the common era', hijriRows],
      ['Roles that are no occupation', table(noRole)],
      ['Persons who may be living', records.filter((r) => living.has(r.im!.id)).map((r) => `\`${r.rec.id}\``)],
      ['A first sentence that a writer must write', forWriter],
      ['The sources', [`${cites.length} source(s) of islam.museum are copied`, ...(longLabel ? [`${longLabel} record(s) have a label of more than a few words and name islam.museum alone as their source`] : []), ...(noSource ? [`${noSource} cited source(s) have no record there`] : []), ...(caughtSource ? [`${caughtSource} cited source(s) are not named here (the content-safety rule)`] : [])]],
    ]);
  }
}

/** Every text of a source record that a page can show. */
const textsOf = (r: Rec): string[] => [r.id, r.label, r.page ?? '', ...(r.facts ?? []).map((f) => String(f.v))];
const PRINTED = new Set(['book', 'article', 'thesis', 'journal']);
/** A source as a record of the class source. The day on which a web page was read stands there as its date, so a year is taken for print alone. */
export function sourceRec(r: ImRec, commit: string, kindOf: (cls: string, kind: string, id: string) => string): Rec | undefined {
  const label = english(r) || plain(r.title);
  if (!label) return undefined;
  const kind = kindOf('source', String(r.type ?? ''), r.id);
  type Author = { family?: string; given?: string; literal?: string };
  const authors = (Array.isArray(r.author) ? r.author as Author[] : []).map((a) => plain(a.literal ?? [a.given, a.family].filter(Boolean).join(' '))).filter(Boolean);
  const year = Number(((r.issued as { 'date-parts'?: unknown[][] } | undefined)?.['date-parts']?.[0] ?? [])[0]);
  const facts: NonNullable<Rec['facts']> = [
    ...(authors.length ? [{ k: 'author', v: authors.length > 3 ? `${authors[0]} and others` : authors.join(', ') }] : []), ...(plain(r.publisher) ? [{ k: 'publisher', v: plain(r.publisher) }] : []),
    ...(PRINTED.has(kind) && Number.isInteger(year) && year > 0 ? [{ k: 'year', v: year }] : []),
  ];
  // The catalogue entry is itself an address for the citation. Keep a direct link to the work wherever one was supplied.
  const catalogue = imSource(r.id, commit);
  const page = typeof r.URL === 'string' && /^https?:\/\/\S+$/.test(r.URL) ? r.URL : catalogue.url;
  return { id: r.id, kind, label, ...(facts.length ? { facts } : {}), ext: { im: r.id }, page, src: [catalogue], prov: { by: 'ingest/im', v: 1 }, own: 'im', imp: 3 };
}
