// check:depiction. A protective flag needs a check that does not read the flag's own data (Egypt's handover). The flags
// `no-depiction`, `prophet-depiction` and `human-remains` are written by the ingest tools; a tool that drops a statement
// drops the flag with it, and a check that asks "is every flagged picture hidden?" stays green. So this check goes the
// other way: it looks for the subjects and the pictures that SHOULD carry a flag, by marks that stand outside it:
//
// - what the sources say of a person (occupation, office, title: the statements of Wikidata), the words of the label and
//   the line, and the names in schema/no-depiction.json;
// - the words of the title and the description of a picture or an object;
// - what a picture is a picture of: a picture that `depicts` a person who is never shown, and a picture of an object with
//   human remains.
//
// - a list of plain words of its own (`CANDIDATES`), wider than the rules of the ingest tools and not used by them, in every
//   field: titles, tags, descriptions, the subject terms and the classes of the holder. It finds too much on purpose.
//
// - who the person is: the frozen list schema/never-shown-names.json, by Wikidata id, by the id at islam.museum and by whole names, against the years;
// - the words of depiction-words.ts in seven languages: a person who has a picture, and every picture, with the names of what it illustrates;
// - the kind of the picture: an icon, a miniature, a wall painting, a mosaic or a wayang figure needs a look whatever its title says;
// - the words of schema/modern-dead.json: the dead, the wounded and the detained of the modern period (depiction-modern.ts).
//
// A person of these without the flag fails. A picture of these passes in two ways only: it is withheld, or a line of the museum's list
// content/reviews/media.json lets it through: who looked, on which day, at which file, why, and who looked again (tools/safety/never-shown/review-line.ts).
//
// Each hit is flagged, or cleared by name with such a line: a picture or an object under "clear" of schema/media-review/ and in
// content/reviews/media.json, a person under "cleared" of schema/no-depiction.json. Until then the check fails. The other side, a flagged picture that is shown all the same, is the check `images` of the built site.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { schema } from '../lib/schema.ts';
import { isHumanRemains, prophetWords } from '../ingest/lib/flags.ts';
import { MediaReview } from '../ingest/lib/media-review.ts';
import { loadMarks, personMark, type Marks } from '../ingest/lib/no-depiction.ts';
import type { Rec } from '../ingest/lib/types.ts';
import { indexNames, listedAs, listedIn, livedLater, loadNames, type NameIndex } from '../safety/never-shown/names.ts';
import { lineFaults, listFaults, type ReviewLine } from '../safety/never-shown/review-line.ts';
import { readLinks } from '../ingest/lib/pictures.ts';
import { readIndex, type PackIndex } from '../media/lib/pack-index.ts';
import { baseOf, baseOfKey, isHidden, waitsForReview } from '../media/lib/published.ts';
import { modernDead } from './depiction-modern.ts';
import { FIGURATIVE_KINDS, figurativeWord, holyWords, OFFICE, standsAlone, withoutBuildings, type Known, type Reading } from './depiction-words.ts';
import { ROOT, records, type Check, type Problem } from './lib.ts';

type Seen = Pick<Rec, 'id' | 'kind' | 'label' | 'desc' | 'names' | 'facts' | 'flags' | 'rel' | 'img' | 'ext' | 'x'> & Partial<Pick<Rec, 'tie' | 'src' | 'start' | 'end' | 'file' | 'play'>>;
/** The facts and the values of `x` that hold the words of a holder: tags, subject terms, classes. */
const TERMS = /^(?:tags?|keywords?|subjects?|subject terms?|categor(?:y|ies)|class(?:ification)?|genre|theme|themes|iconography|depicts|type|object name)$/i;
/** Every text of a record that a person wrote about it, each with the field it stands in. */
export function wordsOf(rec: Pick<Rec, 'label' | 'desc' | 'names' | 'facts' | 'x'>): { field: string; text: string }[] {
  const out = [{ field: 'title', text: rec.label ?? '' }, { field: 'description', text: rec.desc ?? '' }];
  for (const n of rec.names ?? []) out.push({ field: 'other title', text: n.t });
  for (const f of rec.facts ?? []) if (TERMS.test(f.k)) out.push({ field: f.k, text: String(f.v) });
  for (const [k, v] of Object.entries(rec.x ?? {})) if (TERMS.test(k)) for (const t of Array.isArray(v) ? v : [v]) if (typeof t === 'string') out.push({ field: k, text: t });
  return out.filter((w) => w.text.trim());
}

