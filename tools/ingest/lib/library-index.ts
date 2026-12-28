import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { RAW } from '../../lib/paths.ts';

// Only a fixed, parameterised count is exposed. The index stays read-only.
export function pageCounts() {
  const index = process.env.MUSEUM_INDEX ?? join(RAW, 'index', 'books.sqlite');
  const db = existsSync(index) ? new DatabaseSync(index, { readOnly: true }) : undefined;
  const count = db?.prepare('select v.folder, count(p.text) as n, count(p.printed_page) as printed from volumes v join pages p on p.vol_id = v.vol_id where v.folder = ? group by v.folder');
  return { count, close: () => db?.close() };
}
