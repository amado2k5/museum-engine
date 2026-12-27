// A scratch museum with a made-up harvest of the twelve holders, for the tests of the importer of objects. Every file is made up: the shapes
// are those of the holders (tests/fixtures/objects/), and no text is a real holder's.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { ENGINE, TestMuseum } from './ingest-museum.ts';

const FILES = join(ENGINE, 'tests', 'fixtures', 'objects');
export const text = (f: string): string => readFileSync(join(FILES, f), 'utf8');
export const json = (f: string): any => JSON.parse(text(f));
export const png = (width: number, height: number): Promise<Buffer> => sharp({ create: { width, height, channels: 3, background: '#888' } }).png().toBuffer();

const HOLDERS = [
  ['metropolitan-museum-of-art', 'www.metmuseum.org', 'met-open-access'], ['cleveland-museum-of-art', 'clevelandart.org', 'cleveland'], ['rijksmuseum', 'www.rijksmuseum.nl', 'rijks'],
  ['muenzkabinett-berlin', 'ikmk.smb.museum', 'berlin'], ['princeton-university-art-museum', 'artmuseum.princeton.edu', 'princeton'], ['walters-art-museum', 'thewalters.org', 'walters'],
  ['art-institute-of-chicago', 'www.artic.edu', 'aic'], ['minneapolis-institute-of-art', 'collections.artsmia.org', 'mia'], ['national-gallery-of-art', 'www.nga.gov', 'nga'],
  ['national-museum-of-american-history', 'americanhistory.si.edu', 'nmah'], ['penn-museum', 'www.penn.museum', 'penn'], ['wellcome-collection', 'wellcomecollection.org', 'wellcome'],
] as const;

function fileOf(m: TestMuseum, path: string, content: string | Buffer): { sha256: string; file_size_bytes: number } {
  mkdirSync(dirname(join(m.raw, path)), { recursive: true });
  writeFileSync(join(m.raw, path), content);
  return { sha256: createHash('sha256').update(content).digest('hex'), file_size_bytes: Buffer.byteLength(content) };
}

export const CC0 = 'CC0 1.0 (made-up open data)';
export type Bench = {
  put: (source: string, path: string, content: string | Buffer, more?: object) => void;
  image: (source: string, path: string, more?: object) => void;
  /** A record file of the Met that is changed in some fields, and its picture. */
  met: (n: number, change: object, picture?: object | false) => void;
};
export type Settings = Record<string, unknown>;
export const settingsOf = (more: Settings = {}): Settings => ({
  v: 1, holders: ['met', 'cleveland', 'rijksmuseum', 'berlin-muenzkabinett', 'princeton', 'walters', 'aic', 'mia', 'nga', 'smithsonian', 'penn-museum', 'wellcome'], units: ['nmah'],
  home: ['testland', 'testville'], elsewhere: ['otherland'], beside: ['test region'], places: [{ word: 'testville', name: 'Testville', id: 'Q90000001', line: 'wikidata/entities/test.jsonl' }], ...more,
});

/** `land`: the museum also has a record of the country, and the town lies in it. */
export async function objectsMuseum(t: { after(f: () => void): void }, fill: (b: Bench) => void, settings: Settings, { land = false } = {}): Promise<TestMuseum> {
  const m = new TestMuseum(t);
  const lines: any[] = [];
  const put: Bench['put'] = (source, path, content, more = {}) => {
    const line = { ...m.file(path, ''), source, source_id: path, local_path: path, source_url: `https://example.org/${path}`, license: CC0, license_class: 'cc0', kind: 'metadata', title: undefined, ...more };
    lines.push({ ...line, ...fileOf(m, path, content) });
  };
  const bytes = await png(900, 688);
  const image: Bench['image'] = (source, path, more = {}) => put(source, path, bytes, { kind: 'image', ...more });
  const met: Bench['met'] = (n, change, picture = {}) => {
    put('met', `met-open-access/metadata/${n}.json`, JSON.stringify({ ...json('met.json'), objectID: n, accessionNumber: `90.${n}`, ...change }));
    if (picture) image('met', `met-open-access/images/${n}.jpg`, picture);
  };
  fill({ put, image, met });
  put('wikidata', 'wikidata/entities/test.jsonl', [['Q90000001', 'Testville'], ['Q90000002', 'Testland']].map(([id, value]) => JSON.stringify({ id, labels: { en: { value } } }) + '\n').join(''), { license: 'CC0 1.0 (Wikidata)', kind: 'entities' });
  m.harvest('harvest_manifest-objects.jsonl', ...lines);

  const holders = m.json<{ holders: object[] }>('schema/holders.json');
  const sources = m.json<{ sources: object[] }>('schema/sources.json');
  for (const [id, host, source] of HOLDERS) {
    holders.holders.push({ id: `holder/${id}`, label: `The Made-up Holder ${source}`, short: source, city: 'Test City', country: 'Testland', url: `https://${host}/`, source: `source/${source}` });
    sources.sources.push({ id: `source/${source}`, kind: 'museum-collection', label: `Made-up data ${source}`, desc: 'Made-up data of a test holder', lic: 'cc0', url: `https://${host}/`, publisher: 'Test Publisher' });
  }
  m.write('schema/holders.json', holders);
  m.write('schema/sources.json', sources);
  const place = (id: string, label: string, wikidata: string, rel?: unknown[]) => JSON.stringify({ id: `place/${id}`, kind: 'city', label, geo: [5, 5], ...(rel ? { rel } : {}), ext: { wikidata }, src: [{ id: 'source/test-dataset', loc: id }], prov: { by: 'tests/fixture', v: 1 } }) + '\n';
  m.write('data/place/trial-00.jsonl', (land ? place('testland', 'Testland', 'Q90000002') : '') + place('testville', 'Testville', 'Q90000001', land ? [['located_in', 'place/testland', { s: 0 }]] : undefined));
  m.write('ingest/objects.json', settings);
  m.steps({ name: 'objects', run: 'objects', stage: 'objects' });
  return m;
}
