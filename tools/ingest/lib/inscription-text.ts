// The text of an inscription, from the marks of its edition to one line of signs (contracts/inscriptions.md, section 3.5). An edition says
// what is on the stone, what a scholar put back and what nobody can read; a visitor must see which is which. So the text on the stone stays
// as it is, also where the editor corrects it, and every letter that an editor put there stands between signs. Pure.
//
//   " / "  a new line; "/" without spaces: a word goes on in the next line
//   [ ]    lost, and put back by the editor; "?" before the end: not sure          […]  lost or not legible, and not put back
//   ( )    an abbreviation written out                                              ⟨ ⟩  never on the stone: the writer left it out
//   [[ ]]  erased, or struck out
import type { Xml } from './inscription-xml.ts';

export type StonePart = { lang?: string; t: string; /** Signs of the text that a visitor needs a word for. */ signs: ('[[ ]]' | '⟨ ⟩')[]; };

/** What is no part of the text: the editor's notes and headings, a pointer, the number that a scribe put on a plate. */
const NOT_THE_TEXT = new Set(['note', 'head', 'label', 'certainty', 'link', 'fw', 'bibl', 'ptr', 'citedRange', 'figure', 'figDesc', 'desc']);
/** Elements that stand apart from what is beside them. A verse is no line of the stone. */
const APART = new Set(['p', 'ab', 'l', 'lg', 'item', 'list', 'div', 'q', 'space']);
const LINE = '\u0001', BROKEN = '\u0002', ERASED = '\u0004', ERASED_END = '\u0005';
const langOf = (n: Xml): string | undefined => (n.attrs['xml:lang'] ?? n.attrs.lang)?.trim() || undefined;
const kid = (n: Xml, ...names: string[]): Xml | undefined => names.map((x) => n.kids.find((k): k is Xml => typeof k !== 'string' && k.name === x)).find(Boolean);
const hasLetter = (s: string): boolean => /[\p{L}\p{N}]/u.test(s);

/** The words of an element. `inside`: the kind of bracket that is open around it. */
function read(n: Xml, inside: '' | '[' | '(' | '⟨'): string {
  const inner = (at: typeof inside = inside): string => n.kids.map((k) => (typeof k === 'string' ? k : read(k, at))).join('');
  if (NOT_THE_TEXT.has(n.name)) return '';
  const goesOn = n.attrs.break === 'no' || n.attrs.type === 'worddiv';
  switch (n.name) {
    case 'lb': return goesOn ? BROKEN : LINE;
    case 'cb': case 'pb': return goesOn ? '' : LINE;
    // A block or a fragment can end in the middle of a word; the side of a stone does so only where the edition says it.
    case 'milestone': return goesOn || n.attrs.unit === 'block' || n.attrs.unit === 'fragment' ? '' : ' ';
    case 'gap': return inside === '[' ? '…' : '[…]';
    case 'ex': return inside === '(' ? inner() : `(${inner('(')})`;
    case 'supplied': {
      const why = n.attrs.reason, kind = why === 'abbreviation' ? '(' : why === 'omitted' || why === 'subaudible' ? '⟨' : '[';
      if (inside === kind) return inner();
      const t = inner(kind);
      return hasLetter(t) || t.includes('…') ? `${kind}${t}${n.attrs.cert === 'low' ? '?' : ''}${{ '(': ')', '⟨': '⟩', '[': ']' }[kind]}` : t;
    }
    case 'del': { const t = inner(); return t.trim() ? `${ERASED}${t}${ERASED_END}` : ''; }
    // The stone has the first of the two; the second is what the editor would write.
    case 'choice': { const own = kid(n, 'sic', 'orig', 'abbr') ?? n.kids.find((k): k is Xml => typeof k !== 'string'); return own ? read(own, inside) : inner(); }
    // A correction with nothing beside it: these letters are the editor's.
    case 'corr': return inside === '⟨' ? inner() : `⟨${inner('⟨')}⟩`;
    // Two readings of one spot. What was read last on the stone itself stands; letters that only an earlier copy has are lost today.
    case 'app': {
      const rdgs = n.kids.filter((k): k is Xml => typeof k !== 'string' && (k.name === 'rdg' || k.name === 'lem'));
      const now = rdgs.find((r) => r.attrs.resp !== 'previous'), before = rdgs.find((r) => r.attrs.resp === 'previous');
      const own = now ? read(now, inside) : '';
      if (!before || hasLetter(own)) return own;
      const t = read(before, '[');
      return hasLetter(t) ? (inside === '[' ? t : `[${t}]`) : own || t;
    }
    default: return APART.has(n.name) ? ` ${inner()} ` : inner();
  }
}

