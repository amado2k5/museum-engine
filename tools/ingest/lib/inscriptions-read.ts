// The readers of the open editions of inscriptions: a row or a file becomes one `Stone`, in the words of the edition. They read and decide
// nothing about the museum: which place it is, whether it lies in the country and whether a record is written, the importer decides
// (tools/ingest/inscriptions.ts). The contract is contracts/inscriptions.md, sections 2 and 3. Pure.
import { dharmaDate, edhDate, iaphDate, palmyraDate, type Dated } from './inscription-dates.ts';
import { saysNone, scriptOf, stoneParts, translationText, type StonePart } from './inscription-text.ts';
import { slugify } from './slug.ts';
import type { Row } from './table.ts';
import type { Fact } from './types.ts';
import { all, readXml, textOf, type Xml } from './inscription-xml.ts';

export type Text = { role: 'edition' | 'transliteration' | 'translation'; lang: string; t: string; by?: string };
/** What an edition says of the place of finding, by the certainty of its words. */
export type Spot =
  /** `at`: found there. `from`: the stone comes from there. `doubt`: the words that leave a doubt, or say "near". */
  | { is: 'at' | 'from'; doubt?: string }
  /** Between two places, or at another one than the data set is about. */
  | { is: 'elsewhere' | 'between'; words: string };
export type Stone = {
  slug: string; /** The number as the source writes it, and the number for a label. */ loc: string; number: string;
  label: string; date: Dated; facts: Fact[]; ext: Record<string, string>; texts: Text[]; signs: StonePart['signs'];
  spot: Spot; /** The name of the place as the edition writes it, and its number in Pleiades. */ place?: { name: string; pleiades?: string };
  point?: [number, number]; people: string[]; where?: string; language: string; hasType: boolean;
  /** Rows for the report, by the name of their list. */
  says: [list: string, row: string][];
};

export type Words = {
  oracc_closed: string[]; languages: Record<string, string>;
  edh: { language: Record<string, string>; text: Record<string, string>; object: Record<string, string>; material: Record<string, string> };
  palmyra: { language: Record<string, string>; material: Record<string, string>; no_material: string[]; elsewhere: string[] };
  iaph: { in_city: string[]; elsewhere: string[] };
};
export const UNKNOWN_WORD = 'words that are in no table';

