// The selection and settings for the Wikidata step. See contracts/wikidata.md.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../lib/paths.ts';
import { museumSchema, schema } from '../lib/schema.ts';
import { rowFaults, type Row } from './lib/places-build.ts';
import { needQualifiers } from './lib/wd.ts';

export const WIKIDATA = 'ingest/wikidata.json';
export const LISTS = ['states-and-dynasties', 'rulers-by-state', 'people-top-1500', 'buildings-and-sites-top-800', 'events-top-800', 'works-top-500']
  .map((name) => `index/must-not-miss/${name}.json`);
const REQUIRED = ['rulers', 'states', 'periods', 'living', 'caution', 'names-guard', 'wikidata-types', 'values'];
const QUALIFIERS = ['P580', 'P582', 'P585', 'P1545', 'P1365', 'P1366', 'P1480', 'P5102', 'P518', 'P1001'];
const ROWS = ['contested', 'keep', 'leave_out'] as const;
const KEYS = new Set(['v', 'about', 'max_records', 'aliases', 'imp', 'person_needs', 'living_needs', 'patterns', ...ROWS]);

export type WikidataSettings = {
  v: 1; max_records: number; aliases: { en: number; other: number }; imp: [40, 10];
  person_needs: string[]; living_needs: string[]; patterns: boolean;
  contested: Row[]; keep: Row[]; leave_out: Row[];
};

export function readSettings(text: string): WikidataSettings {
  if (!text) throw new Error(`the museum has no ${WIKIDATA} (contracts/wikidata.md, section 8)`);
  let s: WikidataSettings;
  try { s = JSON.parse(text) as WikidataSettings; } catch (err) { throw new Error(`${WIKIDATA}: ${err}`); }
  if (!s || typeof s !== 'object' || s.v !== 1) throw new Error(`${WIKIDATA}: expected version 1`);
  const faults = Object.keys(s).filter((k) => !KEYS.has(k)).map((k) => `unknown key "${k}"`);
  if (!Number.isSafeInteger(s.max_records) || s.max_records < 1) faults.push('max_records must be a positive integer');
  if (![s.aliases?.en, s.aliases?.other].every((v) => Number.isSafeInteger(v) && v >= 0)) faults.push('aliases needs non-negative integer limits for en and other');
  if (typeof s.patterns !== 'boolean') faults.push('patterns must be true or false');
  if (JSON.stringify(s.imp) !== '[40,10]') faults.push('imp must be [40, 10]');
  if (JSON.stringify(s.person_needs) !== '["enwiki","arwiki","office"]') faults.push('person_needs must name enwiki, arwiki and office');
  if (JSON.stringify(s.living_needs) !== '["must-not-miss","imp-1","imp-2"]') faults.push('living_needs must name must-not-miss, imp-1 and imp-2');
  for (const key of ROWS) faults.push(...rowFaults(key, s[key]));
  if (faults.length) throw new Error(`${WIKIDATA}:\n  ${faults.join('\n  ')}`);
  return s;
}

export function checkInputs(): void {
  for (const name of REQUIRED) {
    const file = `schema/${name}.json`;
    if (!existsSync(join(ROOT, file))) throw new Error(`the museum has no ${file}`);
    if (name === 'wikidata-types' || name === 'values') schema(name);
    else museumSchema(name);
  }
  needQualifiers(QUALIFIERS);
}
