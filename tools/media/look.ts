// The looking copies of the pictures that wait for a person before the museum makes a record of them (contracts/commons.md, section 8): for every line of
// ingest/reports/commons-queue.jsonl the files that tools/media/derive.ts would make, in `$MUSEUM_WORK/look/`, outside the repository. The SHA-256 of the widest one goes into the
// line as `saw`: a reader copies it into the review list, and it is the hash of the file that the museum shows after the import. Nothing goes to a server.
//
//   node tools/media/look.ts                       every line of the queue
//   node tools/media/look.ts --group C,D           only the pictures of these groups
//   node tools/media/look.ts --set <set>,<set>     only the pictures of these sets
//   node tools/media/look.ts --raw <folder>        the harvest, in the place of "raw" in museum.json
//
// A copy that is there stays. A picture whose original is away is counted and stays without `saw`.
import '../lib/raw-flag.ts';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import type { QueueRow } from '../ingest/commons.ts';
import { REPORTS } from '../ingest/lib/harvest.ts';
import { readJsonl } from '../ingest/lib/jsonl.ts';
import { readChecked } from '../ingest/lib/manifest.ts';
import { pictureFile } from '../ingest/lib/picture.ts';
import { outsideRepository } from '../ingest/lib/reports.ts';
import { RAW, WORK } from '../lib/paths.ts';
import { FORMAT } from './lib/format.ts';
import { writeWidth } from './lib/make.ts';
import { fileKey } from './lib/widths.ts';

const ARGS = process.argv.slice(2);
function wanted(flag: string): Set<string> | undefined {
  const i = ARGS.indexOf(flag);
  if (i < 0) return undefined;
  const names = (ARGS.splice(i, 2)[1] ?? '').split(',').filter(Boolean);
  if (!names.length) throw new Error(`${flag} takes names with commas between them`);
  return new Set(names);
}
const groups = wanted('--group'), sets = wanted('--set');
if (ARGS.length) { console.error(`look: no such argument: ${ARGS.join(' ')}`); process.exit(2); }

const FILE = join(REPORTS, 'commons-queue.jsonl');
if (!existsSync(FILE)) { console.error(`${FILE} is not there: "museum ingest commons" writes it`); process.exit(1); }
const LOOK = join(WORK, 'look');
mkdirSync(LOOK, { recursive: true });
outsideRepository(join(LOOK, 'x'));
sharp.concurrency(1);
sharp.cache(false);

const rows = [...readJsonl<QueueRow>(FILE)];
const save = () => writeFileSync(FILE, rows.map((r) => `${JSON.stringify(r)}\n`).join(''));
let made = 0, there = 0, away = 0, done = 0;
for (const row of rows) {
  if ((groups && !row.group.some((g) => groups.has(g))) || (sets && !sets.has(row.set))) continue;
  try {
    // The name of a copy holds the hash of its original: another original is another copy.
    const base = `${row.id.slice('media/'.length)}-${row.sha256.slice(0, 12)}`;
    const note = join(LOOK, `${base}.txt`);
    const noted = existsSync(note) ? readFileSync(note, 'utf8').trim() : undefined;
    if (noted && existsSync(join(LOOK, noted)) && statSync(join(LOOK, noted)).size) { row.saw = hashOf(join(LOOK, noted)); there++; continue; }
    const input = readChecked(RAW, row.original, { sha256: row.sha256 });
    const got = await pictureFile(row.id, input);
    if ('why' in got) { away++; console.error(`look: ${row.id}: ${got.why}`); continue; }
    const files = got.file.w.map((w) => ({ w, name: fileKey(base, w, FORMAT) }));
    for (const f of files) await writeWidth(input, f.w, join(LOOK, f.name));
    const widest = files.reduce((a, b) => (b.w > a.w ? b : a)).name;
    writeFileSync(note, `${widest}\n`);
    row.saw = hashOf(join(LOOK, widest));
    made++;
  } catch (e) { away++; console.error(`look: ${row.id}: ${(e as Error).message.split('\n')[0]}`); }
  // The hashes that are known are kept when the run is stopped.
  if (++done % 100 === 0) { save(); console.error(`look: ${done} pictures read`); }
}
save();
console.log(`look: ${made} pictures made, ${there} were there, ${away} without a copy. The copies are in ${LOOK}, and "saw" stands in ${FILE}`);

function hashOf(file: string): string { return createHash('sha256').update(readFileSync(file)).digest('hex'); }
