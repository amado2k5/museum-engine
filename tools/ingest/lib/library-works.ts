import { basename, dirname, join } from 'node:path';
import { elements, readXml, xmlText, type Xml } from './xml-lite.ts';
import { slugify } from './slug.ts';
import type { Fact, Rec } from './types.ts';
import type { Gate } from './gate.ts';
import type { ManifestLine } from './manifest.ts';
import { blockReader } from './names-in.ts';

type Part = { n: string; t: string };
type Work = {
  key: string; number: string; label: string; slug: string; lang: string; parts: Part[];
  ext: Record<string, string>; author?: string; authorId?: string; foreign?: string;
  facts: Fact[]; date?: number; scripture?: boolean; form: 'text' | 'transliteration';
};

const local = (x: Xml) => x.name.split(':').at(-1);
const compact = (v: string) => v.replace(/\s+/g, ' ').trim();
function edition(node: Xml): string {
  const tag = local(node);
  if (tag === 'lb') return ' / ';
  if (tag === 'gap') return '[…]';
  const content = node.children.map((child) => typeof child === 'string' ? child : edition(child)).join('');
  if (tag === 'supplied') return '[' + content + ']';
  if (tag === 'ex') return '(' + content + ')';
  return content;
}

export function readEdition(xml: string, path: string, plain?: string): Work | undefined {
  const root = readXml(xml);
  const syriac = path.startsWith('texts/syriac-corpus/');
  const statement = elements(root, 'titleStmt')[0], text = elements(root, 'text')[0];
  if (!statement || !text) return undefined;
  const titles = elements(statement, 'title');
  const title = titles.find((x) => x.attrs.level === 'a') ?? titles.find((x) => compact(xmlText(x)) !== 'Digital Syriac Corpus');
  if (!title) return undefined;
  const label = compact(title.children.map((node) => typeof node === 'string' ? node : local(node) === 'foreign' ? '' : xmlText(node)).join(''));
  const foreign = elements(title, 'foreign')[0];
  const name = basename(path, '.xml').replace(/^DHARMA_/, '');
  const divs = elements(text, 'div').filter((x) => x.attrs.n);
  const lang = text.attrs['xml:lang'] ?? elements(text, 'div')[0]?.attrs['xml:lang'] ?? (syriac ? 'syr' : '');
  const body = elements(text, 'body')[0] ?? text;
  const parts = plain !== undefined ? [{ n: '1', t: plain }] : (syriac && divs.length ? divs : [body]).map((x, i) => ({ n: x.attrs.n ?? String(i + 1), t: compact(edition(x)) }));
  const key = syriac ? 'syriac-corpus' : 'dharma';
  const ext: Record<string, string> = { [key]: name };
  const linked = /\/work\/(\d+)/.exec(title.attrs.ref ?? '')?.[1];
  if (syriac && linked) ext['syriaca-work'] = linked;
  const author = elements(statement, 'author')[0];
  const authorId = /\/person\/(\d+)/.exec(author?.attrs.ref ?? '')?.[1];
  const pub = elements(root, 'publicationStmt')[0];
  const year = pub && elements(pub, 'date').map((d) => /^(\d{1,4}) CE$/.exec(compact(xmlText(d)))?.[1]).find(Boolean);
  const monograph = elements(root, 'monogr')[0];
  const editors = elements(statement, 'respStmt').flatMap((r) => elements(r, 'name')).map((n) => compact(xmlText(n))).filter(Boolean);
  const source = syriac ? monograph && compact(xmlText(monograph)) : editors.join('; ');
  const facts: Fact[] = source ? [{ k: 'edition', v: source, s: 0 }] : [];
  return {
    key, number: name, label, lang, ext, facts, parts: parts.filter((p) => p.t.trim()),
    slug: syriac ? slugify(label) || 'syriac-' + name : 'dharma-' + slugify(name),
    ...(syriac && author ? { author: compact(xmlText(author)), authorId } : {}),
    ...(syriac && foreign ? { foreign: compact(xmlText(foreign)) } : {}),
    ...(syriac && year ? { date: Number(year) } : {}),
    scripture: syriac && /\b(?:psalter|gospel|psalms)\b/i.test(label), form: 'text',
  };
}

