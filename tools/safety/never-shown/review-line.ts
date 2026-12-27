// A line by which a reader lets a picture through that a rule of care holds back. One reader looks at the file and says what it shows; a second
// reader, somebody else, looks again. Three lists hold such lines, and all are read here in one way:
//
//   content/reviews/media.json      { "id": "media/…", "reader", "date", "reason", "saw", "second": { "reader", "date" } }
//   schema/no-depiction.json        "cleared": the same, for a person who only bears such a name or such a word
//   schema/media-review/*.json      "clear": id, flag, why (the reason), and reader, date, saw, second; "seen": id, by, at, says, and saw, second
//
// `saw` is the SHA-256 of the file that the reader looked at: one of the files of the picture in derived/media/, or a list with one for each
// picture where the line stands for a person or an object. A picture whose bytes change has another hash, and needs a new look.
export type Second = { reader: string; date: string };
export type ReviewLine = { id: string; reader: string; date: string; reason: string; saw: string | string[]; second: Second };

const SHA = /^[0-9a-f]{64}$/;
export const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
const plain = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** A name, or a model with its version: three letters or more, and not one letter again and again. */
export const isReader = (v: unknown): v is string => typeof v === 'string' && (v.match(/\p{L}/gu) ?? []).length >= 3 && new Set((v.match(/\p{L}/gu) ?? []).map((c) => c.toLowerCase())).size >= 2;
/**
 * True when two names are one reader: after folding case, spaces and punctuation, one holds the other. "Test Agent" and "Test Agent, second pass"
 * are one reader, and so are a model and the same model with a longer version.
 */
export function sameReader(a: string, b: string): boolean {
  const fold = (s: string) => plain(s).replaceAll(' ', '');
  const [x, y] = [fold(a), fold(b)];
  return x === '' || y === '' || x.includes(y) || y.includes(x);
}
/** True for a name in the form of a tool of the engine ("ingest/commons", "tools/safety/pictures"), whatever role stands behind it: a tool is no reader. */
export const isTool = (name: string): boolean => /^[\w.-]+\/[\w./-]+$/.test(name.split(',')[0]!.trim());
/** The role of a name: what stands behind its first comma, with three letters or more ("reader A" of "Claude Opus 5.6, reader A"). */
export const roleOf = (name: string): string | undefined => { const role = /,(.*)$/s.exec(name)?.[1]!.trim(); return role && (role.match(/\p{L}/gu) ?? []).length >= 3 ? role : undefined; };
/**
 * The name of who wrote a text or a record, as it is compared with a reader: a name is a model and its role, so a name without a role gets the one that it had
 * ("Claude Opus 5.6" is "Claude Opus 5.6, writer"). Another agent of the same model, with the role of a reader, is then somebody else, and the bare name of the
 * model is still the writer. A tool has no role.
 */
export const authorName = (name: string, role: 'writer' | 'reviser' = 'writer'): string => (!name.trim() || isTool(name) || roleOf(name) ? name : `${name.trim()}, ${role}`);
/** Why a name cannot stand as a reader of a page or a picture, or nothing: it must say the role behind a comma, and a writer or a reviser is no reader. */
export function roleFault(name: unknown, key: string): string | undefined {
  const role = typeof name === 'string' ? roleOf(name) : undefined;
  return role && !/(?:^| )(?:writer|reviser)(?: |$)/.test(plain(role)) ? undefined : `"${key}" must be a name and its role behind a comma, such as "Claude Opus 5.6, reader A"; "writer" and "reviser" are no roles of a reader`;
}
/** A reason: 30 characters, five words, and not one word again and again. */
export function isReason(v: unknown): v is string {
  if (typeof v !== 'string' || v.trim().length < 30) return false;
  const words = plain(v).split(' ').filter(Boolean);
  return words.length >= 5 && new Set(words).size >= 4;
}
export const sawOf = (saw: unknown): string[] => (Array.isArray(saw) ? saw : [saw]).filter((x): x is string => typeof x === 'string');

/** What is wrong with one line by itself, in words. `saw` may wait where there is no file yet (`noFile`). Pure. */
export function lineFaults(line: { reader?: unknown; date?: unknown; reason?: unknown; saw?: unknown; second?: unknown }, noFile = false): string[] {
  const out: string[] = [];
  if (!isReader(line.reader)) out.push('"reader" must name who looked: a person, or a model with its version');
  if (!isDay(line.date)) out.push('"date" must be a day (2026-12-26)');
  if (!isReason(line.reason)) out.push('"reason" must say what the picture shows and why it may be shown, in 30 characters and five words or more');
  const saw = sawOf(line.saw);
  if (!(noFile && line.saw === undefined) && (!saw.length || !saw.every((h) => SHA.test(h)) || (Array.isArray(line.saw) && saw.length !== line.saw.length))) out.push('"saw" must be the SHA-256 of the file that the reader looked at');
  const second = line.second as Partial<Second> | null | undefined;
  if (!second || typeof second !== 'object' || !isReader(second.reader) || !isDay(second.date)) out.push('"second" must name a second reader and the day of the second look');
  else {
    if (typeof line.reader === 'string' && sameReader(second.reader, line.reader)) out.push('"second" must be another reader than the first: after folding case, spaces and punctuation, neither name may hold the other');
    if (isDay(line.date) && second.date < line.date) out.push('the second look is dated before the first');
  }
  return out;
}

/** The fault of a line whose picture has no file yet. */
export const NO_FILE = 'the picture has no file in derived/media/, so nobody can compare what the reader saw';
/** The pictures of a line, each with the hashes of its published files. A picture without a file has an empty list. */
export type Files = (id: string) => readonly (readonly string[])[];
/**
 * What is wrong with the lines of one list against the files and against each other. `shows` names what a picture is a picture of: two lines may have
 * one reason only where both name one building or one object. Returns the faults of each line, in the order of the lines. Pure.
 */
export function listFaults(lines: readonly ReviewLine[], files: Files, shows: (id: string) => readonly string[]): string[][] {
  const first = new Map<string, ReviewLine[]>();
  return lines.map((l) => {
    const out: string[] = [];
    const saw = new Set(sawOf(l.saw));
    for (const hashes of files(l.id)) {
      if (!hashes.length) out.push(NO_FILE);
      else if (!hashes.some((h) => saw.has(h))) out.push('"saw" is the hash of no file of the picture: the file has changed since the look, or the reader looked at another one; it needs a new review');
    }
    const key = plain(l.reason);
    const mine = new Set(shows(l.id));
    const twin = (first.get(key) ?? []).find((o) => !shows(o.id).some((x) => mine.has(x)));
    if (twin) out.push(`"reason" is the same text as the one of ${twin.id}, and the two show different things`);
    first.set(key, [...(first.get(key) ?? []), l]);
    return [...new Set(out)];
  });
}
