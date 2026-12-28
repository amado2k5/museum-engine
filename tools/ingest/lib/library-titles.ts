import { titleKey } from './library.ts';

type Scan = { v: string; ia?: string; aco?: string; leaves?: number };
type Book = { title: string; titleAr?: string; paths: string[]; volumes: Scan[]; extra?: Record<string, unknown> };
type Review = { scan: string; file: string; leaf: number; text: string; by: string; on: string };

export function titleMatches(title: string, text: string): boolean {
  const key = titleKey(title);
  const page = titleKey(text);
  if (!key || !page) return false;
  if (page.includes(key) || key.includes(page)) return true;
  const words = new Set(key.split(' '));
  const printed = new Set(page.split(' '));
  return [...words].filter((word) => printed.has(word)).length * 2 >= words.size;
}

export function applyTitlePages(input: string, books: Book[], missing: string[]): void {
  const scans = new Map<string, { book: Book; volume: Scan }>();
  for (const book of books) {
    for (const volume of book.volumes) {
      const key = volume.ia ? 'ia:' + volume.ia : 'aco:' + volume.aco;
      scans.set(key, { book, volume });
    }
  }
  const seen = new Set<string>();
  for (const raw of input.split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const item = JSON.parse(raw) as Review;
    const found = scans.get(item.scan);
    if (!found || seen.has(item.scan)) {
      missing.push(item.scan + ': missing or repeated scan in title-pages.jsonl');
      continue;
    }
    seen.add(item.scan);
    const { book, volume } = found;
    if (!book.paths.includes(item.file) || !item.file.endsWith('.pdf') || !item.file.split('/').includes(volume.ia ?? volume.aco ?? '')
      || !Number.isSafeInteger(item.leaf) || item.leaf < 1 || (volume.leaves && item.leaf > volume.leaves)
      || !item.by?.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(item.on) || !item.text?.trim()) {
      missing.push(item.scan + ': incomplete or inconsistent title page');
      continue;
    }
    if (!titleMatches(book.title, item.text) && !(book.titleAr && titleMatches(book.titleAr, item.text))) {
      missing.push(item.scan + ': title page differs from catalogue');
      continue;
    }
    const page = { v: volume.v, leaf: item.leaf, text: item.text.trim(), by: item.by.trim() };
    book.extra ??= {};
    book.extra.title_page ??= page;
  }
}
