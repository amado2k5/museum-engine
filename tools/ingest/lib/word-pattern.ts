// One pattern for a list of words over folded text (`foldStatement`), for the lists that read what Wikimedia Commons says of a picture in every script. Pure.
import { wordPattern } from './commons-places.ts';
import { foldStatement } from './statement.ts';

const ARABIC = /\p{Script=Arabic}/u;
/** Whole words, `*` for any ending; before an Arabic word the article and the short words that are written with it. */
export function foldedWords(words: readonly string[]): RegExp {
  const forms = [...new Set(words.map((w) => (w.endsWith('*') ? `${foldStatement(w.slice(0, -1))}*` : foldStatement(w))))].filter((w) => w.replace('*', ''));
  const latin = wordPattern(forms.filter((w) => !ARABIC.test(w))).source;
  const arabic = forms.filter((w) => ARABIC.test(w)).sort((a, b) => b.length - a.length).map((w) => (w.endsWith('*') ? `${w.slice(0, -1)}\\p{L}*` : w)).join('|');
  return new RegExp(arabic ? `${latin}|(?<![\\p{L}\\p{N}])(?:[وف]?[بلك]?(?:ال)?|لل)(?:${arabic})(?![\\p{L}\\p{N}])` : latin, 'iu');
}
