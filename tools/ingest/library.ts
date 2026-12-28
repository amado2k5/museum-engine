// The library step reads the holder's metadata through the gate. It never treats OCR as a source of facts.
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { pageCounts } from './lib/library-index.ts';
import { ROOT } from '../lib/paths.ts';
import { editionYear } from '../../site/lib/edition.ts';
import { Gate, type ImportRun } from './lib/gate.ts';
import { cleanCreator, cleanTitle, groupScans, langCodes, mainTitle, titleKey, type Scan } from './lib/library.ts';
import { frus, marc, pmc, value as text, words as strings } from './lib/library-metadata.ts';
import { imprint } from './lib/imprint.ts';
import { applyTitlePages } from './lib/library-titles.ts';
import { works } from './lib/library-works.ts';
import { slugify } from './lib/slug.ts';
import type { Fact, Rec } from './lib/types.ts';
import type { ManifestLine } from './lib/manifest.ts';
import type { Importer } from './run.ts';

const FILE = 'ingest/library.json';
type Settings = { v: 1; off: string[]; datasets: string[]; works: Record<string, string> };

export function readSettings(text: string): Settings {
  const value: Partial<Settings> = text.trim() ? JSON.parse(text) : { v: 1 };
  if (!value || typeof value !== 'object' || value.v !== 1) throw new Error(FILE + ' requires version 1');
  for (const key of Object.keys(value)) if (!['v', 'off', 'datasets', 'works'].includes(key)) throw new Error(FILE + ': unknown key ' + key);
  const { off = [], datasets = [], works = {} } = value;
  for (const list of [off, datasets]) {
    if (!Array.isArray(list) || list.some((x) => typeof x !== 'string' || !x.trim())) throw new Error(FILE + ': expected a list of names');
  }
  if (!works || typeof works !== 'object' || Array.isArray(works) || Object.entries(works).some(([s, w]) => !/^source\/[a-z0-9-]+$/.test(s) || !/^work\/[a-z0-9-]+$/.test(w))) {
    throw new Error(FILE + ': works maps source ids to work ids');
  }
  return { v: 1, off, datasets, works };
}

function linesOf(run: ImportRun, settings: Settings): ManifestLine[] {
  const lines: ManifestLine[] = [];
  for (const part of run.harvest.parts) for (const [path, line] of part.read.lines) {
    if (settings.off.includes(line.source) || run.harvest.isWithdrawn(path)) continue;
    const archive = line.source === 'archive-org' && /\/(?:_meta\.json|[^/]+\.pdf)$/.test(path);
    const aco = line.source === 'aco' && /\/(?:_record\.json|[^/]+_marcxml\.xml|[^/]+_hi\.pdf)$/.test(path);
    const frus = line.source === 'frus' && /^modern\/frus\/volumes\/[^/]+\.xml$/.test(path);
    const pmc = ['pmc', 'pmc-oa'].includes(line.source) && /\.(?:pdf|json|xml)$/.test(path);
    const article = ['plos', 'iraqi-journals', 'mdpi', 'anu', 'article', 'dergipark', 'brin', 'acl-anthology', 'periodica-polytechnica'].includes(line.source) && path.endsWith('.pdf');
    const dataset = ['zenodo', 'figshare', 'ads'].includes(line.source) && settings.datasets.some((prefix) => line.source_id.startsWith(prefix)) && path.endsWith('.pdf');
    const ebook = line.source === 'gutenberg' && /\.(?:txt|htm)$/.test(path);
    const sefaria = line.source === 'sefaria' && line.kind === 'text' && path.endsWith('.json');
    const work = (line.source === 'ebl' && path === 'texts/ebl/fragments.json') ||
      (line.source === 'syriac-corpus' && /^texts\/syriac-corpus\/data\/tei\/\d+\.xml$/.test(path)) ||
      (line.source === 'dharma' && /^texts\/dharma\/nusantara-philology\/(?:editions\/[^/]+\.xml|plain\/[^/]+\.xml\.txt)$/.test(path));
    if (archive || aco || frus || pmc || article || dataset || ebook || sefaria || work) lines.push(line);
  }
  return lines.sort((a, b) => a.local_path.localeCompare(b.local_path));
}

