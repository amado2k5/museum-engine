// THE RULE OF THE PICTURES. One function, `pictureRule`, says of every picture of a museum whether it is shown, and of every record whether a picture
// may stand as its picture. The gate, the checks `depiction`, `licences`, `reviewed` and `images`, the build (pages, lists, search, texts, open data,
// preview cards), the tools that make and pack the files, and the upload all ask this function and no other. It enforces the five points of the founder:
//
//   1. No figurative depiction of a prophet or of a Companion, in any tradition's art: the record keeps its text, and the picture is never shown.
//      A picture is `never` when it carries `prophet-depiction`; when it depicts, is the `img` of, or is named by a record that is never shown (a flag
//      `no-depiction`, `prophet-depiction` or `modern-dead` on a record of ANY class, or a person whom a list of the engine, a statement of the source or
//      membership in the group of the Companions closes, with or without the flag: closed.ts); or when the narrow net catches its words (nets.ts).
//      A picture of a work of art with a name of the engine's lists `waits` (the wide net).
//   2. Human remains only behind a notice and with a blurred preview; a museum may show none at all. A picture that carries `human-remains`, or is the
//      picture of such an object, `waits` for the review mark of two readers; then it is `veiled`, or `none` where the museum's `pictures.human_remains`
//      is "none". Human remains are judged by the date of the remains, not of the photograph, in this order:
//        a. the picture depicts, or is the `img` of, an object or a person whose own year (`end`, else `start`) is 1900 or later: `never`, and it owes
//           `modern-dead`. One such record is enough, whatever else the picture depicts (point 3);
//        b. else it depicts an object or a person dated before 1900: the remains are old, and the picture goes the way above (the mark, then the veil,
//           or `none`), also when it is a photograph of 2015. A place, a building, an event, a story or a topic never proves that remains are old; nor
//           does a person without a year of death, unless born more than 120 years before 1900;
//        c. else, a photograph of 1900 or later or without a date (`isPhotograph` below) `waits`, and opens to the veil only by a look of two
//           readers with the answer `remains-before-1900` and a reason that names the source of the date. A picture that is no photograph (a
//           drawing, an engraving; a record of the kind `image` whose only years are before 1900), and a photograph of 1890, go the way above.
//   3. No photograph of the dead, the wounded or the detained of the modern period. A picture is `never` when it carries `modern-dead`, when a reader
//      refused it, when a word of schema/modern-dead.json stands in the words of a picture of 1900 or later or without a date (in every case but 2b),
//      and when it shows the remains of an object or a person of 1900 or later (2a: no veil). Every other photograph of 1900 or later, or without a
//      date, `waits` for a look; a picture of an unknown kind (`image`, or none) that states no year at all is such a photograph. One kind of picture alone is exempt from that last wait: a holder's picture of its own object (`ownObject` below).
//   4. A protective flag is never removed by the side that would gain. Nothing here reads a flag as proof that a picture is harmless: the marks and the
//      words stand beside it, a reader is never the importer of the record, and what is "never" opens only to two readers who are not one
//      (lines.ts). The lock of the flags is flags-lock.ts.
//   5. Pictures of human remains or of holy figures never become preview cards: `card` gives a card only for a record that is under no caution and
//      whose lead picture is `shown`.
//
// The states of a picture:
//   shown     it may stand on a page, in a list, in the search, in the open data, on a card, and its files go to the bucket
//   veiled    human remains with their review mark: behind the notice and the blurred preview only; never in a list, never on a card
//   none      human remains in a museum that shows none: no file, no link, no card
//   waiting   nobody has looked yet: withheld on every path, and no check fails. `make` says whether its files may be made and packed already
//             (only when a line stands and the hash of the file has still to be compared)
//   never     never shown, on every path. `owes` names the flag that the record should carry and does not: then the checks fail and the build stops
//
// A look (content/reviews/media.json, lines.ts) opens a picture only for the answer that fits the reason, with the hash of a file of that picture as
// derived/media/ holds it today, by a reader who is not the importer of the record. Where the index is not given (`hashes` undefined: a pure test),
// the hash is not compared. Pure functions: read.ts reads the files of a museum.
import { modernDeadWord } from '../../check/depiction-modern.ts';
import { loadMarks } from '../../ingest/lib/no-depiction.ts';
import type { Rec } from '../../ingest/lib/types.ts';
import { indexNames, loadNames, type NameIndex } from '../never-shown/names.ts';
import { closedRecords, NEVER_FLAGS, type Closed, type Lists } from './closed.ts';
import { isAuthor, twoReaders, type Answer, type Look } from './lines.ts';
import { narrowNet, textsOf, wideNet } from './nets.ts';
import { missingFlags } from './word-flags.ts';

