// From the items of Wikidata to the place records of a museum (contracts/places.md): which items become a place, their names, their position,
// where they lie, and what the gazetteers add. No file is read here and none is written: the importer (../places.ts) gives what it read, and
// the tests give made-up items of Testland.
import type { Area } from '../../../site/lib/store.ts';
import { imSource } from './im-read.ts';
import { areasAbove, ownAreas } from '../../lib/units.ts';
import { dateFromWikidata } from './chronology.ts';
import type { FixFile } from './fixes.ts';
import { distanceKm, pointOf } from './geo.ts';
import { AS_AT_WIKIDATA, latinNames, type Group, type LatinEntry, type LatinName, type Unlabelled } from './latin-names.ts';
import type { Verdict } from './leftout.ts';
import { blockReader, inScript, namesIn, type BlockReader, type NameLanguages, type NamesFound } from './names-in.ts';
import { arAgree, latPlain, likeLabels } from './placenames.ts';
import { slugify } from './slug.ts';
import type { CodedPoint } from './tables.ts';
import type { Name, Rec, Rel, Src } from './types.ts';
import { best, classify, ids, quals, SETTLEMENT_KINDS, unitOf, val, type WdEntity, type WdLabel, type WdTime } from './wd.ts';

export type Row = [id: string, label: string, reason: string];
/** ingest/places.json (contracts/places.md, section 8). */
export type PlaceSettings = {
  v: 1; floor: 'A' | 'C'; max_records: number; expect?: { records: number; within: number };
  nature_wikipedias: number; pleiades_only: boolean; join_km: { pleiades: number; thurayya: number; same_name: number };
  units: string | null; name_languages: NameLanguages;
  /** The lists of OCHA whose positions may be read: the name in the joined file of the ground work, and the path of the file. */
  ocha?: Record<string, string>;
  hold_points?: [id: string, reason: string][];
  /** Items that identify a polity as well as the place. Retain the place and its sources, reserving the QID for the polity. */
  polity_items?: Row[];
  hold_types: [id: string, reason: string][]; contested: Row[]; keep: Row[]; leave_out: Row[];
};
const KEYS = new Set(['v', 'about', 'floor', 'max_records', 'expect', 'nature_wikipedias', 'pleiades_only', 'join_km', 'units', 'name_languages', 'ocha', 'hold_points', 'polity_items', 'hold_types', 'contested', 'keep', 'leave_out']);
const Q = /^Q[1-9]\d*$/;
export const UNITS_OF_IRAQ = 'iraq-admin-divisions';

/** The same named rows are used by places and the Wikidata importer. */
export function rowFaults(k: string, rows: unknown, n = 3): string[] {
  if (!Array.isArray(rows) || rows.some((r) => !Array.isArray(r) || r.length !== n || !Q.test(String(r[0])) || r.some((x) => typeof x !== 'string' || !x.trim()))) {
    return [`"${k}" holds rows [${n === 3 ? '"Q…", "the label in the data", "the reason"' : '"Q…", "the reason"'}]`];
  }
  return new Set(rows.map((r) => r[0])).size === rows.length ? [] : [`"${k}" names one item twice`];
}

/** What is wrong with the settings, but for `name_languages`, which names-in.ts reads. Pure. */
export function settingFaults(s: PlaceSettings): string[] {
  if (!s || typeof s !== 'object' || s.v !== 1) return ['it is { "v": 1, … } (contracts/places.md, section 8)'];
  const out: string[] = [];
  const positive = (x: unknown): boolean => typeof x === 'number' && Number.isFinite(x) && x > 0;
  for (const k of Object.keys(s)) if (!KEYS.has(k)) out.push(`the key "${k}" is not one of the settings`);
  if (s.floor !== 'A' && s.floor !== 'C') out.push('"floor" is "A" or "C"');
  if (!positive(s.max_records)) out.push('"max_records" is a number above 0');
  if (s.expect !== undefined && !(positive(s.expect.records) && positive(s.expect.within) && s.expect.within < 1)) out.push('"expect" is { "records": <number>, "within": <part of 1> }');
  if (!positive(s.nature_wikipedias)) out.push('"nature_wikipedias" is a number above 0');
  if (typeof s.pleiades_only !== 'boolean') out.push('"pleiades_only" is true or false');
  for (const k of ['pleiades', 'thurayya', 'same_name'] as const) if (!positive(s.join_km?.[k])) out.push(`"join_km": "${k}" is a number of kilometres`);
  if (s.units !== null && s.units !== UNITS_OF_IRAQ) out.push(`"units" is null or "${UNITS_OF_IRAQ}"`);
  out.push(...rowFaults('hold_types', s.hold_types, 2));
  for (const key of ['contested', 'keep', 'leave_out'] as const) out.push(...rowFaults(key, s[key]));
  if (s.polity_items !== undefined) out.push(...rowFaults('polity_items', s.polity_items));
  const points = s.hold_points;
  if (points !== undefined) {
    if (!Array.isArray(points) || points.some((r) => !Array.isArray(r) || r.length !== 2 || typeof r[0] !== 'string' || !/^(?:Q|pleiades:)[1-9]\d*$/.test(r[0]) || typeof r[1] !== 'string' || !r[1].trim())) out.push('"hold_points" holds rows ["Q… or pleiades:…", "the reason"]');
    else if (new Set(points.map(([id]) => id)).size !== points.length) out.push('"hold_points" names one item twice');
  }
  return out;
}

// ---- What the importer gives ------------------------------------------------------------------------------------------------------------

type Point = [number, number];
export type PleiadesPlace = { id: string; title: string; types: string[]; precision: string; geo?: Point; periods: string; description?: string };
export type Pleiades = { places: ReadonlyMap<string, PleiadesPlace>; /** The attested names of a place, with their language, and all its names in Latin letters. */ names: ReadonlyMap<string, { attested: { t: string; lang: string }[]; latin: string[] }>; lines: string[] };
export type ThurayyaPlace = { id: string; ar: string; latin: string; geo: Point; /** Its name in plain letters, and its sort: "towns", "regions". */ plain?: string; type?: string };
export type ListedUnit = { id: string; level: number; ar: string; en: string; parent: string | null; file: string; geo?: Point };
export type OchaPair = { item: string; list: string; code: string; match: string; candidates: number; inside: boolean };
export type OchaList = { path: string; source: string; points: ReadonlyMap<string, CodedPoint> };
export type Outline = { inside(lat: number, lon: number): boolean; /** Kilometres to the nearest edge, for a point outside. */ away(lat: number, lon: number): number };
export type PlacesInput = {
  country: string; settings: PlaceSettings;
  selected?: readonly Pick<Rec, 'id' | 'geo' | 'label' | 'names'>[];
  entities: () => Iterable<WdEntity>;
  /** What the importer `wikidata` will do with an item that is no place. */
  verdict: (e: WdEntity) => Verdict;
  labels: ReadonlyMap<string, WdLabel>;
  areas: readonly Pick<Area, 'id' | 'label'>[]; /** From the item of a unit to its area. */ table: ReadonlyMap<string, string>;
  /** The items that schema/admin.json names: units, whatever their type. */
  unitItems?: ReadonlySet<string>;
  rels?: FixFile['rels']; relabel?: readonly string[][]; /** Items that the type table leaves out by name. */ out?: ReadonlyMap<string, string>;
  firstDatedYear: number; /** The last day of the harvest, "2026-12-26". */ harvested: string;
  dayOf: (path: string) => string; urlOf?: (path: string) => string | undefined;
  mint: (candidates: string[], keys: string[]) => string;
  mustNotMiss?: readonly string[]; gazetteer?: ReadonlySet<string>;
  /** The box of the museum's map: while there is no outline, a point in it is taken before one outside it. */
  frame?: readonly number[]; outline?: Outline;
  pleiades?: Pleiades; thurayya?: { places: ThurayyaPlace[]; path: string }; units?: ListedUnit[]; pairs?: OchaPair[]; /** Entries of other gazetteers with a name in Latin letters. Asked for only when a place has no label. */ latin?: () => LatinEntry[]; ocha?: ReadonlyMap<string, OchaList>; ochaSource?: string;
  /** The published places of islam.museum, by their Wikidata number. */
  im?: { commit: string; of: ReadonlyMap<string, string> };
  reader?: BlockReader;
};
export type BuiltPlace = { rec: Rec; lines: string[][]; raw: string[]; /** The Wikidata number, or nothing for a place that Pleiades alone has. */ item?: string; caught: number[] };
export type PlacesBuilt = { places: BuiltPlace[]; /** The places in the country that have no published name in Latin letters, one line of JSON for each. */ unnamed: string[]; /** Names that were caught in items that did not become a record. */ held: { item: string; caught: number[] }[]; counts: Counts; report: Map<string, string[]> };
export type Counts = { inside: number; abroad: number; pleiadesOnly: number; rules: Record<string, number>; kinds: Record<string, number>; refused: number; ocha: number; withArea: number; withoutArea: number; twoAreas: number; withoutPosition: number };

