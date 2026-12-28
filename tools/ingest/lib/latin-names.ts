// A label for a place whose own names are in no Latin letters (contracts/places.md, section 3.8). No spelling is made here: each one was
// published, in a source of the harvest, and the record says in which. First comes what a number proves, then what the same name at the same
// spot proves, and last the spelling that Wikidata has under languages whose pages a program made. Without any the place stays out, and
// stands in a report for a person. Pure: the importer gives what it read.
import { distanceKm } from './geo.ts';
import { inScript } from './names-in.ts';
import { westernDigits } from './placenames.ts';

/** Wikipedias whose pages about places were mostly made by a program from GeoNames. Their one spelling is a last resort, and says nothing of how well a place is known. */
export const PROGRAM_LANGUAGES = ['nl', 'sv', 'ceb', 'war'] as const;
/** Two points of one place, for a join by the name. */
export const SAME_SPOT_KM = 5;
export const AS_AT_WIKIDATA = 'spelling as at Wikidata';

// Letters that differ only in how a keyboard or a language writes them: the kaf and the ya of Persian, the h of Urdu and Kurdish, the forms of alif.
// A letter that a language has for a sound of its own (پ چ ژ گ ڕ ێ ۆ) stays itself.
const SAME: Record<string, string> = { أ: 'ا', إ: 'ا', آ: 'ا', ٱ: 'ا', ى: 'ي', ی: 'ي', ې: 'ي', ے: 'ي', ئ: 'ي', ؤ: 'و', ک: 'ك', ة: 'ه', ہ: 'ه', ە: 'ه', ۀ: 'ه', ۃ: 'ه', ھ: 'ه', ё: 'е' };
/** The key of a name in its own letters: Arabic, Persian, Urdu, Kurdish, Cyrillic. Two names have one key only when they are the same letters. Pure. */
export function nameKey(name: string): string {
  return westernDigits(name.normalize('NFKC').replace(/\s*\([^)]*\)\s*$/, '')).toLowerCase()
    // Vowel signs, the long stroke and the signs of direction. The breve of the Cyrillic й is a part of its letter, and NFKC keeps it so.
    .replace(/[\u064b-\u065f\u0670\u0640\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/./gu, (c) => SAME[c] ?? c).replace(/[^\p{L}\p{N}]+/gu, '');
}
const latin = (t: string): boolean => inScript(t, ['Latn']);
const plain = (t: string | undefined): string | undefined => { const s = (t ?? '').normalize('NFC').replace(/\s+/g, ' ').trim(); return s && latin(s) && !/[[\]?*|/]/.test(s) && !/^untitled/i.test(s) ? s : undefined; };

/** The kinds that may be one place: a settlement of any size, or a unit of one level. */
export type Group = 'settlement' | 'unit-1' | 'unit-2' | 'unit-3';
/** An entry of a gazetteer that has a name in Latin letters. */
export type LatinEntry = {
  source: string; id: string; path: string; t: string;
  /** The numbers that the source itself gives: a join by number. */ numbers?: { wikidata?: string; geonames?: string; pleiades?: string };
  /** For a join by the name at the same spot. */ names?: readonly string[]; geo?: readonly [number, number]; group?: Group;
};
/** A place that has no label. `latin`: the labels in Latin letters that Wikidata has in languages which the museum does not keep. */
export type Unlabelled = {
  q: string; names: readonly string[]; group?: Group; geo?: readonly [number, number];
  numbers: { geonames?: string; pleiades?: string }; alias?: string; latin?: Readonly<Record<string, string>>;
  /** The entry of the list of units that the join of section 5 found. */ unit?: LatinEntry;
};
export type LatinName = { t: string; how: 'number' | 'name and place' | 'as at Wikidata'; entry?: LatinEntry; lang?: string };

