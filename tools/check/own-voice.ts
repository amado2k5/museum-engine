// check:own-voice. A word that carries a judgment belongs to the one who uses it (docs/engineering/08-editorial-method.md, section 5).
// The museum speaks itself in its strings, in the titles of its chapters, in the names of its classes and in the printed kind
// of a record: none of them holds a word of schema/own-voice.json. A page may still quote such a word inside a labelled account.
import { hasString, strings } from '../../site/lib/strings.ts';
import { schemaWords } from '../../site/lib/store.ts';
import { museumSchema, schema } from '../lib/schema.ts';
import type { Check, Problem } from './lib.ts';

export type OwnVoice = { words: string[]; names: { name: string; why: string }[] };
/** One text of the museum's own voice: the file, what it is there, and the words. */
export type Said = { file: string; what: string; text: string };

/** The listed word as a whole word, in any letter case, and its plain plural ("coups"). */
export const wordRe = (words: readonly string[]) => new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${words.map((w) => w.normalize('NFC').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})s?(?![\\p{L}\\p{M}\\p{N}])`, 'iu');

/** What is wrong with the exceptions: each is a name of several words with a capital letter, which holds a listed word, and says why. */
export function nameFaults({ words, names }: OwnVoice): string[] {
  const re = wordRe(words);
  return names.flatMap(({ name, why }) => {
    const at = `the name ${JSON.stringify(name ?? '')}`;
    if (typeof name !== 'string' || !re.test(name.normalize('NFC'))) return [`${at} holds no word of the list, so it needs no exception`];
    const out: string[] = [];
    if (name.trim() !== name || !/\s/.test(name) || !/\p{Lu}/u.test(name)) out.push(`${at} is no settled name: a name has more than one word, and a capital letter`);
    if (typeof why !== 'string' || !why.trim()) out.push(`${at} has no reason ("why")`);
    return out;
  });
}

/** A text without the settled names that hold a word of the list. */
export function withoutNames(text: string, names: OwnVoice['names']): string {
  let rest = text.normalize('NFC');
  for (const name of names.map((n) => n.name.normalize('NFC')).sort((a, b) => b.length - a.length)) rest = rest.split(name).join(' · ');
  return rest;
}

/** The texts that hold a word of the list outside a settled name. */
export function voiceFaults(said: Iterable<Said>, { words, names }: OwnVoice): Problem[] {
  const re = wordRe(words);
  const out: Problem[] = [];
  for (const { file, what, text } of said) {
    const word = re.exec(withoutNames(text, names))?.[0];
    if (word) out.push({ file, message: `${what} says "${word}" in the museum's own voice ("${text.slice(0, 100)}"): the word belongs to the one who uses it, inside a labelled account. Say what happened in plain words` });
  }
  return out;
}

type Chapter = { id: string } & Partial<Record<(typeof TITLES)[number], unknown>>;
const TITLES = ['label', 'long', 'title', 'shown_start', 'shown_end'] as const;
const STRINGS = 'site/strings/en.json';

/** Every text of the museum's own voice, as it is printed: the words of the engine count where the museum has not replaced them. */
export function* ownVoice(): Generator<Said> {
  const { classes, kinds } = schemaWords();
  const kindKeys = new Set(Object.entries(kinds).flatMap(([cls, rows]) => Object.keys(rows).flatMap((k) => [`kind.${cls}.${k}`, `kind.${cls}.${k}.plural`])));
  for (const [key, text] of Object.entries(strings)) if (!kindKeys.has(key)) yield { file: STRINGS, what: `the string "${key}"`, text };
  for (const c of museumSchema<{ chapters?: Chapter[] }>('periods', {}).chapters ?? []) for (const k of TITLES) if (typeof c[k] === 'string') yield { file: 'schema/periods.json', what: `the "${k}" of ${c.id}`, text: c[k] };
  for (const [cls, c] of Object.entries(classes)) for (const k of ['label', 'plural'] as const) if (c[k]) yield { file: 'schema/classes.json', what: `the "${k}" of the class ${cls}`, text: c[k] };
  for (const [cls, rows] of Object.entries(kinds)) for (const [kind, words] of Object.entries(rows)) for (const [i, text] of words.entries()) {
    const key = `kind.${cls}.${kind}${i ? '.plural' : ''}`;
    yield hasString(key) ? { file: STRINGS, what: `the string "${key}"`, text } : { file: 'schema/kinds.json', what: `the printed kind of ${cls} (the string "${key}" of the museum replaces it)`, text };
  }
}

export const ownVoiceCheck: Check = {
  name: 'own-voice',
  about: 'the strings, the titles of the chapters, the names of the classes and the printed kinds hold no word that carries a judgment',
  run() {
    const list = schema<OwnVoice>('own-voice');
    const faults = nameFaults(list);
    return faults.length ? faults.map((message) => ({ file: 'schema/own-voice.json', message })) : voiceFaults(ownVoice(), list);
  },
};