const HOLY = "(?:the )?(?:(?:holy )?prophets?|muhammad the prophet|mahomet|jesus|christ|(?:virgin|saint|st\\.?) mary|virgin and child|madonna|moses|abraham|noah|jonah|lot and his daughters|adam and eve|king solomon|king david|john the baptist|elijah|ezekiel|the companions? of the prophet)";
/** A building, a street or a feast that bears a holy name is no picture of its bearer. */
const NAMED_AFTER = new RegExp(`\\b(?:mosque|church|cathedral|chapel|monastery|convent|tomb|shrine|mausoleum|school|hospital|street|gate|birthday|order|college) (?:of|dedicated to) ${HOLY}(?:'s)?|\\bprophet's (?:mosque|birthday|chamber|mantle|sayings?|city)\\b|\\b(?:before|after) christ\\b`, 'gi');
/** Plain words that ask for a decision. They are not the words of the ingest rules (flags.ts): a second look has eyes of its own. */
export const CANDIDATES: readonly { flag: 'human-remains' | 'prophet-depiction'; words: RegExp }[] = [
  { flag: 'human-remains', words: /\b(?:mumm(?:y|ies|ified)|skulls?|skeletons?|skeletal|corpses?|cadavers?|crani(?:um|a)|embalmed|severed heads?|(?:shrunken|trophy) heads?|dead bod(?:y|ies)|human (?:remains?|bones?|hair|skin|teeth|tooth|tissue)|momie|squelette|mumie|skelett|relics? of (?:a |the )?saints?)\b|مومياء|مومياوات|هيكل عظمي|جمجمة|رفات/iu },
  { flag: 'prophet-depiction', words: new RegExp(`\\b${HOLY}\\b|\\b(?:mi'?raj|buraq|nativity|crucifixion|crucifix|last supper|annunciation|sacrifice of isaac|joseph and (?:zulaykha|zuleika|potiphar))\\b|النبي|المعراج|البراق|المسيح|العذراء`, 'iu') },
];
/** What the second list finds in a record: the flag, the field and the words. One hit for each flag. */
export function candidates(rec: Pick<Rec, 'label' | 'desc' | 'names' | 'facts' | 'x'>): { flag: string; field: string; said: string }[] {
  const texts = wordsOf(rec).map((w) => ({ ...w, text: w.text.replace(/[\u2018\u2019`]/g, "'").replace(NAMED_AFTER, ' ') }));
  return CANDIDATES.flatMap(({ flag, words }) => {
    for (const { field, text } of texts) { const m = words.exec(text); if (m) return [{ flag, field, said: m[0] }]; }
    return [];
  });
}

/** Every record that should carry a protective flag and does not. `cleared` holds the pairs "id flag" that a person has decided. */
export function missingFlags(recs: readonly Seen[], marks: Pick<Marks, 'wikidata' | 'records' | 'entities'>, cleared: ReadonlySet<string> = new Set()): { id: string; message: string }[] {
  const out: { id: string; message: string }[] = [];
  const byId = new Map(recs.map((r) => [r.id, r]));
  const said = new Set<string>();
  const say = (r: Seen, flag: string, why: string) => {
    if (r.flags?.includes(flag) || cleared.has(`${r.id} ${flag}`) || said.has(`${r.id} ${flag}`)) return;
    said.add(`${r.id} ${flag}`);
    out.push({ id: r.id, message: `${r.id} should carry the flag ${flag}: ${why}` });
  };
  /** Never shown by the flag or by the marks: a person whose flag was lost still protects the pictures. */
  const never = new Set(recs.filter((r) => r.id.startsWith('person/') && (r.flags?.includes('no-depiction') || (!cleared.has(`${r.id} no-depiction`) && personMark(r, marks)))).map((r) => r.id));
  const remains = new Set<string>();
  for (const r of recs) {
    if (r.id.startsWith('person/')) {
      const tag = wordsOf(r).find((w) => TERMS.test(w.field) && /^(?:prophets?|companions?|sahaba|ahl al-bayt|biblical figures?)$/i.test(w.text.trim()));
      const why = personMark(r, marks) ?? (tag && `its ${tag.field} is "${tag.text}"`);
      if (why) say(r, 'no-depiction', why);
      continue;
    }
    const media = r.id.startsWith('media/');
    if (!media && !r.id.startsWith('object/')) continue;
    const text = { title: r.label, desc: r.desc, name: r.kind === 'human-remains' ? 'human remains' : undefined };
    const words = [text, ...(r.names ?? []).map((n) => ({ title: n.t }))];
    if (words.some(isHumanRemains)) { remains.add(r.id); say(r, 'human-remains', `its words say that it is, or shows, the remains of a person ("${r.label}")`); }
    const prophet = words.map(prophetWords).find(Boolean);
    if (prophet) say(r, 'prophet-depiction', `its words name a depiction that the museum does not show ("${prophet.trim()}")`);
    for (const c of candidates(r)) say(r, c.flag, `the word "${c.said}" stands in its ${c.field}; flag it, or clear it by name with a reason under "clear" of schema/media-review/`);
    if (media) for (const e of r.rel ?? []) if (e[0] === 'depicts' && never.has(e[1])) say(r, 'prophet-depiction', `it is a picture of ${e[1]}, who is never shown`);
  }
  // A picture takes after its object: what the object is, its picture shows.
  const picturesOf = new Map<string, string[]>();
  for (const m of recs) if (m.id.startsWith('media/')) for (const e of m.rel ?? []) if (e[0] === 'depicts') picturesOf.set(e[1], [...(picturesOf.get(e[1]) ?? []), m.id]);
  for (const r of recs) {
    if (!r.id.startsWith('object/')) continue;
    const pictures = [...(r.img ?? []), ...(picturesOf.get(r.id) ?? [])];
    if (r.kind !== 'human-remains' && !remains.has(r.id) && !r.flags?.includes('human-remains')) continue;
    for (const id of new Set(pictures)) { const m = byId.get(id); if (m) say(m, 'human-remains', `it is a picture of ${r.id}, the remains of a person`); }
  }
  return out;
}

/** The museum's list of pictures that two readers looked at and let through. */
export const REVIEWS = 'content/reviews/media.json';
export type Review = ReviewLine;

/** Reads the list: the entries, and one sentence for each mistake. An entry with a mistake clears nothing. Pure. */
export function parseReviews(text: string | undefined): { entries: Review[]; problems: string[] } {
  if (text === undefined) return { entries: [], problems: [] };
  let value: unknown;
  try { value = JSON.parse(text); } catch { return { entries: [], problems: ['the file is not JSON'] }; }
  const list = (value as { v?: unknown; reviewed?: unknown } | null)?.reviewed;
  if ((value as { v?: unknown } | null)?.v !== 1 || !Array.isArray(list)) return { entries: [], problems: ['the file is not { "v": 1, "reviewed": [{ "id", "reader", "date", "reason", "saw", "second": { "reader", "date" } }] }'] };
  const entries: Review[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();
  list.forEach((e: Partial<Review> | null, i) => {
    if (typeof e?.id !== 'string' || !e.id.startsWith('media/')) { problems.push(`entry ${i + 1}: "id" must be the id of a media record`); return; }
    if (seen.has(e.id)) { problems.push(`entry ${i + 1}: ${e.id} is there twice`); return; }
    seen.add(e.id);
    const faults = lineFaults(e);
    if (faults.length) problems.push(...faults.map((f) => `entry ${i + 1}: ${e.id}: ${f}`));
    else entries.push(e as Review);
  });
  return { entries, problems };
}

/** The pictures of a record: itself for a media record, else what it names in `img` and what depicts it. */
export function picturesOf(recs: readonly Seen[]): (id: string) => Seen[] {
  const byId = new Map(recs.map((r) => [r.id, r]));
  const of = new Map<string, Set<string>>();
  const add = (id: string, media: string) => of.set(id, (of.get(id) ?? new Set()).add(media));
  for (const r of recs) {
    if (r.id.startsWith('media/')) { add(r.id, r.id); for (const e of r.rel ?? []) if (e[0] === 'depicts') add(e[1], r.id); }
    else for (const m of r.img ?? []) add(r.id, m);
  }
  return (id) => [...(of.get(id) ?? [])].flatMap((m) => byId.get(m) ?? []);
}

/**
 * The lines of one list that may clear something, and the faults of the others: each line by itself, against the files of the pack index, and
 * against the other lines. `noFile` lets a line for a person without a picture stand without `saw`. Pure.
 */
export function soundLines(lines: readonly (Partial<ReviewLine> & { id: string })[], recs: readonly Seen[], index: Pick<PackIndex, 'lines'>, noFile = false): { sound: Set<string>; faults: { id: string; message: string }[] } {
  const hashes = new Map<string, string[]>();
  // The blurred preview is no look at the picture.
  for (const l of index.lines) if (!/-veil\.[a-z0-9]+$/.test(l.k)) for (const k of new Set([l.k, baseOfKey(l.k)])) hashes.set(k, [...(hashes.get(k) ?? []), l.h]);
  const pictures = picturesOf(recs);
  const files = (id: string) => pictures(id).filter((m) => !isHidden(m)).map((m) => [...(hashes.get(baseOf(m) ?? '') ?? []), ...(m.play ? hashes.get(m.play.key) ?? [] : [])]);
  const shows = (id: string) => (id.startsWith('media/') ? pictures(id).flatMap((m) => (m.rel ?? []).filter((e) => e[0] === 'depicts').map((e) => e[1])) : [id]);
  const faults: { id: string; message: string }[] = [];
  const well: ReviewLine[] = [];
  for (const l of lines) {
    const own = lineFaults(l, noFile && !files(l.id).length);
    if (own.length) faults.push(...own.map((message) => ({ id: l.id, message }))); else well.push(l as ReviewLine);
  }
  const sound = new Set<string>();
  listFaults(well, files, shows).forEach((f, i) => { if (f.length) faults.push(...f.map((message) => ({ id: well[i]!.id, message }))); else sound.add(well[i]!.id); });
  return { sound, faults };
}

/** Every text in a value of `x`. */
const deep = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(deep) : v && typeof v === 'object' ? Object.values(v).flatMap(deep) : []);
/** Every text that describes a record: names, the line, all facts, all of `x`, and the file name at Wikimedia Commons. */
function textsOf(r: Seen): { field: string; text: string; name: boolean }[] {
  return [
    { field: 'name', text: r.label ?? '', name: true }, ...(r.names ?? []).map((n) => ({ field: 'name', text: n.t ?? '', name: true })),
    { field: 'description', text: r.desc ?? '', name: false }, { field: 'line', text: r.tie ?? '', name: false },
    ...(r.facts ?? []).map((f) => ({ field: f.k, text: String(f.v ?? ''), name: false })),
    ...Object.entries(r.x ?? {}).flatMap(([k, v]) => deep(v).map((text) => ({ field: k, text, name: false }))),
    ...(r.src ?? []).filter((s) => s.loc?.startsWith('File:')).map((s) => ({ field: 'file name', text: s.loc!.slice(5).replace(/\.[A-Za-z0-9]+$/, ''), name: false })),
  ].filter((t) => t.text.trim());
}
const COMPANION_FIELD = /^(?:occupation|office|title|role|tags?|class)$/i;

let names: NameIndex | undefined;
/** The classes whose names speak of what the picture shows. A mosque or a street bears a name and shows nobody. */
const SPEAKS = /^(?:object|work|event|topic|group)\//;
const withheld = (m: Seen): boolean => isHidden(m) || Boolean(m.flags?.includes('image-withheld') && waitsForReview(m));

/**
 * The second look: who the person is (`index`, the frozen list), what the words say, what kind of picture it is. It asks no mark and no flag but
 * the ones that hide the picture. `clearedPeople` holds ids of persons that schema/no-depiction.json clears, `reviewed` the ids of the list. Pure.
 */
export function unreviewed(recs: readonly Seen[], clearedPeople: ReadonlySet<string> = new Set(), reviewed: ReadonlySet<string> = new Set(), index: NameIndex = names ??= indexNames(loadNames())): { id: string; message: string }[] {
  const byId = new Map(recs.map((r) => [r.id, r]));
  const shownBy = new Map<string, Set<Seen>>();
  const illustrates = (media: string, r: Seen | undefined) => { if (r) shownBy.set(media, (shownBy.get(media) ?? new Set()).add(r)); };
  for (const r of recs) if (r.id.startsWith('media/')) { for (const e of r.rel ?? []) if (e[0] === 'depicts') illustrates(r.id, byId.get(e[1])); } else for (const m of r.img ?? []) illustrates(m, r);
  const pictured = new Set(recs.filter((r) => r.id.startsWith('media/')).flatMap((m) => (m.rel ?? []).filter((e) => e[0] === 'depicts').map((e) => e[1])));
  const out: { id: string; message: string }[] = [];
  const find = (texts: ReturnType<typeof textsOf>, reading: (name: boolean) => Reading, known: Known) => {
    for (const { field, text, name } of texts) {
      const said = holyWords(text, reading(name), known) ?? (COMPANION_FIELD.test(field) && /^\s*companions?\s*$/i.test(text) ? text.trim() : undefined);
      if (said) return `"${said}" stands in its ${field}`;
      if (reading(name) !== 'picture') continue;
      const rest = known.building ? withoutBuildings(text) : text;
      const listed = listedIn(rest, index, standsAlone(rest));
      if (listed) return `"${listed}" stands in its ${field}, a name of ${index.byName.get(listed)![0]!.im}`;
    }
    return undefined;
  };
  for (const r of recs) {
    if (r.id.startsWith('person/')) {
      if (r.flags?.includes('no-depiction') || clearedPeople.has(r.id) || !(r.img?.length || pictured.has(r.id))) continue;
      const texts = textsOf(r);
      const known: Known = { later: livedLater(r), office: texts.some((t) => OFFICE.test(t.text)) || Boolean(r.rel?.some((e) => e[0] === 'ruler_of')) };
      const why = listedAs(r, index) ?? find(texts, (name) => (name ? 'name' : 'text'), known);
      if (why) out.push({ id: r.id, message: `${r.id} has a picture, and ${why}: it needs the flag no-depiction, or a line with a reason under "cleared" of schema/no-depiction.json` });
    } else if (r.id.startsWith('media/')) {
      if (withheld(r) || reviewed.has(r.id)) continue;
      const of = [...(shownBy.get(r.id) ?? [])];
      const texts = textsOf(r);
      const drawn = [r, ...of.filter((x) => SPEAKS.test(x.id))].find((x) => FIGURATIVE_KINDS.has(x.kind))?.kind ?? texts.map((t) => figurativeWord(t.text)).find(Boolean);
      const known: Known = { building: !drawn };
      let why = find(texts, () => 'picture', known);
      for (const x of why ? [] : of) {
        const hit = SPEAKS.test(x.id) || drawn ? find(textsOf(x).filter((t) => t.name), () => 'picture', known) : undefined;
        if (hit) { why = `${hit}, the name of ${x.id}, which it illustrates`; break; }
      }
      why ??= drawn && `it is or shows a picture of a figurative kind ("${drawn}"), and no title says for certain whom such a picture shows`;
      if (why) out.push({ id: r.id, message: `${r.id}: ${why}. Withhold it (the flag prophet-depiction), or look at it and write who looked, the day and the reason in ${REVIEWS}` });
      const dead = modernDead(r, texts.map((t) => t.text), of);
      if (dead) out.push({ id: r.id, message: `${r.id}: "${dead}" stands in its words, and it is dated 1900 or later, or not at all: no photograph of the dead, the wounded or the detained of the modern period is shown. Withhold it, or say in ${REVIEWS} what it shows and why it is no such photograph` });
    }
  }
  return out;
}

/** The list of the museum that the tools work on. */
export const readReviews = () => parseReviews(existsSync(join(ROOT, REVIEWS)) ? readFileSync(join(ROOT, REVIEWS), 'utf8') : undefined);

export const depictionCheck: Check = {
  name: 'depiction',
  about: 'every subject and every picture that should carry a protective flag carries it, by marks that are not the flag',
  run() {
    const where = new Map<string, { file: string; line: number }>();
    const recs: Rec[] = [];
    const take = ({ file, line, rec }: { file: string; line: number; rec: Rec }) => { recs.push(rec); where.set(rec.id, { file, line }); };
    const links = new Map<string, string[]>();
    for (const l of readLinks()) links.set(l.id, [...(links.get(l.id) ?? []), ...l.img]);
    // A picture link (derived/pictures/) is one more `img`.
    const linked = (rec: Rec): Rec => (links.has(rec.id) ? { ...rec, img: [...new Set([...(rec.img ?? []), ...links.get(rec.id)!])] } : rec);
    for (const r of records(['person', 'object', 'media'])) take({ ...r, rec: linked(r.rec) });
    const depicted = new Set(recs.flatMap((r) => (r.id.startsWith('media/') ? (r.rel ?? []).filter((e) => e[0] === 'depicts').map((e) => e[1]) : [])));
    // Of the other classes only what has a picture: their names say what it illustrates.
    for (const r of records()) if (!/^(?:person|object|media)\//.test(r.rec.id)) { const rec = linked(r.rec); if (rec.img?.length || depicted.has(rec.id)) take({ ...r, rec }); }
    const known = schema('flags').flags as Record<string, unknown>;
    const problems: Problem[] = ['no-depiction', 'prophet-depiction', 'human-remains', 'image-withheld'].filter((f) => !known[f]).map((f) => ({ file: 'schema/flags.json', message: `the protective flag "${f}" is gone from the list` }));
    const marks = loadMarks();
    const index = readIndex(join(ROOT, 'derived', 'media'));
    const reviews = readReviews();
    for (const message of reviews.problems) problems.push({ file: REVIEWS, message });
    for (const { id } of reviews.entries) if (!where.has(id)) problems.push({ file: REVIEWS, message: `${id}: there is no record with this id` });
    const seen = soundLines(reviews.entries, recs, index);
    for (const f of seen.faults) problems.push({ file: REVIEWS, message: `${f.id}: ${f.message}` });
    const reviewed = seen.sound;
    const people = soundLines(marks.cleared ?? [], recs, index, true);
    for (const f of people.faults) problems.push({ file: 'schema/no-depiction.json', message: `cleared ${f.id}: ${f.message}` });
    // The faults of these lines are reported by the check `reviewed`; here they clear nothing.
    const list = MediaReview.load();
    const cleared = new Set([...[...reviewed].map((id) => `${id} prophet-depiction`), ...clearLines(list, recs, index).sound, ...[...people.sound].map((id) => `${id} no-depiction`)]);
    for (const { id, message } of missingFlags(recs, marks, cleared)) problems.push({ ...where.get(id)!, message });
    for (const { id, message } of unreviewed(recs, people.sound, reviewed)) problems.push({ ...where.get(id)!, message });
    return problems;
  },
};

/** The lines "clear" of schema/media-review/ that may clear something (as "id flag"), and what is wrong with the others and with the marks "seen". Pure. */
export function clearLines(list: MediaReview, recs: readonly Seen[], index: Pick<PackIndex, 'lines'>): { sound: Set<string>; faults: { file: string; id: string; message: string }[] } {
  const sound = new Set<string>();
  const faults: { file: string; id: string; message: string }[] = [];
  const clear = list.entries.filter((e) => e.list === 'clear');
  for (const flag of new Set(clear.map((e) => e.flag!))) {
    const of = clear.filter((e) => e.flag === flag);
    const got = soundLines(of.map((e) => ({ ...e, reason: e.why })), recs, index);
    for (const id of got.sound) sound.add(`${id} ${flag}`);
    faults.push(...got.faults.map((f) => ({ ...f, file: of.find((e) => e.id === f.id)!.file })));
  }
  const seen = [...list.seen.values()];
  faults.push(...soundLines(seen.map((e) => ({ ...e, reader: e.by, date: e.at, reason: e.says })), recs, index).faults.map((f) => ({ ...f, file: list.fileOf(f.id) })));
  return { sound, faults };
}
