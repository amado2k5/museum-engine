// The selection and settings for the Wikidata step. See contracts/wikidata.md.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { voiceFaults, type OwnVoice } from '../check/own-voice.ts';
import { adminList, areaByItem, areasAbove } from '../lib/units.ts';
import { ROOT } from '../lib/paths.ts';
import { museumSchema, schema } from '../lib/schema.ts';
import { nameRows, positionOf, rowFaults, texts, type Row } from './lib/places-build.ts';
import { best, first, ids, needQualifiers, quals, unitOf, val, wdEntities, wdLabels, type WdEntity } from './lib/wd.ts';
import { keepRules, possiblyLiving, verdict, type KeepRules } from './lib/leftout.ts';
import { fixesFile } from './lib/fixes.ts';
import { blockReader, namesIn, type BlockReader, type NameLanguages } from './lib/names-in.ts';
import { chapterForDate, firstDatedYear, shortDate, yearText } from './lib/chronology.ts';
import type { DateV, Fact, Rec, Rel } from './lib/types.ts';
import { dateOf, officeDates, officeStatements, ruleReader, withoutBareRepeats } from './lib/rule.ts';
import { guardLiving, lineOfWork, livingFile, longAgo, mayBeLiving } from './lib/living.ts';
import { parentMark } from './lib/kinship.ts';
import { isNoGenre, valueReader, valuesFile } from './lib/values.ts';
import type { Registry } from './lib/registry.ts';
import { Gate } from './lib/gate.ts';
import { partLines, COMPACT_V } from './lib/compact.ts';
import { freshCompact, readSettings as placesSettings } from './places.ts';
import { FIRST, rankByHand } from './lib/rank.ts';
import type { Importer } from './run.ts';
import { slugify } from './lib/slug.ts';
import { stateFile, stateReader, type StateFile } from './lib/states.ts';

export const WIKIDATA = 'ingest/wikidata.json';
export const LISTS = ['states-and-dynasties', 'rulers-by-state', 'people-top-1500', 'buildings-and-sites-top-800', 'events-top-800', 'works-top-500']
  .map((name) => `index/must-not-miss/${name}.json`);
const REQUIRED = ['rulers', 'states', 'periods', 'living', 'caution', 'names-guard', 'wikidata-types', 'values'];
const QUALIFIERS = ['P580', 'P582', 'P585', 'P1545', 'P1365', 'P1366', 'P1480', 'P5102', 'P518', 'P1001'];
const ROWS = ['contested', 'keep', 'leave_out'] as const;
const KEYS = new Set(['v', 'about', 'max_records', 'aliases', 'imp', 'person_needs', 'living_needs', 'patterns', ...ROWS]);

export type WikidataSettings = {
  v: 1; max_records: number; aliases: { en: number; other: number }; imp: [40, 10];
  person_needs: string[]; living_needs: string[]; patterns: boolean;
  contested: Row[]; keep: Row[]; leave_out: Row[];
};

export function readSettings(text: string): WikidataSettings {
  if (!text) throw new Error(`the museum has no ${WIKIDATA} (contracts/wikidata.md, section 8)`);
  let s: WikidataSettings;
  try { s = JSON.parse(text) as WikidataSettings; } catch (err) { throw new Error(`${WIKIDATA}: ${err}`); }
  if (!s || typeof s !== 'object' || s.v !== 1) throw new Error(`${WIKIDATA}: expected version 1`);
  const faults = Object.keys(s).filter((k) => !KEYS.has(k)).map((k) => `unknown key "${k}"`);
  if (!Number.isSafeInteger(s.max_records) || s.max_records < 1) faults.push('max_records must be a positive integer');
  if (![s.aliases?.en, s.aliases?.other].every((v) => Number.isSafeInteger(v) && v >= 0)) faults.push('aliases needs non-negative integer limits for en and other');
  if (typeof s.patterns !== 'boolean') faults.push('patterns must be true or false');
  if (JSON.stringify(s.imp) !== '[40,10]') faults.push('imp must be [40, 10]');
  if (!['["enwiki","arwiki","office"]', '["enwiki","trwiki","office"]'].includes(JSON.stringify(s.person_needs))) {
    faults.push('person_needs must name enwiki, arwiki or trwiki, and office');
  }
  if (JSON.stringify(s.living_needs) !== '["must-not-miss","imp-1","imp-2"]') faults.push('living_needs must name must-not-miss, imp-1 and imp-2');
  for (const key of ROWS) faults.push(...rowFaults(key, s[key]));
  if (faults.length) throw new Error(`${WIKIDATA}:\n  ${faults.join('\n  ')}`);
  return s;
}

export function checkInputs(): void {
  for (const name of REQUIRED) {
    const file = `schema/${name}.json`;
    if (!existsSync(join(ROOT, file))) throw new Error(`the museum has no ${file}`);
    if (name === 'wikidata-types' || name === 'values') schema(name);
    else museumSchema(name);
  }
  needQualifiers(QUALIFIERS);
}