type Volume = { v: string; aco?: string; ia?: string; file?: string; f?: string; leaves?: number; printed?: number; n?: number };
type Book = {
  title: string; author?: string; publisher?: string; language?: string; when?: string; kind: string;
  page: string; key?: string; number: string; paths: string[]; volumes: Volume[]; titleAr?: string;
  facts?: Fact[]; extra?: Record<string, unknown>;
};

// A similar title warrants a comparison, never a new join.
export function similarBooks(books: Book[]): string[] {
  const titles = new Map<string, string[]>();
  for (const book of books) {
    if (book.kind !== 'book') continue;
    const key = titleKey(cleanTitle(book.title));
    if (!key) continue;
    const paths = titles.get(key) ?? [];
    paths.push(book.paths[0]!);
    titles.set(key, paths);
  }
  return [...titles.values()].filter((paths) => paths.length > 1).map((paths) => paths.join(' | ')).sort();
}

function give(gate: Gate, settings: Settings, book: Book, missing: string[]): boolean {
  const label = mainTitle(cleanTitle(book.title));
  const line = gate.line(book.paths[0]!);
  if (!label || !/^https?:\/\//.test(book.page)) {
    missing.push(line.local_path + ': missing title or address');
    return false;
  }
  const date = imprint(book.when, editionYear());
  if (date.review) missing.push(line.local_path + ': date needs review');
  const licence = gate.licence(line.local_path, 'data');
  if (!licence.copy) return false;
  const slug = slugify(label, 80);
  if (book.kind === 'scripture' && book.key === 'gutenberg') missing.push(line.local_path + ': scripture, no quotation');
  const id = gate.registry.mint('source', [slug, slugify(label + ' ' + (date.start?.y ?? ''), 80), slugify(label + ' ' + book.number, 80), slugify(book.number)].filter(Boolean), book.key ? [book.key + ':' + book.number] : []);
  const facts = [...(book.facts ?? [])];
  if (date.fact) facts.push(date.fact);
  for (const [k, v] of [['author', book.author], ['publisher', book.publisher], ['language', book.language], ['full title', book.title !== label ? book.title : undefined]] as const) {
    if (v) facts.push({ k, v, s: 0 });
  }
  const work = settings.works[id];
  if (work && !gate.run.record(work)) throw new Error(FILE + ': no record for ' + work);
  const rec: Rec = {
    id, kind: book.kind, label, imp: 3, page: book.page, lic: licence.cls,
    ...(book.key ? { ext: { [book.key]: book.number } } : {}), prov: { by: 'ingest/library', v: 1 },
    ...(date.start ? { start: date.start } : {}), ...(date.end ? { end: date.end } : {}),
    ...(facts.length ? { facts } : {}), ...(book.titleAr && book.titleAr !== label ? { names: [{ t: book.titleAr, lang: 'ar', s: 0 }] } : {}),
    ...(work ? { rel: [['edition_of', work, { s: 0 }]] } : {}),
    src: [{ id, url: book.page, at: gate.dayOf(line.local_path) }],
    x: { basis: line.license, basis_title: 'catalogue', indexed: book.volumes.some((v) => !!v.n),
      ...(book.volumes.length ? { vols: book.volumes, locator: 'the leaf of the scan, counted from 1' } : {}), ...book.extra },
  };
  return gate.add(rec, { lines: [book.paths], raw: [book.author, book.publisher, book.page].filter((x): x is string => !!x) });
}