/** The one spelling of the program-made languages: two of them at least have it, and none has another. Pure. */
export function programSpelling(labels: Readonly<Record<string, string>> = {}): LatinName | undefined {
  const said = PROGRAM_LANGUAGES.flatMap((lang) => { const t = plain(labels[lang]); return t ? [{ t, lang }] : []; });
  return said.length >= 2 && said.every((x) => x.t === said[0]!.t) ? { t: said[0]!.t, how: 'as at Wikidata', lang: said[0]!.lang } : undefined;
}

/**
 * A name for each place that a source has one for. `free` asks the hard block: a caught name is passed over, and the next step is asked.
 * `refused` says which names were near and not taken, for a person. Pure.
 */
export function latinNames(places: readonly Unlabelled[], entries: readonly LatinEntry[], free: (q: string, t: string) => boolean): { found: Map<string, LatinName>; refused: string[] } {
  const found = new Map<string, LatinName>(), refused: string[] = [];
  const by = new Map<string, LatinEntry[]>(), named = new Map<string, LatinEntry[]>();
  const put = (m: Map<string, LatinEntry[]>, k: string, e: LatinEntry): void => { const of = m.get(k); if (of) of.push(e); else m.set(k, [e]); };
  for (const e of entries) {
    if (!plain(e.t)) continue;
    for (const [list, id] of Object.entries(e.numbers ?? {})) if (id) put(by, `${list}:${id}`, e);
    if (e.geo && e.group) for (const k of new Set((e.names ?? []).map(nameKey))) if (k.length >= 2) put(named, `${e.group}:${k}`, e);
  }
  const near = (p: Unlabelled): LatinEntry[] => (!p.geo || !p.group ? [] : [...new Set([...new Set(p.names.map(nameKey))].flatMap((k) => named.get(`${p.group}:${k}`) ?? []))].filter((e) => distanceKm(p.geo as [number, number], e.geo as [number, number]) <= SAME_SPOT_KM));
  const answers = new Map(places.map((p) => [p.q, near(p)]));
  // An entry that two places answer to joins to neither.
  const wanted = new Map<LatinEntry, number>();
  for (const of of answers.values()) for (const e of of) wanted.set(e, (wanted.get(e) ?? 0) + 1);

  for (const p of places) {
    const take = (t: string | undefined, name: Omit<LatinName, 't'>): boolean => { const s = plain(t); if (!s || !free(p.q, s)) return false; found.set(p.q, { t: s, ...name }); return true; };
    // a. A number leads to one entry of a source.
    if (p.unit && take(p.unit.t, { how: 'number', entry: p.unit })) continue;
    const numbered = [`wikidata:${p.q}`, ...Object.entries(p.numbers).flatMap(([list, id]) => (id ? [`${list}:${id}`] : []))].map((k) => by.get(k) ?? []);
    if (numbered.some((of) => { if (of.length > 1) refused.push(`${p.q}: ${of.length} entries of ${of[0]!.source} have its number`); return of.length === 1 && take(of[0]!.t, { how: 'number', entry: of[0]! }); })) continue;
    if (p.alias && take(p.alias, { how: 'as at Wikidata', lang: 'en' })) continue;
    // b. The same letters, the same sort of place, the same spot, and one entry alone.
    const of = answers.get(p.q)!, alone = of.filter((e) => wanted.get(e) === 1);
    if (of.length === 1 && alone.length === 1 && take(of[0]!.t, { how: 'name and place', entry: of[0]! })) continue;
    if (of.length > 1 || (of.length && !alone.length)) refused.push(`${p.q}: ${of.length > 1 ? `${of.length} entries have its name within ${SAME_SPOT_KM} km` : `${of[0]!.source} ${of[0]!.id} answers to a second place too`}`);
    if (take(p.latin?.fr, { how: 'as at Wikidata', lang: 'fr' })) continue;
    const spelled = programSpelling(p.latin);
    if (spelled) take(spelled.t, { how: spelled.how, lang: spelled.lang! });
  }
  return { found, refused };
}
