// Two museums can share a person without sharing a name or an address.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../safety/guard.ts';
import { findBlocked } from '../safety/blocked.ts';
import { privateHit, readPrivateLists, privateFolder } from '../safety/private/lists.ts';
import { readJsonl } from '../ingest/lib/jsonl.ts';
import type { Rec } from '../ingest/lib/types.ts';
import type { Subject, Subjects } from '../check/museum.ts';

type Museum = { slug: string; records: Rec[] };
type Entry = { slug: string; person: Rec; count: number };
type Result = { assigned: Subject[]; doubtful: string[] };
type Withheld = (person: Rec, slug: string) => boolean;

function people(museum: Museum): Entry[] {
  const local = new Set(museum.records.filter((r) =>
    /^(place|building|state)\//.test(r.id) && !r.own && !r.facts?.some((f) => f.k === 'country')
  ).map((r) => r.id));
  return museum.records.filter((r) => r.id.startsWith('person/')).map((person) => ({
    slug: museum.slug, person, count: (person.rel ?? []).filter(([, id]) => local.has(id)).length,
  }));
}

// A missing Wikidata number can be supplied by a unique match on the islam.museum record.
// A conflicting pair of identifiers is left for a reader.
export function homes(museums: Museum[], existing: Subject[], withheld: Withheld): Result {
  const assigned: Subject[] = [], doubtful: string[] = [];
  const items = museums.flatMap(people);
  const numbers = new Map<string, Set<string>>();
  for (const { person } of items) {
    const { im, wikidata } = person.ext ?? {};
    if (!im || !wikidata) continue;
    const set = numbers.get(im) ?? new Set<string>();
    set.add(wikidata);
    numbers.set(im, set);
  }
  const groups = new Map<string, Entry[]>();
  for (const item of items) {
    const { im, wikidata } = item.person.ext ?? {};
    if (!im && !wikidata) continue;
    const matches = im ? numbers.get(im) : undefined;
    const key = wikidata ?? (matches?.size === 1 ? [...matches][0]! : im!);
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  const ids = new Set(existing.map((s) => s.id));
  const known = new Set(existing.flatMap((s) => [s.wikidata, s.im].filter(Boolean)));
  for (const [key, group] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    const slugs = [...new Set(group.map((e) => e.slug))].sort();
    if (slugs.length < 2 || group.some(({ person, slug }) => withheld(person, slug))) continue;
    const copies = new Set(group.map(({ person }) => person.ext?.im).filter(Boolean));
    const im = [...copies][0] ?? null;
    if (known.has(key) || known.has(im)) continue;
    const ranked = [...group].sort((a, b) => b.count - a.count || a.slug.localeCompare(b.slug));
    const first = ranked[0]!, second = ranked[1]!;
    const counts = group.map(({ slug, count }) => slug + ' ' + count).sort().join(', ');
    const conflict = copies.size > 1 || (im && (numbers.get(im)?.size ?? 0) > 1) || slugs.length !== group.length;
    const home = conflict ? null : im ? 'im' : first.count >= 3 && first.count > second.count ? first.slug : null;
    const person = home === 'im' ? group.find((e) => e.person.ext?.im)?.person : first.person;
    const id = im ?? person!.id;
    if (!home || ids.has(id)) {
      doubtful.push('- ' + key + ' (' + counts + ')' + (conflict || ids.has(id) ? ' — identifier conflict' : ''));
      continue;
    }
    ids.add(id);
    assigned.push({ id, label: person!.label, home, also: slugs.filter((s) => s !== home),
      why: (im ? 'a: islam.museum' : 'b: local relations') + ' (' + counts + ')',
      wikidata: key.startsWith('Q') ? key : null, im, live: false });
  }
  return { assigned, doubtful };
}

function records(root: string): Rec[] {
  const folder = join(root, 'data');
  const result: Rec[] = [];
  const legacy = join(root, 'content/records');
  if (existsSync(legacy)) {
    const names = readdirSync(legacy).sort().filter((name) => /^(person|state|building|place)[.-].*jsonl(?:\.gz)?$/.test(name));
    if (names.some((name) => name.startsWith('person.'))) {
      for (const name of names) result.push(...readJsonl<Rec>(join(legacy, name)));
      return result;
    }
  }
  for (const kind of ['person', 'place', 'building', 'state']) {
    const path = join(folder, kind);
    if (!existsSync(path)) continue;
    for (const name of readdirSync(path).sort()) if (/\.jsonl(?:\.gz)?$/.test(name)) result.push(...readJsonl<Rec>(join(path, name)));
  }
  return result;
}

export function run(roots: string[], out: string): void {
  const museums = roots.map((root) => ({ root, slug: JSON.parse(readFileSync(join(root, 'museum.json'), 'utf8')).country.slug as string, records: records(root) }));
  if (museums.length < 2 || new Set(museums.map((m) => m.slug)).size !== museums.length) throw new Error('Two different museums are required');
  if (museums.some((m) => !m.records.some((r) => r.id.startsWith('person/')))) throw new Error('Each museum needs its people records');
  const lists = new Map(museums.map(({ slug, root }) => [slug, readPrivateLists(privateFolder(), slug, root)]));
  const folder = join(out, 'registry');
  const file = join(folder, 'subjects.json');
  const table = join(folder, 'subjects.check.tsv');
  const questions = join(out, 'docs/work-orders/QUESTIONS.md');
  const subjects = JSON.parse(readFileSync(file, 'utf8')) as Subjects;
  const result = homes(museums, subjects.subjects, (p, slug) => !!privateHit(p, lists.get(slug)!) || findBlocked(JSON.stringify(p)).length > 0);
  if (result.assigned.some((s) => !/^person\/[a-z0-9-]+$/.test(s.id) || (s.wikidata && !/^Q[1-9]\d*$/.test(s.wikidata)))) {
    throw new Error('An invalid identifier prevented the registry update');
  }
  const rows = readFileSync(table, 'utf8').trimEnd().split('\n');
  const header = rows.shift()!;
  for (const item of result.assigned) rows.push([item.id, item.wikidata ?? '', '', '', item.why].join('\t'));
  subjects.subjects.push(...result.assigned);
  subjects.subjects.sort((a, b) => a.id.localeCompare(b.id));
  const body = readFileSync(questions, 'utf8');
  const heading = '## A home for a person';
  const next = result.doubtful.length ? heading + '\n\n' + result.doubtful.join('\n') + '\n' : '';
  const note = body.includes(heading) ? body.replace(/## A home for a person\n[\s\S]*?(?=\n## |$)/, next) : next ? body.trimEnd() + '\n\n' + next : body;
  if (result.assigned.length) {
    writeFileSync(file, JSON.stringify(subjects, null, 1) + '\n');
    writeFileSync(table, [header, ...rows.sort()].join('\n') + '\n');
  }
  if (body !== note) writeFileSync(questions, note);
  console.log(result.assigned.length + ' assigned, ' + result.doubtful.length + ' doubtful');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2), fileURLToPath(new URL('../..', import.meta.url)));
}
