// The rules of the search of this museum: what it selects in schema/search-folds.json, the paths of its classes, the
// letters of its scripts, and the words with which its units of government are named. The build uses them to write the
// index, and the index carries them to the page.
import { config } from '../../tools/lib/config.mjs';
import { museumSchema, schema } from '../../tools/lib/schema.ts';
import { useRules, type Rules, type WordLists } from '../scripts/search-keys.js';
import { pathOf } from './address.ts';
import { classOfScript, scriptById } from './scripts.ts';

/** schema/search-folds.json. A museum without the file has the letters of Latin alphabets, the signs of transliteration and the English words, and no similar spellings. */
export type SearchFolds = Pick<Rules, 'folds' | 'words' | 'own' | 'pages'>;
/** The levels of schema/admin.json whose units a visitor can name behind a place: `words` are the words of their names ("Province"). */
export type UnitLevel = { kind: string; rank: number; words?: string[] };

export const unitLevels = (): UnitLevel[] => museumSchema<{ levels: UnitLevel[] }>('admin', { levels: [] }).levels;

export function searchRules(folds: SearchFolds = museumSchema<SearchFolds>('search-folds', { folds: ['latin', 'signs'], words: ['en'] }), levels: UnitLevel[] = unitLevels()): Rules {
  const paths = Object.fromEntries(Object.keys(schema('classes').classes).filter((c) => pathOf(c) !== c).map((c) => [pathOf(c), c]));
  // "Test Province" and "in Test Province": the word of the unit stands between two names. Arabic joins "in" to it.
  const around = levels.flatMap((l) => l.words ?? []).flatMap((w) => (/[\u0600-\u06ff]/.test(w) ? [w, `ب${w}`] : [w]));
  const own: WordLists = { ...folds.own, around: [folds.own?.around ?? [], around].flat().join(' ') };
  const scripts = config().scripts.flatMap((s) => { const row = scriptById(s.id); return row ? [[classOfScript(row), s.lang, row.dir] as [string, string, 'rtl' | 'ltr']] : []; });
  return { folds: folds.folds ?? [], words: folds.words ?? [], own, ...(Object.keys(paths).length ? { paths } : {}), ...(folds.pages ? { pages: folds.pages } : {}), scripts };
}

let set = false;
/** Puts the rules of this museum in force for the build and the tools: once for a process. */
export function readySearch(): void { if (!set) { useRules(searchRules()); set = true; } }
