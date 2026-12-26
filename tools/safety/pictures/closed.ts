// Which records are never shown in a picture. The rule follows the flag and the marks, not the class: a person, an object, an event or a topic that
// carries a never-shown flag closes every picture of it, and a person is closed by what the sources say even where the flag was lost. Pure functions.
import { holyWords } from '../../check/depiction-words.ts';
import { listedByHand, personMark, type Marks } from '../../ingest/lib/no-depiction.ts';
import type { Rec } from '../../ingest/lib/types.ts';
import { listedAs, type NameIndex } from '../never-shown/names.ts';
import { lineFaults, sameReader, type ReviewLine } from '../never-shown/review-line.ts';

/** The flags that mean "never shown". On a record that is no picture they close every picture of it. */
export const NEVER_FLAGS: readonly string[] = ['no-depiction', 'prophet-depiction', 'modern-dead'];
/** The protective flags: the lock holds them (flags-lock.ts), and none leaves a record without two readers. */
export const PROTECTIVE_FLAGS: readonly string[] = ['prophet-depiction', 'no-depiction', 'human-remains', 'contested', 'modern-dead', 'image-withheld'];

export type Subject = Pick<Rec, 'id' | 'label'> & Partial<Pick<Rec, 'kind' | 'desc' | 'names' | 'facts' | 'flags' | 'ext' | 'rel' | 'start' | 'end' | 'x'>>;
export type Lists = { marks: Pick<Marks, 'wikidata' | 'records' | 'entities'> & Partial<Pick<Marks, 'im'>>; names: NameIndex };
/** Why a record is closed, and the flag that it should carry and does not. */
/** `quiet`: the record is never shown itself (a person, or any record with `no-depiction`): its page names no picture and prints no notice. Without it the record is an object that bears such a picture: its page says why no picture is there. */
export type Closed = { says: string; owes?: string; quiet?: true };

/** The ids by which islam.museum names the groups of the Companions and of the household, where the museum's list has none. */
const GROUPS = ['group/sahaba', 'group/muhajirun', 'group/ansar', 'group/ahl-al-bayt', 'group/mothers-of-the-believers'];
const closedGroups = (marks: Lists['marks']): readonly string[] => [...new Set([...GROUPS, ...(marks.im?.member_of ?? [])])];

/**
 * Why a person is on a list of the engine, by an identifier or by a whole name: the frozen list of names (schema/never-shown-names.json) and the hand
 * lists of schema/no-depiction.json. Nobody of these lists is cleared by a museum. Pure.
 */
export function onEngineList(r: Subject, { marks, names }: Lists): string | undefined {
  const listed = listedAs(r, names);
  if (listed) return listed;
  return listedByHand(r as Rec, marks);
}

/**
 * The persons whom a line under "cleared" of schema/no-depiction.json frees before the hash is compared (at the gate, where the record is being
 * written): the line has the right shape, the person is on no list of the engine, and neither reader wrote the record. The check `depiction` and the
 * build ask more: the record must exist and the line must hold its hash (read.ts). Pure.
 */
export function clearedBefore(lines: readonly (Partial<ReviewLine> & { id: string })[] | undefined, get: (id: string) => (Subject & { prov?: { by?: string } }) | undefined, lists: Lists): Set<string> {
  const out = new Set<string>();
  for (const l of lines ?? []) {
    const rec = get(l.id);
    if (!l.id.startsWith('person/') || lineFaults(l, true).length || (rec && onEngineList(rec, lists))) continue;
    const by = rec?.prov?.by;
    if (by && [l.reader as string, (l.second as { reader: string }).reader].some((who) => sameReader(who, by))) continue;
    out.add(l.id);
  }
  return out;
}

/** Why a group is the group of the Companions or of the household: by its id, by its id at islam.museum, or by its own name. */
function companionGroup(g: Subject | undefined, id: string, marks: Lists['marks']): string | undefined {
  const ids = closedGroups(marks);
  if (ids.includes(id)) return id;
  const im = g?.ext?.im;
  if (im && ids.includes(im)) return `${id} (${im} at islam.museum)`;
  for (const name of g ? [g.label, ...(g.names ?? []).map((n) => n.t)] : []) if (name && holyWords(name, 'text')) return `${id} ("${name}")`;
  return undefined;
}

/**
 * Why a person is never shown by marks that are not the flag: a list of the engine, a statement of the source (an occupation, an office), the words of
 * the label and the line, or membership in the group of the Companions. `byId` finds the group. Pure.
 */
