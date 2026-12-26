// The checks of a museum, in three sets: `museum check` (the records, the sources and the texts), `museum check:built`
// (the built site) and `museum check:launch` (is the museum full enough to open). The browser check is a program of its
// own (browser.ts). A check passes when it reports no problem. Checks are never weakened to pass: fix the cause.
import { accounts, textlinks } from './accounts.ts';
import { addressesCheck } from './addresses.ts';
import { BUILT } from './built.ts';
import { cites } from './cites.ts';
import { claimsCheck } from './claims.ts';
import { closedCheck } from './closed-sites.ts';
import { contrastCheck } from './contrast.ts';
import { depictionCheck } from './depiction.ts';
import { doclinks } from './doclinks.ts';
import { encoding } from './encoding.ts';
import { floorCheck, ledesCheck } from './floor.ts';
import { framesCheck } from './frames.ts';
import { gapsCheck } from './gaps.ts';
import { honorificsCheck } from './honorifics.ts';
import { hygiene } from './hygiene.ts';
import { LAUNCH } from './launch.ts';
import type { Check } from './lib.ts';
import { livesCheck } from './lives.ts';
import { licences } from './media.ts';
import { reviewed } from './media-review.ts';
import { classPathsCheck, enginePinCheck, ownDesignCheck, registryCheck } from './museum.ts';
import { ownVoiceCheck } from './own-voice.ts';
import { positionsCheck } from './positions.ts';
import { quranCheck } from './quran.ts';
import { idsCheck, safetyCheck, schemaCheck, sourcesCheck } from './records.ts';
import { scriptsCheck } from './scripts.ts';
import { secondReaderCheck } from './second-reader.ts';
import { searchCheck, textCheck } from './search.ts';
import { rawCheck, valuesCheck } from './words.ts';
import { redact } from '../safety/blocked.ts';

export type CheckSet = 'sources' | 'built' | 'launch';
/** Fast checks first, so that a defect is reported in seconds. */
export const CHECKS: Record<CheckSet, Check[]> = {
  sources: [hygiene, encoding, enginePinCheck, ownDesignCheck, safetyCheck, honorificsCheck, quranCheck, idsCheck, addressesCheck, gapsCheck, closedCheck,
    schemaCheck, sourcesCheck, valuesCheck, rawCheck, livesCheck, licences, depictionCheck, reviewed, cites, accounts, textlinks, doclinks,
    contrastCheck, scriptsCheck, positionsCheck, floorCheck, ledesCheck, claimsCheck, classPathsCheck, registryCheck, ownVoiceCheck,
    framesCheck, secondReaderCheck],
  built: [...BUILT, searchCheck, textCheck],
  launch: LAUNCH,
};
const MAX_SHOWN = 40;
/** No line of a check leaves with a name of the hard block: a check quotes the record that it complains of. */
const redacted = (say: (line: string) => void) => (line: string): void => say(redact(line));

/** Runs the checks of one set, or the named ones of it, and prints the result. Returns the exit code: 0 passed, 1 failed, 2 no such check. */
export async function runChecks(set: CheckSet, names: readonly string[] = [], say: (line: string) => void = console.log): Promise<number> {
  const print = redacted(say);
  const all = CHECKS[set];
  const unknown = names.filter((w) => !all.some((c) => c.name === w));
  if (unknown.length) {
    print(`Unknown check: ${unknown.join(', ')}. Known: ${all.map((c) => c.name).join(', ')}`);
    return 2;
  }
  const todo = names.length ? all.filter((c) => names.includes(c.name)) : all;
  let failed = 0;
  for (const check of todo) {
    const start = performance.now();
    let problems;
    // A check that stops is a check that failed: the others still run.
    try { problems = await check.run(); } catch (e) { problems = [{ file: 'museum', message: `the check stopped: ${(e as Error).message}` }]; }
    const ms = Math.round(performance.now() - start);
    if (problems.length === 0) {
      print(`ok    ${check.name.padEnd(15)} ${check.about}${check.note ? `; ${check.note}` : ''} (${ms} ms)`);
      continue;
    }
    failed++;
    print(`FAIL  ${check.name.padEnd(15)} ${problems.length} problem(s) (${ms} ms)`);
    for (const p of problems.slice(0, MAX_SHOWN)) print(`      ${p.file}${p.line ? ':' + p.line : ''}: ${p.message}`);
    if (problems.length > MAX_SHOWN) print(`      … and ${problems.length - MAX_SHOWN} more`);
  }
  print(failed ? `\n${failed} of ${todo.length} checks failed.` : `\nAll ${todo.length} checks passed.`);
  return failed ? 1 : 0;
}

/** Prints what the launch checks find, one point on a line, for the summary of a workflow. It says how far the museum is; it does not judge, so nothing here fails. */
export async function listLaunchPoints(say: (line: string) => void = console.log, checks: readonly Check[] = CHECKS.launch): Promise<number> {
  const print = redacted(say);
  let points = 0;
  for (const check of checks) {
    let problems;
    try { problems = await check.run(); } catch (e) { problems = [{ file: 'museum', message: `the check "${check.name}" stopped: ${(e as Error).message}` }]; }
    for (const p of problems) { points++; print(`- ${p.file}${'line' in p && p.line ? ':' + p.line : ''}: ${p.message}`); }
  }
  print(points ? `\n${points} point${points > 1 ? 's' : ''} between this museum and its launch.` : 'Nothing stands between this museum and its launch.');
  return points;
}
