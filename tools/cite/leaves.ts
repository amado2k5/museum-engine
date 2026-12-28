// Resolve only the leaves cited in the museum. Never infer a printed page from an offset.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { RAW, ROOT } from '../lib/paths.ts';
import { read, records, trackedFiles } from '../check/lib.ts';
import { readFileOf, readManifest, type ManifestLine } from '../ingest/lib/manifest.ts';
import { elements, readXml, xmlText } from '../ingest/lib/xml-lite.ts';
import { findMarkers } from './markers.ts';

export type LeafMap = Record<string, Record<string, Record<string, string>>>;
type Volume = { v: string; f?: string; ia?: string };
type Pages = Map<number, string>;
type PageNumbers = { confidence?: number; pages?: { leafNum?: number; pageNumber?: string; confidence?: number }[] };

const printed = (value: unknown): string | undefined => {
  const text = String(value ?? '').trim();
  return /^(?:\d{1,8}|[ivxlcdm]{1,16})$/i.test(text) ? text : undefined;
};

export function pageData(xml?: string, json?: PageNumbers): Pages {
  const pages: Pages = new Map();
  const visible = new Map<number, number>();
  if (xml) {
    for (const page of elements(readXml(xml), 'page')) {
      const leaf = Number(page.attrs.leafNum);
      if (!Number.isInteger(leaf) || leaf < 0 || elements(page, 'addToAccessFormats').some((e) => xmlText(e).trim() === 'false')) continue;
      visible.set(leaf, visible.size + 1);
      const label = elements(page, 'pageNumber')[0];
      const n = label && printed(xmlText(label));
      if (n) pages.set(visible.get(leaf)!, n);
    }
  }
  if (xml && (json?.confidence ?? 0) >= 90) {
    for (const page of json?.pages ?? []) {
      const leaf = page.leafNum === undefined ? undefined : visible.get(page.leafNum);
      const n = printed(page.pageNumber);
      if (leaf !== undefined && Number.isInteger(leaf) && leaf >= 0 && n && (page.confidence ?? 0) >= 90 && !pages.has(leaf)) {
        pages.set(leaf, n);
      }
    }
  }
  return pages;
}

export function resolveLeaves(texts: Iterable<string>, sources: Map<string, Volume[]>, lookup: (volume: Volume, leaf: number) => string | undefined): LeafMap {
  const result: LeafMap = {};
  for (const text of texts) {
    for (const mark of findMarkers(text)) {
      if (mark.error || !mark.page) continue;
      const id = 'source/' + mark.slug;
      const vols = sources.get(id) ?? [];
      const volume = mark.volume ? vols.find((v) => v.v === mark.volume) : vols.length === 1 ? vols[0] : undefined;
      if (!volume) continue;
      const n = printed(lookup(volume, mark.page));
      if (!n) continue;
      const volumes = result[id] ??= {};
      const pages = volumes[mark.volume ?? ''] ??= {};
      pages[mark.page] = n;
    }
  }
  return result;
}

function build(): LeafMap {
  const sources = new Map<string, Volume[]>();
  for (const { rec } of records(['source'])) {
    const volumes = (rec.x as { vols?: Volume[] } | undefined)?.vols;
    if (volumes) sources.set(rec.id, volumes);
  }
  const files = trackedFiles().filter((f) => f.startsWith('content/') && f.endsWith('.md'));
  const index = process.env.MUSEUM_INDEX ?? join(RAW, 'index', 'books.sqlite');
  const db = existsSync(index) ? new DatabaseSync(index, { readOnly: true }) : undefined;
  const byPage = db?.prepare('select p.printed_page from pages p join volumes v on p.vol_id = v.vol_id where v.folder = ? and p.page = ?');
  const sidecars = new Map<string, Pages>();
  let manifest: Map<string, ManifestLine> | undefined;
  function lookup(vol: Volume, leaf: number): string | undefined {
    if (!vol.f) return undefined;
    const indexed = printed(byPage?.get(vol.f, leaf)?.printed_page);
    if (indexed || !vol.ia) return indexed;
    if (!sidecars.has(vol.f)) {
      manifest ??= readManifest(RAW, { disk: false }).lines;
      const readSidecar = (suffix: string) => {
        const line = manifest!.get(vol.f + '/' + vol.ia + suffix);
        return line ? readFileOf(line, RAW).toString('utf8') : undefined;
      };
      const xml = readSidecar('_scandata.xml'), json = readSidecar('_page_numbers.json');
      sidecars.set(vol.f, pageData(xml, json ? JSON.parse(json) : undefined));
    }
    return sidecars.get(vol.f)?.get(leaf);
  }
  try {
    return resolveLeaves(files.map((f) => read(f).toString('utf8')), sources, lookup);
  } finally {
    db?.close();
  }
}

if (import.meta.main) {
  const data = build();
  const file = join(ROOT, 'derived', 'leaves.json');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 1) + '\n');
}
