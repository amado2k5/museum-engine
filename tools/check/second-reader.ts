// check:second-reader. A page under an editorial frame is built only when two readers have read its text as it is today: a line of
// content/reviews/pages.json names them, holds the five answers of docs/engineering/08-editorial-method.md (section 9), and the hash
// of the text that was read. A page without such a line is left out of the build and of every list, index and file of it
// (site/lib/store.ts), which is no fault while the museum is built; the launch check of the same name asks for each. A line that
// is stale, broken or of a page without a frame is a fault at once.
//
// The text to read, with its hash: node tools/check/second-reader.ts <id>
import { PAGE_REVIEWS, pageHash, pageText, perspectives, readPageReviews, textOf, unreadPages, type Unread } from '../../site/lib/frames.ts';
import { loadStories, storyRecord } from '../../site/lib/story.ts';
import { readLinks } from '../ingest/lib/pictures.ts';
import type { Rec } from '../ingest/lib/types.ts';
import { records, type Check, type Problem } from './lib.ts';

/** The records and stories that stand under a frame and exist, as their files have them. */
export function framedRecords(): Map<string, Rec> {
  const ids = new Set(Object.keys(perspectives().frames));
  const out = new Map<string, Rec>();
  if (!ids.size) return out;
  for (const { rec } of records([...new Set([...ids].map((id) => id.slice(0, id.indexOf('/'))))])) if (ids.has(rec.id)) out.set(rec.id, rec);
  for (const s of loadStories()) if (ids.has(`story/${s.slug}`)) out.set(`story/${s.slug}`, storyRecord(s, () => true));
  return out;
}

/** The framed pages that the build leaves out, each with the reason. */
export function waitingPages(): Map<string, Unread> {
  const recs = framedRecords();
  return recs.size ? unreadPages((id) => recs.get(id), readLinks) : new Map();
}

/** What is wrong with the lines themselves. `framed` are the ids under a frame. Pure. */
export function lineProblems(read: ReturnType<typeof readPageReviews>, framed: ReadonlySet<string>, waiting: ReadonlyMap<string, Unread>): string[] {
  return [...read.problems, ...read.entries.flatMap(({ id }) => (!framed.has(id) ? [`${id} is read, and no frame of schema/perspectives.json names it`]
    : waiting.get(id) === 'changed' ? [`${id}: the line is stale: the text of the page is another one than the text that was read, so the page is left out of the build until it is read again`] : []))];
}

export const secondReaderCheck: Check = {
  name: 'second-reader',
  about: `every line of ${PAGE_REVIEWS} is of a framed page, names two readers and their answers, and holds the hash of the text of today`,
  run() {
    const recs = framedRecords();
    const waiting = waitingPages();
    secondReaderCheck.note = recs.size ? `${recs.size - waiting.size} of ${recs.size} framed pages are read${waiting.size ? `; left out of the build: ${[...waiting.keys()].join(', ')}` : ''}` : 'no page under a frame';
    return lineProblems(readPageReviews(), new Set(recs.keys()), waiting).map((message) => ({ file: PAGE_REVIEWS, message }));
  },
};

export const secondReaderLaunchCheck: Check = {
  name: 'second-reader',
  about: 'every page under a frame has been read by a second reader and is in the build',
  run: (): Problem[] => [...waitingPages()].map(([id, why]) => ({ file: PAGE_REVIEWS, message: `${id} stands under a frame and is not in the museum: ${why === 'unread' ? 'no second reader has read it' : 'its text changed after it was read'}` })),
};

if (import.meta.main) {
  await import('../safety/guard.ts');
  const id = process.argv[2] ?? '';
  const rec = framedRecords().get(id);
  if (!rec) { console.error('Name a record or a story that stands under a frame: node tools/check/second-reader.ts <id>'); process.exit(2); }
  const text = pageText(rec, textOf(id), readLinks());
  console.log(`${text}\n\nsaw: ${pageHash(text)}`);
}
