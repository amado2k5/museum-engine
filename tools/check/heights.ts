import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { HEIGHTS, MODEL, readHeights, heightFault } from '../ingest/lib/heights.ts';
import type { Rec } from '../ingest/lib/types.ts';
import { ROOT, read, records, type Check, type Problem } from './lib.ts';

export function heightProblems(places: Iterable<Rec>, text: string): Problem[] {
  const data = text ? readHeights(text) : new Map();
  const errors: Problem[] = [];
  const seen = new Set<string>();
  for (const r of places) {
    const row = data.get(r.id);
    const source = r.src.findIndex((s) => s.id === MODEL);
    if (!row && source < 0 && !data.has(r.id)) continue;
    seen.add(r.id);
    const problem = heightFault(r, row);
    if (problem) errors.push({ file: HEIGHTS, message: r.id + ': ' + problem });
    if (row && source < 0 && r.x?.sourced_elevation !== true) errors.push({ file: HEIGHTS, message: r.id + ': the model height has not been imported' });
    if (source >= 0) {
      const fact = r.facts?.find((f) => f.k === 'elevation');
      if (!row || !fact || fact.v !== row.m || fact.s !== source || fact.u !== 'm' || r.src[source]?.loc !== row.square) {
        errors.push({ file: HEIGHTS, message: r.id + ': the height from the model has no matching row' });
      }
    }
  }
  for (const id of data.keys()) if (!seen.has(id)) errors.push({ file: HEIGHTS, message: id + ': no such place' });
  return errors;
}

export const heightsCheck: Check = {
  name: 'heights',
  about: 'the heights from the model agree with the current positions, the source and the recorded metres',
  run: () => heightProblems(Array.from(records(['place']), (x) => x.rec), existsSync(join(ROOT, HEIGHTS)) ? read(HEIGHTS).toString('utf8') : ''),
};