// ---- The kinds --------------------------------------------------------------------------------------------------------------------------

/** Rule a of the floor. */
export const UNIT_KINDS: ReadonlySet<string> = new Set(['province', 'governorate', 'regency', 'district', 'subdistrict']);
/** Rule b. */
const TOWN_KINDS: ReadonlySet<string> = new Set(['city', 'town', 'ancient-city', 'former-settlement']);
/** Rule f. */
const NATURE: ReadonlySet<string> = new Set(['bay', 'beach', 'cape', 'cave', 'desert', 'dune-field', 'forest', 'gorge', 'gulf', 'hill', 'island', 'lagoon', 'lake', 'mountain', 'mountain-range', 'oasis', 'ocean', 'pass', 'peninsula', 'plain', 'plateau', 'reef', 'river', 'sea', 'spring', 'strait', 'valley', 'wadi', 'waterfall']);
/** Kinds whose position is a spot. The point of every other kind is a middle point. */
const SPOTS: ReadonlySet<string> = new Set(['city', 'town', 'village', 'quarter', 'hamlet', 'settlement', 'ancient-city', 'ancient-place', 'former-settlement', 'site', 'mine', 'spring', 'cave', 'pass', 'waterfall', 'mountain', 'hill', 'cape']);
const RANGE = 'Q46831';
/** The levels of a list of units. */
const LEVEL: Record<string, number> = { governorate: 1, district: 2, subdistrict: 3 };
/** Places where people live or lived, of any size. */
const SETTLED: ReadonlySet<string> = new Set([...SETTLEMENT_KINDS, 'ancient-city', 'former-settlement']);
/** The sorts of al-Thurayya that are such places. */
const THURAYYA_SETTLED: ReadonlySet<string> = new Set(['metropoles', 'capitals', 'towns', 'villages']);
/** The order of the list of places without a name in Latin letters. */
const FIRST = ['city', 'governorate', 'province', 'regency', 'district', 'subdistrict', 'town', 'ancient-city', 'former-settlement'];
/** Languages that nobody speaks as a mother tongue today. */
const DEAD: ReadonlySet<string> = new Set(['grc', 'hit', 'hlu', 'akk', 'sux', 'arc', 'uga', 'phn', 'xld', 'xlc', 'xcr', 'xpg', 'hbo', 'pal', 'kaw']);
const MAX_NAMES = 8;
/** An item can be named by what will be a record: the properties, by the class of that record. */
const NAMED_BY: Record<string, readonly string[]> = { person: ['P19', 'P20', 'P119'], monument: ['P131', 'P276', 'P159'], event: ['P131', 'P276'], object: ['P131', 'P276', 'P189'], state: ['P36'] };
/** The types of Pleiades that make a place of their own (section 4.3). */
const PLEIADES_TYPES: ReadonlySet<string> = new Set(['settlement', 'urban', 'archaeological-site', 'tell', 'fort', 'fort-2', 'sanctuary', 'station', 'port', 'tumulus', 'cemetery']);

// ---- Small rules ------------------------------------------------------------------------------------------------------------------------

/** The day of a Wikidata time as text that can be compared. A year alone is its first day. */
const dayText = (v: WdTime): string | undefined => { const m = /^\+0*(\d{1,4})-(\d\d)-(\d\d)/.exec(v.t); return m ? `${m[1]!.padStart(4, '0')}-${m[2] === '00' ? '01' : m[2]}-${m[3] === '00' ? '01' : m[3]}` : undefined; };
/** The items of the statements of P131 that hold today: none with an end, none that begins after the harvest, and of the rest the preferred ones where there is one. Pure. */
export function currentUnits(e: WdEntity, harvested: string, property = 'P131'): string[] {
  const now = (e.c[property] ?? []).filter((s) => {
    const q = quals(s) as { P582?: unknown; P580?: WdTime };
    if (q.P582 !== undefined) return false;
    const from = q.P580?.t ? dayText(q.P580) : undefined;
    return !from || from <= harvested;
  });
  const normal = (s: unknown): boolean => Boolean(s && typeof s === 'object' && (s as { n?: number }).n);
  const pref = now.filter((s) => !normal(s));
  return [...new Set((pref.length ? pref : now).map((s) => val<unknown>(s)).filter((v): v is string => typeof v === 'string' && Q.test(v)))];
}

/** The nearest unit above an item that has a record: up P131, at most five steps. Pure. */
export function nearestUnit(item: string, up: (q: string) => readonly string[], has: (q: string) => boolean): string | undefined {
  const seen = new Set([item]);
  let now = [item];
  for (let step = 0; step < 5 && now.length; step++) {
    const next = now.flatMap((q) => up(q)).filter((q) => !seen.has(q) && seen.add(q));
    const found = next.find(has);
    if (found) return found;
    now = next;
  }
  return undefined;
}

const latin = (t: string): boolean => inScript(t, ['Latn']);
const arabic = (t: string): boolean => inScript(t, ['Arab']);
/** Two spellings of one name, in Latin or in Arabic letters; in another script the same letters. */
const sameName = (a: string, b: string): boolean => {
  if (a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase()) return true;
  if (latin(a) && latin(b)) { const p = latPlain(a); return p.length >= 3 && p === latPlain(b); }
  return arabic(a) && arabic(b) && arAgree([a], [b]);
};
/** The test of an alias (section 3.2): nothing, or why it is not kept. `labels` are the names of the item, `others` those of the joined places. Pure. */
export function aliasFault(alias: string, labels: readonly string[], others: readonly string[] = []): string | undefined {
  if (/\||\p{N}/u.test(alias) || /[.。]$/.test(alias) || alias.split(/\s+/).length > 4) return 'is no plain name';
  if (others.some((o) => sameName(alias, o))) return undefined;
  if (latin(alias) ? labels.some((l) => latin(l) && likeLabels(alias, [], l, [])) : arabic(alias) && arAgree([alias], labels.filter(arabic))) return undefined;
  return 'is not like a label';
}