export function personClosed(r: Subject, lists: Lists, byId: (id: string) => Subject | undefined = () => undefined): string | undefined {
  const listed = onEngineList(r, lists);
  if (listed) return listed;
  const mark = personMark(r as Rec, lists.marks);
  if (mark) return mark;
  for (const e of r.rel ?? []) {
    if (e[0] !== 'member_of') continue;
    const group = companionGroup(byId(e[1]), e[1], lists.marks);
    if (group) return `it is a member of ${group}, the Companions or the household of the Prophet`;
  }
  return undefined;
}

/**
 * Every record that is never shown, by id, with the reason: by its flag, a person also by the lists and by membership, and the groups of the Companions
 * and of the household themselves (by their ids also where the museum holds no such record). A media record is not here: the rule judges each picture by
 * itself. `clearedPeople` holds the persons whom a sound line under "cleared" of schema/no-depiction.json clears; it frees nobody of a list of the
 * engine. Pure.
 */
export function closedRecords(recs: readonly Subject[], lists: Lists, clearedPeople: ReadonlySet<string> = new Set()): Map<string, Closed> {
  const byId = new Map(recs.map((r) => [r.id, r]));
  const group: Closed = { says: 'the Companions or the household of the Prophet, who are never shown', quiet: true };
  const out = new Map<string, Closed>(closedGroups(lists.marks).map((id) => [id, group]));
  for (const r of recs) {
    if (r.id.startsWith('media/')) continue;
    const flag = NEVER_FLAGS.find((f) => r.flags?.includes(f));
    if (flag) { out.set(r.id, flag !== 'no-depiction' ? { says: `which carries the flag ${flag}` } : { says: r.id.startsWith('person/') ? 'who is never shown' : 'which is never shown (the flag no-depiction)', quiet: true }); continue; }
    if (r.id.startsWith('group/') && companionGroup(r, r.id, lists.marks)) out.set(r.id, group);
    if (!r.id.startsWith('person/')) continue;
    const listed = onEngineList(r, lists);
    const why = listed ?? (clearedPeople.has(r.id) ? undefined : personClosed(r, lists, (id) => byId.get(id)));
    if (why) out.set(r.id, { says: 'who is never shown', owes: `no-depiction: ${why}`, quiet: true });
  }
  return out;
}

/**
 * What a record shows by its own edges `depicts` and `features`. `never`: the way to a closed record, from the first record behind this one to the closed
 * one. `about`: the closed record that it, or an object or a work that it shows, is `about`, and the record that says so.
 */
export type Shows = { never?: readonly string[]; about?: { id: string; of: string } };
const SHOWING = new Set(['depicts', 'features']);

/**
 * Every record that shows a closed record, by id: the painting that `depicts` a Companion, the film that `features` one, and what shows that painting or
 * that film in turn. The two edges are followed through objects and works to the end; a place, an event or a person on the way ends the chain, because a
 * picture of a town is no picture of what happened there. The walk goes backwards from the closed records and takes each record once, so a circle ends.
 * A media record is here with its own edges. A story is not: its record holds `features` for every record that its text names, and it is a file of
 * content/ that the checks of data/ do not read. Pure.
 */
export function showsClosed(recs: readonly Subject[], closed: ReadonlyMap<string, Closed>): Map<string, Shows> {
  const shownIn = new Map<string, string[]>();
  const about: [string, string][] = [];
  for (const r of recs) if (!r.id.startsWith('story/')) for (const [edge, to] of r.rel ?? []) {
    if (SHOWING.has(edge)) shownIn.set(to, [...(shownIn.get(to) ?? []), r.id]); else if (edge === 'about' && closed.has(to)) about.push([r.id, to]);
  }
  const out = new Map<string, Shows>();
  const passes = (id: string) => id.startsWith('object/') || id.startsWith('work/');
  const never: [string, readonly string[]][] = [...closed.keys()].map((id) => [id, []]);
  for (let i = 0; i < never.length; i++) {
    const [id, way] = never[i]!;
    if (i >= closed.size && !passes(id)) continue;
    for (const by of shownIn.get(id) ?? []) if (!closed.has(by) && !out.get(by)?.never) { const trail = [id, ...way]; out.set(by, { never: trail }); never.push([by, trail]); }
  }
  const told: [string, { id: string; of: string }][] = about.map(([of, id]) => [of, { id, of }]);
  for (let i = 0; i < told.length; i++) {
    const [id, what] = told[i]!;
    if (out.get(id)?.about) continue;
    out.set(id, { ...out.get(id), about: what });
    if (passes(id)) for (const by of shownIn.get(id) ?? []) told.push([by, what]);
  }
  return out;
}
/** The words for a record that shows a closed one: "object/a, which shows work/b, which shows person/c, who is never shown". */
export const showsWords = (id: string, way: readonly string[], closed: ReadonlyMap<string, Closed>): string => `${[id, ...way].join(', which shows ')}, ${closed.get(way.at(-1)!)!.says}`;
