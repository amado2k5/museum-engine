// The pictures of which nothing leaves the museum: no file goes to the bucket, and the open data, the search, the sitemap and llms.txt name neither the
// record of the picture nor the base or the address of its files. Pure functions: the caller reads the files.
//
//   flag     the picture is hidden, or its flag waits for a review mark (published.ts)
//   person   it is a picture of a person who is never shown: it depicts one, or such a record names it. The flag of the picture may be missing.
//
// The record of the person keeps its text everywhere.
import type { Rec } from '../../ingest/lib/types.ts';
import { baseOf, baseOfKey, cardKey, isHidden, publishedKeys, waitsForReview } from './published.ts';

type One = Pick<Rec, 'id' | 'flags'> & Partial<Pick<Rec, 'kind' | 'img' | 'rel' | 'file' | 'play' | 'x' | 'src' | 'page' | 'lic'>>;
export type Withheld = Map<string, { why: 'flag' | 'person'; says: string; rec: One }>;

/** True for a person of whom no picture is shown today. */
const closed = (r: One) => r.id.startsWith('person/') && Boolean(r.flags?.includes('no-depiction') || (r.flags?.includes('image-withheld') && waitsForReview(r)));

/** The withheld media records by their id, each with the reason. `img` of a record holds the picture links too, where the caller has added them. */
export function withheldOf(records: Iterable<One>): Withheld {
  const all = [...records];
  const people = new Set(all.filter(closed).map((r) => r.id));
  const owner = new Map<string, string>();
  for (const r of all) if (people.has(r.id)) for (const m of r.img ?? []) owner.set(m, r.id);
  const out: Withheld = new Map();
  for (const m of all) {
    if (!m.id.startsWith('media/')) continue;
    const of = owner.get(m.id) ?? m.rel?.find((e) => e[0] === 'depicts' && people.has(e[1]))?.[1];
    if (isHidden(m)) out.set(m.id, { why: 'flag', says: 'the picture carries the flag prophet-depiction', rec: m });
    else if (waitsForReview(m)) out.set(m.id, { why: 'flag', says: `the picture carries the flag ${m.flags!.includes('image-withheld') ? 'image-withheld' : 'human-remains'} and no review mark`, rec: m });
    else if (of) out.set(m.id, { why: 'person', says: `it is a picture of ${of}, who is never shown`, rec: m });
  }
  return out;
}

