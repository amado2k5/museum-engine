// Where an object comes from (contracts/objects.md, section 4): the holder's place fields decide whether it is of the country of the
// museum, and give its edge to a place. A place is joined by its identifier alone: the settings hold the hand table of word and
// identifier. A word of doubt at a place gives no edge to it. No edge carries a caveat. Pure.
import { placeReader, wordPattern, type Places } from './commons-places.ts';
import type { Fact, HolderObject, PlaceSaid, PlaceSays } from './holders-read.ts';

/** A row of the table `places` of `ingest/objects.json`: the word, the name beside the identifier in the file of the line, the identifier. */
export type PlaceRow = { word: string; name: string; id: string; line: string };
export type OriginSettings = Places & { cultures: string[]; places: PlaceRow[] };
export type Origin = 'home' | 'both' | 'elsewhere' | 'culture' | 'held';
export type Edge = [predicate: 'found_at' | 'made_in' | 'minted_at' | 'from_place', row: PlaceRow];
export type Decided = {
  origin: Origin; edges: Edge[]; facts: Fact[];
  /** Place words of an object of the country that have no row of the table, and Wikidata numbers that have none. */
  unknown: string[];
  /** The most exact place word of the object joins, without a word of doubt (step 3 of section 11). */
  exact: boolean;
};

export const DOUBT = /(?<![\p{L}])(?:probably|possibly|perhaps|said to be|uncertain|reportedly)(?![\p{L}])|\?|(?<![\p{L}])or(?![\p{L}])/iu;
const NEAR = /(?<![\p{L}])(?:near|vicinity of)(?![\p{L}])/iu;
const PREDICATE: Partial<Record<PlaceSays, Edge[0]>> = { found: 'found_at', made: 'made_in', minted: 'minted_at', origin: 'from_place' };
const FACT: Record<PlaceSays, string | undefined> = { found: 'find place', made: 'place of origin', minted: 'place of origin', origin: 'place of origin', used: 'place used', collected: 'place collected', depicted: undefined };

/**
 * The parts of a text of places, the most exact first ("Syria, Palmyra": Palmyra, Syria). A word of doubt holds for its part and for every
 * more exact one: in "probably Syria, Damascus" both are in doubt, in "Syria, probably from Palmyra" the second alone.
 */
function parts(p: PlaceSaid, more?: RegExp): { text: string; doubt: boolean }[] {
  let doubt = p.doubt !== undefined;
  return p.text.split(/[,;:()]/).map((t) => t.trim()).filter(Boolean).map((text) => {
    doubt ||= DOUBT.test(text) || Boolean(more?.test(text));
    return { text, doubt };
  }).reverse();
}

/** The rows of the table whose word stands in a part. Two rows of two places say which of them is meant in no way. */
function rowOf(text: string, places: readonly PlaceRow[]): PlaceRow | undefined {
  const hits = places.filter((r) => wordPattern([r.word]).test(text));
  return new Set(hits.map((r) => r.id)).size === 1 ? hits[0] : undefined;
}

/**
 * `near`: "near" and "vicinity of" are doubts too (Penn and the anthropology of the Smithsonian).
 */
export function objectOrigin(o: Pick<HolderObject, 'places' | 'cultures'>, settings: OriginSettings, { near = false } = {}): Decided {
  const read = placeReader(settings);
  const places = o.places.filter((p) => p.says !== 'depicted' && p.text);
  const byPlace = places.length > 0;
  const texts = byPlace ? places.map((p) => p.text) : o.cultures;
  const answer = read(texts).cls;
  const origin: Origin = answer !== 'neither' ? answer
    : o.cultures.some((c) => wordPattern(settings.cultures).test(c)) ? 'culture' : 'held';

  const facts: Fact[] = [];
  const add = (k: string, v: string) => {
    const at = facts.find((f) => f.k === k);
    if (!at) facts.push({ k, v }); else if (!at.v.split('; ').includes(v)) at.v = `${at.v}; ${v}`;
  };
  for (const p of places) {
    const k = origin === 'culture' && p.culture ? 'culture' : FACT[p.says];
    // The words of doubt stand with the words of the place.
    if (k) add(k, p.doubt ? `${p.doubt} ${p.text}` : p.text);
  }

  const edges: Edge[] = [];
  const unknown: string[] = [];
  let exact = false;
  if (origin === 'home') {
    for (const says of ['found', 'made', 'minted', 'origin'] as const) {
      // "Comes from" says less than a find or a making: it stands only where neither is said.
      if (says === 'origin' && edges.length) break;
      const of = places.filter((p) => p.says === says);
      let doubted = false;
      let row: PlaceRow | undefined;
      let first = true;
      for (const p of of) {
        if (p.wikidata) {
          // The holder gives the number of the place itself (Rijksmuseum): no word is read for the join.
          const hit = settings.places.find((r) => r.id === p.wikidata);
          const sure = p.doubt === undefined && !DOUBT.test(p.text);
          if (!hit) unknown.push(`${p.wikidata} (${p.text})`);
          else if (sure) row ??= hit;
          else doubted = true;
          if (first) exact = Boolean(hit) && sure;
          first = false;
          continue;
        }
        for (const part of parts(p, near ? NEAR : undefined)) {
          const hit = rowOf(part.text, settings.places);
          if (first) exact = Boolean(hit) && !part.doubt;
          first = false;
          if (part.doubt) { doubted = true; continue; }
          if (hit) { row ??= hit; continue; }
          if (!row) unknown.push(part.text);
        }
      }
      if (!row) continue;
      const predicate = doubted ? 'from_place' : PREDICATE[says]!;
      if (edges.length < 2 && !edges.some(([p]) => p === predicate)) edges.push([predicate, row]);
    }
  }
  return { origin, edges, facts, unknown, exact };
}