const one = (s: string | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const fact = (k: string, v: string | undefined): Fact[] => (v ? [{ k, v, s: 0 }] : []);
/** The language of a text for a fact: the word of the table for its code, without the part that says its script. */
const spoken = (w: Words, code: string | undefined): string | undefined => w.languages[(code ?? '').split('-')[0]!];
const dateFact = (d: Dated): Fact[] => [...fact('date on the stone', d.stone), ...fact('date', d.words)];
const signsOf = (parts: readonly StonePart[]): StonePart['signs'] => [...new Set(parts.flatMap((p) => p.signs))];

// ── EDH ───────────────────────────────────────────────────────────────────────────────────────────────────

export const EDH_COLUMNS = ['hd_nr', 'fo_antik', 'fo_modern', 'pl_ancient_loc1', 'koordinaten1', 'fundstelle', 'aufbewahrung', 'i_gattung', 'denkmaltyp', 'material', 'hoehe', 'breite', 'tiefe', 'nl_text', 'dat_jahr_a', 'dat_jahr_e', 'atext', 'literatur', 'tm_nr', 'people_uris'] as const;

/** A find-spot in the form of EDH: "Libyssa, bei" is near it, "Alexandria Troas, aus" comes from it, "Corycus - Olba, inter" lies between two, "?" is a doubt. */
export function edhSpot(name: string): { spot: Spot; label: string } {
  const bare = name.replace(/\?/g, '').replace(/, (?:bei|aus|inter|zwischen)$/, '').trim(), doubt = name.includes('?') ? `the edition is not sure of the place: "${name}"` : undefined;
  if (/, (?:inter|zwischen)\??$/.test(name)) return { spot: { is: 'between', words: name }, label: `between ${bare.replace(/ - /, ' and ')}` };
  if (/, bei\??$/.test(name)) return { spot: { is: 'at', doubt: `near the place, not in it: "${name}"` }, label: `near ${bare}` };
  if (/, aus\??$/.test(name)) return { spot: { is: 'from', ...(doubt ? { doubt } : {}) }, label: bare };
  return { spot: { is: 'at', ...(doubt ? { doubt } : {}) }, label: bare };
}

/** The point "latitude,longitude" of a row. */
export function pointOf(text: string): [number, number] | undefined {
  const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(text);
  const p = m && [Number(m[1]), Number(m[2])].map((x) => Math.round(x * 1e5) / 1e5) as [number, number];
  return p && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180 && (p[0] || p[1]) ? p : undefined;
}

export function readEdh(r: Row, w: Words): Stone {
  const id = one(r.hd_nr), says: Stone['says'] = [];
  /** The English word of a code. A "?" stays in the fact. */
  const word = (column: 'text' | 'object' | 'material', code: string): { plain?: string; full?: string } => {
    const at = one(code);
    if (!at) return {};
    const plain = Object.hasOwn(w.edh[column], at.replace(/\?$/, '').trim()) ? w.edh[column][at.replace(/\?$/, '').trim()] : undefined;
    if (!plain) { says.push([UNKNOWN_WORD, `EDH, ${column === 'text' ? 'i_gattung' : column === 'object' ? 'denkmaltyp' : 'material'}: ${at}`]); return {}; }
    return { plain, full: at.endsWith('?') ? `${plain}?` : plain };
  };
  const [type, thing, stuff] = [word('text', r.i_gattung!), word('object', r.denkmaltyp!), word('material', r.material!)];
  const ancient = one(r.fo_antik), modern = one(r.fo_modern);
  const named = ancient || modern ? edhSpot(ancient || modern) : undefined;
  const code = one(r.nl_text), language = Object.hasOwn(w.edh.language, code) ? w.edh.language[code]! : undefined;
  if (code && !language) says.push([UNKNOWN_WORD, `EDH, nl_text: ${code}`]);
  const texts = r.atext!.split(/\s*\/\/\s*/).map((t) => t.trim()).filter(Boolean).map((t): Text => {
    const s = scriptOf(t);
    if (s.lang === 'und') says.push(['texts in a script that is neither Greek nor Latin, or with no letter', id]);
    if (s.mixed) says.push(['texts with Greek and Latin letters in one field: marked by the greater part', id]);
    return { role: 'edition', lang: s.lang, t };
  });
  const size = (k: string, v: string): Fact[] => { const n = Number(v); return v.trim() && Number.isFinite(n) && n ? [{ k: n < 0 ? `${k}, broken` : k, v: Math.abs(n), u: 'cm', s: 0 }] : []; };
  const books = r.literatur!.split('#').map(one).filter(Boolean);
  for (const b of books) for (const m of b.matchAll(/\b(PAT|IGLS 17,(?: 1,)?) (\d+[a-z]?)/g)) says.push(['pairs that may be the same stone as a row of the Palmyra table', `${id}: ${m[0]}`]);
  const erased = texts.some((t) => t.t.includes('[['));
  if (erased) says.push(['texts with words that were erased in antiquity', id]);
  // The name of the place stands on the page in the record of the place, when it is joined for certain; every other word of the edition stands here.
  const certain = named?.spot.is === 'at' && !named.spot.doubt && ancient && r.pl_ancient_loc1!.trim();
  const found = [...new Set([one(r.fundstelle), certain ? '' : ancient, certain && one(r.fundstelle) ? '' : modern].filter(Boolean))].join('; ');
  const point = pointOf(r.koordinaten1!);
  if (r.koordinaten1!.trim() && !point) says.push(['points that cannot be read', `${id}: ${r.koordinaten1}`]);
  return {
    slug: `edh-${slugify(id)}`, loc: id, number: id,
    label: `${upper(type.plain ?? 'inscription')}${named ? ` from ${named.label}` : ''} (${id})`,
    date: edhDate(r.dat_jahr_a!, r.dat_jahr_e!),
    facts: [...fact('object type', thing.full), ...fact('material', stuff.full), ...fact('type of text', type.full), ...fact('language', language),
      ...size('height', r.hoehe!), ...size('width', r.breite!), ...size('depth', r.tiefe!), ...fact('place of finding', found), ...fact('present location', one(r.aufbewahrung)), ...fact('edition', books.slice(0, 6).join('; ')),
      ...(erased ? fact('signs in the text', 'double square brackets: erased in antiquity') : [])],
    ext: { edh: id, ...(one(r.tm_nr) ? { trismegistos: one(r.tm_nr) } : {}) }, texts, signs: [],
    spot: named?.spot ?? { is: 'at' }, ...(ancient ? { place: { name: r.fo_antik!, ...(one(r.pl_ancient_loc1) ? { pleiades: one(r.pl_ancient_loc1) } : {}) } } : modern ? { place: { name: modern } } : {}),
    ...(point ? { point } : {}), people: [...r.people_uris!.matchAll(/wikidata\.org\/(?:wiki|entity)\/(Q\d+)\b/g)].map((m) => m[1]!), ...(one(r.aufbewahrung) ? { where: one(r.aufbewahrung) } : {}),
    language: language ?? 'not said', hasType: Boolean(thing.plain), says,
  };
}

// ── Palmyra ───────────────────────────────────────────────────────────────────────────────────────────────

export const PALMYRA_COLUMNS = ['PAT_number', 'IGLS_number', 'CIS', 'RES', 'Year_min', 'Year_max', 'Language', 'Medium', 'object_type', 'topic_primary', 'topic_secondary', 'building_name', 'Insitu?', 'Insitu_context', 'secondary_context', 'Latitude', 'Longitude'] as const;
const nothing = (s: string): boolean => /^(?:unknown)?$/i.test(s);

/** A row of the table of Palmyra. Nothing: it has none of the numbers that name an inscription. */
export function readPalmyra(r: Row, w: Words): Stone | undefined {
  const numbers = ([['PAT', r.PAT_number], ['IGLS', r.IGLS_number], ['RES', r.RES], ['CIS', r.CIS]] as const).map(([k, v]) => [k, one(v)] as const).filter(([, v]) => v);
  const first = numbers.find(([k]) => k !== 'CIS');
  if (!first) return undefined;
  const number = first.join(' '), says: Stone['says'] = [];
  const word = (table: Record<string, string>, column: string, v: string): string | undefined => { if (v && !Object.hasOwn(table, v)) says.push([UNKNOWN_WORD, `Palmyra, ${column}: ${v}`]); return v && Object.hasOwn(table, v) ? table[v] : undefined; };
  const language = word(w.palmyra.language, 'Language', one(r.Language));
  const medium = one(r.Medium), material = w.palmyra.no_material.includes(medium) ? undefined : word(w.palmyra.material, 'Medium', medium);
  const type = one(r.object_type).replace(/^unknown (?=\S)/i, ''), thing = nothing(type) ? '' : type;
  const building = nothing(one(r.building_name)) ? '' : one(r.building_name);
  const [context, inSitu] = [one(r.secondary_context), one(r['Insitu?']) === 'yes'];
  const there = inSitu ? one(r.Insitu_context) || building : /^unknown\b/i.test(context) ? '' : context;
  let spot: Spot = { is: 'at' };
  if (!inSitu) {
    if (w.palmyra.elsewhere.some((x) => context.includes(x))) spot = { is: 'elsewhere', words: context };
    else if (!context || /^unknown$/i.test(context)) spot = { is: 'at', doubt: 'the edition does not know the spot' };
    // "unknown (brought to … by his workers)", "probably placed in the south portico", "discovered in(?) the hypogeum": the words of the edition stay.
    else if (/\b(?:unknown|probably|perhaps|possibly)\b|\?/i.test(context)) spot = { is: 'at', doubt: `the edition is not sure of the spot: "${context}"` };
  } else if (/\b(?:unknown|probably|perhaps|possibly)\b|\?/i.test(there)) spot = { is: 'at', doubt: `the edition is not sure of the spot: "${there}"` };
  if (/^unknown\b./i.test(context)) says.push(['stones whose spot is unknown, with more words of the edition', `${number}: ${context}`]);
  const topics = [...new Set([r.topic_primary, r.topic_secondary].map(one).filter((x) => !nothing(x)))].join(', ');
  const point = pointOf(`${one(r.Latitude)},${one(r.Longitude)}`);
  return {
    slug: `palmyra-${slugify(number)}`, loc: number, number,
    // Without a type the label says only that it is an inscription: "fragment" would be a word that the edition does not use of it.
    label: `${thing ? `${upper(thing)} with ${language ? `a ${language}` : 'an'} inscription` : `${language ? `${language} i` : 'I'}nscription`}, ${building || 'Palmyra'} (${number})`,
    date: palmyraDate(r.Year_min!, r.Year_max!),
    facts: [...fact('object type', thing), ...fact('material', material), ...fact('type of text', topics), ...fact('language', language), ...fact('building', building), ...fact('place of finding', there),
      ...(numbers.length > 1 ? fact('edition', numbers.map((n) => n.join(' ')).join('; ')) : [])],
    ext: first[0] === 'PAT' ? { pat: first[1] } : {}, texts: [], signs: [], spot, ...(point ? { point } : {}), people: [], language: language ?? 'not said', hasType: Boolean(thing), says,
  };
}

// ── IAph ──────────────────────────────────────────────────────────────────────────────────────────────────

const div = (x: Xml, key: 'type' | 'n', value: string): Xml[] => all(x, 'div').filter((d) => d.attrs[key] === value);
const rs = (x: Xml, type: string): string[] => all(x, 'rs').filter((r) => r.attrs.type === type).map(textOf).filter((s) => /[\p{L}\p{N}]/u.test(s));

/** The number of an inscription as the edition prints it: "1.2" for iAph010002. */
export const iaphNumber = (id: string): string => { const m = /^iAph(\d\d)(\d{4})$/.exec(id); return m ? `${Number(m[1])}.${Number(m[2])}` : id; };

/** Whether the words of a find-spot name the city, a spot outside it, or none. */
export function iaphSpot(found: string, w: Words): Spot {
  const low = found.toLowerCase(), has = (list: readonly string[]): boolean => list.some((x) => low.includes(x.toLowerCase()));
  // "Walls, South-east: seen in 1705, and later in Karaçasu": found in the city, and the other place stays in the words.
  const begins = w.iaph.in_city.some((x) => low.startsWith(x.toLowerCase()));
  if (has(w.iaph.elsewhere) && begins) return { is: 'at', doubt: `the edition names another place too: "${found}"` };
  if (has(w.iaph.elsewhere)) return { is: 'elsewhere', words: found };
  if (/\d ?km\b|kilomet|\bnear aphrodisias\b/i.test(found)) return { is: 'at', doubt: `not in the city itself, in the words of the edition: "${found}"` };
  return has(w.iaph.in_city) ? { is: 'at' } : { is: 'at', doubt: found && !/^unknown\W*$/i.test(found) ? `the edition names no spot: "${found}"` : 'the edition does not know the spot' };
}

/** The licence that a file of IAph states, for the test that it is still the one that was read. */
export const iaphLicence = (text: string): boolean => /Creative Commons licence Attribution 2\.5\b/.test(text.replace(/<[^>]*>/g, '')) && text.includes('creativecommons.org/licenses/by/2.5/');

export function readIaph(name: string, text: string, w: Words): Stone {
  const x = readXml(text, { doctype: 'pass over' }), says: Stone['says'] = [];
  const id = /^(iAph\d{6})\.xml$/.exec(name)?.[1];
  if (!id || x.name !== 'TEI.2' || x.attrs.id !== id) throw new Error('it is no inscription of this edition, or its number is not that of its file');
  const title = textOf(all(x, 'title')[0] ?? x);
  if (!title) throw new Error('it has no title');
  const editions = div(x, 'type', 'edition'), parts = editions.flatMap(stoneParts);
  if (!editions.length) says.push(['files without an edition of the text', id]);
  for (const p of parts) if (!p.lang) says.push(['texts whose language the edition does not say', id]);
  const translations = div(x, 'type', 'translation').map(translationText).filter((t) => !saysNone(t));
  const languages = [...new Set(parts.map((p) => spoken(w, p.lang)).filter((l) => l !== undefined))];
  const found = rs(x, 'found')[0] ?? '', last = rs(x, 'lastLocation')[0];
  const dates = div(x, 'n', 'date').flatMap((d) => all(d, 'date')).map((d) => ({ from: d.attrs.notBefore, to: d.attrs.notAfter, exact: d.attrs.exact, words: textOf(d) }));
  const type = rs(x, 'objectType').join(', '), signs = signsOf(parts), number = iaphNumber(id);
  return {
    slug: `iaph-${id.slice(4)}`, loc: id, number: `IAph ${number}`, label: title.replace(/(?<!\.)\.$/, ''), date: iaphDate(dates),
    facts: [...fact('object type', type), ...fact('material', rs(x, 'material').join(', ')), ...fact('type of text', rs(x, 'textType').join(', ')), ...fact('language', languages.join(' and ')),
      ...fact('place of finding', found), ...fact('present location', last), ...fact('inventory number', rs(x, 'invNo').join('; ')), ...signFacts(signs)],
    ext: { iaph: id }, texts: [...parts.map((p): Text => ({ role: 'edition', lang: p.lang ?? 'und', t: p.t })), ...translations.map((t): Text => ({ role: 'translation', lang: 'en', t }))], signs,
    spot: iaphSpot(found, w), people: [], ...(last ? { where: last } : {}), language: languages.join(' and ') || 'not said', hasType: Boolean(type), says,
  };
}
/** The facts say the double brackets in words: the house style takes the marks of a wiki link out of a fact. */
const signFacts = (signs: StonePart['signs']): Fact[] => fact('signs in the text', [...(signs.includes('[[ ]]') ? ['double square brackets: erased or struck out on the stone'] : []), ...(signs.includes('⟨ ⟩') ? ['⟨ ⟩: added by the editor, never on the stone'] : [])].join('; '));

// ── DHARMA ────────────────────────────────────────────────────────────────────────────────────────────────

const LANGUAGE_TAGS: Record<string, string> = { eng: 'en', nld: 'nl', 'nld-Latn': 'nl', ind: 'id', 'ind-Latn': 'id', fra: 'fr', deu: 'de' };
/** The words of a title without its number in a list and without the brackets at its end that hold a number or a date. */
export function dharmaLabel(title: string): string {
  const t = one(title).replace(/^N\. ?\d+\.? /, '');
  const m = /^(.+?) ?\(([^()]*)\)$/.exec(t);
  return m && /Śaka|Ś\b|\bCE\b|\bc\.|century|\d-\d|date lost|^[NE]\. ?\d+/.test(m[2]!) ? m[1]!.trim() : t;
}
/** The licence that the file itself states. */
export const dharmaLicence = (x: Xml): string => all(x, 'licence').map((l) => `${l.attrs.target ?? ''} ${textOf(l)}`).join(' | ');
export const DHARMA_LICENCE = 'https://creativecommons.org/licenses/by-sa/4.0/ CC BY-SA 4.0';

export function readDharma(path: string, x: Xml, w: Words): Stone {
  const says: Stone['says'] = [], id = /DHARMA_(INSIDENK[\w-]+)\.xml$/.exec(path)?.[1];
  if (!id || x.name !== 'TEI') throw new Error('it is no inscription of this edition');
  const title = textOf(all(x, 'title')[0] ?? x);
  if (!title) throw new Error('it has no title');
  /** The names beside a kind of work, each once: they are the credit of the text. */
  const people = (what: RegExp): string => [...new Set(all(x, 'respStmt').filter((r) => what.test(textOf(all(r, 'resp')[0] ?? r))).flatMap((r) => all(r, 'persName').map((p) => p.kids.filter((k): k is Xml => typeof k !== 'string').map(textOf).join(' ') || textOf(p))))].join(', ');
  const by = people(/^intellectual authorship of edition$/i) || people(/^authors? of digital edition$/i);
  const parts = div(x, 'type', 'edition').flatMap(stoneParts)
    // "Blank" beside a side without a text, and "Illegible.", are words of the editor.
    .map((p) => ({ ...p, t: p.t.replace(/^(?:Blank|Illegible)\b\.?(?: \/ |$)|(?:^| )(?:Blank|Illegible)\.?$/g, '').trim() })).filter((p) => p.t);
  if (!parts.length) says.push(['editions without a text', id]);
  if (parts.some((p) => !p.lang)) says.push(['texts whose language the edition does not say', id]);
  const translations = div(x, 'type', 'translation').flatMap((d): Text[] => {
    const t = translationText(d);
    if (saysNone(t)) return [];
    // A translation that the file took from a printed book: the licence of the file does not reach the rights in that book.
    const from = [d, ...all(d, 'div')].map((e) => e.attrs.source).find(Boolean);
    if (from) { says.push(['translations taken from a printed book: not copied', `${id}: ${from}`]); return []; }
    return [{ role: 'translation', lang: LANGUAGE_TAGS[d.attrs['xml:lang'] ?? 'eng'] ?? d.attrs['xml:lang']!, t, ...(by ? { by } : {}) }];
  });
  const languages = [...new Set(parts.map((p) => spoken(w, p.lang)).filter((l) => l !== undefined))], signs = signsOf(parts), date = dharmaDate(title);
  return {
    slug: `dharma-${slugify(id.replace(/_/g, '-'))}`, loc: id, number: id, label: dharmaLabel(title), date,
    facts: [...fact('language', languages.join(' and ')), ...signFacts(signs)], ext: { dharma: id },
    texts: [...parts.map((p): Text => ({ role: 'transliteration', lang: p.lang ?? 'und', t: p.t, ...(by ? { by } : {}) })), ...translations], signs,
    spot: { is: 'at' }, place: { name: title }, people: [], language: languages.join(' and ') || 'not said', hasType: false, says,
  };
}
/** The facts of a stone with those of its date. */
export const factsOf = (s: Stone): Fact[] => [...s.facts, ...dateFact(s.date)];
