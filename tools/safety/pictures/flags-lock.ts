// The lock of the protective flags. A protective flag (never shown, human remains, contested, the modern dead) is never removed by the side that would
// gain from its removal: an independent check does it. The lock is that check's memory.
//
//   museum flags:lock            writes schema/flags.lock.json: every record id with each protective flag that it carries. The file only grows:
//                                a pair that stood in it stays, also when the flag or the record is gone.
//   the check `flags`            (in `museum check`) fails when a flag of the lock is gone from a record that still exists, unless
//                                content/reviews/flags.json holds a line for that id and that flag: two readers who are two (lines.ts) and of whom
//                                neither wrote the record, a day, and a reason of 40 characters or more. A record that left the museum needs no line.
//                                It fails too when a record carries a protective flag that the lock does not have: the lock cannot go stale.
//   the check `flags-lock`       (in `museum check:launch`) fails while the museum has no lock.
//
//                                And it fails when the lock has lost a pair that the lock of the published version holds (the main branch as
//                                GitHub has it, or MUSEUM_BASE_REF): a line taken out of the lock by hand is found like a flag taken out by hand.
//
// A pull request shows every line that the lock gains, and every line of content/reviews/flags.json.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { records, ROOT, type Check, type Problem } from '../../check/lib.ts';
import { PROTECTIVE_FLAGS } from './closed.ts';
import { flagLineFaults, isAuthor, type FlagLine } from './lines.ts';

export const FLAGS_LOCK = 'schema/flags.lock.json';
export const FLAG_REVIEWS = 'content/reviews/flags.json';
export type FlagsLock = { v: 1; about: string; flags: Record<string, string[]> };
type Flagged = { id: string; flags?: string[]; prov?: { by?: string } };

const ABOUT = 'Written by "museum flags:lock": every record with each protective flag that it carries. The file only grows. A flag of this file leaves a record only with a line of two readers in content/reviews/flags.json.';

/** The pairs of flag and record that the records carry today. Pure. */
export function flagsNow(recs: Iterable<Flagged>): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>(PROTECTIVE_FLAGS.map((f) => [f, new Set<string>()]));
  for (const r of recs) for (const f of r.flags ?? []) out.get(f)?.add(r.id);
  return out;
}

/** The lock after the command: what it held, and what the records carry now. Pure. */
export function lockOf(recs: Iterable<Flagged>, before?: FlagsLock): FlagsLock {
  const now = flagsNow(recs);
  const flags: Record<string, string[]> = {};
  for (const f of [...PROTECTIVE_FLAGS].sort()) flags[f] = [...new Set([...(before?.flags[f] ?? []), ...now.get(f)!])].sort();
  return { v: 1, about: ABOUT, flags };
}
export const lockText = (lock: FlagsLock): string => `${JSON.stringify(lock, null, 1)}\n`;

/** Reads a lock, or says what is wrong with the file. Pure. */
export function parseLock(text: string | undefined): { lock?: FlagsLock; problems: string[] } {
  if (text === undefined) return { problems: [] };
  let value: Partial<FlagsLock> | null;
  try { value = JSON.parse(text) as Partial<FlagsLock>; } catch { return { problems: ['the file is not JSON; run "museum flags:lock"'] }; }
  const flags = value?.flags;
  if (value?.v !== 1 || !flags || typeof flags !== 'object' || !Object.values(flags).every((ids) => Array.isArray(ids) && ids.every((id) => typeof id === 'string'))) return { problems: ['the file is not { "v": 1, "about", "flags": { "<flag>": ["<record id>", …] } }; run "museum flags:lock"'] };
  const unknown = Object.keys(flags).filter((f) => !PROTECTIVE_FLAGS.includes(f));
  return { lock: value as FlagsLock, problems: unknown.map((f) => `"${f}" is no protective flag (${PROTECTIVE_FLAGS.join(', ')})`) };
}