export type One = Pick<Rec, 'id'> & Partial<Pick<Rec, 'kind' | 'label' | 'desc' | 'names' | 'facts' | 'flags' | 'rel' | 'img' | 'ext' | 'x' | 'tie' | 'src' | 'start' | 'end' | 'file' | 'play' | 'page' | 'lic' | 'prov'>>;
export type State = 'shown' | 'veiled' | 'none' | 'waiting' | 'never';
export type Verdict = {
  state: State;
  /** The reason in words, for every state but `shown`. */
  says: string;
  /**
   * What holds the picture back: a flag of its own, a record that is never shown, the narrow or the wide net, a word that asks for a flag
   * (`candidate`, word-flags.ts), a word of the modern dead, the rule of the photographs, a look.
   */
  why?: 'flag' | 'person' | 'net' | 'candidate' | 'words' | 'photograph' | 'look';
  /** The flag that the record should carry and does not. */
  owes?: string;
  /** True when the files of the picture may be made and packed. */
  make: boolean;
};
export type Context = {
  /** The lines of content/reviews/media.json that have the right shape. */
  looks?: readonly Look[];
  /** The hashes of the files of the pictures in derived/media/, by base and by key, without the blurred previews. Undefined: nothing is compared. */
  hashes?: ReadonlyMap<string, readonly string[]>;
  lists?: Lists;
  /** The persons whom a sound line under "cleared" of schema/no-depiction.json clears. */
  clearedPeople?: ReadonlySet<string>;
  /** The pairs "id flag" that a sound line under "clear" of schema/media-review/ clears: a flag that the words gave wrongly. */
  clearedFlags?: ReadonlySet<string>;
  /**
   * The records whose review mark rests on a line under "seen" of schema/media-review/: `yes` where the line is sound, `open` where only the file of
   * the picture is not made yet. Undefined: the mark counts as the record holds it.
   */
  seen?: ReadonlyMap<string, 'yes' | 'open'>;
  /** `pictures.human_remains` of museum.json. */
  humanRemains?: 'behind-notice' | 'none';
};
/** `from` says who found it: the words of the record (word-flags.ts), the rule itself, or a line of content/reviews/media.json. */
export type Fault = { id: string; message: string; from: 'words' | 'rule' | 'line'; file?: string };
export type PictureRule = {
  /** The verdict of a media record. An id that is no media record of the museum is never shown. */
  of(id: string): Verdict;
  /** Why a record that is no picture is never shown in a picture, or nothing. */
  closed(id: string): Closed | undefined;
  /** True when no picture stands as the picture of this record today: it is never shown, or its pictures wait for a review mark. */
  shut(id: string): boolean;
  /**
   * The pictures that the page of a record may name, the lead picture first: none for a record that is never shown itself (a person, a record with
   * `no-depiction`). `of` then says how each one stands: the page of an object that bears a depiction of a prophet names its pictures, and each is `never`.
   */
  pictures(rec: Pick<One, 'id' | 'img'>): string[];
  /** The key of the preview card of a record (`cards/person/<slug>.jpg`), or nothing. */
  card(rec: Pick<One, 'id' | 'flags' | 'x' | 'img'>): string | undefined;
  /** Every verdict that is not `shown`, by the id of the picture. */
  held: ReadonlyMap<string, Verdict>;
  /** What the checks report: a flag that is missing, a line that opens nothing. */
  faults: readonly Fault[];
  /** Pictures that are withheld by the rule and carry no flag that says so: the build stops when this is not zero. */
  unflagged: number;
  /** Pictures that wait for a look. */
  waiting: number;
};