const fileNames = (m: One): string[] => (m.src ?? []).map((s) => s.loc ?? '').filter((l) => l.startsWith('File:'));
/** One form of a file name at Wikimedia Commons: decoded, with spaces, with a capital in front. */
const fileKey = (name: string): string => {
  let n = name.replace(/^File:/i, '');
  try { n = decodeURIComponent(n); } catch { /* The name stays as it is written. */ }
  n = n.replaceAll('_', ' ').trim();
  return n.charAt(0).toUpperCase() + n.slice(1);
};
const FILE = /File:[^"\n<>|\\]+?\.(?:jpe?g|png|tiff?|gif|svg|webp|webm|pdf|djvu)(?![\p{L}\p{N}])/giu;
const ADDRESS = /[\p{L}\p{N}_][\p{L}\p{N}_.%~-]*(?:\/[\p{L}\p{N}_.%~-]+)+/gu;

/** Finds the names of withheld pictures in a text: the id, the base of the files, an address of one, the preview card of a person who is never shown, the file name at Wikimedia Commons. */
export function namer(withheld: Withheld, records: Iterable<One> = []): (text: string) => string | undefined {
  const names = new Set<string>();
  const files = new Set<string>();
  for (const [id, { rec }] of withheld) {
    names.add(id);
    const base = baseOf(rec);
    if (base) names.add(base);
    if (rec.play) names.add(rec.play.key);
    for (const f of fileNames(rec)) files.add(fileKey(f));
  }
  for (const r of records) if (closed(r)) names.add(`cards/${r.id}`);
  const isOne = (path: string) => {
    for (let p = path; ;) {
      if (names.has(p) || names.has(baseOfKey(p)) || names.has(p.replace(/\.jpg$/, ''))) return true;
      const at = p.indexOf('media/');
      if (at < 0) return false;
      p = p.slice(at + 'media/'.length);
    }
  };
  return (text) => {
    for (const [path] of text.replaceAll('\\/', '/').replace(/%2f/gi, '/').matchAll(ADDRESS)) if (isOne(path.replace(/[.%~-]+$/, '')) || (files.size && files.has(fileKey(path.slice(path.lastIndexOf('/') + 1))))) return path;
    if (files.size) for (const [f] of text.matchAll(FILE)) if (files.has(fileKey(f))) return f;
    return undefined;
  };
}

/** A record for the open data: every value that names a withheld picture is taken out, and all the other words stay. Undefined for the record of such a picture. Pure. */
export function openRecord<T extends { id: string }>(rec: T, withheld: Withheld, named: (text: string) => string | undefined): T | undefined {
  if (withheld.has(rec.id)) return undefined;
  const clean = (v: unknown, key = ''): unknown => {
    if (typeof v === 'string') return named(v) ? undefined : v;
    if (Array.isArray(v)) {
      // An edge and a fact are one statement: it goes as a whole. A source keeps its place, because other fields count the sources.
      if (key === 'rel') return v.filter((e) => !(Array.isArray(e) && typeof e[1] === 'string' && named(e[1]))).map((e) => clean(e));
      if (key === 'facts') return v.filter((f) => !named(String((f as { v?: unknown }).v ?? ''))).map((f) => clean(f));
      const left = v.map((x) => clean(x)).filter((x) => x !== undefined);
      return left.length || !v.length ? left : undefined;
    }
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'id' || k === 'label' ? x : clean(x, k)]).filter(([, x]) => x !== undefined));
    return v;
  };
  return clean(rec) as T;
}

/**
 * Which files of the museum may be uploaded. Returns the reason why a key of the index may not, or nothing: a file goes to the bucket only when a
 * media record names it, the licence class of that record may be copied and the picture is not withheld; a preview card only when its record has one.
 * `reviewed` holds the pictures that content/reviews/media.json lets through (calligraphy with the name of such a person), `unread` what waits for its second reader (unread.ts). Pure.
 */
export function uploadRule(records: Iterable<One>, licences: Record<string, { copy?: boolean }>, reviewed: ReadonlySet<string> = new Set(), unread: Pick<ReadonlySet<string>, 'has'> = new Set()): (key: string) => string | undefined {
  const all = [...records];
  const byId = new Map(all.map((r) => [r.id, r]));
  const withheld = withheldOf(all);
  const no = (m: One): string | undefined => {
    if (unread.has(m.id)) return `${m.id}: only a page that waits for its second reader uses it`;
    const w = withheld.get(m.id);
    if (w && !(w.why === 'person' && reviewed.has(m.id))) return `${m.id}: ${w.says}`;
    return licences[m.lic ?? '']?.copy ? undefined : `${m.id}: the licence class "${m.lic ?? ''}" does not allow copying`;
  };
  const why = new Map<string, string | undefined>();
  const bases = new Map<string, One>();
  for (const m of all) {
    if (!m.id.startsWith('media/')) continue;
    const base = baseOf(m);
    if (base) bases.set(base, m);
    if (m.play) bases.set(m.play.key, m);
    for (const k of publishedKeys(m as Rec)) why.set(k, no(m));
  }
  for (const r of all) {
    const lead = r.id.startsWith('media/') || !r.img?.length ? undefined : byId.get(r.img[0]!);
    const key = lead && cardKey(r, lead);
    if (key) { const n = no(lead); why.set(key, n && `the card of ${r.id} shows ${n}`); }
  }
  return (key) => {
    if (why.has(key)) return why.get(key);
    const m = bases.get(key) ?? bases.get(baseOfKey(key));
    if (m) return no(m) ?? `${m.id} publishes no file of this name`;
    const card = /^cards\/(.+)\.jpg$/.exec(key)?.[1];
    return card ? `${card} has no preview card` : 'no media record names it';
  };
}
