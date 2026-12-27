// The private lists (docs/engineering/03-data-and-ingest.md, section 6a; decision E27): people and things that are left out without being named. The hard block
// reads words; it cannot see a person who is tied to a listed organisation by a link only, nor a person whose biography the founder removed.
//
// The lists stay on the drive. Nothing made from one enters a repository: no number, no name, no hash of a single entry. So no message of this file says what stands
// in a list, not even in part: it names the file, and nothing else. An import without the lists stops before it writes a byte.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { Rec } from '../../ingest/lib/types.ts';
import { country, ENGINE } from '../../lib/config.mjs';
import { nameKey } from '../never-shown/names.ts';

export const LIST_FILES = ['hard-block-ids.json', 'office-only-ids.json', 'removed-biographies.json'] as const;
export type PrivateLists = {
  /** Items tied to a listed organisation: no record of any class. */
  tied: ReadonlySet<string>;
  /** Holders of an office who get no record. A list of rulers may give the office and its dates, with no name, number or link. */
  office: ReadonlySet<string>;
  /** Biographies that the founder removed: by the number, and the names in the form of `nameKey`. */
  removed: ReadonlySet<string>;
  names: ReadonlySet<string>;
  /** One hash over the three lists together. It says that they changed, and nothing of what is in them. */
  hash: string;
};

/** The folder of the lists. The test museum has made-up numbers of its own, so no test ever reads the real ones. */
export const privateFolder = (): string =>
  process.env.MUSEUM_PRIVATE || (country().slug === 'testland' ? join(ENGINE, 'tests', 'fixtures', 'private') : '/Volumes/LaCie/country-museums/private');

const numbered = (v: unknown): v is string => typeof v === 'string' && /^Q[1-9]\d*$/.test(v);
const isTextList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string' && x.trim() !== '');

/** True for a folder inside a git repository. */
export function inRepository(folder: string): boolean {
  for (let d = existsSync(folder) ? realpathSync(folder) : resolve(folder); ; d = dirname(d)) { if (existsSync(join(d, '.git'))) return true; if (d === dirname(d)) return false; }
}

/** The three lists. A file that is not there, or that is no list, stops the caller. */
export function readPrivateLists(folder: string = privateFolder(), slug: string = country().slug): PrivateLists {
  const stop = (file: string, why: string): never => {
    throw new Error(`the private list ${join(folder, file)} ${why}. Nothing is imported and nothing is changed without the three lists (docs/engineering/03-data-and-ingest.md, section 6a); MUSEUM_PRIVATE names their folder.`);
  };
  const read = (file: string): unknown => {
    if (!existsSync(join(folder, file))) stop(file, 'is not there');
    // The error of the parser quotes the file, so it is not passed on.
    try { return JSON.parse(readFileSync(join(folder, file), 'utf8')) as unknown; } catch { return stop(file, 'cannot be read as JSON'); }
  };
  // The real lists are in no repository. A folder inside one holds lists of tests, or lists that somebody was about to publish.
  if (slug !== 'testland' && inRepository(folder)) throw new Error(`the private lists of a museum lie outside every repository, and ${folder} lies in one. Nothing is imported and nothing is changed (docs/engineering/03-data-and-ingest.md, section 6a).`);
  const [tiedFile, officeFile, removedFile] = LIST_FILES;
  const ids = (file: string, v: unknown): string[] => (Array.isArray(v) && v.every(numbered) ? v : stop(file, 'is no plain list of Wikidata numbers'));
  const tied = ids(tiedFile, read(tiedFile));
  // The ground work always has entries here: an empty list is a file that broke, and it would let everybody in.
  if (!tied.length) stop(tiedFile, 'is empty');
  const office = ids(officeFile, read(officeFile));
  const r = read(removedFile) as { v?: unknown; commit?: unknown; wikidata?: unknown; names?: unknown; made_up?: unknown } | null;
  if (r?.v !== 1 || !isTextList(r.names)) stop(removedFile, 'is not { "v": 1, "commit", "wikidata": […], "names": […] }');
  const removed = ids(removedFile, r!.wikidata);
  // A list of the tests says so itself. Only the test museum takes it; for every other museum it is no list, whatever stands in it.
  const madeUp = r!.made_up !== undefined;
  if (madeUp && slug !== 'testland') stop(removedFile, 'is made up for the tests');
  if (!madeUp && !/^[0-9a-f]{40}$/.test(String(r!.commit))) stop(removedFile, 'names no commit of islam.museum: tools/safety/private/removed.ts makes it');
  // An empty list would switch the protection off without a word.
  if (!madeUp && !removed.length && !(r!.names as string[]).length) stop(removedFile, 'is empty: tools/safety/private/removed.ts makes it');
  const names = (r!.names as string[]).map(nameKey).filter(Boolean);
  const h = createHash('sha256');
  for (const list of [tied, office, removed, names]) h.update(JSON.stringify([...new Set(list)].sort())).update('\n');
  return { tied: new Set(tied), office: new Set(office), removed: new Set(removed), names: new Set(names), hash: h.digest('hex') };
}