export function existingItems(entities: Iterable<WdEntity>, registry: Registry): Map<string, string> {
  const matched = new Map<string, string>();
  for (const { q } of entities) {
    const id = registry.lookup(['wikidata:' + q]);
    if (id) matched.set(q, id);
  }
  return matched;
}

type Candidate = { stateId?: string; entity: WdEntity; cls: string; kind: string; imp: 1 | 2 | 3 };
type Selection = {
  settings: WikidataSettings;
  rules: KeepRules;
  heldTypes: ReadonlySet<string>;
  must?: ReadonlySet<string>;
  existing: ReadonlyMap<string, string>;
  states?: StateFile;
};

/** First decide which people survive. A discarded person cannot bring in an office. */
export function select(entities: Iterable<WdEntity>, { settings, rules, heldTypes, existing, must, states }: Selection) {
  const reader = states && stateReader(states, new Set(existing.keys()));
  const stateIds = new Map<string, string>();
  if (states) for (const [id, q] of [...states.line, ...states.dynasties, ...states.eras, ...states.others]) {
    if (!q) continue;
    if (!id?.startsWith('state/') || stateIds.has(q)) throw new Error('schema/states.json has an invalid or duplicate state entry for ' + q);
    stateIds.set(q, id);
  }
  const rows = new Map<string, Row>();
  for (const key of ROWS) for (const row of settings[key]) {
    const other = rows.get(row[0]);
    if (other && other[1] !== row[1]) throw new Error(`${WIKIDATA}: conflicting labels for ${row[0]}`);
    rows.set(row[0], row);
  }
  const seen = new Set<string>();
  const heldOffices = new Set<string>();
  const candidates: Candidate[] = [];
  const omitted = new Map<string, string>();
  const reused = new Map<string, string>();
  const policy: KeepRules = {
    ...rules,
    personLanguage: settings.person_needs.includes('trwiki') ? 'tr' : 'ar',
    keep: new Set([...rules.keep, ...settings.keep.map(([q]) => q)]),
    out: new Map([...rules.out, ...settings.leave_out.map(([q, , reason]) => [q, reason] as const)]),
  };
  for (const entity of entities) {
    const { q, nsl } = entity;
    const row = rows.get(q);
    if (row) {
      seen.add(q);
      if (![entity.en, entity.ar, ...Object.values(entity.l ?? {})].includes(row[1])) throw new Error(`${WIKIDATA}: ${q} has a different label in the stored file`);
    }
    const valid = verdict(entity, policy);
    if (!valid.keep) { omitted.set(q, valid.reason); continue; }
    if (ids(entity, 'P31').some((t) => heldTypes.has(t))) { omitted.set(q, 'held type'); continue; }
    if (valid.cls === 'place' && valid.kind !== 'former-division') {
      if (!existing.has(q)) omitted.set(q, 'place handled by the places importer');
      continue;
    }
    if (valid.kind === 'former-division' && !entity.en) { omitted.set(q, 'no English label'); continue; }
    if (valid.cls === 'state' && reader && !reader.has(entity)) {
      omitted.set(q, 'excluded by schema/states.json');
      continue;
    }
    const existingId = existing.get(q);
    if (existingId) { reused.set(q, existingId); continue; }
    if (valid.cls === 'person') for (const office of [...ids(entity, 'P39'), ...ids(entity, 'P97')]) heldOffices.add(office);
    const imp = nsl >= 40 ? 1 : nsl >= 10 ? 2 : 3;
    const stateId = valid.cls === 'state' ? stateIds.get(q) : undefined;
    candidates.push({ entity, cls: valid.cls, kind: valid.kind, imp, ...(stateId ? { stateId } : {}) });
  }
  for (const q of rows.keys()) if (!seen.has(q)) throw new Error(`${WIKIDATA}: ${q} is not in the stored file`);
  const named = new Set<string>();
  for (const { entity, kind } of candidates) {
    if (kind === 'former-division') continue;
    for (const prop of [...Object.keys(PREDICATES), 'P36']) for (const q of ids(entity, prop)) named.add(q);
  }
  const selected = candidates.filter(({ entity, kind }) => {
    if (kind === 'former-division' && !(entity.c.P1584?.length || must?.has(entity.q) || named.has(entity.q))) {
      omitted.set(entity.q, 'former division without a reference');
      return false;
    }
    if (kind !== 'office') return true;
    const result = verdict(entity, { ...policy, heldOffices });
    if (!result.keep) omitted.set(entity.q, result.reason);
    return result.keep;
  });
  selected.sort((a, b) => a.imp - b.imp || b.entity.nsl - a.entity.nsl || Number(a.entity.q.slice(1)) - Number(b.entity.q.slice(1)));
  return { selected, omitted, reused, unlistedStates: reader?.unknown() ?? [] };
}

