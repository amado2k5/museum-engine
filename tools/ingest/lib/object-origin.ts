// Where an object comes from (contracts/objects.md, section 4): the holder's place fields decide whether it is of the country of the
// museum, and give its edge to a place. A place is joined by its identifier alone: the settings hold the hand table of word and
// identifier. A statement gives an edge only when it is understood to its last word (`strange`): a word that nobody taught the importer
// ("presumably", "copy after", "New York") may be a doubt or another land. No edge carries a caveat. Pure.
import { placeReader, wordPattern, type Places } from './commons-places.ts';
import type { Fact, HolderObject, PlaceSaid, PlaceSays } from './holders-read.ts';

/** A row of the table `places` of `ingest/objects.json`: the word, the name beside the identifier in the file of the line, the identifier. */
export type PlaceRow = { word: string; name: string; id: string; line: string };
export type OriginSettings = Places & { cultures: string[]; places: PlaceRow[]; /** Words that a person read beside a place, and that take nothing from it: another name ("hadatu"), a part of a town. */ beside?: string[] };
export type Origin = 'home' | 'both' | 'elsewhere' | 'culture' | 'held';
export type Edge = [predicate: 'found_at' | 'made_in' | 'minted_at' | 'from_place', row: PlaceRow];
export type Decided = {
  origin: Origin; edges: Edge[]; facts: Fact[];
  /** Place words of an object of the country that have no row of the table, and Wikidata numbers that have none. */
  unknown: string[];
  /** The places that were not joined because a word beside them is not understood ("Denizli" for "Turkey: Denizli, Antioch"). */
  beside: string[];
  /** The most exact place word of the object joins, without a word of doubt (step 3 of section 11). */
  exact: boolean;
};

/**
 * The words of doubt that are understood: they say at which place the doubt stands, so that a wider place keeps its edge ("Syria, probably from Palmyra"). They are
 * no guard: a doubt in any other word is not understood, and the whole statement gives no edge.
 */
export const DOUBT = /(?<![\p{L}])(?:probably|possibly|perhaps|likely|said to be|uncertain|not certain|reportedly)(?![\p{L}])|\?|(?<![\p{L}])or(?![\p{L}])/iu;
/** A thing from near a town is not from the town. "Near East" is a name. */
export const NEAR = /(?<![\p{L}])(?:near(?![\s-]*east)|vicinity of)(?![\p{L}])/iu;
/** A bracket that holds a doubt and nothing else ("Syria(?)", "Aleppo (probably)"): it speaks of the words before it. */
const DOUBT_ALONE = /^\s*(?:\?|probably|possibly|perhaps|likely|uncertain|not certain|reportedly)\s*\??\s*$/i;
/** Two places in one part ("Syria/Turkey", "Damascus and Homs"): it names neither alone. */
const SEVERAL = /\/|&|(?<![\p{L}])and(?![\p{L}])/iu;
const PREDICATE: Partial<Record<PlaceSays, Edge[0]>> = { found: 'found_at', made: 'made_in', minted: 'minted_at', origin: 'from_place' };
const FACT: Record<PlaceSays, string | undefined> = { found: 'find place', made: 'place of origin', minted: 'place of origin', origin: 'place of origin', used: 'place used', collected: 'place collected', depicted: undefined };

// ── What is understood beside a place. ───────────────────────────────────────────────────────────────────

/** Lands that hold the countries of the museums, and states of the past: they stand before a place and take nothing from it. */
const WIDER = ['asia', 'western asia', 'southwest asia', 'southwestern asia', 'near east', 'middle east', 'arabian peninsula', 'africa', 'north africa', 'southeast asia', 'byzantium'];
/** Words of form: sides of the wind, the kind of a place, the small words between two names. */
const FORM = ['north', 'northern', 'south', 'southern', 'east', 'eastern', 'west', 'western', 'northeast', 'northeastern', 'northwest', 'northwestern', 'southeast', 'southeastern', 'southwest', 'southwestern', 'central',
  'from', 'in', 'of', 'the', 'and', 'or', 'al', 'el', 'ar', 'as', 'ash', 'ad', 'an', 'at', 'az', 'ancient', 'modern', 'present', 'day', 'now', 'today', 'city', 'town', 'village', 'region', 'province', 'governorate', 'district', 'republic', 'arab republic', 'islamic republic'];
