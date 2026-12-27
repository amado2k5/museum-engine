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
  /** The words wider than the joined place that the table does not know ("Denizli" for "Turkey: Denizli, Antioch"): another town may have its name. */
  beside: string[];
  /** The most exact place word of the object joins, without a word of doubt (step 3 of section 11). */
  exact: boolean;
};

/** Words of doubt, at a place. "Likely" is one: it says no more than "probably". */
export const DOUBT = /(?<![\p{L}])(?:probably|possibly|perhaps|likely|said to be|uncertain|not certain|reportedly)(?![\p{L}])|\?|(?<![\p{L}])or(?![\p{L}])/iu;
/** A thing from near a town is not from the town. "Near East" is a name. */
const NEAR = /(?<![\p{L}])(?:near(?![\s-]*east)|vicinity of)(?![\p{L}])/iu;
/** A bracket that holds a doubt and nothing else ("Syria(?)", "Aleppo (probably)"): it speaks of the words before it. */
const DOUBT_ALONE = /^\s*(?:\?|probably|possibly|perhaps|likely|uncertain|not certain|reportedly)\s*\??\s*$/i;
/** Two places in one part ("Syria/Turkey", "Damascus and Homs"): it names neither alone. */
const SEVERAL = /\/|&|(?<![\p{L}])and(?![\p{L}])/iu;
const PREDICATE: Partial<Record<PlaceSays, Edge[0]>> = { found: 'found_at', made: 'made_in', minted: 'minted_at', origin: 'from_place' };
const FACT: Record<PlaceSays, string | undefined> = { found: 'find place', made: 'place of origin', minted: 'place of origin', origin: 'place of origin', used: 'place used', collected: 'place collected', depicted: undefined };

// ── Names that hold the word of a country and mean another land ("Syria-Palestine", "Greater Syria"). ─────

const ARTICLE = /^(?:al|el|ar|er|as|es|ash|esh|ad|ed|an|en|at|et|az|ez|i|e)$/i;
const OLDER = '(?:greater|historic(?:al)?|coele|koile|roman|ottoman|byzantine|mandatory|mandate)';
const PROVINCE = '(?:pal(?:a)?estin\\p{L}*|phoenic\\p{L}*|phenic\\p{L}*|coele|prima|secunda|salutaris)';
/** A text without such names. `words` are the words of the lists: "Dura-Europos" is one of them, and one place. */
function withoutWiderLands(text: string, words: string[]): string {
  const whole = wordPattern(words);
  const joined = text.replace(/[\p{L}'’]+(?:[\p{Pd}/][\p{L}'’]+)+/gu, (token) => {
    if (whole.exec(token)?.[0].length === token.length) return token;
    return token.split(/[\p{Pd}/]/u).filter((w) => !ARTICLE.test(w)).length > 1 ? ' ' : token;
  });
  const word = whole.source;
  return joined.replace(new RegExp(`(?<![\\p{L}])${OLDER}[\\s\\p{Pd}]+${word}|${word}[\\s\\p{Pd}]+${PROVINCE}`, 'giu'), ' ');
}

// ── Towns that are called after others: Batavia in New York, Troy in Alabama, Bali in Cameroon. ────────────

const NAMESAKES = ['united states', 'usa', 'u.s.a', 'canada', 'australia', 'new zealand', 'south africa', 'cameroon', 'suriname', 'guyana', 'brazil', 'argentina', 'jamaica'];
/** The other land that a text of one place names ("United States: New York, Batavia"). In doubt, or beside a second place, it decides nothing. */
const namesakeLand = (land: RegExp, t: string): string | undefined => (DOUBT.test(t) || SEVERAL.test(t) || t.includes(';') ? undefined : land.exec(t)?.[0]);

// ── What one entry of the holder says. ────────────────────────────────────────────────────────────────────

type Part = { text: string; doubt: boolean };
/**
 * The parts of an entry, the widest first. The holders write the widest place first ("Syria, Palmyra"); the Smithsonian writes the most
 * exact one first ("Raqqa, Syria"), and its adapter says so. A bracket after a place is a part of its own, more exact than the place
 * ("Syria (Raqqa)"). A word of doubt holds for its part and for every more exact one: in "probably Syria, Damascus" both are in doubt,
 * in "Syria, probably from Palmyra" and in "Possibly Raqqa, Syria" the town alone.
 */