/** Reserve each address once, in the same order even if the parts were read in another order. */
export function addresses(selected: Candidate[], mint: (cls: string, slugs: string[], keys: string[]) => string) {
  const idsByItem = new Map<string, string>();
  for (const { entity, cls, kind, stateId } of selected) {
    const slug = slugify(entity.en ?? '');
    const suffixes: string[] = [];
    if (cls === 'person') {
      const born = dateOf(entity, new Set(), 'P569')?.y;
      const died = dateOf(entity, new Set(), 'P570')?.y;
      if (born !== undefined) suffixes.push(String(born));
      if (died !== undefined) suffixes.push('d-' + died);
    } else suffixes.push(kind);
    const number = entity.q.toLowerCase();
    const slugs = slug ? [slug, ...suffixes.map((s) => slug + '-' + s), slug + '-' + number] : [];
    if (stateId) slugs.unshift(stateId.slice(6));
    const safe = slugs.filter((s) => !blockReader(cls + '/' + s).length && !blockReader(s.replace(/-/g, ' ')).length);
    const id = mint(cls, [...safe, number], ['wikidata:' + entity.q]);
    if (stateId && id !== stateId) throw new Error('schema/states.json conflicts with the registered address for ' + entity.q);
    idsByItem.set(entity.q, id);
  }
  return idsByItem;
}

/** Keep the harvested label for selection, identifiers and checks of the source.
 * Only the name shown on the imported record uses the documented replacement. */
export function labelRepairs(items: ReadonlyMap<string, WdEntity>, rows: readonly string[][]) {
  const repairs = new Map<string, string>();
  for (const [q, original, replacement, reason] of rows) {
    if (!q || !original?.trim() || !replacement?.trim() || !reason?.trim()) {
      throw new Error('schema/record-fixes.json (labels) needs the item, its source label, its new label and a reason');
    }
    if (repairs.has(q)) throw new Error('schema/record-fixes.json (labels) names ' + q + ' twice');
    const item = items.get(q);
    if (item && item.en !== original) throw new Error('schema/record-fixes.json (labels) has a different source label for ' + q);
    repairs.set(q, replacement);
  }
  return repairs;
}

/** A caught name is never passed through as text. Only its entry number reaches the held report. */
export function recordNames(candidate: Candidate, languages: NameLanguages, limits: WikidataSettings['aliases'], last?: number, reader: BlockReader = blockReader, replacement?: string) {
  const { entity: e, cls } = candidate;
  if (replacement && e.en) {
    const caught = reader(e.en);
    if (caught.length) return { caught };
  }
  const found = namesIn({
    labels: { ...e.l, en: replacement ?? e.en ?? '' }, aliases: e.al ?? {},
    more: [...texts(e, 'P1448'), ...texts(e, 'P1705')], languages, cls, last, reader,
  });
  const caught = found.caught;
  if (!found.label || found.label.from !== 'en' || found.hold) return { caught };
  const names = nameRows(e, found);
  const counts = { en: 0, other: 0 };
  for (const { t, lang } of found.aliases) {
    const key = lang === 'en' ? 'en' : 'other';
    if (counts[key] >= limits[key] || t === found.label.t || names.some((n) => n.t === t && n.lang === lang)) continue;
    names.push({ t, lang, type: 'variant', s: 0 });
    counts[key]++;
  }
  return { label: found.label.t, names, caught };
}

export function recordDates({ entity: e, cls }: Candidate, about: Set<string>) {
  let start = cls === 'person' ? dateOf(e, about, 'P569') : cls === 'work' ? dateOf(e, about, 'P577', 'P571') : dateOf(e, about, 'P571', 'P580', 'P585');
  let end = cls === 'person' ? dateOf(e, about, 'P570') : cls === 'work' ? undefined : dateOf(e, about, 'P576', 'P582');
  if (cls === 'place') {
    for (const claim of best(e, 'P31')) {
      const dates = officeDates(claim, about);
      start ??= dates.fromd ?? (dates.from === undefined ? undefined : { y: dates.from, p: dates.circa ? 'circa' : 'year' });
      end ??= dates.tod ?? (dates.to === undefined ? undefined : { y: dates.to, p: dates.circa ? 'circa' : 'year' });
    }
  }
  const facts: Fact[] = [];
  if (cls === 'person' && !start && !end) {
    const active = ['P2031', 'P2032', 'P1317'].map((p) => dateOf(e, about, p)).filter((d): d is DateV => !!d);
    const words = [...new Set(active.map(shortDate))];
    if (words.length) facts.push({ k: 'active', v: words.join('–'), s: 0 });
  }
  const last = end?.y ?? (cls === 'event' ? start?.y : undefined);
  const reversed = !!start && !!end && (start.y > end.y || (start.y === end.y && ((start.m ?? 1) > (end.m ?? 12) || (start.m === end.m && (start.d ?? 1) > (end.d ?? 31)))));
  if (reversed) return { start: undefined, end: undefined, last: undefined, reversed, facts };
  const dated = (date: DateV): DateV => date.y < firstDatedYear() && ['day', 'month', 'year'].includes(date.p ?? 'year')
    ? { y: date.y, p: 'circa', ...(date.note ? { note: date.note } : {}), s: 0 } : { ...date, s: 0 };
  return { ...(start ? { start: dated(start) } : {}), ...(end ? { end: dated(end) } : {}), last, reversed, facts };
}