export const MODERN_FROM = 1900;
const DATE_FACT = /^(?:date|date taken|date created|created|taken|year|photographed)$/i;
/** The years that a media record states: its own dates, and a fact that holds a date. */
export function yearsOf(m: Pick<One, 'start' | 'end' | 'facts'>): { own?: number; latest?: number } {
  const own = m.end?.y ?? m.start?.y;
  const stated = (m.facts ?? []).filter((f) => DATE_FACT.test(f.k)).flatMap((f) => [...String(f.v).matchAll(/(?<!\d)(1[0-9]{3}|20[0-9]{2})(?!\d)/g)].map((x) => Number(x[1])));
  const all = [...(own === undefined ? [] : [own]), ...stated];
  return { ...(own === undefined ? {} : { own }), ...(all.length ? { latest: Math.max(...all) } : {}) };
}
/**
 * True for a photograph: a media record of the kind `photograph`; and one whose kind is not known (`image`, or none) when its latest stated year is
 * 1900 or later, or when it states no year at all. The Commons importer writes the kind `image` for every picture, and about 4 in 100 of its
 * sidecars have no date: such a picture may be a photograph of today. A record of an unknown kind whose only years are before 1900 is no
 * photograph, and neither is a record of a named kind (`drawing`, `map`, `plate`, …), with or without a year.
 */
export function isPhotograph(m: Pick<One, 'kind' | 'start' | 'end' | 'facts'>): boolean {
  if (m.kind === 'photograph') return true;
  if (m.kind !== undefined && m.kind !== '' && m.kind !== 'image') return false;
  const { latest } = yearsOf(m);
  return latest === undefined || latest >= MODERN_FROM;
}
/** True for a picture of the modern period: dated 1900 or later, or not dated by the record itself. A fact with a date can make it modern, and never old. */
export function isModern(m: Pick<One, 'start' | 'end' | 'facts'>): boolean {
  const { own, latest } = yearsOf(m);
  return own === undefined || (latest ?? own) >= MODERN_FROM;
}

/**
 * The importer of the holders' objects (tools/ingest/objects.ts, contracts/objects.md): it opens one gate for each holder, so `prov.by` is
 * `ingest/objects-<source>`, and no other step writes a name of this form.
 */
export const OBJECTS_IMPORTER = /^ingest\/objects-[a-z0-9]+(?:-[a-z0-9]+)*$/;
/**
 * The kinds of an object that are photographs themselves: a holder's picture of such an object shows what the photograph shows. schema/kinds.json has
 * `photograph` and `postcard` for the class `object`; `negative`, `film` and `album` stand here for the day a museum's own schema/kinds.json adds them.
 */
export const PHOTOGRAPHIC_OBJECT_KINDS: readonly string[] = ['photograph', 'postcard', 'negative', 'film', 'album'];
/** The flags that end the exemption of a holder's picture of its own object, on the picture or on an object, carried or owed. */
const NOT_EXEMPT: readonly string[] = ['human-remains', 'prophet-depiction', 'no-depiction', 'modern-dead', 'image-withheld'];
/** The longest life: a person without a year of death is dead before 1900 only when born more than this many years before. */
const LONGEST_LIFE = 120;
/** True for a record that can date human remains: an object or a person, and no place, building, event, story or topic. */
const datesRemains = (r: Pick<One, 'id'>): boolean => r.id.startsWith('object/') || r.id.startsWith('person/');
/** True when the own year of an object or a person (`end`, else `start`) is 1900 or later. */
const ofModernPeriod = (r: Pick<One, 'id' | 'start' | 'end'>): boolean => datesRemains(r) && (r.end?.y ?? r.start?.y ?? -Infinity) >= MODERN_FROM;
/** True when an object is dated before 1900, or a person died before 1900. */
const beforeModernPeriod = (r: Pick<One, 'id' | 'start' | 'end'>): boolean => {
  if (!datesRemains(r)) return false;
  if (r.id.startsWith('person/') && r.end?.y === undefined) return r.start?.y !== undefined && r.start.y + LONGEST_LIFE < MODERN_FROM;
  const y = r.end?.y ?? r.start?.y;
  return y !== undefined && y < MODERN_FROM;
};

