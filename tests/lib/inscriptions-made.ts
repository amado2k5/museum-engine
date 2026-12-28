// Made-up rows and files in the shape of the four open editions of inscriptions, for the tests. No stone, no place and no person here exists.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { EDH_COLUMNS, PALMYRA_COLUMNS } from '../../tools/ingest/lib/inscriptions-read.ts';
import { TestMuseum } from './ingest-museum.ts';
import { xlsxOf, zipOf } from './zip-made.ts';

export type Cells = Record<string, string>;
const full = (columns: readonly string[], r: Cells): Cells => { for (const k of Object.keys(r)) if (!columns.includes(k)) throw new Error(`no column ${k}`); return Object.fromEntries(columns.map((c) => [c, r[c] ?? ''])); };
export const edhRow = (r: Cells): Cells => full(EDH_COLUMNS, { nl_text: 'L', atext: 'Testo', ...r });
export const palmyraRow = (r: Cells): Cells => full(PALMYRA_COLUMNS, { Language: 'Greek', 'Insitu?': 'no', ...r });

const cell = (s: string): string => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
export const edhCsv = (rows: Cells[]): string => [EDH_COLUMNS.join(','), ...rows.map((r) => Object.values(edhRow(r)).map(cell).join(','))].join('\n') + '\n';
export const palmyraXlsx = (rows: Cells[]): Buffer => xlsxOf([[...PALMYRA_COLUMNS], ...rows.map((r) => Object.values(palmyraRow(r)))]);

export type Iaph = { title?: string; found?: string; last?: string; date?: string; edition?: string; translation?: string; licence?: string; type?: string };
export function iaphXml(id: string, o: Iaph = {}): string {
  return `<?xml version="1.0"?>
<!DOCTYPE TEI.2 SYSTEM "tei-epidoc.dtd">
<TEI.2 id="${id}"><teiHeader><fileDesc><titleStmt><title>${o.title ?? 'Test stone'}</title></titleStmt><publicationStmt><p>${o.licence ?? 'Creative Commons licence Attribution 2.5 (<xref>http://creativecommons.org/licenses/by/2.5/</xref>)'}</p></publicationStmt></fileDesc></teiHeader>
<text><body><div type="description"><p>White <rs type="material">marble</rs> <rs type="objectType">${o.type ?? 'panel'}</rs>.</p>
<p><rs type="found">${o.found ?? 'Theatre'}</rs></p><p><rs type="lastLocation">${o.last ?? 'Findspot (1977).'}</rs></p></div>
<div type="history" n="date"><p>${o.date ?? '<date notBefore="0101" notAfter="0200">Second century A.D.</date>'}</p></div>
${o.edition ?? '<div type="edition" lang="grc"><ab>Τεστ</ab></div>'}
<div type="translation"><p>${o.translation ?? 'A test.'}</p></div></body></text></TEI.2>`;
}

export type Dharma = { title?: string; lang?: string; edition?: string; translation?: string; licence?: string };
export function dharmaXml(o: Dharma = {}): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0" xml:lang="eng"><teiHeader><fileDesc><titleStmt><title>${o.title ?? 'Test charter'}</title>
<respStmt><resp>intellectual authorship of edition</resp><persName><forename>Test</forename> <surname>Editor</surname></persName></respStmt></titleStmt>
<publicationStmt><availability><licence target="${o.licence ?? 'https://creativecommons.org/licenses/by-sa/4.0/'}"><p>CC BY-SA 4.0</p></licence></availability></publicationStmt></fileDesc></teiHeader>
<text><body><div type="edition"${o.lang === '' ? '' : ` xml:lang="${o.lang ?? 'kaw-Latn'}"`}>${o.edition ?? '<p><lb n="1"/>svasti <lb n="2" break="no"/>testa</p>'}</div>
${o.translation ?? '<div type="translation" xml:lang="eng"><p>Hail, a test.</p></div>'}</body></text></TEI>`;
}

export const SOURCES = [
  ['edh', 'cc-by-sa', 'CC BY-SA 4.0'], ['iaph2007', 'cc-by', 'CC BY 2.5'], ['palmyra-public-inscriptions', 'cc-by', 'CC BY 4.0'], ['dharma-nusantara', 'cc-by-sa', 'CC BY-SA 4.0'],
].map(([id, lic, terms]) => ({ id: `source/${id}`, kind: 'dataset', label: `Test edition ${id}`, desc: 'A made-up edition in the shape of a real one', lic, terms, url: `https://${id}.example/`, publisher: 'Test Publisher' }));
const place = (slug: string, label: string, geo: [number, number], pleiades?: string): object => ({ id: `place/${slug}`, kind: 'ancient-city', label, geo, geop: 'exact', rel: [['located_in', 'place/test-commune-two']], ...(pleiades ? { ext: { pleiades } } : {}), src: [{ id: 'source/test-dataset', loc: slug }], prov: { by: 'tests/fixture', v: 1 } });
/** Testland is the square from 0 to 10 degrees. */
const OUTLINE = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]] } }] };