const PREDICATES: Record<string, string> = {
  P19: 'born_in', P20: 'died_in', P119: 'buried_in', P22: 'child_of', P25: 'child_of',
  P26: 'spouse_of', P3373: 'sibling_of', P1038: 'relative_of', P53: 'member_of', P463: 'member_of',
  P1066: 'student_of', P737: 'influenced_by', P69: 'educated_at', P937: 'worked_in', P551: 'lived_in',
  P131: 'located_in', P276: 'located_in', P159: 'located_in', P710: 'had_participant',
  P1344: 'participated_in', P607: 'participated_in', P112: 'founded_by', P84: 'designed_by',
  P88: 'commissioned_by', P138: 'named_after', P361: 'part_of', P155: 'follows', P1365: 'successor_of',
  P50: 'written_by', P58: 'written_by', P57: 'directed_by', P86: 'composed_by', P921: 'about',
  P180: 'depicts', P195: 'held_by', P189: 'found_at', P740: 'founded_in', P800: 'author_of',
};

export function relations(candidate: Candidate, own: string, addresses: ReadonlyMap<string, string>, about: Set<string>) {
  const { entity: e, cls } = candidate;
  const properties = cls === 'state' ? { ...PREDICATES, P36: 'had_capital' } : PREDICATES;
  const rel: Rel[] = [];
  const seen = new Set<string>();
  for (const [prop, predicate] of Object.entries(properties)) {
    for (const statement of best(e, prop)) {
      const number = val<unknown>(statement);
      if (typeof number !== 'string' || !/^Q[1-9]\d*$/.test(number) || number === e.q) continue;
      const target = addresses.get(number) ?? 'wikidata:' + number;
      if (target === own) continue;
      if ((predicate === 'spouse_of' || predicate === 'sibling_of') && addresses.has(number) && own > target) continue;
      const q = quals(statement);
      const cert = predicate === 'child_of' ? parentMark(q) : undefined;
      const info = {
        ...officeDates(statement, about),
        ...(prop === 'P22' ? { role: 'father' } : prop === 'P25' ? { role: 'mother' } : {}),
        ...(cert ? { cert } : {}),
        ...(typeof q.P1545 === 'string' && /^\d+$/.test(q.P1545) ? { ordinal: Number(q.P1545) } : {}),
        s: 0,
      };
      const pred = cls === 'event' && predicate === 'located_in' ? 'occurred_at' : predicate;
      const edge: Rel = [pred, target, info];
      const key = JSON.stringify(edge);
      if (!seen.has(key)) { seen.add(key); rel.push(edge); }
    }
  }
  const { start, end } = recordDates(candidate, about);
  const date = start ?? end;
  if (date) {
    const year = cls === 'person' ? (end ? end.y - 10 : date.y + 30) : date.y;
    const chapter = chapterForDate(date, year, end);
    if (chapter) rel.push(['in_period', chapter.id, { by: 'date', s: 0 }]);
  }
  return rel;
}

type Reader = ReturnType<typeof valueReader>;
type Rules = ReturnType<typeof ruleReader>;

export function offices(e: WdEntity, id: string, addresses: ReadonlyMap<string, string>, rules: Rules, labelOf: KeepRules['labelOf'], values: Reader) {
  const rel: Rel[] = [];
  const facts: Fact[] = [];
  const missing: string[] = [];
  const claims = withoutBareRepeats(officeStatements(e, rules.about));
  for (const { office, of, replaces, replacedBy, ...dates } of claims) {
    const statement = { office, of, ...dates };
    const rule = rules.isRule(statement);
    const target = rule ? rules.byQ.get(office)!.id : addresses.get(office);
    if (target) {
      rel.push([rule ? 'ruler_of' : 'held_office', target, { ...dates, s: 0 }]);
      continue;
    }
    const label = labelOf(office);
    if (!label) { missing.push(office); continue; }
    const kind = ids(e, 'P97').includes(office) ? 'title' : 'office';
    const v = values.read(kind, label, id);
    if (v && !facts.some((f) => f.k === kind && f.v === v)) facts.push({ k: kind, v, s: 0 });
  }
  return { rel, facts, missing };
}

