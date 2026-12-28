// Writes the small harvest of the step `places` of the test museum: one part file with five made-up items and the list of what must not be
// missed, with their lines in fixture/ingest/own-manifest.jsonl. Run it after a change here, then the import (tests/lib/fixture.ts says how).
//
//   MUSEUM_ROOT=fixture node tests/lib/places-harvest.ts
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { LISTS } from '../../tools/ingest/wikidata.ts';
import { item, packed, PART, T } from './places.ts';

export const MUST = 'index/must-not-miss/places-top-1000.json';
const ENGINE = join(import.meta.dirname, '..', '..');
const OWN = join(ENGINE, 'tests', 'fixtures', 'ingest', 'own'), MANIFEST = join(ENGINE, 'fixture', 'ingest', 'own-manifest.jsonl');
// Testland has the item Q0. The unit "tn" of schema/admin.json has the item Q90000100, and no part file holds it.
const items = [
  item('Q90000106', { l: { en: 'Test Chronicler' }, en: 'Test Chronicler', wikis: 12, c: { P31: ['Q5'], P569: [{ t: '+1800-01-01', p: 9 }], P570: [{ t: '+1850-01-01', p: 9 }], P19: ['Q90000102'] } }),
  item('Q90000107', { l: { en: 'Test Archivist' }, en: 'Test Archivist', wikis: 11, c: { P31: ['Q5'], P569: [{ t: '+1820-01-01', p: 9 }], P570: [{ t: '+1860-01-01', p: 9 }], P19: ['Q90000102'] } }),
  item('Q90000101', { l: { en: 'Test District West', ar: 'منطقة الغرب' }, c: { P31: ['Q90000910'], P17: ['Q0'], P131: ['Q90000100'], P625: [[6.25, 3.25]] } }),
  item('Q90000102', { l: { en: 'Test Harbour', ar: 'المرفأ' }, al: { en: ['Test Harbor'] }, wikis: 11, c: { P31: [T.town], P17: ['Q0'], P131: ['Q90000101'], P625: [[6.21, 3.31]], P1082: [[500, { q: { P585: { t: '+2000-00-00' } } }]] } }),
  item('Q90000103', { l: { en: 'Test Hamlet' }, c: { P31: [T.village], P17: ['Q0'], P131: ['Q90000101'] } }),
];
const files: [string, Buffer, object][] = [
  [PART, packed(items), { source: 'wikidata', source_id: 'Q90000101..Q90000107', source_url: 'https://www.wikidata.org/w/api.php?action=wbgetentities', license: 'CC0 1.0 (Wikidata)', license_class: 'cc0', kind: 'entities', count: items.length }],
  [MUST, Buffer.from('[{"id":"Q90000102"}]\n'), { source: 'ground-work-index', source_id: MUST, source_url: 'https://data.example/index', license: 'CC0 1.0 (a made-up list of identifiers)', license_class: 'cc0', kind: 'index' }],
];
for (const path of LISTS) {
  const rows = path.endsWith('people-top-1500.json') ? [{ id: 'Q90000106' }, { id: 'Q90000107' }] : [];
  files.push([path, Buffer.from(JSON.stringify(rows) + '\n'), {
    source: 'ground-work-index', source_id: path, source_url: 'https://data.example/index', license: 'CC0 1.0 (a made-up list of identifiers)', license_class: 'cc0', kind: 'index',
  }]);
}
const kept = readFileSync(MANIFEST, 'utf8').split('\n').filter((l) => l && !files.some(([p]) => l.includes(`"${p}"`)));
const lines = files.map(([path, bytes, line]) => {
  mkdirSync(dirname(join(OWN, path)), { recursive: true });
  writeFileSync(join(OWN, path), bytes);
  return JSON.stringify({ ...line, local_path: path, sha256: createHash('sha256').update(bytes).digest('hex'), file_size_bytes: bytes.length, timestamp_utc: '2026-12-26T10:00:00Z' });
});
writeFileSync(MANIFEST, [...kept, ...lines].join('\n') + '\n');