/** The names of an Arabic list of units without the word for the unit. */
export const bareUnit = (ar: string): string => ar.trim().replace(/^(?:محافظة|محافظه|قضاء|ناحية|ناحيه)\s+/, '');

type Placed = { geo: Point; geop: 'exact' | 'centroid' | 'approx'; rough: boolean };
/** The position that Wikidata states (section 3.3). Pure. */
export function positionOf(e: WdEntity, kind: string, inside: (lat: number, lon: number) => boolean): Placed | undefined {
  const all = e.c.P625 ?? [];
  const geo = pointOf(best(e, 'P625'), inside) ?? pointOf(all, inside);
  if (!geo) return undefined;
  const from = all.find((x) => { const p = val<unknown>(x); return Array.isArray(p) && p[0] === geo[0] && p[1] === geo[1]; }) as { pr?: number } | undefined;
  const rough = from !== undefined && !Array.isArray(from) && from.pr !== undefined;
  const spot = SPOTS.has(kind) && !ids(e, 'P31').includes(RANGE);
  return { geo, geop: rough ? 'approx' : spot ? 'exact' : 'centroid', rough };
}

/** Which rules of the floor let an item in the country through (section 4.2). */
export function floorOf(e: WdEntity, kind: string, o: { settings: Pick<PlaceSettings, 'floor' | 'nature_wikipedias'>; must: ReadonlySet<string>; named: ReadonlySet<string>; unit: boolean }): string[] {
  const out: string[] = [];
  if (UNIT_KINDS.has(kind) || o.unit) out.push('a');
  if (TOWN_KINDS.has(kind)) out.push('b');
  if (e.c.P1584?.length) out.push('c');
  // A page that a program made is no sign that a place is known: neither for the list, which was ranked by pages, nor for rule f.
  const people = e.npl ?? e.nsl;
  if (o.must.has(e.q) && (people > 0 || !e.nsl)) out.push('d');
  if (o.named.has(e.q)) out.push('e');
  if (NATURE.has(kind) && (e.sl.en || e.sl.ar) && people >= o.settings.nature_wikipedias) out.push('f');
  if (!out.length && o.settings.floor === 'C' && SETTLEMENT_KINDS.has(kind) && e.c.P625?.length) out.push('C');
  return out;
}

export const texts = (e: WdEntity, p: string): { t: string; lang: string; ended: boolean }[] => (e.c[p] ?? []).flatMap((s) => { const v = val<{ mt?: string; l?: string }>(s); return v?.mt && v.l ? [{ t: v.mt.normalize('NFC').replace(/\s+/g, ' ').trim(), lang: v.l === 'mul' ? 'en' : v.l, ended: quals(s).P582 !== undefined }] : []; });

/** The rows of `names` but for the aliases and the gazetteers. Pure. */
export function nameRows(e: WdEntity, found: NamesFound): Name[] {
  const label = found.label!.t;
  const rows: Name[] = [];
  const free = (t: string, lang: string): boolean => found.more.some((n) => n.t === t && n.lang === lang);
  for (const { t, lang, ended } of texts(e, 'P1448')) if (free(t, lang) && !rows.some((r) => r.t === t && r.lang === lang) && !(lang === 'en' && t === label)) rows.push({ t, lang, type: ended ? 'old' : 'official', s: 0 });
  for (const { t, lang } of found.names) if (!rows.some((r) => r.t === t && r.lang === lang)) rows.push({ t, lang, ...(DEAD.has(lang) ? { type: 'ancient' } : {}), s: 0 });
  for (const { t, lang } of texts(e, 'P1705')) {
    if (!free(t, lang)) continue;
    const there = rows.find((r) => r.t === t && r.lang === lang);
    if (there) there.type ??= 'native';
    else if (t !== label && !rows.some((r) => r.t === t)) rows.push({ t, lang, type: DEAD.has(lang) ? 'ancient' : 'native', s: 0 });
  }
  return rows;
}

// ---- The whole --------------------------------------------------------------------------------------------------------------------------

type Chosen = { e: WdEntity; kind: string; abroad: boolean; rules: string[]; found: NamesFound; label: string };
type Work = Chosen & { latin?: LatinName;  place?: Placed; from: 'wikidata' | 'pleiades' | 'ocha'; pleiades?: PleiadesPlace; thurayya?: ThurayyaPlace; unit?: ListedUnit; code?: { list: OchaList; code: string } };
const TOP = 200;
const byNumber = (a: string, b: string): number => Number(a.slice(1)) - Number(b.slice(1));
const inc = (m: Map<string, number>, k: string): void => void m.set(k, (m.get(k) ?? 0) + 1);
const largest = (m: ReadonlyMap<string, number>): [string, number][] => [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));

