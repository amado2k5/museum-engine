import { elements, readXml, xmlText, type Xml } from './xml-lite.ts';
import { cleanTitle } from './library.ts';

export const value = (v: unknown): string | undefined => typeof v === 'string' ? v.trim() || undefined : undefined;
export const words = (v: unknown) => Array.isArray(v) ? v.map(value).filter(Boolean).join('; ') : value(v);
const field = (node: Xml | undefined) => node && value(xmlText(node));

export function marc(xml: string) {
  const fields = elements(readXml(xml), 'datafield');
  const extract = (tag: string, codes: string, repeats?: string) => {
    const row = fields.find((n) => n.attrs.tag === tag && (!repeats || elements(n, 'subfield').some((s) => s.attrs.code === '6' && xmlText(s).startsWith(repeats + '-'))));
    if (!row) return undefined;
    return elements(row, 'subfield').filter((s) => codes.includes(s.attrs.code ?? '')).map(field).filter(Boolean).join(' ') || undefined;
  };
  return {
    title: extract('245', 'ab'), titleAr: extract('880', 'ab', '245'), author: extract('100', 'abcd'),
    place: extract('264', 'a'), publisher: extract('264', 'b'), date: extract('264', 'c'), extent: extract('300', 'a'),
  };
}

export function frus(xml: string) {
  const head = /<teiHeader\b[^>]*>[\s\S]*?<\/teiHeader>/.exec(xml)?.[0];
  if (!head || /<!DOCTYPE\b/i.test(xml)) throw new Error('FRUS needs a TEI header without a DOCTYPE');
  const root = readXml(head);
  const get = (tag: string, type?: string) => field(elements(root, tag).find((x) => !type || x.attrs.type === type));
  const title = get('title', 'complete');
  const id = get('idno', 'frus');
  const editors = elements(root, 'editor').map(field).filter(Boolean).join('; ');
  const pages = [...xml.matchAll(/<pb\b[^>]*\bn=["']([^"']+)["'][^>]*>/g)].map((m) => m[1]!).filter((x) => !x.startsWith('['));
  return { id, title, author: editors, publisher: get('publisher'), place: get('pubPlace'), date: get('date', 'publication-date'), pages };
}

export function pmc(record: Record<string, unknown>, xml?: string) {
  const authors = (xml ? elements(readXml(xml), 'contrib') : []).filter((n) => n.attrs['contrib-type'] === 'author').map((n) => {
    const surname = field(elements(n, 'surname')[0]), first = field(elements(n, 'given-names')[0]);
    return [first, surname].filter(Boolean).join(' ');
  }).filter(Boolean);
  const doi = value(record.doi);
  const pmcid = value(record.pmcid);
  const title = cleanTitle(value(record.title));
  const year = /\b(1[89]\d\d|20\d\d)\b/.exec(value(record.citation) ?? '')?.[1];
  return { doi, pmcid, year, title, author: authors.join('; '), retracted: /^true$/i.test(String(record.is_retracted)) };
}