export type Given = {
  edh?: Cells[]; palmyra?: Cells[]; iaph?: Record<string, Iaph>; dharma?: Record<string, Dharma>; settings?: object | false; places?: object[]; sources?: typeof SOURCES; outline?: boolean;
  /** Changes in the lines of the harvest, by the name of the set. */ lines?: Record<string, object>;
};
const SETTINGS = { v: 1, sites: { 'zenodo:18934260': { place: 'place/test-oasis', pleiades: '9001' }, iaph2007: { place: 'place/test-aphrodite', pleiades: '9002' } } };
export const PATHS = { edh: 'datasets/edh/edh_data_text.csv', palmyra: 'datasets/zenodo/palmyra/Palmyra_Public_Inscriptions.xlsx', iaph: 'datasets/inscriptions/iaph2007/IAph2007inscriptionsXML.zip', dharma: (id: string) => `texts/dharma/nusantara-epigraphy/xml/DHARMA_${id}.xml` };

/** Writes the harvest of a test museum, also a second time with other rows. */
export function harvest(m: TestMuseum, g: Given): void {
  const lines: object[] = [];
  const put = (name: string, path: string, content: string | Buffer, line: object): void => {
    mkdirSync(dirname(join(m.raw, path)), { recursive: true });
    writeFileSync(join(m.raw, path), content);
    lines.push({ source_id: path, local_path: path, source_url: `https://example.org/${path}`, kind: 'text', timestamp_utc: '2026-12-26T10:00:00Z', ...line, sha256: createHash('sha256').update(content).digest('hex'), file_size_bytes: Buffer.byteLength(content), ...g.lines?.[name] });
  };
  if (g.edh) put('edh', PATHS.edh, edhCsv(g.edh), { source: 'edh', license: 'CC BY-SA 4.0', license_class: 'cc-by-sa' });
  if (g.palmyra) put('palmyra', PATHS.palmyra, palmyraXlsx(g.palmyra), { source: 'zenodo', source_id: '18934260/Palmyra_Public_Inscriptions.xlsx', license: 'CC BY 4.0', license_class: 'cc-by' });
  if (g.iaph) put('iaph', PATHS.iaph, zipOf(Object.fromEntries(Object.entries(g.iaph).map(([id, o]) => [`xml/${id}.xml`, iaphXml(id, o)]))), { source: 'iaph2007', license: 'CC BY 4.0', license_class: 'cc-by' });
  for (const [id, o] of Object.entries(g.dharma ?? {})) put('dharma', PATHS.dharma(id), dharmaXml(o), { source: 'dharma', license: 'CC BY-SA 4.0', license_class: 'cc-by-sa' });
  m.harvest('harvest_manifest-inscriptions.jsonl', ...lines);
}
/** A test museum with one step, `inscriptions`, after its base records. */
export function inscriptionsMuseum(t: { after(f: () => void): void }, g: Given): TestMuseum {
  const m = new TestMuseum(t);
  harvest(m, g);
  const sources = m.json<{ sources: object[] }>('schema/sources.json');
  m.write('schema/sources.json', { ...sources, sources: [...sources.sources.filter((s) => (s as { id: string }).id !== 'source/dharma-nusantara'), ...(g.sources ?? SOURCES)] });
  m.write('data/place/made-00.jsonl', [place('test-aphrodite', 'Test Aphrodite', [4, 4], '9002'), place('test-oasis', 'Test Oasis', [5, 6], '9001'), place('test-port', 'Test Port', [2, 2], '9003'), place('test-quay', 'Test Quay', [2, 3])].map((r) => JSON.stringify(r) + '\n').join(''));
  if (g.outline !== false) m.write('schema/geo/units-province.json', OUTLINE);
  if (g.settings !== false) m.write('ingest/inscriptions.json', g.settings ?? SETTINGS);
  if (g.places) m.write('ingest/inscription-places.json', { v: 1, places: g.places });
  m.steps({ name: 'inscriptions', run: 'inscriptions', stage: 'inscriptions' });
  m.publish();
  return m;
}
export { SETTINGS };