function parts(p: PlaceSaid, text: string): Part[] {
  const said = text.split(/[,:](?![^([]*[)\]])/).map((t) => t.trim()).filter(Boolean);
  if (p.narrowFirst) said.reverse();
  let doubt = p.doubt !== undefined;
  return said.flatMap((t) => {
    const inside = [...t.matchAll(/[([]([^)\]]*)[)\]]/g)].map((m) => m[1]!.trim()).filter(Boolean);
    const alone = inside.some((x) => DOUBT_ALONE.test(x));
    const own = t.replace(/[([][^)\]]*[)\]]?/g, ' ').replace(/\s+/g, ' ').trim();
    doubt ||= alone || DOUBT.test(own) || NEAR.test(own);
    const host: Part = { text: own, doubt };
    // The word of doubt in a bracket speaks of the bracket alone: "Aleppo (possibly Homs)".
    return [host, ...inside.filter((x) => !DOUBT_ALONE.test(x)).map((x) => ({ text: x, doubt: doubt || DOUBT.test(x) || NEAR.test(x) }))].filter((x) => x.text);
  });
}

/** The row of the table whose word stands in a part. Two rows of two places say in no way which of them is meant. */
function rowOf(text: string, places: readonly PlaceRow[]): PlaceRow | undefined {
  const whole = places.find((r) => wordPattern([r.word]).exec(text)?.[0].length === text.length);
  if (whole) return whole;
  if (SEVERAL.test(text)) return undefined;
  // "Antioch of Pisidia" is another Antioch.
  const named = (w: string): RegExp => new RegExp(`${wordPattern([w]).source}(?!\\s+of\\s)`, 'iu');
  const plain = withoutWiderLands(text, places.map((r) => r.word));
  const hits = places.filter((r) => named(r.word).test(plain));
  return new Set(hits.map((r) => r.id)).size === 1 ? hits[0] : undefined;
}

type Entry = {
  /** The places that the entry names without a doubt, the most exact first. */
  sure: PlaceRow[];
  /** Its most exact part is the first of `sure`. */
  exact: boolean;
  /** A more exact part than the first of `sure` stands in doubt. */
  doubted: boolean;
  words: string[]; unknown: string[]; beside: string[];
};
type Inside = (a: PlaceRow, b: PlaceRow) => boolean;

function entryOf(p: PlaceSaid, text: string, places: readonly PlaceRow[], inside: Inside): Entry {
  if (p.wikidata) {
    // The holder gives the number of the place itself (Rijksmuseum): no word is read for the join.
    const hit = places.find((r) => r.id === p.wikidata);
    const sure = p.doubt === undefined && !DOUBT.test(p.text) && !NEAR.test(p.text);
    return { sure: hit && sure ? [hit] : [], exact: Boolean(hit) && sure, doubted: Boolean(hit) && !sure, words: [p.wikidata], unknown: hit ? [] : [`${p.wikidata} (${p.text})`], beside: [] };
  }
  const out: Entry = { sure: [], exact: false, doubted: false, words: [], unknown: [], beside: [] };
  for (const [i, part] of parts(p, text).reverse().entries()) {
    out.words.push(part.text.toLowerCase());
    const hit = rowOf(part.text, places);
    if (i === 0) out.exact = Boolean(hit) && !part.doubt;
    if (part.doubt) { if (!out.sure.length) out.doubted = true; continue; }
    if (hit) { if (!out.sure.some((r) => r.id === hit.id)) out.sure.push(hit); } else (out.sure.length ? out.beside : out.unknown).push(part.text);
  }
  // Where the museum's own records say which place lies in which, they are asked, whatever the order of the words.
  const nearest = out.sure.find((r) => out.sure.every((o) => o === r || inside(r, o)));
  if (nearest) out.sure = [nearest, ...out.sure.filter((r) => r !== nearest)];
  return out;
}

/** Words of a field of culture that name a time or a people and no place: "Byzantine period", "Mamluk", "12th century". */
const NO_PLACE = /period|dynasty|century|millennium|empire|sultanate|caliphate|reign|culture|\d/i;

/**
 * The place that all entries of one sort agree on. Entries of which one holds the other are one ("Syria" and "Syria: Damascus"); of others
 * the place that each of them names ("Syria: Homs" and "Syria: Damascus": Syria). Else there is none: the importer does not choose.
 */
