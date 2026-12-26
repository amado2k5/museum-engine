// check:second-reader. A page under an editorial frame, and a tension card, is in the museum only when two readers have read its text as it is today: a
// line of content/reviews/pages.json names them, holds the five answers of docs/engineering/08-editorial-method.md (section 9) from the closed list of
// schema/perspectives.json, a note on the sources that they opened, and the hash of the text that was read. What has no such line is left out of the
// build and of every list, index and file of it (site/lib/store.ts), which is no fault while the museum is built; the launch check of the same name asks
// for each. A line that is stale, broken or of a page without a frame is a fault at once. A program cannot prove that somebody read.
//
// The text to read, with its hash: node tools/check/second-reader.ts <id of the record or the story, or tension/<slug>>
import { around, cardId, cardText, PAGE_REVIEWS, pageHash, pageText, perspectives, readPageReviews, tensions, textOf, unreadPages, waitingCards, type Unread } from '../../site/lib/frames.ts';
import { loadStories, storyRecord } from '../../site/lib/story.ts';
import { readLinks } from '../ingest/lib/pictures.ts';
import type { Rec } from '../ingest/lib/types.ts';
import { records, type Check, type Problem } from './lib.ts';

/** Every record and every story by its id, as the files have them. */
export function allRecords(): Map<string, Rec> {
  const out = new Map<string, Rec>();
  for (const { rec } of records()) out.set(rec.id, rec);
  for (const s of loadStories()) out.set(`story/${s.slug}`, storyRecord(s, () => true));
  return out;
}
/** The records and stories that stand under a frame and exist. */
export function framedRecords(all = allRecords()): Map<string, Rec> {
  return new Map(Object.keys(perspectives().frames).flatMap((id) => { const rec = all.get(id); return rec ? [[id, rec] as const] : []; }));
}

/** The pages that the build leaves out, each with the reason. */
export const waitingPages = (all = allRecords()): Map<string, Unread> => unreadPages(all, readLinks);
/** The stops of the roads that are not printed, because the page of the stop waits. */
export const waitingStops = (all: Iterable<Rec>, waiting: { has: (id: string) => boolean }): string[] => [...all].flatMap((r) => (r.stops ?? []).flatMap((s) => (s.id && waiting.has(s.id) ? [`${s.id} on ${r.id}`] : [])));

/** What is wrong with the lines themselves. `framed` are the ids under a frame and those of the cards. Pure. */
export function lineProblems(read: ReturnType<typeof readPageReviews>, framed: ReadonlySet<string>, waiting: ReadonlyMap<string, Unread>): string[] {
  return [...read.problems, ...read.entries.flatMap(({ id }) => (!framed.has(id) ? [`${id} is read, and no frame of schema/perspectives.json and no tension card has this id`]
    : waiting.get(id) === 'changed' ? [`${id}: the line is stale: the text of the page is another one than the text that was read, so the page is left out of the build until it is read again`] : []))];
}

export const secondReaderCheck: Check = {
  name: 'second-reader',
  about: `every line of ${PAGE_REVIEWS} is of a framed page or a tension card, names two readers, their answers and their sources, and holds the hash of the text of today`,
  run() {
    const all = allRecords();
    const framed = framedRecords(all);
    const cards = [...tensions().keys()].map(cardId);
    const pages = waitingPages(all);
    const waiting = new Map([...pages, ...waitingCards()]);
    const stops = waitingStops(all.values(), pages);
    secondReaderCheck.note = framed.size || cards.length || waiting.size ? `${framed.size} framed pages and ${cards.length} tension cards${waiting.size ? `; left out of the build: ${[...waiting.keys()].join(', ')}` : ', all read'}${stops.length ? `; stops that wait: ${stops.join(', ')}` : ''}` : 'no page under a frame';
    return lineProblems(readPageReviews(), new Set([...framed.keys(), ...cards]), waiting).map((message) => ({ file: PAGE_REVIEWS, message }));
  },
};

const WHY: Record<Unread, string> = { unframed: 'it needs a frame and has none', unread: 'no second reader has read it', changed: 'its text changed after it was read' };
export const secondReaderLaunchCheck: Check = {
  name: 'second-reader',
  about: 'every page under a frame and every tension card has been read by a second reader and is in the build',
  run: (): Problem[] => [...waitingPages(), ...waitingCards()].map(([id, why]) => ({ file: PAGE_REVIEWS, message: `${id} is not in the museum: ${WHY[why]}` })),
};

if (import.meta.main) {
  await import('../safety/guard.ts');
  const id = process.argv[2] ?? '';
  const all = allRecords();
  const rec = framedRecords(all).get(id);
  const card = [...tensions()].find(([slug]) => cardId(slug) === id);
  if (!rec && !card) { console.error('Name a record or a story that stands under a frame, or a tension card: node tools/check/second-reader.ts <id>, or tension/<slug>'); process.exit(2); }
  const text = rec ? pageText(rec, textOf(id), around(all, readLinks())) : cardText(card![0], card![1], (x) => all.get(x));
  console.log(`${text}\n\nsaw: ${pageHash(text)}`);
}