/** One line of signs from the raw reading: single spaces, lines divided, no empty brackets. */
function tidy(raw: string): string {
  let t = raw.replace(/\s+/g, ' ');
  // Brackets of one kind that touch are one: "[τό][πο]". "[[" and "]]" are signs of their own.
  t = t.replace(/(?<![\]?])\]\[(?!\[)/g, '').replace(/⟩⟨|\)\((?=\p{Ll})/gu, '').replace(/…(?:\s?…)+/g, '…').replace(/\[…\](?: \[…\])+/g, '[…]');
  t = t.replace(new RegExp(` ?${BROKEN} ?`, 'g'), '/').replace(new RegExp(`(?: ?${LINE} ?)+`, 'g'), ' / ').replace(/ \/ ?\/ ?|(?<! )\/ \/ /g, ' / ');
  t = t.replaceAll(ERASED, '[[').replaceAll(ERASED_END, ']]');
  return t.replace(/ {2,}/g, ' ').replace(/^(?:[ /])+|(?: \/|\/| )+$/g, '').trim();
}

/**
 * The parts of an edition in the order of the file: one for each part that the edition itself divides (a face, a fragment, a second text), so
 * that two fragments never read as one text. A part without a letter is none.
 */
export function stoneParts(edition: Xml): StonePart[] {
  const out: StonePart[] = [];
  const walk = (div: Xml, lang: string | undefined): void => {
    let raw = '', blocks: (string | undefined)[] = [];
    const end = (): void => {
      const t = tidy(raw);
      // A part that says no language, but whose blocks all say the same one, is in that language.
      const one = new Set(blocks), of = lang ?? (one.size === 1 ? blocks[0] : undefined);
      if (hasLetter(t.replace(/…/g, ''))) out.push({ ...(of ? { lang: of } : {}), t, signs: [...(raw.includes(ERASED) ? ['[[ ]]' as const] : []), ...(t.includes('⟨') ? ['⟨ ⟩' as const] : [])] });
      raw = ''; blocks = [];
    };
    for (const k of div.kids) {
      if (typeof k === 'string') raw += k;
      else if (k.name === 'div') { end(); walk(k, langOf(k) ?? lang); }
      else { raw += read(k, ''); if (/^(?:p|ab|lg)$/.test(k.name)) blocks.push(langOf(k)); }
    }
    end();
  };
  walk(edition, langOf(edition));
  return out;
}

/** The words of a translation: its paragraphs, one below the other, without the translator's notes. */
export function translationText(div: Xml): string {
  const BREAK = '\u0003';
  const say = (n: Xml): string => (NOT_THE_TEXT.has(n.name) && n.name !== 'label' ? '' : n.name === 'lb' ? ' ' : n.name === 'gap' ? '[…]' : n.name === 'supplied' ? `[${n.kids.map((k) => (typeof k === 'string' ? k : say(k))).join('')}]`
    : `${/^(?:p|ab|lg|list|div|item|l)$/.test(n.name) ? BREAK : ''}${(n.name === 'choice' ? [kid(n, 'orig', 'sic') ?? ''] : n.kids).map((k) => (typeof k === 'string' ? k : say(k))).join('')}${/^(?:p|ab|lg|list|div|item|l)$/.test(n.name) ? BREAK : ''}`);
  return say(div).split(BREAK).map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

/** Whether the words that stand where a translation should be say that there is none: "No translation yet (2007)", "No words discernible.", "None", "...". */
export function saysNone(text: string): boolean {
  const t = text.replace(/\s+/g, ' ').trim().replace(/^Ν(?=o)/, 'N');
  if (!/\p{L}/u.test(t) || /^(?:translation|see commentary|not yet)\W*$/i.test(t)) return true;
  if (/^(?:none|no text|no useful translation|no comment)\b[^\p{L}]*(?:(?:possible|yet)[^\p{L}]*)?$/iu.test(t)) return true;
  return /^(?:no|nio|not|nothing)\b(?: \w+){0,3} (?:translat\w+|discernible|determinable|commentary)\b/i.test(t) && t.length < 90;
}

/** The scripts of a text by its letters: "grc" for Greek letters, "la" for Latin ones, "und" for any other. `mixed`: it has letters of both. */
export function scriptOf(text: string): { lang: 'grc' | 'la' | 'und'; mixed: boolean } {
  const n = (r: RegExp): number => text.match(r)?.length ?? 0;
  const [greek, latin, all] = [n(/\p{Script=Greek}/gu), n(/\p{Script=Latin}/gu), n(/\p{L}/gu)];
  const other = all - greek - latin;
  if (!all || other > greek + latin) return { lang: 'und', mixed: false };
  return { lang: greek >= latin ? 'grc' : 'la', mixed: greek > 0 && latin > 0 };
}