const DOUBTS = ['probably', 'possibly', 'perhaps', 'likely', 'said to be', 'uncertain', 'not certain', 'reportedly', 'near', 'vicinity of'];
/** Words that say when, and never where. */
const WHEN = ['early', 'earlier', 'middle', 'mid', 'late', 'later', 'first', 'second', 'third', 'fourth', 'last', 'half', 'quarter', 'beginning', 'end', 'before', 'about', 'circa', 'ca', 'c', 'century', 'centuries', 'millennium', 'bce', 'ce', 'bc', 'ad', 'ah', 'b.c', 'a.d', 'b.c.e', 'c.e',
  'period', 'periods', 'dynasty', 'empire', 'sultanate', 'caliphate', 'reign', 'age', 'bronze age', 'iron age', 'or', 'and', 'to', 'of', 'the', 'in',
  'neolithic', 'hittite', 'assyrian', 'neo-assyrian', 'babylonian', 'achaemenid', 'hellenistic', 'greek', 'parthian', 'roman', 'byzantine', 'sasanian', 'sassanian', 'islamic', 'umayyad', 'abbasid', 'fatimid', 'zangid', 'ayyubid', 'mamluk', 'seljuk', 'ilkhanid', 'timurid', 'safavid', 'mughal', 'ottoman'];
const WHEN_WORDS = wordPattern(WHEN);
/** The name of a period or a reign that no list has: "Burji Mamluk period", "Reign of Rassid Imams". At most two names, so that no sentence passes. */
const NAMED_TIME = /^(?:(?:[Ee]arly|[Mm]iddle|[Mm]id|[Ll]ate) )?\p{Lu}[\p{L}'’]+(?: \p{Lu}[\p{L}'’]+)? (?:[Pp]eriod|[Dd]ynasty)$|^[Rr]eign of \p{Lu}[\p{L}'’]+(?: \p{Lu}[\p{L}'’]+)?$/u;
/** "1171", "12th", "200s". */
const ORDINAL = /\d+(?:st|nd|rd|th|s)?(?![\p{L}\d])/giu;
const all = (re: RegExp): RegExp => new RegExp(re.source, 'giu');
const letters = (t: string): boolean => /\p{L}/u.test(t);
/** A text that says when and not where: "Ayyubid period (1171–1260)", "late 8th - early 9th centuries", "Roman". */
const isTime = (text: string): boolean => {
  if (!/[\p{L}\d]/u.test(text)) return false;
  const plain = text.replace(ORDINAL, ' ');
  return plain.split(/\s+or\s+|[()?]/).map((t) => t.trim()).every((t) => NAMED_TIME.test(t) || !letters(t.replace(all(WHEN_WORDS), ' ')));
};
type Known = (text: string) => string;
/** The parts of an entry in the order of the holder: commas and colons divide them, but not inside a bracket. */
const partsOf = (text: string): string[] => text.split(/[,:](?![^([]*[)\]])/).map((t) => t.trim()).filter(Boolean);
/** What stays of an entry when every understood word is taken out: '' for a statement that is wholly understood. */
function strangeTo(s: OriginSettings): Known {
  const known = all(wordPattern([...new Set([...s.home, ...s.places.map((r) => r.word), ...s.cultures, ...(s.beside ?? []), ...WIDER, ...FORM, ...DOUBTS, ...WHEN])]));
  return (text) => partsOf(text).filter((t) => !isTime(t)).map((t) => t.replace(known, ' ').replace(ORDINAL, ' ').replace(/[^\p{L}\p{N}'’-]+/gu, ' ').trim()).filter((t) => /[\p{L}\p{N}]/u.test(t)).join(', ');
}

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
  const said = partsOf(text);
  if (p.narrowFirst) said.reverse();
  let doubt = p.doubt !== undefined;
  return said.flatMap((t) => {
    const inside = [...t.matchAll(/[([]([^)\]]*)[)\]]/g)].map((m) => m[1]!.trim()).filter(Boolean);
    const alone = inside.some((x) => DOUBT_ALONE.test(x));
    const own = t.replace(/[([][^)\]]*[)\]]?/g, ' ').replace(/\s+/g, ' ').trim();
    // When a thing was made says nothing of where: "Roman or Byzantine, Syria" is in no doubt about Syria.
    if (own && isTime(own) && inside.every((x) => DOUBT_ALONE.test(x) || isTime(x))) return [];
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
  /** It says when and not where. */
  time?: boolean;
};
type Inside = (a: PlaceRow, b: PlaceRow) => boolean;

/** What the holder says before the place and the importer understands: "Attributed to" is a judgement of the holder, and stands with the place in the fact. */
const SAID = /^attributed to$/i;