function archive(gate: Gate, lines: ManifestLine[], missing: string[]): Book[] {
  const folders = new Map<string, ManifestLine[]>();
  for (const line of lines) {
    const folder = dirname(line.local_path);
    if (!folders.has(folder)) folders.set(folder, []);
    folders.get(folder)!.push(line);
  }
  const scans: Scan[] = [];
  const paths = new Map<Scan, string[]>();
  const { count, close } = pageCounts();
  const printed = new Map<Scan, number>();
  try {
    for (const [folder, files] of folders) {
      const meta = files.find((l) => l.local_path.endsWith('/_meta.json'));
      if (!meta || !gate.usable(meta.local_path) || !gate.licence(meta.local_path, 'data').copy) continue;
      const bytes = gate.look(meta.local_path);
      if (!bytes) continue;
      const record = JSON.parse(bytes.toString('utf8')).metadata;
      if (!record || !text(record.title)) {
        missing.push(meta.local_path + ': no title');
        continue;
      }
      const pdfs = files.filter((l) => l.local_path.endsWith('.pdf') && gate.usable(l.local_path) && gate.licence(l.local_path, 'data').copy);
      if (!pdfs.length) {
        missing.push(meta.local_path + ': no usable scan');
        continue;
      }
      const row = count?.get(folder);
      const scan: Scan = {
        ia: meta.source_id, folder, indexed: !!row, pages: Number(record.imagecount) || undefined, text_pages: Number(row?.n ?? 0),
        meta: { title: text(record.title), creator: strings(record.creator), date: text(record.date) ?? text(record.year),
          publisher: text(record.publisher), language: strings(record.language), volume: text(record.volume) },
      };
      scans.push(scan);
      printed.set(scan, Number(row?.printed ?? 0));
      paths.set(scan, [meta.local_path, ...pdfs.map((p) => p.local_path)]);
    }
  } finally {
    close();
  }
  return groupScans(scans).map((g) => {
    const first = g.vols[0]!.scan;
    const volumes = g.vols.map(({ v, scan }) => ({
      v, ia: scan.ia, f: scan.folder, ...(scan.pages ? { leaves: scan.pages } : {}),
      ...(scan.indexed ? { n: scan.text_pages, printed: printed.get(scan) } : {}),
    }));
    return {
      title: g.title, titleAr: g.titleAr, kind: g.kind, key: 'ia', number: first.ia!,
      author: cleanCreator(first.meta?.creator), when: first.meta?.date, publisher: first.meta?.publisher,
      language: langCodes(first.meta?.language).join(', '), page: 'https://archive.org/details/' + first.ia,
      paths: [...g.vols.map((v) => v.scan), ...g.alt].flatMap((s) => paths.get(s)!), volumes,
    };
  });
}

function metadata(gate: Gate, line: ManifestLine): string | undefined {
  const path = line.local_path;
  if (!gate.usable(path) || !gate.licence(path, 'data').copy) return undefined;
  const content = gate.look(path)?.toString('utf8');
  if (path.endsWith('.xml') && content && /<!DOCTYPE\b/i.test(content)) {
    gate.hold(path, 'XML with a DOCTYPE needs review');
    return undefined;
  }
  return content;
}

