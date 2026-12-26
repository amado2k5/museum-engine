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
// A person who looked at a picture may say that the words mislead: an entry under "clear" of schema/media-review/ with its
// reason. The other side, a flagged picture that is shown all the same, is the check `images` of the built site.
import { schema } from '../lib/schema.ts';
import { isHumanRemains, prophetWords } from '../ingest/lib/flags.ts';
import { MediaReview } from '../ingest/lib/media-review.ts';
import { loadMarks, type Marks } from '../ingest/lib/no-depiction.ts';
import type { Rec } from '../ingest/lib/types.ts';
import { records, type Check, type Problem } from './lib.ts';
import { unflaggedProphet } from './records.ts';

type Seen = Pick<Rec, 'id' | 'kind' | 'label' | 'desc' | 'names' | 'facts' | 'flags' | 'rel' | 'img' | 'ext'>;
const plain = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();

/** Why a person must never be shown, by marks that are not the flag, or nothing. */
export function personMark(rec: Seen, marks: Pick<Marks, 'wikidata' | 'records' | 'entities'>): string | undefined {
  const labels = new Set(marks.wikidata.map((w) => w.label.toLowerCase()));
  for (const f of rec.facts ?? []) if (['occupation', 'office', 'title', 'role'].includes(f.k) && labels.has(String(f.v).toLowerCase())) return `its source gives the ${f.k} "${String(f.v)}"`;
  const wikidata = rec.ext?.wikidata;
  const names = new Set([rec.label, ...(rec.names ?? []).map((n) => n.t)].map(plain));
  for (const l of [...marks.records, ...marks.entities]) {
    if (wikidata !== undefined ? l.wikidata === wikidata : names.has(plain(l.label))) return `schema/no-depiction.json names "${l.label}"`;
  }
  return unflaggedProphet({ ...rec, flags: [] }) ? `its label or its line says so ("${rec.label}${rec.desc ? `: ${rec.desc}` : ''}")` : undefined;
}

/** Every record that should carry a protective flag and does not. `cleared` holds the pairs "id flag" that a person has decided. */
export function missingFlags(recs: readonly Seen[], marks: Pick<Marks, 'wikidata' | 'records' | 'entities'>, cleared: ReadonlySet<string> = new Set()): { id: string; message: string }[] {
  const out: { id: string; message: string }[] = [];
  const byId = new Map(recs.map((r) => [r.id, r]));
  const say = (r: Seen, flag: string, why: string) => {
    if (r.flags?.includes(flag) || cleared.has(`${r.id} ${flag}`)) return;
    out.push({ id: r.id, message: `${r.id} should carry the flag ${flag}: ${why}` });
  };
  /** Never shown by the flag or by the marks: a person whose flag was lost still protects the pictures. */
  const never = new Set(recs.filter((r) => r.id.startsWith('person/') && (r.flags?.includes('no-depiction') || personMark(r, marks))).map((r) => r.id));
  const remains = new Set<string>();
  for (const r of recs) {
    if (r.id.startsWith('person/')) { const why = personMark(r, marks); if (why) say(r, 'no-depiction', why); continue; }
    const media = r.id.startsWith('media/');
    if (!media && !r.id.startsWith('object/')) continue;
    const text = { title: r.label, desc: r.desc, name: r.kind === 'human-remains' ? 'human remains' : undefined };
    const words = [text, ...(r.names ?? []).map((n) => ({ title: n.t }))];
    if (words.some(isHumanRemains)) { remains.add(r.id); say(r, 'human-remains', `its words say that it is, or shows, the remains of a person ("${r.label}")`); }
    const prophet = words.map(prophetWords).find(Boolean);
    if (prophet) say(r, 'prophet-depiction', `its words name a depiction that the museum does not show ("${prophet.trim()}")`);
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
    const cleared = new Set(MediaReview.load().entries.filter((e) => e.list === 'clear').map((e) => `${e.id} ${e.flag}`));
    const known = schema('flags').flags as Record<string, unknown>;
    const problems: Problem[] = ['no-depiction', 'prophet-depiction', 'human-remains'].filter((f) => !known[f]).map((f) => ({ file: 'schema/flags.json', message: `the protective flag "${f}" is gone from the list` }));
    for (const { id, message } of missingFlags(recs, loadMarks(), cleared)) problems.push({ ...where.get(id)!, message });
    return problems;
  },
};