export function recordFacts({ entity: e, cls }: Candidate, id: string, labelOf: KeepRules['labelOf'], values: Reader) {
  const fields = {
    P106: 'occupation', P136: 'genre', P186: 'material', P149: 'style', P1435: 'heritage status',
    P166: 'award', P27: 'citizenship', ...(cls === 'work' ? { P407: 'language', P364: 'language' } : { P1412: 'language' }),
  };
  const facts: Fact[] = [];
  const missing: string[] = [];
  for (const [prop, key] of Object.entries(fields)) {
    for (const claim of best(e, prop)) {
      const q = val<unknown>(claim);
      if (typeof q !== 'string' || !/^Q[1-9]\d*$/.test(q)) continue;
      const label = labelOf(q);
      if (!label || /^Q\d+$/.test(label)) { missing.push(q); continue; }
      if (blockReader(label).length || (key === 'genre' && isNoGenre(label))) continue;
      const v = key === 'occupation' ? values.read(key, label, id) : label;
      if (v && !facts.some((f) => f.k === key && f.v === v)) facts.push({ k: key, v, s: 0 });
    }
  }
  for (const claim of best(e, 'P2048')) {
    const v = val<unknown>(claim);
    const unit = unitOf(claim);
    if (typeof v === 'number' && Number.isFinite(v) && v > 0 && 'u' in unit) {
      facts.push({ k: 'height', v, u: unit.u, s: 0 });
      break;
    }
  }
  return { facts, missing };
}

/** A possible living person gets only the fields allowed by section 5, before the gate sees the record. */
export function protectLiving(rec: Rec, possible: boolean): boolean {
  if (!rec.id.startsWith('person/') || (!possible && !mayBeLiving(rec))) return false;
  if (rec.start) rec.start = { y: rec.start.y, p: 'year', s: 0 };
  rec.rel = rec.rel?.filter(([pred]) => ['held_office', 'ruler_of', 'author_of', 'written_by', 'composed_by', 'directed_by'].includes(pred));
  rec.facts = rec.facts?.filter((f) => ['occupation', 'office', 'title'].includes(f.k));
  delete rec.desc;
  guardLiving(rec);
  if (!rec.desc) {
    const line = lineOfWork((rec.facts ?? []).filter((f) => f.k === 'occupation').map((f) => String(f.v)));
    if (line) rec.desc = line;
  }
  if (!rec.rel?.length) delete rec.rel;
  if (!rec.facts?.length) delete rec.facts;
  return true;
}

/** Follow only the unit statements that overlap the life of the former division. */
export function formerArea(candidate: Candidate, entities: ReadonlyMap<string, WdEntity>, table: ReadonlyMap<string, string>, about: Set<string>) {
  const { start, end } = recordDates(candidate, about);
  const up = (q: string): string[] => {
    const entity = entities.get(q);
    if (!entity) return [];
    return best(entity, 'P131').flatMap((claim) => {
      const target = val<unknown>(claim);
      if (typeof target !== 'string' || !/^Q[1-9]\d*$/.test(target)) return [];
      const dates = officeDates(claim, about);
      const from = dates.from ?? dates.fromd?.y;
      const to = dates.to ?? dates.tod?.y;
      if ((end && from !== undefined && from > end.y) || (start && to !== undefined && to < start.y)) return [];
      return [target];
    });
  };
  const areas = areasAbove(candidate.entity.q, up, table);
  return areas.length === 1 ? areas[0] : undefined;
}

export function identifiers(entity: WdEntity) {
  const ext: Record<string, string> = { wikidata: entity.q };
  const x: Record<string, string> = {};
  const keys = { viaf: 'P214', gnd: 'P227', loc: 'P244', ulan: 'P245', nomisma: 'P2950', geonames: 'P1566', pleiades: 'P1584' };
  for (const [key, property] of Object.entries(keys)) {
    const value = first<unknown>(entity, property);
    if (typeof value === 'string' && value.trim() && !blockReader(value).length) ext[key] = value;
  }
  for (const [key, property] of [['p18', 'P18'], ['commonscat', 'P373']] as const) {
    const value = first<unknown>(entity, property);
    if (typeof value === 'string' && value.trim() && !/^unknown$/i.test(value.trim()) && !blockReader(value).length) x[key] = value;
  }
  return { ext, x };
}

export function describe(rec: Rec, rules: Rules, labelOf: (id: string) => string | undefined, kind: string, living: boolean) {
  const cls = rec.id.split('/')[0];
  if (living) return rec.desc;
  if (cls === 'person') {
    const reign = rec.rel?.find(([pred, , q]) => pred === 'ruler_of' && typeof q?.from === 'number' && typeof q.to === 'number');
    if (!reign) return undefined;
    const office = [...rules.byQ.values()].find((o) => o.id === reign[1])?.label;
    if (!office) return undefined;
    const q = reign[2]!;
    const prefix = q.circa ? 'about ' : '';
    return `${rec.label}, ${office} from ${prefix}${yearText(Number(q.from))} to ${prefix}${yearText(Number(q.to))}`;
  }
  if (cls !== 'monument' && cls !== 'event') return undefined;
  const place = rec.rel?.find(([pred, target]) => (pred === 'located_in' || pred === 'occurred_at') && target.startsWith('place/'));
  const label = place && labelOf(place[1]);
  if (!label || !kind || (cls === 'event' && !rec.start)) return undefined;
  const year = rec.start && ['year', 'day', 'month', 'circa'].includes(rec.start.p ?? 'year')
    ? (rec.start.p === 'circa' ? 'about ' : '') + yearText(rec.start.y) : undefined;
  const word = kind[0]!.toUpperCase() + kind.slice(1);
  if (cls === 'event') return year ? `${word} at ${label} in ${year}` : undefined;
  return `${word} in ${label}${year ? ', built in ' + year : ''}`;
}