/** Every Wikidata number in a text, once. In a slug it is written small ("some-name-q123"), in an address it can stand behind a percent sign ("wd%3AQ123"), and under the key "wikidata" without its letter. */
export function numbersIn(text: string): Set<string> {
  const plain = text.includes('%') ? text.replace(/%([0-9a-f]{2})/gi, (_, h: string) => { const c = parseInt(h, 16); return c > 32 && c < 127 ? String.fromCharCode(c) : ' '; }) : text;
  return new Set([...plain.matchAll(/(?<![\p{L}\p{N}])q([1-9]\d*)(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])wikidata["']?\s*[:=]\s*["']?([1-9]\d*)(?![\p{L}\p{N}])/giu)].map((m) => `Q${m[1] ?? m[2]}`));
}
/** Whether a number stands in one of the lists. */
export const isListed = (q: string, l: PrivateLists): boolean => l.tied.has(q) || l.office.has(q) || l.removed.has(q);

/** Why something is held back, for the report outside the repository. */
export type PrivateWhy = 'tied by a link' | 'an office only' | 'a removed biography' | 'the name of a removed biography';
type Asked = { id?: string; label?: string; names?: readonly { t: string }[]; ext?: Readonly<Record<string, string>>; src?: Rec['src'] };
/** The numbers of a record: its own identifier, and the items of Wikidata that it rests on. */
function numbersOf(r: Asked): string[] {
  const out = r.ext?.wikidata ? [...numbersIn(r.ext.wikidata)] : [];
  for (const s of r.src ?? []) if (s.id === 'source/wikidata') out.push(...numbersIn(`${s.loc ?? ''} ${s.url ?? ''}`));
  return [...new Set(out)];
}
/**
 * Whether a record is held back, and why. A removed biography is a person: the number refuses, and a name alone holds the record for a person to
 * look at, because a name is not a person. Pure.
 */
export function privateHit(r: Asked, l: PrivateLists, person = Boolean(r.id?.startsWith('person/'))): { why: PrivateWhy; item: string } | undefined {
  const all = numbersOf(r);
  const tied = all.find((q) => l.tied.has(q));
  if (tied) return { why: 'tied by a link', item: tied };
  const office = all.find((q) => l.office.has(q));
  if (office) return { why: 'an office only', item: office };
  if (!person) return undefined;
  const removed = all.find((q) => l.removed.has(q));
  if (removed) return { why: 'a removed biography', item: removed };
  if (l.names.size && [r.label, ...(r.names ?? []).map((n) => n.t)].some((n) => n && l.names.has(nameKey(n)))) return { why: 'the name of a removed biography', item: r.id ?? '' };
  return undefined;
}
