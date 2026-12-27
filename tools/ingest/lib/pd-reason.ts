// Why a picture of Wikimedia Commons is in the public domain (contracts/commons.md, section 4, rules 2 and 4). The line of the harvest says "Public domain" and
// no more; the reason stands in the names of the categories and of the templates of the file page. The two lists are the engine's own and closed: a museum has no
// file of their names, a name counts only letter for letter, and no tool adds one. Pure functions.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENGINE } from '../../lib/paths.ts';
import { rawCategories, type Sidecar } from './commons-media.ts';

type Reasons = Record<'died_100' | 'age_and_us' | 'age' | 'us' | 'released', string[]> & { government: { name: string; categories: string[] } };
type Institution = { name: string; flickr?: string[]; artist?: string[]; category?: string; credit_holds?: string };
const read = <T>(file: string): T => JSON.parse(readFileSync(join(ENGINE, 'schema', file), 'utf8')) as T;
export const PD_REASONS = read<Reasons>('pd-reasons.json');
export const INSTITUTIONS = read<Record<'public' | 'private', Institution[]>>('commons-institutions.json');

export type PdReason = { reason: 'died_100' | 'age_and_us' | 'released' | 'government'; words: string[] };
const among = (list: readonly string[]) => { const set = new Set(list); return (names: readonly string[]): string[] => names.filter((n) => set.has(n)); };
const DIED = among(PD_REASONS.died_100), BOTH = among(PD_REASONS.age_and_us), AGE = among(PD_REASONS.age), US = among(PD_REASONS.us);
const RELEASED = among(PD_REASONS.released), GOVERNMENT = among(PD_REASONS.government.categories);
const KNOWN = new Set([...PD_REASONS.died_100, ...PD_REASONS.age_and_us, ...PD_REASONS.age, ...PD_REASONS.us, ...PD_REASONS.released, ...PD_REASONS.government.categories]);

/** The first reason of the closed list that the names give, in the order of the contract, with every name of the file that belongs to it. */
export function pdReason(names: readonly string[]): PdReason | undefined {
  const all = [...new Set(names)];
  const died = DIED(all);
  if (died.length) return { reason: 'died_100', words: died };
  const both = BOTH(all);
  if (both.length) return { reason: 'age_and_us', words: both };
  const [age, us] = [new Set(AGE(all)), new Set(US(all))];
  if (age.size && us.size) return { reason: 'age_and_us', words: all.filter((n) => age.has(n) || us.has(n)) };
  const released = RELEASED(all);
  if (released.length) return { reason: 'released', words: released };
  const government = GOVERNMENT(all);
  return government.length ? { reason: 'government', words: government } : undefined;
}

/** Whether a name speaks of the photograph itself: its author or its owner released it, or a government made it. A reason of age speaks of the work that the photograph shows. */
export const releasedByName = (names: readonly string[]): boolean => RELEASED(names).length > 0 || GOVERNMENT(names).length > 0;

/** What the names of a file say that has no accepted reason: the group in which it is listed for the founder. */
export const PD_GROUPS = ['age', 'us', 'old', 'one-law', 'none'] as const;
export type PdGroup = (typeof PD_GROUPS)[number];
export function pdGroup(names: readonly string[]): PdGroup {
  if (AGE(names).length) return 'age';
  if (US(names).length) return 'us';
  if (names.some((n) => /PD[- ]old(?!-\d)/i.test(n))) return 'old';
  return names.some((n) => /^PD(?:[- ]|$)/i.test(n) || /public domain/i.test(n)) ? 'one-law' : 'none';
}

/**
 * The names in the field `templates` of a sidecar or of a line: a list, or one text with strokes. A sub-page ("PD-old-100/en") is no template of its own; the first letter
 * is a capital and "_" is a space, as Commons reads a title. Every other letter counts.
 */
export function templateNames(field: unknown): string[] {
  const all = typeof field === 'string' ? field.split('|') : Array.isArray(field) ? field.filter((x): x is string => typeof x === 'string') : [];
  return [...new Set(all.map((n) => n.replace(/_/g, ' ').trim()).filter((n) => n && !n.includes('/')).map((n) => n.charAt(0).toUpperCase() + n.slice(1)))];
}
/** The names of templates that may be a reason which the closed list lacks. They open nothing; the report counts them. Every other unknown name is a helper of the layout. */
export const unknownReasons = (templates: readonly string[]): string[] => templates.filter((n) => /^PD[- ]/.test(n) && !/-(?:text|[Ll]ayout)$/.test(n) && !KNOWN.has(n));

/**
 * Whether the harvest of a country has started, by its row in HARVEST-STATUS.md of the ground work: any state but NOT STARTED. A country without a row, or a file that is
 * not there, has not started.
 */
export function harvestStarted(status: string | undefined, slug: string): boolean {
  for (const row of (status ?? '').split('\n')) {
    const cells = row.split('|').map((c) => c.replace(/[*`]/g, '').trim());
    if (cells.length > 3 && cells[1]!.toLowerCase().replace(/\s+/g, '-') === slug) return Boolean(cells[2]) && !/^not[ -]started/i.test(cells[2]!);
  }
  return false;
}

// ── "No restrictions": the statement of a named public institution about its own collection. ──────────────

const FLICKR = 'https://www.flickr.com/commons/usage/';
const PROGRAMME = "Files from Flickr's 'The Commons'";
/** The last year of a work after which rule 4 holds no more: before 1930. */
const BEFORE = 1930;
const trim = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** Who makes the statement, in the order of the tests of the contract. */
function holder(s: Sidecar): { of: 'public' | 'private'; name: string } | undefined {
  const categories = rawCategories(s);
  const credit = trim(s.credit);
  const find = (fits: (i: Institution) => boolean | undefined): { of: 'public' | 'private'; name: string } | undefined => {
    for (const group of ['public', 'private'] as const) { const i = INSTITUTIONS[group].find(fits); if (i) return { of: group, name: i.name }; }
    return undefined;
  };
  if (trim(s.license_url) === FLICKR && categories.includes(PROGRAMME)) {
    const account = /^https?:\/\/www\.flickr\.com\/photos\/([^/]+)\//.exec(credit)?.[1];
    return account !== undefined ? find((i) => i.flickr?.includes(account)) : find((i) => i.artist?.includes(trim(s.artist)));
  }
  return find((i) => i.category !== undefined && i.credit_holds !== undefined && categories.includes(i.category) && credit.includes(i.credit_holds));
}
/** The year that counts of the field `date`, when the whole text has one of the two forms of the contract. */
export function statedYear(date: string | undefined): number | undefined {
  const text = trim((date ?? '').split('date QS:')[0]);
  const day = /^(\d{4})(?:-\d{2}(?:-\d{2})?)?(?:[ T]\d{2}:\d{2}(?::\d{2})?)?$/.exec(text);
  if (day) return Number(day[1]);
  const span = /^between (?:circa )?(\d{4}) and (?:circa )?(\d{4})$/.exec(text);
  return span && Number(span[1]) <= Number(span[2]) ? Number(span[2]) : undefined;
}
export type InstitutionReason = { name: string } | { out: 'institution' | 'private' | 'date'; name?: string };
/** Whether a file with the statement "No restrictions" counts as public domain: a public institution of the closed list says it of its own collection, and the sidecar dates the work before 1930. */
export function institutionReason(s: Sidecar): InstitutionReason {
  const who = holder(s);
  if (!who) return { out: 'institution' };
  if (who.of === 'private') return { out: 'private', name: who.name };
  const year = statedYear(s.date);
  return year !== undefined && year < BEFORE ? { name: who.name } : { out: 'date', name: who.name };
}
