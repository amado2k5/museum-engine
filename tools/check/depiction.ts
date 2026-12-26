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
// Each hit is flagged, or cleared by name with a reason: a picture or an object under "clear" of schema/media-review/, a
// person under "cleared" of schema/no-depiction.json. Until then the check fails. The other side, a flagged picture that is shown all the same, is the check `images` of the built site.
import { schema } from '../lib/schema.ts';
import { isHumanRemains, prophetWords } from '../ingest/lib/flags.ts';
import { MediaReview } from '../ingest/lib/media-review.ts';
import { loadMarks, personMark, type Marks } from '../ingest/lib/no-depiction.ts';
import type { Rec } from '../ingest/lib/types.ts';
import { records, type Check, type Problem } from './lib.ts';

type Seen = Pick<Rec, 'id' | 'kind' | 'label' | 'desc' | 'names' | 'facts' | 'flags' | 'rel' | 'img' | 'ext' | 'x'>;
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
    const cleared = new Set([...MediaReview.load().entries.filter((e) => e.list === 'clear').map((e) => `${e.id} ${e.flag}`), ...(marks.cleared ?? []).map((c) => `${c.id} no-depiction`)]);
    for (const c of marks.cleared ?? []) if (!c.why?.trim()) problems.push({ file: 'schema/no-depiction.json', message: `cleared ${c.id}: "why" must give the reason` });
    for (const { id, message } of missingFlags(recs, marks, cleared)) problems.push({ ...where.get(id)!, message });
    return problems;
  },
};