export function buildPlaces(input: PlacesInput): PlacesBuilt {
  const { settings: set, country, reader = blockReader, labels, harvested } = input;
  const languages = set.name_languages;
  const held = new Map(set.hold_types);
  const [keep, leave, contested] = [set.keep, set.leave_out, set.contested].map((rows) => new Map(rows.map((r) => [r[0], r])));
  const polity = new Map((set.polity_items ?? []).map((r) => [r[0], r]));
  const relabel = new Map((input.relabel ?? []).map((r) => [r[0]!, r]));
  const must = new Set(input.mustNotMiss ?? []);
  const unitItems = new Set([...(input.unitItems ?? []), ...input.table.keys()]);
  const nameOf = (q: string): string => labels.get(q)?.en ?? 'no label';

  // The first way through the items: what each names, and the units above it.
  const above = new Map<string, string[]>();
  const named = new Set<string>();
  const known = new Map<string, string>();
  const unlisted = new Map<string, number>();
  const heldCount = new Map<string, number>();
  const asked = new Set([...keep!.keys(), ...leave!.keys(), ...contested!.keys(), ...polity.keys(), ...relabel.keys(), ...(input.rels ?? []).filter((r) => r.pred === 'in_area').map((r) => r.wikidata)]);
  const stored = new Map<string, string[]>();
  const inCountry = (e: WdEntity): boolean => best(e, 'P17').some((s) => val(s) === country);
  for (const e of input.entities()) {
    const units = currentUnits(e, harvested);
    if (units.length) above.set(e.q, units);
    if (asked.has(e.q)) stored.set(e.q, [...new Set([e.en, e.l?.en, e.l?.mul, ...Object.values(e.l ?? {}), e.ar].filter((x): x is string => Boolean(x)))]);
    const v = input.verdict(e);
    if (!v.keep) {
      known.set(e.q, v.reason);
      if (v.why === 'type not in the table' && (inCountry(e) || must.has(e.q))) for (const t of ids(e, 'P31')) inc(unlisted, t);
      continue;
    }
    known.set(e.q, v.cls);
    if (v.cls !== 'place') for (const p of NAMED_BY[v.cls] ?? []) for (const q of ids(e, p)) named.add(q);
    // The seat of a unit that comes in whatever else is said of it.
    else if (inCountry(e) && (UNIT_KINDS.has(v.kind) || unitItems.has(e.q))) for (const q of ids(e, 'P36')) named.add(q);
  }
  const faults = [...keep!.values()].filter(([q]) => stored.has(q) && known.get(q) !== 'place').map(([q, label]) => `"keep": ${q} "${label}" is no place by the type table`);
  for (const [name, rows] of [['keep', keep], ['leave_out', leave], ['contested', contested], ['polity_items', polity]] as const) for (const [q, label] of rows!.values()) {
    const of = stored.get(q);
    if (!of) faults.push(`"${name}": ${q} "${label}" is no item of the stored file`);
    else if (!of.includes(label)) faults.push(`"${name}": ${q} has not the label "${label}" in the stored file`);
  }
  for (const [q, label] of relabel.values()) if (stored.has(q!) && !stored.get(q!)!.includes(label!)) faults.push(`schema/record-fixes.json, "labels": ${q} has not the label "${label}" in the stored file`);
  if (faults.length) throw new Error(`ingest/places.json does not fit the harvest:\n  ${faults.join('\n  ')}`);
  const up = (q: string): readonly string[] => above.get(q) ?? [];

  // The second way: the floor and the names.
  const chosen: Chosen[] = [];
  const heldItems: PlacesBuilt['held'] = [];
  const left = new Map<string, number>();
  const reasons = new Map<string, string>();
  const [labelled, noCountry]: [string[], string[]] = [[], []];
  let gazetteerLeft = 0;
  for (const e of input.entities()) {
    const holds = ids(e, 'P31').filter((t) => held.has(t));
    if (holds.length) { for (const t of holds) inc(heldCount, t); reasons.set(e.q, 'its type is held'); continue; }
    const c = classify(e);
    if (!c || c === 'skip' || c.cls !== 'place') continue;
    const inside = inCountry(e);
    const rules = floorOf(e, c.kind, { settings: set, must, named, unit: unitItems.has(e.q) });
    const kept = keep!.has(e.q);
    const drop = (why: string): void => { reasons.set(e.q, why); if (inside) { inc(left, `${c.kind}: ${why}`); if (input.gazetteer?.has(e.q)) gazetteerLeft++; } };
    if (leave!.has(e.q)) { drop('named under "leave_out"'); continue; }
    if (input.out?.has(e.q) && !kept) { drop('left out by name in the type table'); continue; }
    if (!kept && (inside ? !rules.length : !rules.includes('e'))) { drop(inside ? 'below the floor' : 'outside the country, and no record names it'); continue; }
    const found = namesIn({ labels: e.l ?? {}, ...(e.al ? { aliases: e.al } : {}), ...(e.sl.en ? { title: e.sl.en } : {}), more: [...texts(e, 'P1448'), ...texts(e, 'P1705')], languages, cls: 'place', reader });
    if (found.caught.length && (!found.label || found.hold)) { heldItems.push({ item: e.q, caught: found.caught }); drop('its names are held back'); continue; }
    if (!found.label) { chosen.push({ e, kind: c.kind, abroad: !inside, rules: kept && !rules.length ? ['keep'] : rules, found, label: '' }); continue; }
    if (!['en', 'mul', 'title'].includes(found.label.from)) labelled.push(`${e.q}: "${found.label.t}" (${found.label.from})`);
    if (!e.c.P17?.length) noCountry.push(`${e.q} "${found.label.t}"`);
    const own = relabel.get(e.q)?.[2];
    if (own) found.label = { t: own, from: 'en' };
    chosen.push({ e, kind: c.kind, abroad: !inside, rules: kept && !rules.length ? ['keep'] : rules, found, label: found.label.t });
  }
  // The position and the joins.
  const [refused, listed]: [string[], string[]] = [[], []];
  const box = input.frame;
  const near = input.outline ? (lat: number, lon: number) => input.outline!.inside(lat, lon) : box?.length === 4 ? (lat: number, lon: number) => lon >= box[0]! && lat >= box[1]! && lon <= box[2]! && lat <= box[3]! : () => true;
  const outsideRows: string[] = [];
  let work = chosen.map((c): Work => {
    let place = positionOf(c.e, c.kind, c.abroad ? () => true : near);
    if (place && input.outline && !c.abroad && !input.outline.inside(...place.geo) && input.outline.away(...place.geo) > 5) { outsideRows.push(`${c.e.q} "${c.label}": ${place.geo.join(', ')}`); place = undefined; }
    return { ...c, ...(place ? { place } : {}), from: 'wikidata' };
  });

  const claims = new Map<string, Work[]>();
  const numbersOf = (w: Work): string[] => [...new Set(best(w.e, 'P1584').map((x) => String(val(x))))];
  if (input.pleiades) {
    for (const w of work) for (const id of numbersOf(w)) claims.set(id, [...(claims.get(id) ?? []), w]);
    for (const w of work) for (const id of numbersOf(w)) {
      const no = (why: string): void => void refused.push(`Pleiades ${id} and ${w.e.q} "${w.label || 'no label'}": ${why}`);
      const p = input.pleiades.places.get(id);
      if (claims.get(id)!.length > 1) { no(`${claims.get(id)!.length} items name it`); continue; }
      if (!p) { no('the dump has no such place'); continue; }
      if (w.place && p.geo && distanceKm(w.place.geo, p.geo) > set.join_km.pleiades) { no(`the points lie ${Math.round(distanceKm(w.place.geo, p.geo))} km apart`); continue; }
      if (w.pleiades) { no(`the item is joined to ${w.pleiades.id} already`); continue; }
      w.pleiades = p;
    }
    for (const w of work) if (!w.place && w.pleiades?.geo && /^(?:precise|rough)$/.test(w.pleiades.precision)) {
      const rough = w.pleiades.precision === 'rough';
      w.place = { geo: w.pleiades.geo, geop: rough ? 'approx' : SPOTS.has(w.kind) ? 'exact' : 'centroid', rough };
      w.from = 'pleiades';
    }
  }

  const arabicOf = (w: Work): string[] => [...w.found.names, ...w.found.aliases, ...w.found.more].filter((n) => n.lang === 'ar' && !aliasShape(n.t)).map((n) => n.t);
  if (input.thurayya) {
    // A name and a point are needed on both sides, and one place alone on both sides.
    const answers = input.thurayya.places.map((t) => ({ t, of: work.filter((w) => w.place && Math.abs(w.place.geo[0] - t.geo[0]) < 1 && distanceKm(w.place.geo, t.geo) <= set.join_km.thurayya && arAgree(arabicOf(w), [t.ar])) }));
    const times = new Map<Work, number>();
    for (const a of answers) for (const w of a.of) times.set(w, (times.get(w) ?? 0) + 1);
    for (const { t, of } of answers) {
      if (of.length === 1 && times.get(of[0]!) === 1) of[0]!.thurayya = t;
      else if (of.length) refused.push(`al-Thurayya ${t.id} and ${of.map((w) => `${w.e.q} "${w.label || 'no label'}"`).join(', ')}: ${of.length > 1 ? `${of.length} places answer` : 'the item answers to a second place of the list'}`);
    }
  }

  const lacking: string[] = [];
  if (input.units) {
    const joined = new Map<string, string>();
    for (const n of [1, 2, 3]) {
      const rows = input.units.filter((u) => u.level === n);
      const under = (w: Work, parent: string | null): boolean => { if (parent === null) return true; const q = joined.get(parent); return q !== undefined && nearestUnit(w.e.q, up, (x) => x === q) !== undefined; };
      const answers = rows.map((u) => ({ u, of: work.filter((w) => !w.abroad && LEVEL[w.kind] === n && arAgree(arabicOf(w).map(bareUnit), [bareUnit(u.ar)]) && under(w, u.parent)) }));
      const times = new Map<Work, number>();
      for (const a of answers) for (const w of a.of) times.set(w, (times.get(w) ?? 0) + 1);
      for (const { u, of } of answers) {
        if (of.length === 1 && times.get(of[0]!) === 1) { of[0]!.unit = u; joined.set(u.id, of[0]!.e.q); }
        else if (of.length) refused.push(`the unit ${u.id} "${u.en}" and ${of.map((w) => `${w.e.q} "${w.label || 'no label'}"`).join(', ')}: ${of.length > 1 ? `${of.length} units answer` : 'the item answers to a second unit of the list'}`);
        else lacking.push(`${u.id} "${u.en}" (level ${u.level})${u.parent && !joined.has(u.parent) ? ': its parent is not joined' : ''}`);
      }
    }
  }

  // A place without a label asks the sources of the harvest for a published name (section 3.8). The rest stays out, and is listed.
  const unnamed: { row: string; first: number }[] = [];
  const bare = work.filter((w) => !w.label);
  if (bare.length) {
    const groupOf = (kind: string): Group | undefined => (SETTLED.has(kind) ? 'settlement' : LEVEL[kind] ? `unit-${LEVEL[kind] as 1 | 2 | 3}` : undefined);
    const own = (w: Work): string[] => [...new Set([...w.found.names, ...w.found.more].map((n) => n.t).filter((t) => !latin(t)))];
    const entries: LatinEntry[] = [
      ...(input.thurayya?.places ?? []).flatMap((t): LatinEntry[] => (t.plain && THURAYYA_SETTLED.has(t.type ?? '') ? [{ source: 'source/al-thurayya', id: t.id, path: input.thurayya!.path, t: t.plain, names: [t.ar], geo: t.geo, group: 'settlement' }] : [])),
      ...bare.flatMap((w): LatinEntry[] => (w.pleiades ? [{ source: 'source/pleiades', id: w.pleiades.id, path: input.pleiades!.lines[0]!, t: w.pleiades.title, numbers: { pleiades: w.pleiades.id } }] : [])),
      // A unit of the list that the join by code and parent did not reach may still have the same name, level and spot.
      ...(input.units ?? []).flatMap((u): LatinEntry[] => (u.geo && !work.some((w) => w.unit === u) ? [{ source: `source/${UNITS_OF_IRAQ}`, id: u.id, path: u.file, t: u.en, names: [bareUnit(u.ar)], geo: u.geo, group: `unit-${u.level}` as Group }] : [])),
      ...(input.latin?.() ?? []),
    ];
    const asked = bare.map((w): Unlabelled => {
      const one = w.found.aliases.filter((n) => n.lang === 'en' && !aliasFault(n.t, [n.t])), group = groupOf(w.kind), geonames = best(w.e, 'P1566').map((x) => String(val(x)))[0];
      return { q: w.e.q, names: LEVEL[w.kind] ? own(w).map(bareUnit) : own(w), numbers: { ...(geonames ? { geonames } : {}), ...(w.pleiades ? { pleiades: w.pleiades.id } : {}) }, ...(group ? { group } : {}), ...(w.place ? { geo: w.place.geo } : {}), ...(one.length === 1 ? { alias: one[0]!.t } : {}), ...(w.e.la ? { latin: w.e.la } : {}),
        ...(w.unit ? { unit: { source: `source/${UNITS_OF_IRAQ}`, id: w.unit.id, path: w.unit.file, t: w.unit.en } } : {}) };
    });
    const extra = new Map<string, Set<number>>();
    const named = latinNames(asked, entries, (q, t) => { const hits = reader(t); if (hits.length) extra.set(q, new Set([...(extra.get(q) ?? []), ...hits])); return !hits.length; });
    refused.push(...named.refused);
    for (const w of bare) {
      const name = named.found.get(w.e.q), caught = [...(extra.get(w.e.q) ?? [])];
      if (caught.length) w.found = { ...w.found, caught: [...new Set([...w.found.caught, ...caught])] };
      if (name) { w.latin = name; w.label = name.t; w.found = { ...w.found, label: { t: name.t, from: 'source' } }; continue; }
      reasons.set(w.e.q, 'no name in Latin letters');
      if (caught.length) heldItems.push({ item: w.e.q, caught });
      if (w.abroad) continue;
      inc(left, `${w.kind}: no name in Latin letters`); if (input.gazetteer?.has(w.e.q)) gazetteerLeft++;
      const elsewhere = Object.fromEntries(Object.entries(w.e.la ?? {}).filter(([, t]) => !reader(t).length));
      const geonames = best(w.e, 'P1566').map((x) => String(val(x)))[0], first = FIRST.indexOf(w.kind);
      unnamed.push({ first: first < 0 ? FIRST.length : first, row: JSON.stringify({ wikidata: w.e.q, names: Object.fromEntries(w.found.names.map((n) => [n.lang, n.t])), kind: w.kind, ...(w.place ? { geo: w.place.geo } : {}), must_not_miss: must.has(w.e.q), rules: w.rules, ...(geonames ? { geonames } : {}), ...(Object.keys(elsewhere).length ? { at_wikidata: elsewhere } : {}) }) });
    }
    work = work.filter((w) => w.label);
  }
  const has = new Map(work.map((w) => [w.e.q, w]));
  const placed = has;
  const inside = work.filter((c) => !c.abroad).length;
  const counts: Counts = { inside, abroad: work.length - inside, pleiadesOnly: 0, rules: {}, kinds: {}, refused: 0, ocha: 0, withArea: 0, withoutArea: 0, twoAreas: 0, withoutPosition: 0 };
  for (const c of work) if (!c.abroad) for (const r of c.rules) counts.rules[r] = (counts.rules[r] ?? 0) + 1;
  const said = Object.entries(counts.rules).sort().map(([r, n]) => `${r} ${n}`).join(', ');
  if (set.expect && Math.abs(inside - set.expect.records) > set.expect.records * set.expect.within) throw new Error(`${inside} places in the country pass the floor (${said || 'none'}), and ingest/places.json expects ${set.expect.records}, ${Math.round(set.expect.within * 100)} percent more or less: find out why before the number is changed`);
  if (work.length > set.max_records) throw new Error(`${work.length} places, and "max_records" of ingest/places.json is ${set.max_records}`);

  let ochaRefused = 0;
  for (const p of input.pairs ?? []) {
    const w = placed.get(p.item);
    if (!w || w.abroad) continue;
    if (!p.list.startsWith('ocha-') || p.match !== 'normalised name' || p.candidates !== 1 || !p.inside) { ochaRefused++; continue; }
    if (w.place) continue;
    const no = (why: string): void => void refused.push(`OCHA ${p.code} and ${w.e.q} "${w.label || 'no label'}": ${why}`);
    const list = input.ocha?.get(p.list);
    if (!list) { no(`"ocha" of ingest/places.json names no file for ${p.list}`); continue; }
    const at = list.points.get(p.code);
    if (!at) { no('its file has no such code'); continue; }
    if ('why' in at) { no(at.why); continue; }
    w.place = { geo: at.geo, geop: 'approx', rough: false };
    w.from = 'ocha'; w.code = { list, code: p.code };
    counts.ocha++;
  }

  // Where each place lies, by the numbers of the items: the slugs come after it.
  const own = ownAreas(input.rels ?? [], input.areas, (q) => (has.has(q) ? stored.get(q)?.[0] ?? has.get(q)!.label : undefined));
  const parent = new Map(work.flatMap((w) => { const q = nearestUnit(w.e.q, up, (x) => has.has(x)); return q ? [[w.e.q, q] as const] : []; }));

  // The addresses: the best known first, so that the city gets the short one.
  const order = [...work].sort((a, b) => impOf(a.e) - impOf(b.e) || b.e.nsl - a.e.nsl || byNumber(a.e.q, b.e.q));
  const idOf = new Map<string, string>();
  const address = (slugs: string[], last: string, keys: string[]): string => input.mint([...slugs.filter((s) => s && !reader(`place/${s}`).length && !reader(s.replace(/-/g, ' ')).length), last], keys);
  for (const w of order) {
    const l = slugify(w.label), unit = parent.get(w.e.q);
    idOf.set(w.e.q, address([l, l && `${l}-${w.kind}`, l && unit ? `${l}-${slugify(has.get(unit)!.label)}` : '', l && `${l}-${w.e.q.toLowerCase()}`], w.e.q.toLowerCase(), [`wikidata:${w.e.q}`]));
  }

  // The records.
  const [aliasRows, dateRows, twoRows, ownRows, countryRows, latinRows]: string[][] = [[], [], [], [], [], []];
  const noArea: string[] = [];
  const none = { unit: 0, name: 0, edges: 0, population: 0, unitOfHeight: 0 };
  let [heightSourced, heightPlain] = [0, 0];
  const places = work.map((w): BuiltPlace => {
    const { e, label, kind } = w;
    const src: Src[] = [{ id: 'source/wikidata', loc: e.q, url: `https://www.wikidata.org/wiki/${e.q}`, at: input.dayOf(e.f!) }];
    const lines: string[][] = [[e.f!]];
    const row = (s: Src, of: string[]): number => { src.push({ ...s, at: input.dayOf(of[0]!) }); lines.push(of); return src.length - 1; };
    const ext: Record<string, string> = {}, from: Record<string, number> = {};
    const tie = (list: string, id: string, s: number): void => { ext[list] = id; from[list] = s; };
    if (!polity.has(e.q)) tie('wikidata', e.q, 0);
    const geonames = best(e, 'P1566').map((x) => String(val(x)))[0];
    if (geonames) tie('geonames', geonames, 0);
    const pl = w.pleiades && row({ id: 'source/pleiades', loc: w.pleiades.id, url: `https://pleiades.stoa.org/places/${w.pleiades.id}` }, input.pleiades!.lines);
    if (w.pleiades) tie('pleiades', w.pleiades.id, 0);
    if (w.thurayya) tie('thurayya', w.thurayya.id, row({ id: 'source/al-thurayya', loc: w.thurayya.id }, [input.thurayya!.path]));
    if (w.unit) tie('iq-admin', w.unit.id, row({ id: `source/${UNITS_OF_IRAQ}`, loc: w.unit.id }, [w.unit.file]));
    // The source that gave the label, where it is not a label of the item in a language of the museum.
    let labelled: Record<string, string> | undefined;
    if (w.latin) {
      const { entry: at, lang } = w.latin;
      if (at && !src.some((s) => s.id === at.source)) row({ id: at.source, loc: at.id }, [at.path]);
      labelled = at ? { source: at.source, loc: at.id } : { source: 'source/wikidata', lang: lang!, note: AS_AT_WIKIDATA };
      latinRows.push(`${e.q} "${label}": ${at ? `${at.source} ${at.id}, by ${w.latin.how === 'number' ? 'its number' : 'the name and the place'}` : `${AS_AT_WIKIDATA} (${lang})`}`);
    }
    if (w.code) { const url = input.urlOf?.(w.code.list.path); tie('ocha', w.code.code, row({ id: w.code.list.source, loc: w.code.code, ...(url ? { url } : {}) }, [w.code.list.path])); }
    const im = input.im?.of.get(e.q);
    if (im) { src.push(imSource(im, input.im!.commit)); lines.push([]); tie('im', im, src.length - 1); }

    const names = nameRows(e, w.found);
    const labelsHere = [label, ...names.map((n) => n.t)];
    const old = w.pleiades ? input.pleiades!.names.get(w.pleiades.id) : undefined;
    const others = [...(w.pleiades ? titleNames(w.pleiades.title) : []), ...(old?.attested.map((n) => n.t) ?? []), ...(old?.latin ?? []), ...(w.thurayya ? [w.thurayya.ar, w.thurayya.latin] : [])];
    let variants = 0;
    for (const { t, lang } of w.found.aliases) {
      if (t === label || names.some((n) => n.t === t)) continue;
      const why = aliasFault(t, labelsHere, others) ?? (variants >= MAX_NAMES ? `is one more than ${MAX_NAMES}` : undefined);
      if (why) { aliasRows.push(`${e.q} "${label}": the ${lang} alias "${t}" ${why}`); continue; }
      names.push({ t, lang, type: 'variant', s: 0 }); variants++;
    }
    const caught = new Set(w.found.caught);
    const free = (t: string): boolean => { const hits = reader(t); for (const n of hits) caught.add(n); return !hits.length; };
    let ancient = 0;
    for (const { t, lang } of old?.attested ?? []) {
      if (ancient >= MAX_NAMES) break;
      if (!Object.hasOwn(languages, lang) || !inScript(t, languages[lang]!) || /[[\]?*|\d]/.test(t) || t === label || names.some((n) => n.t === t) || !free(t)) continue;
      names.push({ t, lang, type: 'ancient', s: pl! }); ancient++;
    }

    const rel: Rel[] = [];
    const unit = parent.get(e.q);
    if (unit) rel.push(['located_in', idOf.get(unit)!, { s: 0 }]); else none.unit++;
    for (const p of ['P361', 'P706']) for (const q of currentUnits(e, harvested, p)) {
      const to = idOf.get(q);
      if (!to) none.edges++; else if (q !== e.q && !rel.some((r) => r[1] === to)) rel.push(['part_of', to, { s: 0 }]);
    }
    if (!w.abroad) {
      const chain = areasAbove(e.q, up, input.table), said = own.get(e.q);
      if (said) {
        src.push(said.src); lines.push([]);
        rel.push(['in_area', said.target, { s: src.length - 1 }]);
        ownRows.push(`${e.q} "${label}": ${said.target}; the chain gives ${chain.join(', ') || 'none'}${chain.length === 1 && chain[0] === said.target ? ': the row is no longer needed' : ''}`);
      } else if (chain.length === 1) rel.push(['in_area', chain[0]!, { s: 0 }]);
      if (said || chain.length === 1) counts.withArea++;
      else {
        counts.withoutArea++;
        const reason = chain.length ? 'the chain leads to more than one area' : 'the chain reaches no unit of an area';
        noArea.push(`${idOf.get(e.q)}: ${reason}`);
      }
      if (!said && chain.length > 1) { counts.twoAreas++; twoRows.push(`${e.q} "${label}": ${chain.join(', ')}`); }
    }

    const facts: NonNullable<Rec['facts']> = [];
    if (w.abroad) {
      noArea.push(`${idOf.get(e.q)}: abroad, named by another record`);
      const of = [...new Set(best(e, 'P17').filter((s) => quals(s).P582 === undefined).map((s) => String(val(s))))];
      const name = of.length === 1 ? labels.get(of[0]!)?.en : undefined;
      if (name && free(name)) facts.push({ k: 'country', v: name, s: 0 });
      else countryRows.push(`${e.q} "${label}": ${of.length > 1 ? `its item names ${of.length} countries` : of.length ? `${of[0]} has no label` : 'its item names no country'}`);
    }
    const people = best(e, 'P1082').flatMap((s) => { const at = quals(s).P585 as WdTime | undefined, y = at && dateFromWikidata(at)?.y; return y && typeof val(s) === 'number' ? [{ v: val<number>(s), y }] : []; }).sort((a, b) => b.y - a.y)[0];
    if (people) facts.push({ k: 'population', v: people.v, at: String(people.y), s: 0 }); else if (e.c.P1082) none.population++;
    const heights = best(e, 'P2044');
    const height = heights.find((s) => (s as { r?: number }).r && 'u' in unitOf(s)) ?? heights.find((s) => 'u' in unitOf(s));
    if (height !== undefined) { facts.push({ k: 'elevation', v: val<number>(height), u: (unitOf(height) as { u: string }).u, s: 0 }); if ((height as { r?: number }).r) heightSourced++; else heightPlain++; } else if (heights.length) none.unitOfHeight++;

    const founded = dateFromWikidata(best(e, 'P571').map((s) => val<WdTime>(s))[0]);
    let start = founded && (UNIT_KINDS.has(kind) || founded.y >= input.firstDatedYear) ? founded : undefined;
    if (founded && !start) dateRows.push(`${e.q} "${label}": founded in ${founded.y}`);
    let end = kind === 'former-settlement' ? dateFromWikidata(best(e, 'P576').map((s) => val<WdTime>(s))[0]) : undefined;
    if (start && end && end.y < start.y) { dateRows.push(`${e.q} "${label}": it ends in ${end.y}, before it begins in ${start.y}`); start = end = undefined; }

    const file = best(e, 'P18').map((s) => val<unknown>(s)).find((v): v is string => typeof v === 'string' && v !== '');
    const category = best(e, 'P373').map((s) => val<unknown>(s)).find((v): v is string => typeof v === 'string' && v !== '');
    const many = src.length > 1;
    const s = { ...(w.place && (many || w.from !== 'wikidata') ? { geo: w.from === 'pleiades' ? pl! : w.from === 'ocha' ? from.ocha! : 0 } : {}), ...(many && Object.keys(from).length ? { ext: Object.values(from).every((n) => n === 0) ? 0 : from } : {}) };
    const x = { ...(height && (height as { r?: number }).r ? { sourced_elevation: true } : {}), ...(w.code ? { facts_only: [w.code.list.source] } : {}), ...(file && free(file) ? { p18: file } : {}), ...(category && free(category) ? { commonscat: category } : {}), ...(labelled ? { label_from: labelled } : {}), ...(Object.keys(s).length ? { s } : {}) };
    const flags = [...(contested!.has(e.q) ? ['contested'] : []), ...(w.place?.rough ? ['rough-position'] : [])];
    if (!w.place) counts.withoutPosition++;
    if (!names.length) none.name++;
    counts.kinds[kind] = (counts.kinds[kind] ?? 0) + 1;
    return {
      rec: {
        id: idOf.get(e.q)!, kind, label, ...(names.length ? { names } : {}), ...(start ? { start: { ...start, s: 0 } } : {}), ...(end ? { end: { ...end, s: 0 } } : {}),
        ...(w.place ? { geo: w.place.geo, geop: w.place.geop } : {}), ...(rel.length ? { rel } : {}), ...(facts.length ? { facts } : {}), ...(Object.keys(ext).length ? { ext } : {}), ...(Object.keys(x).length ? { x } : {}),
        ...(flags.length ? { flags } : {}), src, prov: { by: 'ingest/places', v: 1 }, imp: impOf(e),
      } as Rec,
      lines, item: e.q, caught: [...caught].sort((a, b) => a - b), raw: [e.den, e.dar, w.pleiades?.description].filter((d): d is string => Boolean(d)),
    };
  });

  // Ancient places that Pleiades alone has: only inside the outline of the country.
  const near3: string[] = [];
  if (input.pleiades && input.outline && set.pleiades_only) {
    const candidates = [...places.map((b) => b.rec), ...input.selected ?? []];
    const joined = new Set<string>();
    for (const e of input.entities()) for (const s of e.c.P1584 ?? []) joined.add(String(val(s)));
    for (const p of [...input.pleiades.places.values()].sort((a, b) => Number(a.id) - Number(b.id))) {
      if (joined.has(p.id) || !p.geo || !/^(?:precise|rough)$/.test(p.precision) || !p.periods.trim() || /untitled|^\s*\[/i.test(p.title) || !latin(p.title) || !p.types.some((t) => PLEIADES_TYPES.has(t)) || !input.outline.inside(...p.geo)) continue;
      const mine = input.pleiades.names.get(p.id);
      const all = [...titleNames(p.title), ...(mine?.attested.map((n) => n.t) ?? []), ...(mine?.latin ?? [])];
      const twin = candidates.find((b) => b.geo && distanceKm(b.geo, p.geo!) <= set.join_km.same_name && [b.label, ...(b.names ?? []).map((n) => n.t)].some((n) => all.some((o) => sameName(n, o))));
      if (twin) { near3.push(`Pleiades ${p.id} "${p.title}" and \`${twin.id}\``); continue; }
      const caught = new Set<number>();
      const free = (t: string): boolean => { const hits = reader(t); for (const n of hits) caught.add(n); return !hits.length; };
      if (!free(p.title)) continue;
      const names = (mine?.attested ?? []).filter((n) => Object.hasOwn(languages, n.lang) && inScript(n.t, languages[n.lang]!) && !/[[\]?*|\d]/.test(n.t) && n.t !== p.title && free(n.t)).slice(0, MAX_NAMES).map((n): Name => ({ ...n, type: 'ancient', s: 0 }));
      const l = slugify(p.title), rough = p.precision === 'rough';
      if (!l) continue;
      places.push({ lines: [input.pleiades.lines], raw: p.description ? [p.description] : [], caught: [...caught], rec: {
        id: address([l, `${l}-ancient-place`, `${l}-pleiades-${p.id}`], `pleiades-${p.id}`, [`pleiades:${p.id}`]), kind: 'ancient-place', label: p.title, ...(names.length ? { names } : {}), geo: p.geo, geop: rough ? 'approx' : 'exact', ext: { pleiades: p.id },
        ...(rough ? { flags: ['rough-position'] } : {}), src: [{ id: 'source/pleiades', loc: p.id, url: `https://pleiades.stoa.org/places/${p.id}`, at: input.dayOf(input.pleiades.lines[0]!) }], prov: { by: 'ingest/places', v: 1 }, imp: 3 } as Rec });
      noArea.push(`${places.at(-1)!.rec.id}: Pleiades alone, without a Wikidata unit chain`);
      counts.pleiadesOnly++;
      counts.kinds['ancient-place'] = (counts.kinds['ancient-place'] ?? 0) + 1;
    }
  }
  if (places.length > set.max_records) throw new Error(`${places.length} places, and "max_records" of ingest/places.json is ${set.max_records}`);
  // Withhold a disputed point only after the joins, so that it cannot change the identity of a place.
  const heldPoints: string[] = [];
  const byItem = new Map(places.map(({ item, rec }) => [item ?? 'pleiades:' + rec.ext?.pleiades, rec]));
  for (const [id, reason] of set.hold_points ?? []) {
    const rec = byItem.get(id);
    if (!rec?.geo) throw new Error('"hold_points": ' + id + ' has no point in this plan');
    heldPoints.push(id + ': ' + rec.geo.join(', ') + ' — ' + reason);
    delete rec.geo;
    delete rec.geop;
    if (rec.flags?.includes('rough-position')) {
      rec.flags = rec.flags.filter((flag) => flag !== 'rough-position');
      if (!rec.flags.length) delete rec.flags;
    }
    if (rec.x?.s && typeof rec.x.s === 'object' && 'geo' in rec.x.s) {
      delete rec.x.s.geo;
      if (!Object.keys(rec.x.s).length) delete rec.x.s;
      if (!Object.keys(rec.x).length) delete rec.x;
    }
    counts.withoutPosition++;
  }
  const polityRows: string[] = [];
  for (const [id, , reason] of polity.values()) {
    const rec = byItem.get(id);
    if (!rec) throw new Error('"polity_items": ' + id + ' has no place in this plan');
    polityRows.push(id + ' → ' + rec.id + ': ' + reason);
  }
  counts.refused = refused.length;

  // The report (section 9).
  const cut = (rows: string[]): string[] => (rows.length > TOP ? [`${rows.length} in all; the first ${TOP}:`, ...rows.slice(0, TOP)] : rows);
  const report = new Map<string, string[]>();
  const say = (title: string, rows: string[]): void => { if (rows.length) report.set(title, rows); };
  say('Records', [`in the country: ${inside}`, `abroad, named by a record: ${counts.abroad}`, `from Pleiades alone: ${counts.pleiadesOnly}`]);
  say('Records in the country by rule of the floor (one place can pass several)', Object.entries(counts.rules).sort().map(([r, n]) => `${r}: ${n}`));
  say('Records by kind', largest(new Map(Object.entries(counts.kinds))).map(([k, n]) => `${k}: ${n}`));
  say('Items in the country that are left out, by kind and reason', largest(left).map(([k, n]) => `${k}: ${n}`));
  if (input.gazetteer) say('The gazetteer of the ground work', [`items: ${input.gazetteer.size}`, `with a record: ${work.filter((w) => input.gazetteer!.has(w.e.q)).length}`, `left out: ${gazetteerLeft}`]);
  say('Types that are in no table, of items in the country', largest(unlisted).slice(0, 50).map(([t, n]) => `${t} "${nameOf(t)}": ${n}`));
  say('Types without a label', [...unlisted.keys()].filter((t) => !labels.get(t)?.en).sort(byNumber).slice(0, TOP).map((t) => `${t}: ${unlisted.get(t)}`));
  say('Held types', [...held.keys()].map((t) => `${t}: ${heldCount.get(t) ?? 0}`));
  say('Points withheld by the museum', heldPoints);
  say('Identifiers reserved for polities', polityRows);
  say('Places without an area', noArea.sort());
  say('What is missing', [`without a position: ${counts.withoutPosition}`, `without a name beside the label: ${none.name}`, `without a unit: ${none.unit}`, `in the country without an area: ${counts.withoutArea}`, `relations to a place without a record: ${none.edges}`, `a population without a year, left out: ${none.population}`]);
  say('Heights', [`from Wikidata with a source: ${heightSourced}`, `from Wikidata without a source: ${heightPlain}`, `none: ${work.length - heightSourced - heightPlain}`, `with a unit that the table does not have: ${none.unitOfHeight}`]);
  if (!input.table.size) say('Areas', ['schema/areas.json names no unit, so no place has an area']);
  say('Places whose units lead to two areas', cut(twoRows));
  say('Places that say their own area (schema/record-fixes.json)', ownRows);
  say('Tests with the outline of the country', input.outline ? [`points more than 5 km outside, left out: ${outsideRows.length}`, ...cut(outsideRows)] : ['they did not run: the museum has no shapes in schema/geo/, so no point was compared with the outline and no place of Pleiades alone was made']);
  if (input.pairs) say('Positions from OCHA', [`taken: ${counts.ocha}`, `pairs that do not pass the three tests: ${ochaRefused}`, 'the licence is an IGO licence without a version: the numbers of the position and the link are taken, and no word']);
  say('Joins', [`Pleiades: ${work.filter((w) => w.pleiades).length}`, `al-Thurayya: ${work.filter((w) => w.thurayya).length}`, `the list of units: ${work.filter((w) => w.unit).length}`]);
  say('Joins that were refused', cut(refused));
  say('Places of Pleiades with the name of a place within 3 km: neither joined nor written', cut(near3));
  say('Units of the list that no item answers to', cut(lacking));
  say('Places abroad without the fact "country"', cut(countryRows));
  say('Places whose item names no country', cut(noCountry));
  say('Labels from another language than English', cut(labelled));
  say('Labels from a published spelling, because the item has none in Latin letters', cut(latinRows));
  if (unnamed.length) say('Places without a published name in Latin letters', [`${unnamed.length}: they are listed in places-without-a-label.md`]);
  say('Aliases that are left out, for a person', cut(aliasRows));
  say('Dates that are left out, for a person', cut(dateRows));
  const missed = (input.mustNotMiss ?? []).filter((q) => !has.has(q)).map((q) => { const v = known.get(q); return `${q} "${nameOf(q)}": ${reasons.get(q) ?? (v === undefined ? 'is not in the harvest' : v.startsWith('skip: ') ? v.slice(6) : v === 'place' ? 'no record' : `is a ${v}`)}`; });
  if (input.mustNotMiss) say('Must not miss: the items of the list without a place record', [`${missed.length} of ${input.mustNotMiss.length}`, ...cut(missed)]);
  return { places, held: heldItems, counts, report, unnamed: unnamed.sort((a, b) => a.first - b.first).map((u) => u.row) };
}

const impOf = (e: WdEntity): 1 | 2 | 3 => (e.nsl >= 40 ? 1 : e.nsl >= 10 ? 2 : 3);
/** An Arabic alias that cannot be a name joins nothing either. */
const aliasShape = (t: string): boolean => /\||\p{N}/u.test(t) || t.split(/\s+/).length > 4;
/** The names in a title of Pleiades: "Iconium/Claudiconium", "[Samarra]/‘Sumere’". */
export const titleNames = (title: string): string[] => title.split('/').map((s) => s.replace(/[[\]()?*‘’'"“”]/g, '').trim()).filter((s) => s.length > 1);