// A source label can stand as a name even when the same word cannot stand in our prose.
export function applyPattern(rec: Rec, desc: string | undefined, voice: OwnVoice) {
  if (!desc || voiceFaults([{ file: WIKIDATA, what: rec.id, text: desc }], voice).length) return;
  rec.desc = desc;
  rec.x!.desc_by = 'pattern';
}

/** The two lists of people have different shapes. Read numbers only under their own keys. */
export function listItems(text: string): Set<string> {
  const numbers = new Set<string>();
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) { for (const row of value) visit(row); return; }
    if (!value || typeof value !== 'object') return;
    for (const [key, row] of Object.entries(value)) {
      if (['id', 'wikidata', 'q', 'person', 'ruler'].includes(key) && typeof row === 'string' && /^Q[1-9]\d*$/.test(row)) numbers.add(row);
      if (typeof row === 'object') visit(row);
    }
  };
  visit(JSON.parse(text));
  return numbers;
}

/** The copied record stays read-only. Only report statements about people known to be deceased. */
export function suggestionsForCopy(e: WdEntity, rec: Rec, addresses: ReadonlyMap<string, string>, rules: Rules, labelOf: KeepRules['labelOf'], bornFrom: number): string[] {
  if (rec.prov?.by !== 'ingest/im' || !rec.id.startsWith('person/')) return [];
  if (!rec.end && (!rec.start || rec.start.y >= bornFrom)) return [];
  const rows: string[] = [];
  const add = (statement: string, property: string) => rows.push(`\`${rec.id}\` | ${statement} | ${e.q}, ${property}`);
  for (const prop of ['P22', 'P25']) {
    for (const q of ids(e, prop)) {
      if (rec.rel?.some(([pred, id]) => pred === 'child_of' && id === addresses.get(q))) continue;
      const label = labelOf(q);
      add(`child of ${q}${label ? ` (${label})` : ''}`, prop);
    }
  }
  for (const claim of withoutBareRepeats(officeStatements(e, rules.about))) {
    const { office, from, to, at } = claim;
    const target = rules.isRule(claim) ? rules.byQ.get(office)?.id : addresses.get(office);
    const label = labelOf(office);
    if (rec.rel?.some(([pred, id, dates]) => (pred === 'held_office' || pred === 'ruler_of') && id === target
      && (from === undefined || dates?.from === from) && (to === undefined || dates?.to === to) && (at === undefined || dates?.at === at))) continue;
    if (from === undefined && to === undefined && at === undefined && rec.facts?.some((f) => f.k === 'office' && f.v === label)) continue;
    const years = [from !== undefined ? `from ${from}` : '', to !== undefined ? `to ${to}` : '', at !== undefined ? `in ${at}` : ''].filter(Boolean);
    add(['held the office', label ?? office, ...years].join(' '), 'P39');
  }
  return rows;
}

const counts = (items: Iterable<string>, mostFirst = false): string[] => {
  const result = new Map<string, number>();
  for (const item of items) result.set(item, (result.get(item) ?? 0) + 1);
  return [...result].sort(([a, n], [b, m]) => (mostFirst ? m - n : 0) || a.localeCompare(b)).map(([k, n]) => `${k}: ${n}`);
};