function agreed(entries: readonly Entry[], inside: Inside): { row?: PlaceRow; exact: boolean } {
  const holds = (a: Entry, b: Entry): boolean => (a.words.length > 0 && a.words.every((w) => b.words.includes(w)))
    || (a.exact && b.sure.length > 0 && a.sure[0]!.id !== b.sure[0]!.id && b.sure.some((r) => r.id === a.sure[0]!.id || inside(r, a.sure[0]!)));
  const left = entries.filter((a, i) => !entries.some((b, j) => i !== j && holds(a, b) && !(holds(b, a) && i < j)));
  const row = left[0]?.sure.find((r) => left.every((e) => e.sure.some((s) => s.id === r.id)));
  return { ...(row ? { row } : {}), exact: left.length === 1 && left[0]!.exact };
}

/** `inside`: whether the place of one row lies in that of another, by the records of the museum. */
export function objectOrigin(o: Pick<HolderObject, 'places' | 'cultures'>, settings: OriginSettings, { inside = () => false }: { inside?: Inside } = {}): Decided {
  const lands = NAMESAKES.filter((w) => !settings.home.includes(w));
  const land = wordPattern(lands);
  const read = placeReader({ home: settings.home, elsewhere: [...settings.elsewhere, ...lands] });
  const lists = [...settings.home, ...settings.places.map((r) => r.word)];
  const classOf = (texts: string[]): ReturnType<typeof read>['cls'] => {
    const cls = read(texts).cls;
    // "Syria-Palestine" may be the country or its neighbour: like "Egypt or Syria".
    return cls === 'home' && read(texts.map((t) => withoutWiderLands(t, lists))).cls !== 'home' ? 'both' : cls;
  };
  const places = o.places.filter((p) => p.says !== 'depicted' && p.text);
  const textOf = (p: PlaceSaid): string => (p.list ? undefined : namesakeLand(land, p.text)) ?? p.text;
  // Where a thing was used or collected is no origin: it is asked only when nothing says where the thing comes from.
  const from = places.filter((p) => p.says !== 'used' && p.says !== 'collected');
  const byFrom = from.length ? classOf(from.map(textOf)) : 'neither';
  // "Made in: possibly Italy. Collected in: Syria": the holder does not say for certain that it is made elsewhere.
  const perhaps = byFrom === 'elsewhere' && from.every((p) => p.doubt !== undefined || DOUBT.test(p.text)) && classOf(places.map(textOf)) === 'both';
  const answer = perhaps ? 'both' : byFrom !== 'neither' ? byFrom : classOf(places.length ? places.map(textOf) : o.cultures);
  const origin: Origin = answer !== 'neither' ? answer
    : o.cultures.some((c) => wordPattern(settings.cultures).test(c)) ? 'culture' : 'held';

  const facts: Fact[] = [];
  const add = (k: string, v: string) => {
    const at = facts.find((f) => f.k === k);
    if (!at) facts.push({ k, v }); else if (!at.v.split('; ').includes(v)) at.v = `${at.v}; ${v}`;
  };
  for (const p of places) {
    const k = origin === 'culture' && p.culture ? 'culture' : FACT[p.says];
    // The words of doubt, and "Attributed to", stand with the words of the place.
    const said = p.doubt ?? p.said;
    if (k) add(k, said ? `${said} ${p.text}` : p.text);
  }

  const edges: Edge[] = [];
  const unknown: string[] = [], beside: string[] = [];
  let exact = false;
  if (origin === 'home') {
    for (const says of ['found', 'made', 'minted', 'origin'] as const) {
      // "Comes from" says less than a find or a making: it stands only where neither is said.
      if (says === 'origin' && edges.length) break;
      const entries = places.filter((p) => p.says === says)
        .flatMap((p) => (p.wikidata ? [p.text] : p.text.split(p.list ? /[;,]/ : /;/).map((t) => t.trim()).filter(Boolean)).map((t) => ({ p, e: entryOf(p, t, settings.places, inside) })))
        // A period in the list of cultures is no second place.
        .filter(({ p, e }) => !(p.culture && !e.sure.length && !e.doubted && e.words.every((w) => NO_PLACE.test(w)))).map((x) => x.e);
      if (!entries.length) continue;
      for (const e of entries) unknown.push(...e.unknown);
      const got = agreed(entries, inside);
      exact = got.exact;
      if (!got.row) continue;
      beside.push(...entries.filter((e) => e.sure[0]?.id === got.row!.id).flatMap((e) => (e.beside.length ? [`${got.row!.word}, beside "${e.beside.join(', ')}"`] : [])));
      const predicate = entries.some((e) => e.doubted) ? 'from_place' : PREDICATE[says]!;
      if (edges.length < 2 && !edges.some(([p]) => p === predicate)) edges.push([predicate, got.row]);
    }
  }
  return { origin, edges, facts, unknown, beside, exact };
}