function entryOf(p: PlaceSaid, text: string, places: readonly PlaceRow[], inside: Inside, strange: Known): Entry {
  const odd = [...(p.said !== undefined && !SAID.test(p.said) ? [p.said] : []), ...(p.doubt === undefined && strange(text) ? [text] : [])];
  if (p.wikidata) {
    // The holder gives the number of the place itself (Rijksmuseum): no word is read for the join.
    const hit = places.find((r) => r.id === p.wikidata);
    if (hit && odd.length) return { sure: [], exact: false, doubted: false, words: [p.wikidata], unknown: [], beside: [`${hit.word}, beside "${odd.join(', ')}"`] };
    const sure = p.doubt === undefined && !DOUBT.test(p.text) && !NEAR.test(p.text);
    return { sure: hit && sure ? [hit] : [], exact: Boolean(hit) && sure, doubted: Boolean(hit) && !sure, words: [p.wikidata], unknown: hit ? [] : [`${p.wikidata} (${p.text})`], beside: [] };
  }
  const out: Entry = { sure: [], exact: false, doubted: false, words: [], unknown: [], beside: [] };
  const said = parts(p, text).reverse();
  if (!said.length) return { ...out, time: true };
  for (const [i, part] of said.entries()) {
    out.words.push(part.text.toLowerCase());
    const hit = rowOf(part.text, places);
    if (i === 0) out.exact = Boolean(hit) && !part.doubt;
    if (part.doubt) { if (!out.sure.length) out.doubted = true; continue; }
    if (hit) { if (!out.sure.some((r) => r.id === hit.id)) out.sure.push(hit); } else if (!out.sure.length) out.unknown.push(part.text);
  }
  // One word that is not understood, and the statement gives no edge at all.
  if (odd.length && out.sure.length) return { ...out, sure: [], exact: false, beside: [`${out.sure[0]!.word}, beside "${[...new Set(odd.map((t) => (t === text ? strange(t) : t)))].join(', ')}"`] };
  // Where the museum's own records say which place lies in which, they are asked, whatever the order of the words.
  const nearest = out.sure.find((r) => out.sure.every((o) => o === r || inside(r, o)));
  if (nearest) out.sure = [nearest, ...out.sure.filter((r) => r !== nearest)];
  return out;
}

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
export function objectOrigin(o: Pick<HolderObject, 'places' | 'cultures' | 'maker'>, settings: OriginSettings, { inside = () => false }: { inside?: Inside } = {}): Decided {
  const lands = NAMESAKES.filter((w) => !settings.home.includes(w));
  const land = wordPattern(lands);
  const entriesOf = (p: PlaceSaid): Entry[] => (p.wikidata ? [p.text] : p.text.split(p.list ? /[;,]/ : /;/).map((t) => t.trim()).filter(Boolean)).map((t) => entryOf(p, t, settings.places, inside, strange));
  const read = placeReader({ home: settings.home, elsewhere: [...settings.elsewhere, ...lands] });
  const strange = strangeTo(settings);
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
  const said = perhaps ? 'both' : byFrom !== 'neither' ? byFrom : classOf(places.length ? places.map(textOf) : o.cultures);
  // Where a coin was struck and where it was found are two statements, and one is no doubt of the other.
  const apart = said === 'both' && from.some((p) => p.says === 'minted') && from.some((p) => p.says === 'found');
  const homely = (says: PlaceSays): boolean => classOf(from.filter((p) => p.says === says).map(textOf)) === 'home';
  const split = apart && (homely('minted') || homely('found'));
  // The words on the maker and the culture never bring a thing in; they take from a place that the holder gives beside them ("Syria", and "Roman; Syria or Egypt").
  const maker = o.maker ? entriesOf({ text: o.maker, says: 'origin' }).filter((e) => !e.time) : [];
  const makerElsewhere = said === 'home' && maker.length > 0 && classOf([...places.map(textOf), o.maker!]) === 'both';
  const answer = split ? 'home' : makerElsewhere ? 'both' : said;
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
  let exact = false, doubtOfMaker = false;
  if (origin === 'home') {
    for (const says of ['found', 'made', 'minted', 'origin'] as const) {
      // "Comes from" says less than a find or a making: it stands only where neither is said.
      if (says === 'origin' && edges.length) break;
      if (split && !homely(says)) continue;
      // A period is no second place.
      const own = places.filter((p) => p.says === says).flatMap(entriesOf).filter((e) => !e.time);
      if (!own.length) continue;
      const entries = says === 'origin' ? [...own, ...maker] : own;
      for (const e of own) unknown.push(...e.unknown);
      for (const e of entries) beside.push(...e.beside);
      const got = agreed(entries, inside);
      if (entries !== own && !got.row) doubtOfMaker = agreed(own, inside).row !== undefined;
      exact = got.exact;
      if (!got.row) continue;
      const predicate = entries.some((e) => e.doubted) ? 'from_place' : PREDICATE[says]!;
      if (edges.length < 2 && !edges.some(([p]) => p === predicate)) edges.push([predicate, got.row]);
    }
  }
  // What took the edge away stands with the place, in the holder's words.
  if (makerElsewhere || doubtOfMaker) add('place of origin', o.maker!);
  return { origin, edges, facts, unknown, beside, exact };
}
