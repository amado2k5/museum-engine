// The museum in memory: every record, the edges in both directions, and what the build derives from them.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { middle } from './dates.ts';
import { cleanPicture } from './pictext.ts';
import { CHAPTERS, chapterForYear, type Chapter } from '../../tools/ingest/lib/chronology.ts';
import { ROOT } from '../../tools/lib/paths.ts';
import { museumSchema, schema } from '../../tools/lib/schema.ts';
import { neutral } from '../scripts/search-keys.js';
import { classAddress, closePages, placeOwn } from './address.ts';
import { applyFloor } from './floor.ts';
import { unreadPages, withoutUnread } from './frames.ts';
import { LINK_CLASSES, readLinks, type Link } from '../../tools/ingest/lib/pictures.ts';
import type { Rec } from '../../tools/ingest/lib/types.ts';
import { loadStories, storyRecord, type Story } from './story.ts';
import { hasString, t } from './strings.ts';
import { rulerRules, succession } from './succession.ts';
import type { TextPage } from './texts.ts';

/** A record with the values the build adds. */
export type R = Rec & {
  cls: string;
  slug: string;
  url: string;
  /** A key for sorting by name without regard to case or accents. */
  sort: string;
  /** Inbound edges: [predicate, id of the record that holds the edge, qualifiers]. */
  inb: [string, string, Record<string, unknown>?][];
  /** The chapter (period id) and how it was found: 'given', 'date' or 'kin'. */
  chapter?: string;
  /** The area id, and how it was found: 'given' (an edge of the record), 'unit' (its administrative unit), 'place' (the place that holds it) or 'kin'. */
  area?: string;
  areaBy?: 'given' | 'unit' | 'place' | 'kin';
  /** The administrative places that hold this record, from the widest down (record ids). */
  within?: string[];
  /** The year used to put the record in time order. */
  ty?: number;
  /** True for a record below the floor (floor.ts): it stands in the lists and in the search, and has no page. */
  low?: true;
  /** Neighbours in time: earlier and later (record ids). */
  nb?: { e?: string; l?: string };
};

/**
 * One area of the museum's own division of the country (schema/areas.json). `units` holds the keys of the administrative
 * units that lie in it, as the `unit_key` of schema/admin.json names them in `x` of a place. A museum may add keys of its
 * own for its templates.
 */
export type Area = { id: string; order: number; label: string; units: string[]; [key: string]: unknown };
/** schema/admin.json: the levels of the administrative tree of the country with their rank (a higher rank holds a lower one), and the key of `x` that names the unit of a place. */
export type Admin = { levels: { kind: string; rank: number }[]; unit_key?: string };

/** One book that names a record: its source record, the volume and page of the best place, and the pages in all. */
export type LibraryHit = { s: string; v?: string | number; p?: number; n: number };

export type Store = {
  byId: Map<string, R>;
  byClass: Map<string, R[]>;
  chapters: Chapter[];
  areas: Area[];
  admin: Admin;
  /** Records of a chapter, of an area and of a crossing ("area|period"). Media and sources are left out. */
  inChapter: Map<string, R[]>;
  inArea: Map<string, R[]>;
  inCrossing: Map<string, R[]>;
  /** The stories, by slug. Their records are in `byClass` under "story". */
  stories: Map<string, Story>;
  /** The framed records and stories that no second reader has read as they are now (frames.ts). They are in no other field of the store: they have no page, and no list, index or file of the build names them. */
  unread: Map<string, R>;
  /** The prose of the pages, for the text search: each template hands in the text of the page that it makes. */
  texts: TextPage[];
  /** The pages of open books that name a record, by record (derived/library/). */
  library: Map<string, LibraryHit[]>;
  schema: {
    classes: Record<string, { label: string; plural: string; page: boolean; path?: string }>;
    kinds: Record<string, Record<string, [singular: string, plural: string]>>;
    predicates: Record<string, { out: string; in: string; sym?: boolean }>;
    licences: Record<string, { label: string; copy: boolean; url?: string; attribution?: boolean; share_alike?: boolean }>;
  };
};

const DATA = join(ROOT, 'data');

/**
 * The lists of the schema with the words of the museum. A museum changes no row of a base list, because a record means
 * the same thing in every museum. What a row is called is the museum's: the strings `kind.<class>.<kind>` and
 * `kind.<class>.<kind>.plural`, `relation.<predicate>` and `relation.<predicate>.in` (the words from the other side), and
 * `licence.<class>` stand in for the words of the schema. The words of a class are in schema/classes.json of the museum.
 */