const sites = new Set(['Kuyunjik','Babylon','Nippur','Sippar','Uruk','Kalhu','Assur','Lagaš','Sippar-Amnanum']);
type Fragment = {
  _id: string; collection?: string; genres?: { category: string[]; uncertain: boolean }[];
  publication?: string; script?: { period?: string }; externalNumbers?: { cdliNumber?: string }; atf?: string;
};
export function fragment(row: Fragment): Work | undefined {
  const genre = row.genres?.find((g) => g.category?.[0] === 'CANONICAL' && !g.uncertain);
  const site = row.collection?.replace(/ \([^)]*\)$/, '');
  if (!genre || !site || !sites.has(site) || !row._id) return undefined;
  const ext: Record<string, string> = { ebl: row._id };
  const cdli = row.externalNumbers?.cdliNumber;
  if (cdli) ext.cdli = cdli;
  const facts: Fact[] = [];
  if (row.publication) facts.push({ k: 'edition', v: row.publication, s: 0 });
  if (row.script?.period && row.script.period !== 'None') facts.push({ k: 'period', v: row.script.period, s: 0 });
  return {
    key: 'ebl', number: row._id, label: 'Fragment ' + row._id + ': ' + genre.category.at(-1),
    slug: 'ebl-' + slugify(row._id), facts, ext, form: 'transliteration',
    lang: /^%sux/m.test(row.atf ?? '') ? 'sux' : 'akk',
    parts: row.atf?.trim() ? [{ n: '1', t: row.atf }] : [],
  };
}

type WorkText = { v: 1; work: string; lang: string; form: Work['form']; licence: string; credit: string; url: string; parts: Part[] };

export function works(gate: Gate, files: ManifestLine[], missing: string[]): Map<string, WorkText> {
  const texts = new Map<string, WorkText>();
  const seen = new Set<string>();
  const paths = new Map(files.map((l) => [l.local_path, l]));
  const sources = { 'syriac-corpus': 'source/syriac-corpus', ebl: 'source/ebl-fragments', dharma: 'source/dharma-nusantara-philology' };
  const read = (path: string) => gate.usable(path) && gate.licence(path, 'text').copy ? gate.look(path)?.toString('utf8') : undefined;
  const linkedWorks = new Map<string, string[]>();
  for (const line of files) {
    if (!Object.hasOwn(sources, line.source) || line.local_path.endsWith('.txt')) continue;
    const source = sources[line.source as keyof typeof sources];
    const dataset = gate.run.record(source);
    if (!dataset) throw new Error('The museum needs ' + source);
    const raw = read(line.local_path);
    if (!raw) continue;
    const plainPath = join(dirname(dirname(line.local_path)), 'plain', basename(line.local_path) + '.txt');
    const plain = paths.has(plainPath) ? read(plainPath) : undefined;
    const entries = line.source === 'ebl' ? (JSON.parse(raw) as Fragment[]).map(fragment) : [readEdition(raw, line.local_path, plain)];
    for (const work of entries) {
      if (!work) continue;
      const key = work.key + ':' + work.number;
      if (seen.has(key)) { missing.push(line.local_path + ': duplicate number ' + work.number); continue; }
      seen.add(key);
      const id = gate.registry.mint('work', [work.slug], [key]);
      const author = work.authorId && gate.registry.lookup(['syriaca:' + work.authorId]);
      if (work.author && !author) work.facts.push({ k: 'author', v: work.author, s: 0 });
      const rec: Rec = {
        id, kind: 'text', label: work.label, imp: 3, ext: work.ext, prov: { by: 'ingest/library', v: 1 },
        src: [{ id: source, loc: work.number, url: line.source_url, at: gate.dayOf(line.local_path) }],
        ...(work.foreign ? { names: [{ t: work.foreign, lang: 'syr', s: 0 }] } : {}),
        ...(work.date ? { start: { y: work.date, p: 'circa', s: 0 } } : {}),
        ...(author ? { rel: [['written_by', author, { s: 0 }]] } : {}),
        ...(work.facts.length ? { facts: work.facts } : {}), x: { ...(work.scripture ? { scripture: true } : {}) },
      };
      if (work.scripture) missing.push(id + ': scripture');
      const number = work.ext['syriaca-work'];
      if (number) {
        const editions = linkedWorks.get(number) ?? [];
        editions.push(id);
        linkedWorks.set(number, editions);
      }
      const filename = 'texts/work/' + id.split('/')[1] + '.' + work.lang + '.json';
      const credit = dataset.facts?.find((f) => f.k === 'publisher')?.v ?? dataset.label;
      const content: WorkText = { v: 1, work: id, lang: work.lang, form: work.form, licence: line.license, credit: String(credit), url: line.source_url, parts: work.parts };
      const names = blockReader(work.parts.map((p) => p.t).join(' '));
      if (names.length) { gate.run.caught(gate.step, id, names); continue; }
      if (work.parts.length && work.lang && /^[a-zA-Z0-9-]+$/.test(work.lang) && line.license && credit) {
        rec.x!.texts = [{ file: filename, lang: work.lang, form: work.form, licence: line.license, s: 0 }];
      } else missing.push(id + ': missing text or language');
      if (gate.add(rec, { lines: [[line.local_path, ...(plain ? [plainPath] : [])]], raw: [work.author ?? '', line.source_url] }) && rec.x!.texts) texts.set(filename, content);
    }
  }
  for (const [number, editions] of linkedWorks) {
    if (editions.length > 1) missing.push('Perhaps the same work ' + number + ': ' + editions.join(' | '));
  }
  return texts;
}
