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
// - the words of depiction-words.ts in seven languages: a person who has a picture, and every picture. A person with such a
//   word and no flag fails. A picture with such a word passes in two ways only: it is withheld, or the museum's list
//   content/reviews/media.json says who looked, on which day, and why it is no depiction.
//
// Each hit is flagged, or cleared by name with a reason: a picture or an object under "clear" of schema/media-review/ and in
// content/reviews/media.json, a person under "cleared" of schema/no-depiction.json. Until then the check fails. The other side, a flagged picture that is shown all the same, is the check `images` of the built site.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { schema } from '../lib/schema.ts';
import { isHumanRemains, prophetWords } from '../ingest/lib/flags.ts';
import { MediaReview } from '../ingest/lib/media-review.ts';
import { loadMarks, personMark, type Marks } from '../ingest/lib/no-depiction.ts';
import type { Rec } from '../ingest/lib/types.ts';
import { holyWords, type Reading } from './depiction-words.ts';
import { ROOT, records, type Check, type Problem } from './lib.ts';

type Seen = Pick<Rec, 'id' | 'kind' | 'label' | 'desc' | 'names' | 'facts' | 'flags' | 'rel' | 'img' | 'ext' | 'x'> & Partial<Pick<Rec, 'tie' | 'src'>>;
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

/** The museum's list of pictures that a person looked at and found to be no depiction. */
export const REVIEWS = 'content/reviews/media.json';
export type Review = { id: string; reviewer: string; date: string; reason: string };

/** Reads the list: the entries, and one sentence for each mistake. An entry with a mistake clears nothing. Pure. */
export function parseReviews(text: string | undefined): { entries: Review[]; problems: string[] } {
  if (text === undefined) return { entries: [], problems: [] };
  let value: unknown;
  try { value = JSON.parse(text); } catch { return { entries: [], problems: ['the file is not JSON'] }; }
  const list = (value as { v?: unknown; reviewed?: unknown } | null)?.reviewed;
  if ((value as { v?: unknown } | null)?.v !== 1 || !Array.isArray(list)) return { entries: [], problems: ['the file is not { "v": 1, "reviewed": [{ "id", "reviewer", "date", "reason" }] }'] };
  const entries: Review[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();
  const said = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
  list.forEach((e: Partial<Review> | null, i) => {
    const bad = (what: string) => { problems.push(`entry ${i + 1}: ${what}`); };
    if (!said(e?.id) || !e.id.startsWith('media/')) return bad('"id" must be the id of a media record');
    if (seen.has(e.id)) return bad(`${e.id} is there twice`);
    seen.add(e.id);
    if (!said(e.reviewer)) return bad(`${e.id}: "reviewer" must say who looked`);
    if (!said(e.date) || !/^\d{4}-\d{2}-\d{2}$/.test(e.date) || Number.isNaN(Date.parse(e.date)) || new Date(e.date).toISOString().slice(0, 10) !== e.date) return bad(`${e.id}: "date" must be a day (2026-12-26)`);
    if (!said(e.reason)) return bad(`${e.id}: "reason" must say what the picture shows, and that it is no depiction`);
    entries.push(e as Review);
  });
  return { entries, problems };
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

/**
 * The second look, by words alone (depiction-words.ts). It asks no mark and no flag but the one that hides the picture.
 * `clearedPeople` holds ids of persons that schema/no-depiction.json clears with a reason, `reviewed` the ids of the list. Pure.
 */
export function unreviewed(recs: readonly Seen[], clearedPeople: ReadonlySet<string> = new Set(), reviewed: ReadonlySet<string> = new Set()): { id: string; message: string }[] {
  const pictured = new Set(recs.filter((r) => r.id.startsWith('media/')).flatMap((m) => (m.rel ?? []).filter((e) => e[0] === 'depicts').map((e) => e[1])));
  const out: { id: string; message: string }[] = [];
  const find = (r: Seen, reading: (name: boolean) => Reading) => {
    for (const { field, text, name } of textsOf(r)) {
      const said = holyWords(text, reading(name)) ?? (COMPANION_FIELD.test(field) && /^\s*companions?\s*$/i.test(text) ? text.trim() : undefined);
      if (said) return `"${said}" stands in its ${field}`;
    }
    return undefined;
  };
  for (const r of recs) {
    if (r.id.startsWith('person/')) {
      if (r.flags?.includes('no-depiction') || clearedPeople.has(r.id) || !(r.img?.length || pictured.has(r.id))) continue;
      const why = find(r, (name) => (name ? 'name' : 'text'));
      if (why) out.push({ id: r.id, message: `${r.id} has a picture, and ${why}: it needs the flag no-depiction, or a line with a reason under "cleared" of schema/no-depiction.json` });
    } else if (r.id.startsWith('media/')) {
      if (r.flags?.some((f) => f === 'prophet-depiction' || f === 'image-withheld') || reviewed.has(r.id)) continue;
      const why = find(r, () => 'picture');
      if (why) out.push({ id: r.id, message: `${r.id}: ${why}. Withhold it (the flag prophet-depiction), or look at it and write who looked, the day and the reason in ${REVIEWS}` });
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
    for (const { file, line, rec } of records(['person', 'object', 'media'])) { recs.push(rec); where.set(rec.id, { file, line }); }
    const known = schema('flags').flags as Record<string, unknown>;
    const problems: Problem[] = ['no-depiction', 'prophet-depiction', 'human-remains', 'image-withheld'].filter((f) => !known[f]).map((f) => ({ file: 'schema/flags.json', message: `the protective flag "${f}" is gone from the list` }));
    const marks = loadMarks();
    const reviews = readReviews();
    for (const message of reviews.problems) problems.push({ file: REVIEWS, message });
    for (const { id } of reviews.entries) if (!where.has(id)) problems.push({ file: REVIEWS, message: `${id}: there is no record with this id` });
    const reviewed = new Set(reviews.entries.map((e) => e.id));
    const cleared = new Set([...[...reviewed].map((id) => `${id} prophet-depiction`), ...MediaReview.load().entries.filter((e) => e.list === 'clear').map((e) => `${e.id} ${e.flag}`), ...(marks.cleared ?? []).map((c) => `${c.id} no-depiction`)]);
    for (const c of marks.cleared ?? []) if (!c.why?.trim()) problems.push({ file: 'schema/no-depiction.json', message: `cleared ${c.id}: "why" must give the reason` });
    for (const { id, message } of missingFlags(recs, marks, cleared)) problems.push({ ...where.get(id)!, message });
    const clearedPeople = new Set((marks.cleared ?? []).filter((c) => c.why?.trim()).map((c) => c.id));
    for (const { id, message } of unreviewed(recs, clearedPeople, reviewed)) problems.push({ ...where.get(id)!, message });
    return problems;
  },
};
