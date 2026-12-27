// Made-up items of Testland for the tests of the places, in the shape of the Wikidata API. No real person or place stands here.
import { gzipSync } from 'node:zlib';
import { buildPlaces, type PlaceSettings, type PlacesBuilt, type PlacesInput } from '../../tools/ingest/lib/places-build.ts';
import { classify, type WdEntity } from '../../tools/ingest/lib/wd.ts';
import type { Verdict } from '../../tools/ingest/lib/leftout.ts';
import { compactItem, type RawItem } from '../../tools/ingest/wikidata-compact.ts';

export const LAND = 'Q90000900', OTHER = 'Q90000901';
export const LANGUAGES = { en: ['Latn'], ar: ['Arab'], he: ['Hebr'], syc: ['Syrc'], akk: ['Xsux'], grc: ['Grek'], fr: ['Latn'] };
export const PART = 'wikidata/entities/part-00000.jsonl.gz';
/** Types of the engine's own table. */
export const T = { city: 'Q515', town: 'Q3957', village: 'Q532', human: 'Q5', mosque: 'Q32815', guarded: 'Q473972', river: 'Q4022', range: 'Q46831', country: 'Q6256' };

type Value = string | number | [number, number] | { t: string; p?: number } | { mt: string; l: string };
type More = { rank?: 'preferred' | 'normal' | 'deprecated'; q?: Record<string, Value | 'unknown'>; unit?: string; precision?: number; refs?: string[]; globe?: string };
export type Said = Value | [Value, More];
const isMore = (x: Said): x is [Value, More] => Array.isArray(x) && x.length === 2 && typeof x[1] === 'object' && !Array.isArray(x[1]);
function snak(v: Value | 'unknown', more: More = {}): object {
  if (v === 'unknown') return { snaktype: 'somevalue' };
  const is = (type: string, value: unknown) => ({ snaktype: 'value', datavalue: { type, value } });
  if (typeof v === 'number') return is('quantity', { amount: `${v < 0 ? '' : '+'}${v}`, unit: more.unit ? `http://www.wikidata.org/entity/${more.unit}` : '1' });
  if (typeof v === 'string') return /^Q\d+$/.test(v) ? is('wikibase-entityid', { id: v }) : is('string', v);
  if (Array.isArray(v)) return is('globecoordinate', { latitude: v[0], longitude: v[1], precision: more.precision ?? 0.0001, globe: more.globe ?? 'http://www.wikidata.org/entity/Q2' });
  if ('t' in v) return is('time', { time: `${v.t}T00:00:00Z`, precision: v.p ?? 9, calendarmodel: 'http://www.wikidata.org/entity/Q1985727' });
  return is('monolingualtext', { text: v.mt, language: v.l });
}
export type Made = { l?: Record<string, string>; al?: Record<string, string[]>; c?: Record<string, Said[]>; wikis?: number; en?: string; den?: string; modified?: string };
/** One item as the API gives it. */
export function item(id: string, { l = {}, al = {}, c = {}, wikis = 0, en, den, modified = '2026-12-01T00:00:00Z' }: Made): RawItem {
  return {
    id, modified, labels: Object.fromEntries(Object.entries(l).map(([k, value]) => [k, { value }])), aliases: Object.fromEntries(Object.entries(al).map(([k, of]) => [k, of.map((value) => ({ value }))])),
    ...(den ? { descriptions: { en: { value: den } } } : {}),
    claims: Object.fromEntries(Object.entries(c).map(([p, of]) => [p, of.map((x) => { const [v, more] = isMore(x) ? x : [x, {} as More];
      return { rank: more.rank ?? 'normal', mainsnak: snak(v, more), qualifiers: Object.fromEntries(Object.entries(more.q ?? {}).map(([k, y]) => [k, [snak(y)]])), ...(more.refs ? { references: [{ snaks: Object.fromEntries(more.refs.map((r) => [r, []])) }] } : {}) }; })])) as RawItem['claims'],
    sitelinks: { ...(en ? { enwiki: { title: en } } : {}), ...Object.fromEntries(Array.from({ length: wikis }, (_, i) => [`t${i}wiki`, { title: 'Test' }])) },
  } as RawItem;
}
export const packed = (items: readonly RawItem[]): Buffer => gzipSync(items.map((i) => JSON.stringify(i) + '\n').join(''));
/** An item of the land, with a type, a label and a point. */
export const place = (n: number, type: string, label: string, more: Made = {}): RawItem => item(`Q${90000000 + n}`, { ...more, l: { en: label, ...more.l }, c: { P31: [type], P17: [LAND], ...more.c } });

export const SETTINGS: PlaceSettings = { v: 1, floor: 'A', max_records: 500, nature_wikipedias: 5, pleiades_only: true, join_km: { pleiades: 25, thurayya: 10, same_name: 3 }, units: null, name_languages: LANGUAGES, hold_types: [], contested: [], keep: [], leave_out: [] };
const judge = (e: WdEntity): Verdict => { const c = classify(e); return c && c !== 'skip' ? { keep: true, ...c } : { keep: false, why: 'type not in the table', reason: 'skip: no mapped type' }; };

/** The places of a small harvest. A real entry of the hard block is never asked here: the reader knows made-up words alone. */
export function build(items: readonly RawItem[], more: Partial<Omit<PlacesInput, 'settings'>> & { settings?: Partial<PlaceSettings> } = {}): PlacesBuilt & { of(n: number | string): PlacesBuilt['places'][number] | undefined } {
  const settings = { ...SETTINGS, ...more.settings };
  const entities = items.map((i) => compactItem(i, PART, settings.name_languages));
  const taken = new Set<string>();
  const built = buildPlaces({
    country: LAND, entities: () => structuredClone(entities), verdict: judge, labels: new Map(entities.map((e) => [e.q, { q: e.q, ...(e.en ? { en: e.en } : {}) }])), areas: [], table: new Map(), firstDatedYear: 1, harvested: '2026-12-26', dayOf: () => '2026-12-26',
    mint: (slugs) => { const s = slugs.find((x) => x && !taken.has(x))!; taken.add(s); return `place/${s}`; }, reader: () => [], ...more, settings,
  });
  return { ...built, of: (n) => built.places.find((p) => p.item === (typeof n === 'number' ? `Q${90000000 + n}` : n) || p.rec.ext?.pleiades === n) };
}
export const rowsOf = (b: PlacesBuilt, title: RegExp): string => [...b.report].filter(([k]) => title.test(k)).flatMap(([, rows]) => rows).join('\n');