function catalogues(gate: Gate, lines: ManifestLine[], missing: string[]): Book[] {
  const groups = new Map<string, Book>();
  const paths = new Map(lines.map((l) => [l.local_path, l]));
  for (const line of lines) {
    if (!line.local_path.endsWith('/_record.json')) continue;
    const raw = metadata(gate, line);
    if (!raw) continue;
    const data = JSON.parse(raw);
    const volume = text(data.id);
    if (!volume) continue;
    const folder = dirname(line.local_path);
    const pdf = paths.get(folder + '/' + volume + '_hi.pdf');
    if (!pdf || !gate.usable(pdf.local_path) || !gate.licence(pdf.local_path, 'data').copy) {
      missing.push(line.local_path + ': no usable PDF');
      continue;
    }
    const xml = paths.get(folder + '/' + volume + '_marcxml.xml');
    const source = xml && metadata(gate, xml);
    const card = source ? marc(source) : undefined;
    const title = card?.title ?? text(data.title);
    const page = text(data.aco_url) ?? text(data.handle);
    if (!title || !page) {
      missing.push(line.local_path + ': no title or address');
      continue;
    }
    const library = volume.split('_')[0]!;
    const number = text(data.bsn) ? library + ':' + data.bsn : volume;
    const when = text(data.date_statement) ?? text(data.date) ?? card?.date;
    const date = imprint(when, editionYear());
    const last = date.end?.y ?? date.start?.y;
    const restricted = !last || last >= 1931;
    const extras = restricted ? { limits: { index: false, search: false, quote_words: 40, page_pictures: false } } : {};
    if (!groups.has(number)) groups.set(number, {
      title, titleAr: card?.titleAr, author: card?.author ?? strings(data.authors),
      publisher: card?.publisher ?? text(data.publisher), when, page, number, key: 'aco', kind: 'book',
      paths: [], volumes: [], facts: [], extra: extras,
    });
    const book = groups.get(number)!;
    if (restricted) book.extra = extras;
    book.paths.push(line.local_path, pdf.local_path, ...(source && xml ? [xml.local_path] : []));
    book.volumes.push({ v: text(data.volume)?.replace(/^v\./i, '') ?? String(book.volumes.length + 1), aco: volume });
    const place = card?.place ?? text(data.place);
    if (place && !book.facts!.some((f) => f.k === 'place of printing')) book.facts!.push({ k: 'place of printing', v: place, s: 0 });
  }
  return [...groups.values()];
}

function documents(gate: Gate, lines: ManifestLine[], missing: string[]): Book[] {
  const books: Book[] = [];
  for (const line of lines) {
    const raw = metadata(gate, line);
    if (!raw) continue;
    const data = frus(raw);
    if (!data.id || !data.title) {
      missing.push(line.local_path + ': missing FRUS id or title');
      continue;
    }
    books.push({
      title: data.title, author: data.author, publisher: data.publisher, when: data.date, key: 'frus', number: data.id,
      page: 'https://history.state.gov/historicaldocuments/' + data.id, kind: 'book', paths: [line.local_path], volumes: [],
      facts: data.place ? [{ k: 'place of printing', v: data.place, s: 0 }] : [],
      extra: { title_page: { text: data.title }, locator: 'the printed page of the volume' },
    });
  }
  return books;
}

function articles(gate: Gate, lines: ManifestLine[], missing: string[]): Book[] {
  const paths = new Map(lines.map((l) => [l.local_path, l]));
  const books = new Map<string, Book>();
  for (const line of lines) {
    if (!line.local_path.endsWith('.json')) continue;
    const raw = metadata(gate, line);
    const base = line.local_path.slice(0, -5);
    const xml = paths.get(base + '.xml');
    const body = xml && metadata(gate, xml);
    if (!raw) continue;
    const data = pmc(JSON.parse(raw), body);
    const number = data.doi ?? data.pmcid;
    if (data.retracted || !number || !data.title || !data.pmcid) {
      missing.push(line.local_path + ': withdrawn or missing identifying metadata');
      continue;
    }
    const pdf = paths.get(base + '.pdf');
    const files = [line.local_path, ...(body && xml ? [xml.local_path] : [])];
    if (pdf && gate.usable(pdf.local_path) && gate.licence(pdf.local_path, 'data').copy) files.push(pdf.local_path);
    const prior = books.get(number);
    if (prior) {
      prior.paths.push(...files);
      continue;
    }
    books.set(number, {
      title: data.title, author: data.author, when: data.year, kind: 'article', number, key: data.doi ? 'doi' : 'pmcid',
      page: 'https://pmc.ncbi.nlm.nih.gov/articles/' + data.pmcid + '/', paths: files, volumes: [],
      extra: { title_page: { text: data.title }, locator: 'the page of the PDF, counted from 1' },
    });
  }
  return [...books.values()];
}

const folded = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').trim();

