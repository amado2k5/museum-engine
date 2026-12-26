// check:safety, the hard block (tools/safety/blocked.ts). It reads every text that a museum publishes or keeps: every string
// of every record, all prose, page sources and code comments of the folders below, museum.json, and the names of the files.
//
// A failure says the file, the line and the NUMBER of the entry in the list. It never says the name, and it never repeats the
// text: the output of a check is public, and the rule holds for it too.
import { findBlocked } from '../safety/blocked.ts';
import { lineAt } from '../safety/normalise.ts';
import { isText, read, trackedFiles, type Check, type Problem } from './lib.ts';

/** The files that hold the patterns, or test them. No other file is exempt. */
export const SAFETY_EXEMPT: ReadonlySet<string> = new Set(['tools/safety/blocked.ts', 'tests/safety.test.ts']);
/** What is read: whole folders, and museum.json. */
export const SAFETY_FOLDERS: readonly string[] = ['data/', 'content/', 'site/', 'schema/', 'docs/', 'changelog.d/', 'workers/'];
export const isScanned = (file: string): boolean => !SAFETY_EXEMPT.has(file) && (file === 'museum.json' || SAFETY_FOLDERS.some((f) => file.startsWith(f)));

const say = (entry: number) => `content-safety: blocked entry ${entry}`;

/** Every string in a JSON value, the keys included. */
export function stringsOf(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const v of value) stringsOf(v, out);
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) { out.push(k); stringsOf(v, out); }
  return out;
}

/** The entries that the strings of a JSON value name. The empty line between two strings keeps a name from running over both. */
function entriesOf(value: unknown): number[] {
  return findBlocked(stringsOf(value).join('\n\n')).map((h) => h.entry);
}

/** The entries that one file names, each with the line where its first match starts. Pure. */
export function blockedIn(file: string, text: string): { line: number; entry: number }[] {
  if (file.endsWith('.jsonl')) {
    return text.split('\n').flatMap((line, i) => {
      if (!line.trim()) return [];
      let value: unknown;
      try { value = JSON.parse(line); } catch { value = line; }
      return entriesOf(value).map((entry) => ({ line: i + 1, entry }));
    });
  }
  const found = new Map(findBlocked(text).map((h) => [h.entry, lineAt(text, h.at)]));
  if (file.endsWith('.json')) {
    // As written, a line break or an Arabic letter of a JSON file can be an escape. The values are read too.
    let value: unknown;
    try { value = JSON.parse(text); } catch { value = undefined; }
    for (const s of value === undefined ? [] : new Set(stringsOf(value))) for (const { entry } of findBlocked(s)) {
      if (!found.has(entry)) found.set(entry, lineAt(text, Math.max(0, text.indexOf(JSON.stringify(s)))));
    }
  }
  return [...found].map(([entry, line]) => ({ line, entry })).sort((a, b) => a.line - b.line || a.entry - b.entry);
}

/** The problems of a list of files. `textOf` gives the text of a file, or nothing for a file that holds none. Pure. */
export function safetyProblems(files: readonly string[], textOf: (file: string) => string | undefined): Problem[] {
  const problems: Problem[] = [];
  files.forEach((file, i) => {
    if (!isScanned(file)) return;
    const inName = findBlocked(file);
    // A file whose own name is blocked is named by its folder and its place in the list of git.
    const shown = inName.length ? `${file.split('/')[0]}/ (file ${i + 1} of the sorted list of git ls-files)` : file;
    for (const { entry } of inName) problems.push({ file: shown, message: `${say(entry)}, in the name of the file` });
    const text = textOf(file);
    if (text !== undefined) for (const { line, entry } of blockedIn(file, text)) problems.push({ file: shown, line, message: say(entry) });
  });
  return problems;
}

export const safetyCheck: Check = {
  name: 'safety',
  about: 'no record, prose file, page source, address or file name names a listed organisation (the content-safety rule)',
  run: () => safetyProblems(trackedFiles(), (file) => (isText(file) ? read(file).toString('utf8') : undefined)),
};
