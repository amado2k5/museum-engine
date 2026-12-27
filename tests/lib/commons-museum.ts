// A scratch museum with a made-up harvest of Wikimedia Commons and of the other holders of free pictures, for the tests of the importer `commons`. Every file, name and number is
// made up: the shapes are those of the harvest (tests/fixtures/commons/).
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { ENGINE, TestMuseum } from './ingest-museum.ts';

export const json = (f: string): any => JSON.parse(readFileSync(join(ENGINE, 'tests', 'fixtures', 'commons', f), 'utf8'));
export const picture = (width = 900, height = 688, shade = 90): Promise<Buffer> => sharp({ create: { width, height, channels: 3, background: { r: shade, g: 120, b: 60 } } }).jpeg().toBuffer();

const LICENCES: Record<string, string> = { 'CC BY-SA 4.0': 'cc-by-sa', 'CC BY 4.0': 'cc-by', CC0: 'cc0', 'Public domain': 'pd', 'No restrictions': 'unknown', 'Licence Ouverte': 'cc-by' };
export type More = { sidecar?: object; line?: object; beside?: object | false; set?: string; sets?: string[]; ending?: string; bytes?: Buffer };
export type Bench = {
  m: TestMuseum; lines: any[];
  put: (source: string, path: string, content: string | Buffer, more?: object) => void;
  /** One file of Commons: its line in every set, its sidecar and the line of that. */
  commons: (id: number, more?: More) => void;
  save: () => void;
};
export const STARTED = '| Country | State |\n|---|---|\n| testland | GROWING |\n';

export async function commonsMuseum(t: { after(f: () => void): void }, fill: (b: Bench) => void | Promise<void>, settings: object = {}, { status = STARTED } = {}): Promise<Bench & { ingest: (...args: string[]) => { code: number; text: string } }> {
  const m = new TestMuseum(t);
  const lines: any[] = [];
  const put: Bench['put'] = (source, path, content, more = {}) => {
    mkdirSync(dirname(join(m.raw, path)), { recursive: true });
    writeFileSync(join(m.raw, path), content);
    lines.push({ source, source_id: path, local_path: path, source_url: `https://example.org/${path}`, license: 'CC0', license_class: 'cc0', sha256: createHash('sha256').update(content).digest('hex'), file_size_bytes: Buffer.byteLength(content), timestamp_utc: '2026-12-26T12:00:00Z', kind: 'image', ...more });
  };
  const bytes = await picture();
  const commons: Bench['commons'] = (id, { sidecar = {}, line = {}, beside = {}, sets = ['testville'], ending = 'jpg', bytes: own = bytes } = {}) => {
    const s = { ...json('sidecar.json'), pageid: id, title: `File:Tower ${id}.jpg`, description_url: `https://commons.wikimedia.org/wiki/File:Tower_${id}.jpg`, ...sidecar };
    const license_class = LICENCES[s.license] ?? 'other';
    for (const set of sets) {
      const path = `images/commons/${set}/${id}`;
      put('wikimedia-commons', `${path}.${ending}`, own, { source_id: String(id), source_url: `https://upload.wikimedia.org/${id}.${ending}`, license: s.license, license_class, title: s.title, artist: s.artist, set, ...line });
      if (beside) put('wikimedia-commons', `${path}.json`, JSON.stringify(s), { source_id: String(id), kind: 'image-metadata', license: "CC BY-SA 4.0 (the text of Commons' file pages; the picture has its own line and licence)", license_class: 'cc-by-sa', ...beside });
    }
  };
  const save = () => m.harvest('harvest_manifest-commons-test.jsonl', ...lines);
  const bench = { m, lines, put, commons, save };
  await fill(bench);
  save();
  const sources = m.json<{ sources: object[] }>('schema/sources.json');
  for (const [id, lic] of [['wikimedia-commons', 'cc-by-sa'], ['nasa', 'pd'], ['esa', 'cc-by-sa'], ['dvids', 'pd'], ['gertrude-bell', 'cc-by'], ['awm', 'pd']]) sources.sources.push({ id: `source/${id}`, ...(lic === 'cc-by-sa' ? { terms: 'CC BY-SA 4.0' } : {}), kind: 'dataset', label: `Made-up ${id}`, desc: 'Made-up pictures', lic, url: `https://${id}.example/`, publisher: 'Test Publisher' });
  m.write('schema/sources.json', sources);
  m.write('ingest/commons.json', { v: 1, ...settings });
  m.steps({ name: 'commons', run: 'commons', stage: 'media' });
  const file = join(m.dir, 'status.md');
  writeFileSync(file, status);
  return { ...bench, ingest: (...args) => m.ingest(args.length ? args : ['--on', '2026-12-27'], { MUSEUM_HARVEST_STATUS: file }) };
}
export const rowsOf = (m: TestMuseum, file: string): any[] => (m.has(`ingest/reports/${file}`) ? m.read(`ingest/reports/${file}`).split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