export const importer: Importer = {
  v: 4,
  inputs({ run, fileText }) {
    const paths = [...partLines(run.harvest).keys(), ...LISTS];
    return [fileText(WIKIDATA), fileText('ingest/places.json'), fileText('museum.json'), String(COMPACT_V),
      ...paths.map((p) => {
        const found = run.harvest.find(p);
        return found ? JSON.stringify({ ...found.line, timestamp_utc: undefined, finished: found.state === 'finished' }) : `${p} ${run.harvest.isWithdrawn(p) ? 'withdrawn' : 'none'}`;
      })];
  },
  run(run, step) {
    const settings = readSettings(readFileSync(join(ROOT, WIKIDATA), 'utf8'));
    const places = placesSettings(readFileSync(join(ROOT, 'ingest/places.json'), 'utf8'));
    checkInputs();
    if (!run.record('source/wikidata')) throw new Error('schema/sources.json has no source/wikidata');
    const parts = [...partLines(run.harvest).keys()];
    if (!parts.length) throw new Error('no Wikidata part has a manifest line');
    const gate = new Gate(run, { by: 'ingest/wikidata', v: 1, step: step.name, shard: 'wikidata', whole: true });
    for (const p of LISTS) if (!run.harvest.find(p)) throw new Error(`${p}: no manifest line for the index`);
    gate.want([...parts, ...LISTS]);
    const usable = new Set(parts.filter((p) => gate.usable(p)));
    freshCompact([...usable].map((p) => [p, gate.line(p).sha256]), places.name_languages, settings.person_needs.includes('trwiki'));
    const lists = new Map(LISTS.map((p) => {
      const bytes = gate.usable(p) ? gate.look(p) : undefined;
      if (!bytes) throw new Error(`${p}: the index is unavailable`);
      return [p, listItems(bytes.toString('utf8'))] as const;
    }));
    const named = new Set([...lists].filter(([p]) => /rulers-by-state|people-top-1500/.test(p)).flatMap(([, list]) => [...list]));
    const must = new Set([...lists.values()].flatMap((list) => [...list]));
    const all = [...wdEntities()].filter((e) => e.f && usable.has(e.f));
    const byItem = new Map(all.map((e) => [e.q, e]));
    const repairs = labelRepairs(byItem, fixesFile().labels ?? []);
    const labels = wdLabels();
    const rules = keepRules(labels, all);
    const living = livingFile();
    const firstPeople = FIRST.get('person') ?? new Set();
    rules.living = { named, important: new Set(all.filter((e) => e.en && firstPeople.has('person/' + slugify(e.en))).map((e) => e.q)),
      bornFrom: living.born_from, longAgo: longAgo(living.long_ago ?? []) };
    const existing = existingItems(all, gate.registry);
    const heldTypes = new Set(places.hold_types.map(([q]) => q));
    const { selected, omitted, reused, unlistedStates } = select(all, { rules, settings, heldTypes, existing, must, states: stateFile() });
    if (!run.plan && unlistedStates.length) throw new Error('Review the unlisted states in the Wikidata plan before importing: ' + unlistedStates.length);
    if (selected.length > settings.max_records) throw new Error(`${selected.length} records exceed max_records in ${WIKIDATA}`);
    const byNumber = new Map([...existing, ...addresses(selected, gate.registry.mint.bind(gate.registry))]);
    const rule = ruleReader();
    const values = valueReader(valuesFile());
    const areas = areaByItem(museumSchema<{ areas: { id: string; units: string[] }[] }>('areas', { areas: [] }).areas, adminList());
    const kinds = schema<{ kinds: Record<string, Record<string, [string, string]>> }>('kinds').kinds;
    const voice = schema<OwnVoice>('own-voice');
    const contested = new Set(settings.contested.map(([q]) => q));
    const made: Rec[] = [];
    const missing: string[] = [];
    const reversed: string[] = [];
    const livingCount: string[] = [];
    const rejected: string[] = [];
    const display = new Map<string, string>();
    for (const [q, id] of byNumber) {
      const label = run.record(id)?.label ?? byItem.get(q)?.en;
      if (label && !blockReader(label).length) display.set(id, label);
    }
    for (const candidate of selected) {
      const { entity: e, cls, kind, imp } = candidate;
      const id = byNumber.get(e.q)!;
      const dates = recordDates(candidate, rule.about);
      const names = recordNames(candidate, places.name_languages, settings.aliases, dates.last, blockReader, repairs.get(e.q));
      if (names.caught.length) run.caught(step.name, e.q, names.caught);
      if (!names.label) {
        rejected.push(e.q);
        omitted.set(e.q, 'label held by the name guard');
        continue;
      }
      if (dates.reversed) reversed.push(id);
      const { facts, missing: absent } = recordFacts(candidate, id, rules.labelOf, values);
      missing.push(...absent);
      const rel = relations(candidate, id, byNumber, rule.about);
      const { ext, x } = identifiers(e);
      const at = gate.dayOf(e.f!);
      const rec: Rec = {
        id, kind, label: names.label, imp, ext, x, rel, facts: [...dates.facts, ...facts],
        ...(names.names?.length ? { names: names.names } : {}),
        ...(dates.start ? { start: dates.start } : {}), ...(dates.end ? { end: dates.end } : {}),
        ...(contested.has(e.q) ? { flags: ['contested'] } : {}),
        src: [{ id: 'source/wikidata', loc: e.q, url: 'https://www.wikidata.org/wiki/' + e.q, at }],
        prov: { by: 'ingest/wikidata', v: 1 },
      };
      if (cls === 'person') {
        const office = offices(e, id, byNumber, rule, rules.labelOf, values);
        rel.push(...office.rel); rec.facts!.push(...office.facts); missing.push(...office.missing);
        rule.addReigns(e.q, rel, rec.src, at);
      }
      if (cls === 'monument') {
        const position = positionOf(e, kind, () => true);
        if (position) { rec.geo = position.geo; rec.geop = position.geop; }
      }
      if (kind === 'former-division') {
        const area = formerArea(candidate, byItem, areas, rule.about);
        if (area) rel.push(['in_area', area, { s: 0 }]);
      }
      const possible = cls === 'person' && possiblyLiving(e, rules, rules.living);
      const keptLiving = protectLiving(rec, possible);
      if (keptLiving) livingCount.push(id);
      if (settings.patterns) {
        const desc = describe(rec, rule, (key) => display.get(key), kinds[cls]?.[kind]?.[0] ?? '', keptLiving);
        applyPattern(rec, desc, voice);
      }
      if (!rec.rel?.length) delete rec.rel;
      if (!rec.facts?.length) delete rec.facts;
      if (!Object.keys(rec.x!).length) delete rec.x;
      rankByHand(rec);
      const words = [e.en, ...ids(e, 'P31').map(rules.labelOf), ...ids(e, 'P106').map(rules.labelOf)].filter((w): w is string => !!w);
      if (gate.add(rec, { lines: [[e.f!]], wikidataMarks: e.never, raw: [e.den, e.dar].filter((w): w is string => !!w), words: words.map((name) => ({ name })) })) made.push(rec);
      else omitted.set(e.q, 'held by the import gate');
    }
    if (!run.plan) values.done();
    const result = gate.finish();
    const available = new Set([...existing.keys(), ...made.map((r) => r.ext!.wikidata!)]);
    const suggestions: string[] = [];
    for (const [q, id] of reused) {
      const item = byItem.get(q), copy = run.record(id);
      if (!copy || !item || possiblyLiving(item, rules, rules.living)) continue;
      suggestions.push(...suggestionsForCopy(item, copy, byNumber, rule, rules.labelOf, living.born_from));
    }
    run.report('im-suggestions.md', 'What this museum would tell islam.museum', 'A copied record is never corrected here: a mistake is corrected at islam.museum and copied again. Nobody has judged these rows yet; the source beside each shows what differs.', new Map([['Found by the importer wikidata', suggestions.sort()]]), ['Found by the importer im', 'Found by the importer wikidata']);
    const byClass = new Map<string, Rec[]>();
    for (const rec of made) {
      const cls = rec.id.split('/')[0]!;
      if (!byClass.has(cls)) byClass.set(cls, []);
      byClass.get(cls)!.push(rec);
    }
    const gaps = [...byClass].sort(([a], [b]) => a.localeCompare(b)).map(([cls, records]) => {
      const without = (has: (r: Rec) => boolean) => records.filter((r) => !has(r)).length;
      const places = new Set(['born_in', 'died_in', 'located_in', 'occurred_at', 'worked_in', 'lived_in', 'in_area', 'found_at', 'founded_in']);
      return `${cls}: no date ${without((r) => !!(r.start || r.end))}, no place ${without((r) => !!r.geo || !!r.rel?.some(([p]) => places.has(p)))}, no description ${without((r) => !!r.desc)}, no second source ${without((r) => r.src.length > 1)}`;
    });
    const reigns = made.flatMap((rec) => (rec.rel ?? []).filter(([pred]) => pred === 'ruler_of'));
    const undated = reigns.filter(([, , dates]) => !dates?.from && !dates?.to && !dates?.fromd && !dates?.tod && !dates?.at && !dates?.atd);
    const unknown = all.filter((e) => omitted.get(e.q)?.includes('no mapped type')).flatMap((e) => ids(e, 'P31'));
    const held = all.filter((e) => omitted.get(e.q) === 'held type').flatMap((e) => ids(e, 'P31').filter((q) => heldTypes.has(q)));
    const report = new Map<string, string[]>([
      ['Records by class', counts(made.map((r) => r.id.split('/')[0]!))],
      ['Records by kind', counts(made.map((r) => r.kind))],
      ['Items left out', [String(omitted.size)]],
      ['Existing records', [String(reused.size)]],
      ['States awaiting a decision in schema/states.json', unlistedStates],
      ['Missing fields by class', gaps],
      ['Types in no table', counts(unknown, true).slice(0, 100)],
      ['Held types', counts(held, true)],
      ['People who may be living', [`kept: ${livingCount.length}`]],
      ['Reigns', [`with dates: ${reigns.length - undated.length}`, `without dates: ${undated.length}`]],
      ['Former divisions', [`made: ${made.filter((r) => r.kind === 'former-division').length}`, `without a reference: ${[...omitted.values()].filter((reason) => reason === 'former division without a reference').length}`]],
      ['Image references', [`P18: ${made.filter((r) => r.x?.p18).length}`, `Commons categories: ${made.filter((r) => r.x?.commonscat).length}`]],
      ['Suggestions for islam.museum', [String(suggestions.length)]],
      ['Contradictory dates', reversed],
      ['Held names', [String(rejected.length)]],
      ['Missing labels', counts(missing, true)],
      ['Values awaiting a reading', values.missing()],
    ]);
    // A committed report must not identify excluded people, organisations or attacks.
    // The source lists stay private. Publish only the aggregate across all list entries.
    let missingFromLists = 0;
    for (const [path, rows] of lists) {
      const missing = [...rows].filter((q) => !available.has(q));
      missingFromLists += missing.length;
      if (/rulers-by-state|people-top-1500|events-top-800/.test(path)) continue;
      report.set(path, [`${rows.size - missing.length} of ${rows.size} have a record`]);
    }
    report.set('List entries without a record', [String(missingFromLists)]);
    run.report('wikidata.md', 'Wikidata records', 'Written by the importer of Wikidata (contracts/wikidata.md, section 9).', report);
    return [result];
  },
};
