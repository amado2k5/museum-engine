// How a list of checks is run and printed. It imports no check, so it needs no package.
import { redact } from '../safety/blocked.ts';
import type { Check, Problem } from './lib.ts';
import { openLines, openText, readAgain } from './lost.ts';

const MAX_SHOWN = 40;
/** No line of a check leaves with a name of the hard block: a check quotes the record that it complains of. */
export const redacted = (say: (line: string) => void) => (line: string): void => say(redact(line));

/** Runs the checks of a list, or the named ones of it, and prints the result. What names a record that is not there is counted (lost.ts); `command` is the command that asks. `waits` says which problems stay open without a failure (`mayWait` of launch.ts): they are printed and counted all the same. Returns the exit code: 0 passed, 1 failed, 2 no such check. */
export async function runList(all: readonly Check[], names: readonly string[], say: (line: string) => void, command = 'museum check', waits: (check: string, p: Problem) => boolean = () => false): Promise<number> {
  const print = redacted(say);
  const unknown = names.filter((w) => !all.some((c) => c.name === w));
  if (unknown.length) {
    print(`Unknown check: ${unknown.join(', ')}. Known: ${all.map((c) => c.name).join(', ')}`);
    return 2;
  }
  readAgain();
  const todo = names.length ? all.filter((c) => names.includes(c.name)) : all;
  let failed = 0;
  let open = 0;
  for (const check of todo) {
    const start = performance.now();
    let problems: Problem[];
    // A check that stops is a check that failed: the others still run.
    try { problems = await check.run(); } catch (e) { problems = [{ file: 'museum', message: `the check stopped: ${(e as Error).message}` }]; }
    const ms = Math.round(performance.now() - start);
    if (problems.length === 0) {
      print(`ok    ${check.name.padEnd(15)} ${check.about}${check.note ? `; ${openText(`${command} ${check.name}`, check.note)}` : ''} (${ms} ms)`);
      continue;
    }
    // Lines that name a missing record are kept under the name of the command, so the two lists of one check have two names.
    const show = (title: string, list: Problem[], part = '') => {
      print(`${title} (${ms} ms)`);
      const lines = openLines(`${command} ${check.name}${part}`, list);
      for (const l of lines.slice(0, MAX_SHOWN)) print(`      ${l}`);
      if (lines.length > MAX_SHOWN) print(`      … and ${lines.length - MAX_SHOWN} more`);
    };
    const waiting = problems.filter((p) => waits(check.name, p));
    const faults = problems.filter((p) => !waiting.includes(p));
    if (faults.length) { failed++; show(`FAIL  ${check.name.padEnd(15)} ${faults.length} problem(s)`, faults); }
    if (waiting.length) { open += waiting.length; show(`open  ${check.name.padEnd(15)} ${waiting.length} point(s) open while the museum is being filled`, waiting, faults.length ? ' (fullness)' : ''); }
  }
  print(failed ? `\n${failed} of ${todo.length} checks failed.` : open ? `\nNo check of ${todo.length} failed.` : `\nAll ${todo.length} checks passed.`);
  if (open) print(`${open} point${open > 1 ? 's' : ''} of fullness open while the museum is being filled ("opening" in museum.json).`);
  return failed ? 1 : 0;
}