function firstPages(gate: Gate, lines: ManifestLine[], input: string, books: Book[], missing: string[]): Book[] {
  const pdfs = new Map(lines.filter((l) => l.local_path.endsWith('.pdf')).map((l) => [l.local_path, l]));
  const results: Book[] = [];
  for (const row of input.split('\n')) {
    if (!row.trim()) continue;
    const item = JSON.parse(row);
    const line = pdfs.get(item.path);
    if (!line) throw new Error('Article title has no manifest line: ' + item.path);
    if (!gate.usable(item.path) || !gate.licence(item.path, 'data').copy) continue;
    if (!text(item.title) || !text(item.first_page) || !folded(item.first_page).includes(folded(item.title)) ||
        !['metadata', 'first page'].includes(item.title_from) || !text(item.by) || !text(item.on)) {
      missing.push(item.path + ': title needs first-page evidence');
      continue;
    }
    const doi = line.source === 'plos' ? '10.1371/' + basename(item.path, '.pdf') : undefined;
    const previous = doi && books.find((book) => book.key === 'doi' && book.number.toLowerCase() === doi.toLowerCase());
    if (previous) {
      previous.paths.push(item.path);
      continue;
    }
    results.push({
      title: item.title, author: strings(item.authors), when: item.year ? String(item.year) : undefined,
      key: doi ? 'doi' : undefined, number: doi ?? line.source_id, page: line.source_url,
      kind: 'article', paths: [item.path], volumes: [], extra: { title_from: item.title_from, locator: 'the page of the PDF, counted from 1' },
      facts: text(item.journal) ? [{ k: 'journal', v: item.journal, s: 0 }] : [],
    });
  }
  return results;
}

function electronic(gate: Gate, lines: ManifestLine[], missing: string[]): Book[] {
  const books: Book[] = [];
  const paths = new Map(lines.map((line) => [line.local_path, line]));
  for (const line of lines) {
    const path = line.local_path;
    if (!gate.usable(path) || !gate.licence(path, 'data').copy) continue;
    if (line.source === 'gutenberg' && path.endsWith('.txt')) {
      const bytes = gate.look(path);
      if (!bytes) continue;
      const head = bytes.subarray(0, 16384).toString('utf8').split(/\*\*\*\s*START OF/i)[0]!;
      const field = (name: string) => new RegExp('^' + name + ':\\s*([^\\r\\n]+)', 'im').exec(head)?.[1]?.trim();
      const number = /(?:^|\/)(\d+)(?:-[08])?\.txt$/i.exec(path)?.[1] ?? /^(\d+)$/.exec(line.source_id)?.[1];
      const related = [...paths.values()].filter((l) => l.source === 'gutenberg' && l.local_path.endsWith('.htm') && dirname(l.local_path) === dirname(path) && gate.usable(l.local_path) && gate.licence(l.local_path, 'data').copy);
      let title = field('Title'), author = field('Author');
      if (!title && related[0]) {
        const html = gate.look(related[0].local_path)?.subarray(0, 16384).toString('utf8') ?? '';
        const heading = /<title[^>]*>([^<]+)<\/title>/i.exec(html)?.[1]?.replace(/\s+/g, ' ').trim()
          .replace(/^The Project Gutenberg eBook of /i, '').replace(/—A Project Gutenberg eBook$/i, '');
        const parts = heading?.split(/, by /i);
        title = parts?.[0];
        author ??= parts?.[1];
      }
      if (!title || !number) {
        missing.push(path + ': no title or Gutenberg number in the head');
        continue;
      }
      const scripture = /\b(?:quran|koran|qur.an)\b/i.test(title);
      books.push({
        title, author, language: langCodes(field('Language')).join(', '), key: 'gutenberg', number,
        page: 'https://www.gutenberg.org/ebooks/' + number, kind: scripture ? 'scripture' : 'book',
        paths: [path, ...related.map((l) => l.local_path)], volumes: [],
        extra: { locator: 'the chapter', ...(scripture ? { scripture: true } : {}) },
      });
    } else if (line.source === 'sefaria' && line.kind === 'text') {
      const raw = metadata(gate, line);
      if (!raw) continue;
      const data = JSON.parse(raw);
      const title = text(data.title), version = text(data.versionTitle), language = text(data.language);
      const page = text(data.versionSource) ?? line.source_url;
      if (!title || !version || !language) {
        missing.push(path + ': incomplete Sefaria edition');
        continue;
      }
      const scripture = Array.isArray(data.categories) && data.categories.includes('Tanakh');
      books.push({
        title, language, page, key: 'sefaria', number: [title, language, version].join('/'),
        kind: scripture ? 'scripture' : 'book', paths: [path], volumes: [],
        facts: [{ k: 'edition', v: version, s: 0 }], extra: { locator: 'the chapter' },
      });
    }
  }
  return books;
}

