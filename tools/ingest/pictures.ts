// The linker of the pictures (contracts/commons.md, section 6): which picture of data/media/ belongs to which record. It runs after an import, reads `data/`, and writes
// derived/pictures/<class>.jsonl. A picture belongs to a record by the record's image statement (P18), by the file's own statement "depicts" (P180), or by a person's row in
// schema/picture-links.json, and by nothing else. A category is no such statement: a picture that only shares the Commons category of a record goes into
// ingest/reports/commons-category.jsonl, for a person.
//
//   node tools/ingest/pictures.ts            writes the links and the list
//   node tools/ingest/pictures.ts --plan     prints the counts and writes nothing
import '../safety/guard.ts';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../lib/paths.ts';
import { museumRule, mustRead } from '../safety/pictures/read.ts';
import { isNeverFlag } from '../safety/pictures/rule.ts';
import { REPORTS } from './lib/harvest.ts';
import { classOf, commonsName, HAND_ONLY, LINK_CLASSES, LINK_DIR, linkLine, linkPictures, readAdded, readLeads, readRefused, type Picture } from './lib/pictures.ts';
import { loadTargets, records } from './lib/picture-targets.ts';
import { safeRow } from './lib/reports.ts';
import type { Rec } from './lib/types.ts';

export type CategoryRow = { id: string; category: string; record: string; title: string; page: string };

const ARGS = process.argv.slice(2);
const PLAN = ARGS.includes('--plan');
if (ARGS.some((a) => a !== '--plan')) { console.error('pictures: the one argument is --plan'); process.exit(2); }

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const pictures: Picture[] = [], others: Picture[] = [];
const pages = new Map<string, string>();
for (const r of records('media') as Generator<Rec>) {
  // A film, a sound and a model have their own places on a page; a picture without a file has nothing to show.
  if (!r.file || r.play) continue;
  const p = { flags: r.flags ?? [], pixels: (r.file.ow ?? 0) * (r.file.oh ?? 0), id: r.id };
  const title = r.src.find((s) => s.id === 'source/wikimedia-commons')?.loc;
  if (!title || !r.id.startsWith('media/commons-')) { others.push({ ...p, titles: [], categories: [] }); continue; }
  pictures.push({ ...p, titles: [title.replace(/^File:/, '')], categories: strings(r.x?.categories), depicts: strings(r.x?.depicts) });
  pages.set(r.id, r.page ?? '');
}
const added = readAdded(), leads = readLeads(), refused = readRefused();
const { rule } = mustRead(museumRule());
const all = loadTargets(new Set([...added, ...leads, ...refused].map((e) => e.id)));
const isNever = (t: { id: string; flags: string[] }): boolean => Boolean(rule.closed(t.id)) || t.flags.some(isNeverFlag);
// A category links nothing. For a record that is never shown it stays, because there it keeps a picture away from every page.
const targets = all.map((t) => (isNever(t) ? t : { ...t, commonscat: undefined }));
const { links, stats, left } = linkPictures(pictures, targets, refused, leads, [], added, others, rule);

const linked = new Set(links.flatMap((l) => l.img.map((m) => `${l.id} ${m}`)));
const not = new Set(refused.map((r) => `${r.id} ${r.img ?? commonsName(r.cat!)}`));
const byCategory = new Map<string, string[]>();
for (const t of all) if (t.commonscat && !isNever(t) && !HAND_ONLY.includes(t.cls)) byCategory.set(commonsName(t.commonscat), [...(byCategory.get(commonsName(t.commonscat)) ?? []), t.id]);
const list: CategoryRow[] = [];
for (const p of pictures) for (const category of p.categories) for (const record of byCategory.get(commonsName(category)) ?? []) {
  if (linked.has(`${record} ${p.id}`) || not.has(`${record} ${p.id}`) || not.has(`${record} ${commonsName(category)}`)) continue;
  list.push({ id: p.id, category, record, title: p.titles[0]!, page: pages.get(p.id)! });
}
list.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : a.record < b.record ? -1 : 1));

if (!PLAN) {
  const dir = join(ROOT, LINK_DIR);
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir)) if (f.endsWith('.jsonl') && !links.some((l) => `${classOf(l.id)}.jsonl` === f)) rmSync(join(dir, f));
  for (const cls of LINK_CLASSES) {
    const of = links.filter((l) => classOf(l.id) === cls);
    if (of.length) writeFileSync(join(dir, `${cls}.jsonl`), of.map((l) => `${linkLine(l)}\n`).join(''));
  }
  // A row that the content-safety rule catches is left out as a whole.
  const rows = list.map((r) => JSON.stringify(r)).filter((text) => { let caught = false; safeRow(text, 'commons-category.jsonl', () => { caught = true; }); return !caught; });
  const file = join(REPORTS, 'commons-category.jsonl');
  if (rows.length || existsSync(file)) { mkdirSync(REPORTS, { recursive: true }); writeFileSync(file, rows.map((r) => `${r}\n`).join('')); }
}
console.log(`pictures: ${pictures.length} of Commons and ${others.length} of other sources, ${links.length} records with pictures, ${list.length} rows for a person (commons-category.jsonl)`);
for (const [what, n] of Object.entries(stats).sort(([a], [b]) => (a < b ? -1 : 1))) console.log(`  ${n}  ${what}`);
for (const l of left) console.log(`  left  ${l.id}: ${l.why}`);
if (PLAN) console.log('This was a plan: nothing was written.');