export function schemaWords(): Store['schema'] {
  const say = (key: string, word: string): string => (hasString(key) ? t(key) : word);
  const each = <V>(rows: Record<string, V>, f: (id: string, v: V) => V): Record<string, V> => Object.fromEntries(Object.entries(rows).map(([id, v]) => [id, f(id, v)]));
  const kinds = schema('kinds').kinds as Store['schema']['kinds'];
  return {
    classes: schema('classes').classes,
    kinds: each(kinds, (cls, rows) => each(rows, (kind, [one, many]) => [say(`kind.${cls}.${kind}`, one), say(`kind.${cls}.${kind}.plural`, many)])),
    predicates: each(schema('predicates').predicates as Store['schema']['predicates'], (id, p) => ({ ...p, out: say(`relation.${id}`, p.out), in: say(`relation.${id}.in`, p.in) })),
    licences: each(schema('licences').classes as Store['schema']['licences'], (id, l) => ({ ...l, label: say(`licence.${id}`, l.label) })),
  };
}

export function sortKey(label: string): string {
  // "Iğdır" stands under I and "Øresund" under O: Unicode does not take these letters apart.
  return neutral(label.replace(/['’‘`]/g, ' '))
    .replace(/^(the|al-|el-|a|an) /, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Orders records for a list: the most important first, then by name. */
export function byImportance(a: R, b: R): number {
  return (a.imp ?? 3) - (b.imp ?? 3) || (a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : a.id < b.id ? -1 : 1);
}
export function byName(a: R, b: R): number {
  return a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
export function byTime(a: R, b: R): number {
  return (a.ty ?? 1e9) - (b.ty ?? 1e9) || byName(a, b);
}

/** The classes in the order of the museum: those that its schema/classes.json names, as it names them, then the others as the engine names them. */
export function classOrder(): string[] {
  const file = join(ROOT, 'schema', 'classes.json');
  const own = existsSync(file) ? Object.keys((JSON.parse(readFileSync(file, 'utf8')) as { classes?: object }).classes ?? {}) : [];
  return [...new Set([...own, ...Object.keys(schema('classes').classes)])];
}

// Classes that are part of the story (they appear in chapters, areas and crossings).
export const STORY_CLASSES = ['state', 'person', 'place', 'monument', 'object', 'event', 'work', 'topic', 'group', 'route'];
/** Whether the first and the last date of a record lie in two chapters. */
export function spansChapters(r: { start?: { y: number }; end?: { y: number } }): boolean {
  if (!r.start || !r.end) return false;
  return chapterForYear(r.start.y)?.id !== chapterForYear(r.end.y)?.id;
}
// Edges that pass a chapter or an area from one record to another when it has none of its own.
const KIN_TIME = ['under_state', 'in_reign_of', 'member_of', 'commissioned_by', 'founded_by', 'designed_by',
  'written_by', 'directed_by', 'composed_by', 'child_of', 'spouse_of', 'successor_of', 'part_of', 'held_office'];
const KIN_PLACE = ['located_in', 'found_at', 'occurred_at', 'made_in', 'minted_at', 'signed_at', 'born_in', 'buried_in', 'died_in', 'lived_in',
  'worked_in', 'part_of', 'founded_in', 'capital_of', 'seat_at', 'rose_in'];

/** The matches of the library: a line for each record that an open book names. */
function loadLibrary(byId: Map<string, R>): Map<string, LibraryHit[]> {
  const out = new Map<string, LibraryHit[]>();
  const dir = join(ROOT, 'derived', 'library');
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir).filter((x) => /^[a-z]+-\d\d\.jsonl$/.test(x)).sort()) {
    for (const line of readFileSync(join(dir, f), 'utf8').split('\n')) {
      if (!line) continue;
      const { id, hits } = JSON.parse(line) as { id: string; hits: LibraryHit[] };
      out.set(id, hits);
    }
  }
  return withFormerHits(out, byId.values());
}

/** A record names eight books at most (the matcher of the library set writes the list). */
const MAX_HITS = 8;
/** The matches of a former id belong to the record that carries it as an alias: the matches were made before the join. */
export function withFormerHits(hits: Map<string, LibraryHit[]>, recs: Iterable<Pick<R, 'id' | 'aliases'>>): Map<string, LibraryHit[]> {
  for (const r of recs) {
    for (const old of r.aliases ?? []) {
      const more = hits.get(old);
      if (!more) continue;
      const own = hits.get(r.id) ?? [];
      const books = new Set(own.map((h) => h.s));
      hits.set(r.id, [...own, ...more.filter((h) => !books.has(h.s))].slice(0, MAX_HITS));
      hits.delete(old);
    }
  }
  return hits;
}


/**
 * Gives the records the pictures of the link files (`derived/pictures/`, written by tools/ingest/pictures.ts).
 * The pictures that a record already names stay in front; a link to a record or a picture that does not exist,
 * or to a class that gets no pictures this way, does nothing (the check `licences` reports it).
 */
export function applyPictureLinks(byId: Map<string, Pick<R, 'id' | 'img'> & { cls: string }>, links: Link[]): number {
  let n = 0;
  for (const l of links) {
    const r = byId.get(l.id);
    if (!r || !LINK_CLASSES.includes(r.cls)) continue;
    const img = [...(r.img ?? [])];
    for (const m of l.img) if (byId.get(m)?.cls === 'media' && !img.includes(m)) img.push(m);
    if (img.length) { r.img = img; n++; }
  }
  return n;
}

export function load(): Store {
  const byId = new Map<string, R>();
  const byClass = new Map<string, R[]>();
  const unnamed = new Set<string>();
  if (existsSync(DATA)) {
    for (const cls of readdirSync(DATA).sort()) {
      const list: R[] = [];
      for (const f of readdirSync(join(DATA, cls)).sort()) {
        if (!f.endsWith('.jsonl')) continue;
        const text = readFileSync(join(DATA, cls, f), 'utf8');
        let start = 0;
        while (start < text.length) {
          let end = text.indexOf('\n', start);
          if (end === -1) end = text.length;
          if (end > start) {
            const r = JSON.parse(text.slice(start, end)) as R;
            r.cls = cls;
            r.slug = r.id.slice(cls.length + 1);
            r.url = classAddress(r.id);
            if (cls === 'media') { const c = cleanPicture(r.label, r.desc); r.label = c.label; r.desc = c.desc; if (c.unnamed) unnamed.add(r.id); }
            r.sort = sortKey(r.label);
            r.inb = [];
            byId.set(r.id, r);
            list.push(r);
          }
          start = end + 1;
        }
      }
      list.sort(byName);
      byClass.set(cls, list);
    }
  }
  // A story is a file of content/, and not a line of data/: it gets its record here, so that the lists, the
  // search and the pages of the records that it names know it.
  const stories = new Map<string, Story>();
  const all = loadStories();
  // A story may name another story, also one that comes later in the list.
  const slugs = new Set(all.map((s) => `story/${s.slug}`));
  for (const s of all) {
    const r = storyRecord(s, (id) => byId.has(id) || slugs.has(id)) as R;
    r.cls = 'story';
    r.slug = s.slug;
    r.url = classAddress(r.id);
    r.sort = sortKey(r.label);
    r.inb = [];
    if (byId.has(r.id)) throw new Error(`${s.file}: a record ${r.id} exists already`);
    byId.set(r.id, r);
    byClass.set('story', [...(byClass.get('story') ?? []), r].sort(byName));
    stories.set(s.slug, s);
  }
  // A framed page that nobody has read leaves the museum here, before anything is derived: no later step knows of it.
  const unread = new Map([...unreadPages((id) => byId.get(id), readLinks).keys()].map((id) => [id, byId.get(id)!]));
  for (const [id, r] of unread) {
    byId.delete(id);
    byClass.set(r.cls, byClass.get(r.cls)!.filter((x) => x !== r));
    if (r.cls === 'story') stories.delete(r.slug);
  }
  if (unread.size) for (const r of byId.values()) Object.assign(r, withoutUnread(r, unread));
  closePages(unread.keys());
  applyPictureLinks(byId, readLinks());
  // A picture whose source gave it a file name and nothing else takes the name of the record that it shows. One that
  // no record shows takes the words of the interface string `fig.unnamed`: a raw file name is never a caption.
  if (unnamed.size) {
    for (const r of byId.values()) {
      for (const id of r.img ?? []) if (unnamed.delete(id)) byId.get(id)!.label = r.label;
    }
    for (const id of unnamed) byId.get(id)!.label = t('fig.unnamed');
  }
  // Inbound edges, in the order of the ids of the records that hold them.
  for (const r of [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    for (const e of r.rel ?? []) byId.get(e[1])?.inb.push([e[0], r.id, e[2]]);
  }
  const store: Store = {
    byId, byClass, unread, chapters: CHAPTERS.filter((c) => !unread.has(c.id)), areas: museumSchema<{ areas: Area[] }>('areas', { areas: [] }).areas.filter((a) => !unread.has(a.id)).sort((a, b) => a.order - b.order),
    admin: museumSchema<Admin>('admin', { levels: [] }),
    inChapter: new Map(), inArea: new Map(), inCrossing: new Map(), stories, texts: [], library: loadLibrary(byId),
    schema: schemaWords(),
  };
  derive(store);
  applyFloor(store);
  placeOwn(byId.values());
  return store;
}

/** The year that puts a record in time order: a person by the middle of the life, other records by their start. */
function timeYear(r: R): number | undefined {
  if (r.cls === 'person') {
    if (r.start && r.end) return Math.round((middle(r.start) + middle(r.end)) / 2);
    if (r.end) return middle(r.end) - 20;
    // "Born in the 20th century" is no reason to place a life after it.
    if (r.start) return middle(r.start) + (r.start.p === 'century' || r.start.p === 'millennium' ? 0 : 30);
    return undefined;
  }
  // "Before 1968" is the year in which a museum had the object, and not the age of the object.
  if (!r.start && r.end?.note === 'before' && r.end.y > 1800) return undefined;
  const d = r.start ?? r.end;
  return d && middle(d);
}

/**
 * The line of records that a visitor walks along with "Earlier" and "Later". The next painter is of use to the reader
 * of a painter's page, and the next name in a list of all people is not. A record with no line has no such step.
 */
export function timeLine(r: R): string | undefined {
  if (r.cls === 'event' || r.cls === 'state') return r.cls;
  if (r.cls === 'monument' || r.cls === 'work') return `${r.cls}|${r.kind}`;
  if (r.cls === 'person') {
    const work = r.facts?.find((f) => f.k === 'occupation')?.v;
    return typeof work === 'string' ? `person|${work.split(';')[0].trim().toLowerCase()}` : undefined;
  }
  // An object goes with the objects of its kind that come from the same place.
  const from = r.cls === 'object' ? r.rel?.find((e) => e[0] === 'found_at')?.[1] : undefined;
  return from ? `object|${r.kind}|${from}` : undefined;
}

/**
 * Neighbours in time: in the line of the record, the nearest year before its own and the nearest year after it. Of
 * the records of one year the best known stands for the year. Two records of the same year are no earlier and no
 * later than each other. Rulers follow their succession, which `derive` lays over this (succession.ts).
 */
export function timeNeighbours(store: Pick<Store, 'byClass'>): void {
  const lines = new Map<string, R[]>();
  for (const cls of ['person', 'event', 'state', 'monument', 'object', 'work']) {
    for (const r of store.byClass.get(cls) ?? []) {
      const key = r.ty === undefined ? undefined : timeLine(r);
      if (key) { const l = lines.get(key); if (l) l.push(r); else lines.set(key, [r]); }
    }
  }
  for (const list of lines.values()) {
    const years = new Map<number, R>();
    for (const r of list) { const best = years.get(r.ty!); if (!best || byImportance(r, best) < 0) years.set(r.ty!, r); }
    const order = [...years.keys()].sort((a, b) => a - b);
    const at = new Map(order.map((y, i) => [y, i]));
    for (const r of list) {
      const i = at.get(r.ty!)!;
      const nb = (r.nb ??= {});
      if (i > 0) nb.e = years.get(order[i - 1])!.id;
      if (i < order.length - 1) nb.l = years.get(order[i + 1])!.id;
    }
  }
}

function derive(store: Store): void {
  const { byId } = store;
  const all = [...byId.values()];
  const unitArea = new Map<string, string>();
  for (const area of store.areas) {
    for (const u of area.units) {
      if (unitArea.has(u)) throw new Error(`schema/areas.json: the unit ${u} belongs to two areas`);
      unitArea.set(u, area.id);
    }
  }
  const unitKey = store.admin.unit_key;
  if (unitArea.size && !unitKey) throw new Error('schema/areas.json names units: schema/admin.json must state "unit_key", the key of `x` that names the unit of a place');

  // Time: the chapter given by the record, else by its dates.
  for (const r of all) {
    r.ty = timeYear(r);
    if (r.cls === 'period') { r.chapter = r.id; continue; }
    const given = r.rel?.find((e) => e[0] === 'in_period')?.[1];
    if (given && byId.has(given)) { r.chapter = given; continue; }
    if (r.ty !== undefined) r.chapter = chapterForYear(r.ty)?.id;
  }
  // Place: the area given by the record, by its administrative unit, or by the place it lies in.
  const areaOf = (r: R, depth = 0): [string, R['areaBy']] | undefined => {
    if (r.area) return [r.area, r.areaBy];
    if (r.cls === 'area') return [r.id, 'given'];
    const given = r.rel?.find((e) => e[0] === 'in_area')?.[1];
    if (given) return [given, 'given'];
    const unit = unitKey ? r.x?.[unitKey] : undefined;
    const byUnit = typeof unit === 'string' ? unitArea.get(unit) : undefined;
    if (byUnit) return [byUnit, 'unit'];
    if (depth > 6) return undefined;
    for (const e of r.rel ?? []) {
      if (e[0] !== 'located_in' && e[0] !== 'part_of') continue;
      const t = byId.get(e[1]);
      if (!t || (t.cls !== 'place' && t.cls !== 'monument')) continue;
      const found = areaOf(t, depth + 1);
      if (found) return [found[0], 'place'];
    }
    return undefined;
  };
  for (const r of all) {
    if (r.cls !== 'place' && r.cls !== 'monument' && r.cls !== 'area') continue;
    const found = areaOf(r);
    if (found) { r.area = found[0]; r.areaBy = found[1]; }
  }
  // What a record has not, it may take from its kin: an object from its findspot, a person from the dynasty.
  for (let pass = 0; pass < 2; pass++) {
    for (const r of all) {
      if (!STORY_CLASSES.includes(r.cls)) continue;
      if (!r.chapter) {
        for (const e of r.rel ?? []) {
          if (!KIN_TIME.includes(e[0])) continue;
          const kin = byId.get(e[1]);
          // An office that lasted through more than one chapter ("sultan of the country") says nothing about the chapter
          // of one who held it, and a script of two thousand years nothing about one text in it.
          if (['held_office', 'part_of'].includes(e[0]) && kin && spansChapters(kin)) continue;
          const c = kin?.chapter;
          if (c) { r.chapter = c; break; }
        }
      }
      if (!r.area && r.cls !== 'place') {
        for (const e of r.rel ?? []) {
          if (!KIN_PLACE.includes(e[0])) continue;
          const c = byId.get(e[1])?.area;
          if (c) { r.area = c; r.areaBy = 'kin'; break; }
        }
      }
    }
  }
  // The lists of each chapter, each area and each crossing.
  const push = (m: Map<string, R[]>, k: string, r: R) => { const l = m.get(k); if (l) l.push(r); else m.set(k, [r]); };
  for (const r of all) {
    if (!STORY_CLASSES.includes(r.cls)) continue;
    if (r.chapter) push(store.inChapter, r.chapter, r);
    if (r.area) push(store.inArea, r.area, r);
    if (r.chapter && r.area) push(store.inCrossing, `${r.area}|${r.chapter}`, r);
  }
  for (const m of [store.inChapter, store.inArea, store.inCrossing]) for (const l of m.values()) l.sort(byImportance);

  timeNeighbours(store);
  for (const r of all) {
    const before = r.rel?.find((e) => e[0] === 'successor_of' || e[0] === 'follows')?.[1];
    if (before && byId.has(before)) {
      (r.nb ??= {}).e = before;
      (byId.get(before)!.nb ??= {}).l = r.id;
    }
  }
  // The rulers follow each other in the order of their rule (succession.ts): no other line in time says more of them.
  const rules = rulerRules(store.chapters);
  const isHouse = (id: string) => rules.houses.includes(id);
  for (const [id, nb] of succession(store.byClass.get('person') ?? [], rules, isHouse, () => undefined)) {
    const r = byId.get(id)!;
    r.nb = { ...(r.nb ?? {}), e: nb.e, l: nb.l };
  }

  // The administrative places that hold a place or a monument: the chain of "located in", from the top down.
  // The ranks are the museum's (schema/admin.json): no country's tree stands here.
  const RANK: Record<string, number> = Object.fromEntries(store.admin.levels.map((l) => [l.kind, l.rank]));
  for (const r of all) {
    if (r.cls !== 'place' && r.cls !== 'monument') continue;
    const chain: string[] = [];
    // The most exact holder first: a town before its district, a district before its province.
    const rank = (x: R): number => RANK[x.kind] ?? 1;
    let at: R | undefined = r;
    for (let depth = 0; at !== undefined && depth < 6; depth++) {
      const holders: R[] = [];
      for (const e of at.rel ?? []) {
        if (e[0] !== 'located_in' && e[0] !== 'part_of') continue;
        const x: R | undefined = byId.get(e[1]);
        if (x && x.cls === 'place' && x !== r && !chain.includes(x.id)) holders.push(x);
      }
      holders.sort((a: R, b: R) => rank(a) - rank(b));
      at = holders[0];
      if (at) chain.unshift(at.id);
    }
    if (chain.length) r.within = chain;
  }
}
