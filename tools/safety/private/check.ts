// `museum private:check` and the check `private-lists` (docs/engineering/03-data-and-ingest.md, section 6a). The build machine has no private list. So the
// command runs on the machine that has them: it reads every Wikidata number of the museum, says only how many stand in a list, and when that is none it writes a
// mark with one hash of the lists and one of the files. The check compares the files with the mark: a change after it asks for the command again.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isText, ROOT, trackedFiles, type Check, type Problem } from '../../check/lib.ts';
import { keepPlaces, PRIVATE_PLACES } from '../../ingest/lib/reports.ts';
import { isListed, numbersIn, readPrivateLists } from './lists.ts';

export const MARK = 'ingest/reports/private-lists.json';
const READ = /^(?:data|content|schema|ingest|site)\//;
const AGAIN = 'run `museum private:check --on <day>` on the machine that has the private lists, and commit the mark';
type Mark = { v: 1; about: string; on: string; lists: string; files: string };

/** The files that the command reads: the text files of the five folders, without the mark itself. */
export const filesRead = (): string[] => trackedFiles().filter((f) => READ.test(f) && isText(f) && f !== MARK);
/** One hash over files. The mark stands on it, so a file more, less or changed makes the mark old. */
export function hashOfFiles(files: readonly string[]): string {
  const h = createHash('sha256');
  for (const f of files) { const b = readFileSync(join(ROOT, f)); h.update(`${f}\n${b.length}\n`).update(b); }
  return h.digest('hex');
}
const readMark = (): Partial<Mark> | undefined => {
  if (!existsSync(join(ROOT, MARK))) return undefined;
  try { return JSON.parse(readFileSync(join(ROOT, MARK), 'utf8')) as Partial<Mark>; } catch { return {}; }
};

/** Runs the command. Returns the exit code. It prints how many, and never which: where they stand is written outside every repository. */
export function privateCheck({ on, say = console.log }: { on?: string; say?: (line: string) => void } = {}): number {
  const lists = readPrivateLists();
  const files = filesRead();
  const found = new Set<string>();
  const places: { file: string; line: number; item: string }[] = [];
  for (const file of files) readFileSync(join(ROOT, file), 'utf8').split('\n').forEach((text, i) => { for (const q of numbersIn(text)) if (isListed(q, lists)) { found.add(q); places.push({ file, line: i + 1, item: q }); } });
  // The name of a file can hold a number too.
  for (const file of files) for (const q of numbersIn(file)) if (isListed(q, lists)) { found.add(q); places.push({ file, line: 0, item: q }); }
  if (found.size) {
    say(`${found.size} Wikidata number(s) of this museum stand in a private list. No mark is written.`);
    say(keepPlaces(places) ? `Where they stand: ${PRIVATE_PLACES} (outside every repository; copy nothing of it into one).` : 'Where they stand could be kept nowhere: name a work folder outside every repository (MUSEUM_WORK).');
    return 1;
  }
  const hash = hashOfFiles(files);
  const was = readMark();
  if (was?.v === 1 && was.files === hash && was.lists === lists.hash && was.on) { say(`0 Wikidata numbers of this museum stand in a private list; the mark of ${was.on} is true.`); return 0; }
  if (!on || !/^\d{4}-\d\d-\d\d$/.test(on) || Number.isNaN(Date.parse(on)) || new Date(on).toISOString().slice(0, 10) !== on) throw new Error('0 Wikidata numbers of this museum stand in a private list. The mark names the day: say which (--on 2026-12-27)');
  mkdirSync(dirname(join(ROOT, MARK)), { recursive: true });
  const mark: Mark = { v: 1, about: 'No Wikidata number of this museum stands in a private list (docs/engineering/03-data-and-ingest.md, section 6a). Written by "museum private:check"; never by hand.', on, lists: lists.hash, files: hash };
  writeFileSync(join(ROOT, MARK), JSON.stringify(mark, null, 1) + '\n');
  say(`0 Wikidata numbers of this museum stand in a private list. Written: ${MARK}`);
  return 0;
}

/** What is wrong with the mark. The check runs where no list is, so it asks the files alone. Pure. */
export function markFaults(mark: Partial<Mark> | undefined, files: string): string[] {
  if (!mark) return [`the mark is missing: nobody asked the private lists yet; ${AGAIN}`];
  if (mark.v !== 1 || !/^\d{4}-\d\d-\d\d$/.test(mark.on ?? '') || ![mark.lists, mark.files].every((x) => /^[0-9a-f]{64}$/.test(x ?? ''))) return [`the mark is not one that the command writes; ${AGAIN}`];
  return mark.files === files ? [] : [`data/, content/, schema/, ingest/ or site/ changed since the mark of ${mark.on}; ${AGAIN}`];
}
export const privateListsCheck: Check = {
  name: 'private-lists',
  about: 'the private lists of who is left out were asked for the files as they stand (museum private:check)',
  run(): Problem[] {
    const mark = readMark();
    privateListsCheck.note = mark?.on ? `asked on ${mark.on}` : undefined;
    return markFaults(mark, hashOfFiles(filesRead())).map((message) => ({ file: MARK, message }));
  },
};