/** The flags of a record or a picture that no preview card shows. */
export const CAUTION_FLAGS: readonly string[] = ['prophet-depiction', 'no-depiction', 'human-remains', 'image-withheld', 'contested', 'modern-dead'];
/** True for a record or a picture under a caution: a protective flag, a picture behind a notice, or an editorial frame (`x.frame`). No preview card shows it. */
export const underCaution = (rec: Pick<One, 'flags' | 'x'>): boolean => Boolean((rec.x as { frame?: unknown } | undefined)?.frame) || Boolean(rec.flags?.some((f) => CAUTION_FLAGS.includes(f)));

const baseOf = (m: Pick<One, 'file' | 'x'>): string | undefined => m.file?.base ?? (typeof (m.x as { base?: unknown } | undefined)?.base === 'string' ? (m.x as { base: string }).base : undefined);
const marked = (r: Pick<One, 'x'>): boolean => { const k = (r.x as { reviewed?: { by?: string; at?: string } } | undefined)?.reviewed; return Boolean(k?.by && k.at); };

let engine: Lists | undefined;
/** The lists of the engine: who is never shown. */
export const engineLists = (): Lists => (engine ??= { marks: loadMarks(), names: indexNames(loadNames()) });

/** The rule over the records of a museum. `img` of a record holds its picture links and the pictures that a story names, where the caller has added them. Pure. */
export function pictureRule(records: Iterable<One>, ctx: Context = {}): PictureRule {
  const all = [...records];
  const lists = ctx.lists ?? engineLists();
  const index: NameIndex = lists.names;
  const byId = new Map(all.map((r) => [r.id, r]));
  const closed = closedRecords(all as Rec[], lists, ctx.clearedPeople);
  const faults: Fault[] = [];

  /** What a picture illustrates: what it depicts, and every record that names it. */
  const shownBy = new Map<string, Set<One>>();
  const illustrates = (media: string, r: One | undefined) => { if (r) shownBy.set(media, (shownBy.get(media) ?? new Set()).add(r)); };
  for (const r of all) if (r.id.startsWith('media/')) { for (const e of r.rel ?? []) if (e[0] === 'depicts') illustrates(r.id, byId.get(e[1])); } else for (const m of r.img ?? []) illustrates(m, r);

  const looks = new Map<string, Look>();
  const reasons = new Map<string, string[]>();
  for (const l of ctx.looks ?? []) {
    const m = byId.get(l.id);
    if (!m || !l.id.startsWith('media/')) { faults.push({ id: l.id, from: 'line', file: 'content/reviews/media.json', message: `${l.id}: there is no media record with this id: a line answers for a picture of the museum, and for nothing else` }); continue; }
    const own = [l.reader, ...(l.second ? [l.second.reader] : [])].find((who) => isAuthor(who, m));
    if (own) { faults.push({ id: l.id, from: 'line', file: 'content/reviews/media.json', message: `${l.id}: the reader "${own}" is the importer of the record (${m.prov?.by}): the side that wrote a record does not answer for its picture` }); continue; }
    // One reason for two pictures that show different things is no look at either.
    const key = l.reason?.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    // A story that names two pictures does not make them one subject: so the verdicts are the same with the stories (the build) and without them (the checks of the records).
    const mine = [...(shownBy.get(l.id) ?? [])].filter((r) => !r.id.startsWith('story/'));
    const twin = key ? (reasons.get(key) ?? []).find((o) => !mine.some((r) => shownBy.get(o)?.has(r))) : undefined;
    if (key) reasons.set(key, [...(reasons.get(key) ?? []), l.id]);
    if (twin) { faults.push({ id: l.id, from: 'line', file: 'content/reviews/media.json', message: `${l.id}: "reason" is the same text as the one of ${twin}, and the two show different things` }); continue; }
    looks.set(l.id, l);
  }
  /** How a line stands against the file of today: `yes`, `no` (another file), or `open` (the file is not made yet, so nothing can be compared). */
  const stands = (m: One, saw: readonly string[]): 'yes' | 'no' | 'open' => {
    if (!ctx.hashes) return 'yes';
    const hashes = [...(ctx.hashes.get(baseOf(m) ?? '') ?? []), ...(m.play ? ctx.hashes.get(m.play.key) ?? [] : [])];
    return !hashes.length ? 'open' : hashes.some((h) => saw.includes(h)) ? 'yes' : 'no';
  };
  for (const [id, l] of looks) if (stands(byId.get(id)!, l.saw) === 'no') faults.push({ id, from: 'line', file: 'content/reviews/media.json', message: `${id}: "saw" is the hash of no file of the picture: the file has changed since the look, or the reader looked at another one; it needs a new review` });

  // The flags that the words ask for (word-flags.ts): a picture that owes one is held back like one that carries it.
  const strongFigure = new Set([...looks].filter(([id, l]) => twoReaders(l) && l.answer.includes('no-figure') && stands(byId.get(id)!, l.saw) !== 'no').map(([id]) => `${id} prophet-depiction`));
  const cleared = new Set([...(ctx.clearedFlags ?? []), ...strongFigure, ...[...(ctx.clearedPeople ?? [])].map((id) => `${id} no-depiction`)]);
  const owed = new Map<string, { flag: string; message: string }[]>();
  for (const f of missingFlags(all as Rec[], lists.marks, cleared, closed)) {
    faults.push({ id: f.id, from: 'words', message: f.message });
    owed.set(f.id, [...(owed.get(f.id) ?? []), f]);
  }
  /** True when the review mark of a picture of human remains stands: the record holds it, and a line of two readers is behind it. */
  const seen = (m: One, open: boolean): boolean => marked(m) && (!ctx.seen || [m, ...(shownBy.get(m.id) ?? [])].some((r) => { const line = ctx.seen!.get(r.id); return line === 'yes' || (open && line === 'open'); }));

  /** The verdict of one picture. `open` counts a line whose file is not made yet as standing: that is the question whether the file may be made. */
  const judge = (m: One, open: boolean): Omit<Verdict, 'make'> => {
    const flags = m.flags ?? [];
    const hidden = NEVER_FLAGS.find((f) => flags.includes(f));
    if (hidden) return { state: 'never', why: 'flag', says: `the picture carries the flag ${hidden}` };
    const of = [...(shownBy.get(m.id) ?? [])];
    const look = looks.get(m.id);
    const stand = look ? stands(m, look.saw) : 'no';
    const ok = stand === 'yes' || (open && stand === 'open');
    /** True when the line answers one of these, and stands; `two` asks for two readers and a reason. */
    const answers = (wanted: readonly Answer[], two: boolean): boolean => Boolean(look && ok && (!two || twoReaders(look)) && look.answer.some((a) => wanted.includes(a)));
    const late = look && stand === 'open' && !open ? '; a line answers for it, and its file is not made yet, so the hash is not compared' : '';
    const words = owed.get(m.id) ?? [];
    const owesRemains = words.find((w) => w.flag === 'human-remains');
    const remains = flags.includes('human-remains') || Boolean(owesRemains);
    const photograph = isPhotograph(m);

    const person = of.find((r) => closed.has(r.id));
    const net = person ? undefined : narrowNet(m as Rec, of as Rec[], index);
    const candidate = person || net ? undefined : words.find((w) => w.flag === 'prophet-depiction')?.message.replace(/^\S+ should carry the flag prophet-depiction: /, '');
    const figure = person ? `it is a picture of ${person.id}, ${closed.get(person.id)!.says}` : net ?? candidate;
    if (look?.answer.includes('refuse')) return { state: 'never', why: 'look', says: `the reader ${look.reader} refused it on ${look.date}`, owes: figure || !photograph ? 'prophet-depiction' : 'modern-dead' };
    if (figure && !answers(['no-figure'], true)) return { state: 'never', why: person ? 'person' : net ? 'net' : 'candidate', says: `${figure}${late}`, owes: 'prophet-depiction' };
    // Human remains are judged by the date of the remains, not of the photograph (point 2 in the head).
    // a. The remains of an object or a person of 1900 or later: never, whatever else the picture depicts.
    const modern = remains ? of.find(ofModernPeriod) : undefined;
    if (modern) return { state: 'never', why: 'photograph', says: `it shows human remains, and it is a picture of ${modern.id}, which is dated 1900 or later: the dead of the modern period are not shown, also not behind a notice`, owes: 'modern-dead' };
    // b. Else an object or a person dated before 1900 says that the remains are old: the mark and the veil, whatever the date of the photograph.
    const oldRemains = remains && of.some(beforeModernPeriod);
    // c. Else a photograph of 1900 or later, or without a date, opens only by the look of two readers who say where the date of the remains comes from.
    const undated = remains && !oldRemains && photograph && isModern(m);
    const dated = undated && answers(['remains-before-1900'], true);
    // The picture of old human remains keeps its own flag and its notice: its words are not asked again where its object or person is dated before the modern period.
    const old = oldRemains && flags.includes('human-remains');
    const dead = isModern(m) && !old ? textsOf(m as Rec).map((t) => modernDeadWord(t.text)).find(Boolean) : undefined;
    if (dead && !answers(['no-people', 'people-alive-and-free'], true)) return { state: 'never', why: 'words', says: `"${dead}" stands in its words, and it is dated 1900 or later, or not at all: no photograph of the dead, the wounded or the detained of the modern period is shown${late}`, owes: 'modern-dead' };

    if (remains && ctx.humanRemains === 'none') return { state: 'none', why: 'flag', says: 'it shows human remains, and this museum shows none (pictures.human_remains in museum.json)', ...(owesRemains ? { owes: 'human-remains' } : {}) };
    if (owesRemains) return { state: 'waiting', why: 'flag', says: owesRemains.message.replace(/^\S+ should carry the flag human-remains: /, ''), owes: 'human-remains' };
    if (undated && !dated) return { state: 'waiting', why: 'photograph', says: `it shows human remains, it is a photograph of 1900 or later or without a date, and no object or person that it depicts says that the remains are older than 1900: it waits for a look of two readers (remains-before-1900, with a reason that names the source of the date)${late}` };
    // The look of two readers for the date stands where the review mark stands for the other pictures of human remains.
    const waits = [...(dated ? [] : ['human-remains']), 'image-withheld'].find((f) => flags.includes(f));
    if (waits && !seen(m, open)) return { state: 'waiting', why: 'flag', says: `the picture carries the flag ${waits} and no review mark` };
    const shut = of.find((r) => r.flags?.includes('image-withheld') && !marked(r));
    if (shut) return { state: 'waiting', why: 'person', says: `it is a picture of ${shut.id}, whose pictures wait for a review mark` };
    const wide = wideNet(m as Rec, of as Rec[], index);
    if (wide && !answers(['no-figure'], false)) return { state: 'waiting', why: 'net', says: `${wide}: it waits for a look${late}` };
    // The last wait. Not for old human remains, which stand behind their veil, and not for a holder's picture of its own object.
    const depicted = (m.rel ?? []).filter((e) => e[0] === 'depicts').map((e) => (e[1].startsWith('object/') ? byId.get(e[1]) : undefined));
    const carriesOrOwes = (r: One): boolean => NOT_EXEMPT.some((f) => r.flags?.includes(f) || (owed.get(r.id) ?? []).some((w) => w.flag === f));
    const ownObject = OBJECTS_IMPORTER.test(m.prov?.by ?? '') && depicted.length > 0 && depicted.every((o) => o !== undefined && !PHOTOGRAPHIC_OBJECT_KINDS.includes(o.kind ?? '') && !carriesOrOwes(o)) && !carriesOrOwes(m);
    if (photograph && isModern(m) && !oldRemains && !dated && !ownObject && !answers(['no-people', 'people-alive-and-free'], false)) return { state: 'waiting', why: 'photograph', says: `it is a photograph of 1900 or later, or without a date: it waits for a look (no-people, people-alive-and-free or refuse)${late}` };
    return remains ? { state: 'veiled', why: 'flag', says: 'it shows human remains and stands behind its notice' } : { state: 'shown', says: '' };
  };

  const verdicts = new Map<string, Verdict>();
  const held = new Map<string, Verdict>();
  let unflagged = 0;
  let waiting = 0;
  for (const m of all) {
    if (!m.id.startsWith('media/')) continue;
    const v = judge(m, false);
    // The files may be made where the picture is open, and where a line stands and only the comparison of the hash is still to come.
    const made = v.state === 'shown' || v.state === 'veiled' ? v.state : judge(m, true).state;
    const verdict: Verdict = { ...v, make: made === 'shown' || made === 'veiled' };
    verdicts.set(m.id, verdict);
    if (v.state === 'shown') continue;
    held.set(m.id, verdict);
    if (v.state === 'waiting') waiting++;
    // A picture that islam.museum withholds, and that nobody has looked at, carries a flag that says so: the look that opens it asks the rest.
    if (!v.owes || m.flags?.includes(v.owes) || (m.flags?.includes('image-withheld') && !marked(m))) continue;
    unflagged++;
    // What the words ask for is said above, by the flag; here stands what only the rule finds.
    if (v.why === 'candidate' || v.why === 'person' || (v.owes === 'human-remains' && (owed.get(m.id) ?? []).some((w) => w.flag === v.owes))) continue;
    faults.push({ id: m.id, from: 'rule', message: heldMessage(m.id, v) });
  }
  const NONE: Verdict = { state: 'never', why: 'flag', says: 'no media record of the museum has this id', make: false };
  const of = (id: string): Verdict => verdicts.get(id) ?? NONE;
  const shut = (id: string): boolean => { const r = byId.get(id); return closed.has(id) || Boolean(r && !id.startsWith('media/') && r.flags?.includes('image-withheld') && !marked(r)); };
  const pictures = (rec: Pick<One, 'id' | 'img'>): string[] => (closed.get(rec.id)?.quiet ? [] : rec.img ?? []);
  return {
    of, closed: (id) => closed.get(id), shut, pictures, held, faults, unflagged, waiting,
    card(rec) {
      if (underCaution(rec) || shut(rec.id)) return undefined;
      // The lead picture is the first that the record names: where that one is not shown, the record has no card, and no later picture takes its place.
      const lead = rec.img?.[0];
      const m = lead ? byId.get(lead) : undefined;
      return m?.file?.base && !underCaution(m) && of(lead!).state === 'shown' ? `cards/${rec.id}.jpg` : undefined;
    },
  };
}

/** What the checks say of a picture that the rule holds back and that carries no flag for it. */
export function heldMessage(id: string, v: Pick<Verdict, 'why' | 'says' | 'owes'>): string {
  if (v.why === 'look' || v.why === 'photograph' || v.why === 'person' || v.owes === 'human-remains') return `${id} should carry the flag ${v.owes}: ${v.says}`;
  return `${id}: ${v.says}. Withhold it (the flag ${v.owes}), or look at it and write who looked, the day, the answer and the reason, with a second reader, in content/reviews/media.json`;
}

/** True for a flag that hides a picture for good. */
export const isNeverFlag = (flag: string): boolean => NEVER_FLAGS.includes(flag);