export const importer: Importer = {
  v: 1,
  inputs({ run, fileText }) {
    const input = fileText(FILE);
    const files = linesOf(run, readSettings(input));
    return [input, fileText('ingest/title-pages.jsonl'), fileText('ingest/article-titles.jsonl'),
      ...files.map((line) => JSON.stringify([line, run.harvest.find(line.local_path)?.state]))];
  },
  run(run, step) {
    const file = join(ROOT, FILE);
    const settings = readSettings(existsSync(file) ? readFileSync(file, 'utf8') : '');
    const lines = linesOf(run, settings);
    const gate = new Gate(run, { by: 'ingest/library', v: 1, step: step.name, shard: 'library', whole: true });
    gate.want(lines.map((line) => line.local_path));
    const missing: string[] = [];
    const books = archive(gate, lines.filter((l) => l.source === 'archive-org'), missing);
    books.push(...catalogues(gate, lines.filter((l) => l.source === 'aco'), missing));
    books.push(...documents(gate, lines.filter((l) => l.source === 'frus'), missing));
    books.push(...articles(gate, lines.filter((l) => ['pmc', 'pmc-oa'].includes(l.source)), missing));
    books.push(...electronic(gate, lines.filter((l) => l.source === 'gutenberg' || l.source === 'sefaria'), missing));
    const titleFile = join(ROOT, 'ingest/article-titles.jsonl');
    if (existsSync(titleFile)) books.push(...firstPages(gate, lines, readFileSync(titleFile, 'utf8'), books, missing));
    const pages = join(ROOT, 'ingest/title-pages.jsonl');
    if (existsSync(pages)) applyTitlePages(readFileSync(pages, 'utf8'), books, missing);
    const made = books.filter((book) => give(gate, settings, book, missing));
    const texts = works(gate, lines.filter((l) => ['ebl', 'dharma', 'syriac-corpus'].includes(l.source)), missing);
    const result = gate.finish();
    for (const [path, content] of texts) run.stageWorkText(path, content);
    run.report('library.md', 'Library sources', 'Written by the library importer.', new Map([
      ['Records', [String(made.length)]], ['Work texts', [String(texts.size)]], ['Volumes', [String(made.reduce((n, b) => n + b.volumes.length, 0))]],
      ['Source families', [...new Set(made.map((b) => b.key ?? 'article'))].sort().map((key) => key + ': ' + made.filter((b) => (b.key ?? 'article') === key).length)],
      ['Perhaps the same book', similarBooks(made)],
      ['Without an author', made.filter((b) => !b.author).map((b) => b.paths[0]!)],
      ['Without a year', made.filter((b) => !imprint(b.when, editionYear()).start).map((b) => b.paths[0]!)],
      ['Without a printed page', made.filter((b) => b.volumes.length && !b.volumes.some((v) => v.printed)).map((b) => b.paths[0]!)],
      ['Without a confirmed title page', made.filter((b) => !b.extra?.title_page).map((b) => b.paths[0]!)],
      ['Without a page index', made.filter((b) => b.volumes.length && !b.volumes.some((v) => v.n)).map((b) => b.paths[0]!)],
      ['Restricted ACO volumes', [String(made.filter((b) => b.key === 'aco' && b.extra?.limits).reduce((n, b) => n + b.volumes.length, 0))]],
      ['Article titles reviewed', made.filter((b) => b.extra?.title_from).map((b) => b.paths[0] + ': ' + b.extra!.title_from)],
      ['Missing evidence', missing],
    ]));
    return [result];
  },
};