/** Reads content/reviews/flags.json: the lines that have the right shape, and one sentence for each mistake. Pure. */
export function parseFlagLines(text: string | undefined): { lines: FlagLine[]; problems: string[] } {
  if (text === undefined) return { lines: [], problems: [] };
  let value: { v?: unknown; removed?: unknown } | null;
  try { value = JSON.parse(text) as { v?: unknown; removed?: unknown }; } catch { return { lines: [], problems: ['the file is not JSON'] }; }
  if (value?.v !== 1 || !Array.isArray(value.removed)) return { lines: [], problems: ['the file is not { "v": 1, "removed": [{ "id", "flag", "readers": [two], "date", "reason" }] }'] };
  const lines: FlagLine[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();
  (value.removed as (Record<string, unknown> | null)[]).forEach((e, i) => {
    const faults = flagLineFaults(e ?? {});
    const key = `${String(e?.id)} ${String(e?.flag)}`;
    if (!faults.length && seen.has(key)) faults.push('the line is there twice');
    seen.add(key);
    if (faults.length) problems.push(...faults.map((f) => `entry ${i + 1}${typeof e?.id === 'string' ? ` (${e.id})` : ''}: ${f}`)); else lines.push(e as unknown as FlagLine);
  });
  return { lines, problems };
}

/**
 * What the check `flags` finds. `lock` is undefined where the museum has none. Pure.
 * - a flag of the lock is gone from a record that still exists, and no sound line lets it go;
 * - a record carries a protective flag that the lock does not have;
 * - a line names a pair that the lock does not hold, or a reader who wrote the record.
 */
export function lockFaults(lock: FlagsLock | undefined, recs: Iterable<Flagged>, lines: readonly FlagLine[]): Problem[] {
  const out: Problem[] = [];
  const all = [...recs];
  const byId = new Map(all.map((r) => [r.id, r]));
  const locked = new Set(Object.entries(lock?.flags ?? {}).flatMap(([f, ids]) => ids.map((id) => `${id} ${f}`)));
  const let_go = new Set<string>();
  for (const l of lines) {
    const key = `${l.id} ${l.flag}`;
    const rec = byId.get(l.id);
    if (!locked.has(key)) { out.push({ file: FLAG_REVIEWS, message: `${l.id}: the lock does not hold the flag ${l.flag} for this record: a line lets a locked flag go, and nothing else` }); continue; }
    const own = rec && l.readers.find((who) => isAuthor(who, rec));
    if (own) { out.push({ file: FLAG_REVIEWS, message: `${l.id}: the reader "${own}" is the author or the importer of the record (${rec.prov?.by}): a protective flag is never removed by the side that would gain from it` }); continue; }
    let_go.add(key);
  }
  for (const [flag, ids] of Object.entries(lock?.flags ?? {})) for (const id of ids) {
    const rec = byId.get(id);
    // A record that left the museum altogether needs no line.
    if (!rec || rec.flags?.includes(flag) || let_go.has(`${id} ${flag}`)) continue;
    out.push({ file: FLAGS_LOCK, message: `${id} carried the protective flag ${flag}, and the flag is gone. Put it back (run the ingest tool again), or let two readers who did not write the record say in ${FLAG_REVIEWS} why it may go: { "id", "flag", "readers": [two], "date", "reason" (40 characters or more) }` });
  }
  let fresh = 0;
  let first = '';
  for (const [flag, ids] of flagsNow(all)) for (const id of [...ids].sort()) if (!locked.has(`${id} ${flag}`)) { fresh++; first ||= `${id} (${flag})`; }
  if (fresh) out.push({ file: FLAGS_LOCK, message: `${fresh} protective flags of the records are not in the lock${lock ? '' : ', and the museum has no lock'} (the first: ${first}); run "museum flags:lock"` });
  return out;
}

/**
 * What the lock of today has lost against the lock of the published version: the lock only grows, and a line taken out by hand is a fault like a flag
 * taken out by hand. Pure.
 */
export function shrunk(published: FlagsLock | undefined, lock: FlagsLock | undefined): Problem[] {
  const out: Problem[] = [];
  for (const [flag, ids] of Object.entries(published?.flags ?? {})) for (const id of ids) {
    if (!lock?.flags[flag]?.includes(id)) out.push({ file: FLAGS_LOCK, message: `${id} with the flag ${flag} stands in the lock of the published version and not in this one: the lock only grows. Run "museum flags:lock", which puts it back` });
  }
  return out;
}

const readText = (file: string): string | undefined => (existsSync(join(ROOT, file)) ? readFileSync(join(ROOT, file), 'utf8') : undefined);
/** The published version: the main branch as GitHub has it. A workflow names another commit here (as tools/check/addresses.ts does). */
const BASE = process.env.MUSEUM_BASE_REF || 'origin/main';
/** The lock of the published version; undefined where that version is not in this clone, or has no lock yet. */
function publishedLock(): FlagsLock | undefined {
  try { return parseLock(execFileSync('git', ['show', `${BASE}:./${FLAGS_LOCK}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] })).lock; } catch { return undefined; }
}
function* flagged(): Generator<Flagged> {
  for (const { rec } of records()) yield { id: rec.id, ...(rec.flags ? { flags: rec.flags } : {}), ...(rec.prov ? { prov: rec.prov } : {}) };
}

export const flagsCheck: Check = {
  name: 'flags',
  about: 'no protective flag has left a record without a line of two independent readers; the lock of the flags is up to date',
  run() {
    const { lock, problems } = parseLock(readText(FLAGS_LOCK));
    const lines = parseFlagLines(readText(FLAG_REVIEWS));
    const published = publishedLock();
    flagsCheck.note = lock ? `${Object.values(lock.flags).reduce((n, ids) => n + ids.length, 0)} flags in the lock${published ? `, none lost against ${BASE}` : ''}` : undefined;
    return [...problems.map((message) => ({ file: FLAGS_LOCK, message })), ...lines.problems.map((message) => ({ file: FLAG_REVIEWS, message })), ...shrunk(published, lock),
      ...(problems.length && !lock ? [] : lockFaults(lock, flagged(), lines.lines))];
  },
};

export const flagsLockCheck: Check = {
  name: 'flags-lock',
  about: 'the museum has the lock of its protective flags',
  run: () => (existsSync(join(ROOT, FLAGS_LOCK)) ? [] : [{ file: FLAGS_LOCK, message: 'the museum has no lock of its protective flags; run "museum flags:lock"' }]),
};

/** Writes the lock. Returns the exit code. */
export function writeFlagsLock(say: (line: string) => void = console.log): number {
  const { lock: before, problems } = parseLock(readText(FLAGS_LOCK));
  if (problems.length && !before) { for (const p of problems) console.error(`${FLAGS_LOCK}: ${p}`); return 1; }
  // What the published lock holds comes back, also where a hand took it out of the file.
  const published = publishedLock();
  const held: FlagsLock | undefined = before || published ? { v: 1, about: '', flags: Object.fromEntries(PROTECTIVE_FLAGS.map((f) => [f, [...(before?.flags[f] ?? []), ...(published?.flags[f] ?? [])]])) } : undefined;
  const lock = lockOf(flagged(), held);
  writeFileSync(join(ROOT, FLAGS_LOCK), lockText(lock));
  const count = (l?: FlagsLock) => Object.values(l?.flags ?? {}).reduce((n, ids) => n + ids.length, 0);
  say(`${FLAGS_LOCK}: ${count(lock)} flags (${count(lock) - count(before)} new): ${Object.entries(lock.flags).map(([f, ids]) => `${f} ${ids.length}`).join(', ')}`);
  return 0;
}
