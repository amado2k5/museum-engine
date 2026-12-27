// The open API of the test museum: made by a build, held against its own description, and the check `api` finds each fault that is put into it.
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { after, test } from 'node:test';
import { build } from '../site/build.ts';
import { withFootLinks, footLinks } from '../site/lib/foot-links.ts';
import { apiFiles, apiIds, publicLine } from '../site/lib/api.ts';
import { IM_TEXT_LICENCE, licenceName } from '../site/lib/licence.ts';
import { load as loadStore } from '../site/lib/store.ts';
import { fromPack, PACKS, packOf } from '../workers/site/src/route.js';
import { apiFaults, type Built } from '../tools/check/api.ts';
import { openapiFaults, schemaFaults } from '../tools/check/json-schema.ts';
import type { Rec } from '../tools/ingest/lib/types.ts';

const tmp = mkdtempSync(join(tmpdir(), 'open-api-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
const say = console.log;
console.log = () => {};
await build({ out: join(tmp, 'one') });
await build({ out: join(tmp, 'two') });
console.log = say;
const files = (dir: string) => readdirSync(join(tmp, dir), { recursive: true }).map(String).filter((f) => statSync(join(tmp, dir, f)).isFile()).sort();
const text = new Map(files('one').filter((f) => /\.(json|ndjson|txt|html)$|api-catalog$/.test(f)).map((f) => [f, readFileSync(join(tmp, 'one', f), 'utf8')]));
const unpack = (f: string) => gunzipSync(readFileSync(join(tmp, 'one', 'data', f))).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const packs = files('one').filter((f) => /^data\/.*\.jsonl\.gz$/.test(f)).map((f) => f.slice(5));
const redirects = JSON.parse(text.get('_meta/redirects.json')!).map as Record<string, string>;
const built = (change: Record<string, string | undefined> = {}, more: Partial<Built> = {}): Built => {
  const now = new Map(text);
  for (const [f, body] of Object.entries(change)) if (body === undefined) now.delete(f); else now.set(f, body);
  return {
    read: (f) => now.get(f), files: [...now.keys()], lines: new Map(packs.filter((f) => f !== 'texts.jsonl.gz').flatMap(unpack).map((r) => [r.id, r as Rec])),
    stories: unpack('texts.jsonl.gz').map((w) => w.id).filter((id: string) => id.startsWith('story/')), waiting: [], leads: (p) => now.has(`${p.slice(1)}index.html`) || p in redirects,
    origin: 'https://testland.islam.museum', filling: false, ...more,
  };
};
const json = (f: string) => JSON.parse(text.get(f)!);

test('the built API is what its description says, and a second build writes the same bytes', () => {
  assert.deepEqual(apiFaults(built()), []);
  const names = files('one').filter((f) => f.startsWith('api/') || f.startsWith('openapi/') || f.startsWith('.well-known/'));
  assert.ok(names.length > 60);
  for (const f of names) assert.ok(readFileSync(join(tmp, 'one', f)).equals(readFileSync(join(tmp, 'two', f))), f);
});

test('a record says its page, its sources, its connections in both directions, its text and its terms', () => {
  const r = json('api/v1/object/test-cup.json');
  assert.deepEqual([r.id, r.class, r.slug, r.label.en, r.url, r.stub], ['object/test-cup', 'object', 'test-cup', 'Test Cup', 'https://testland.islam.museum/object/test-cup/', false]);
  assert.ok(r.sources.length > 0 && r.sources.every((s: { id: string }) => s.id.startsWith('source/')));
  const media = json('api/v1/media/test-cup.json');
  assert.ok(media.connections.some((c: { to: string; inverse: boolean }) => c.to === 'object/test-cup' && !c.inverse));
  assert.ok(r.connections.some((c: { to: string; inverse: boolean; type: string }) => c.to === 'media/test-cup' && c.inverse && c.type === 'depicts'));
  assert.deepEqual([media.pictures[0].credit, media.pictures[0].files.length > 0, media.url], ['Test Maker, Test Holder One', true, r.url]);
  assert.match(media.pictures[0].licence, /^CC BY/);
  const texts = unpack('texts.jsonl.gz');
  for (const w of texts) assert.equal(json(`api/v1/${w.id}.json`).prose.en.text, w.text);
  // The terms are not the same everywhere.
  assert.ok(new Set([...built().lines.keys()].map((id) => json(`api/v1/${id}.json`).license.terms)).size > 1);
});

test('nothing withheld comes out: no hidden picture, no file of a veiled one, no word of the harvest', () => {
  const all = [...text].filter(([f]) => f.startsWith('api/')).map(([, body]) => body).join('\n');
  // test-5 is never shown, test-6 waits for its review mark, test-4 stands behind a notice.
  for (const id of ['test-5', 'test-6']) assert.equal(new RegExp(`media/${id}\\b|test/${id.slice(5)}\\b`).test(all), false, id);
  const veiled = json('api/v1/media/test-4.json');
  assert.deepEqual([veiled.pictures[0].files, typeof veiled.pictures[0].notice], [[], 'string']);
  assert.doesNotMatch(all, /pictures\/cup\.png|890d0b2aa9c8|selected-first|"prov"|test\/4\b/);
  assert.deepEqual(publicLine({ id: 'media/a', kind: 'x', label: 'A', src: [], prov: { by: 'ingest/x', v: 1 }, x: { sha256: 'a', original: 'b', set: 'c', reviewed: {}, alt: 'words' } }), { id: 'media/a', kind: 'x', label: 'A', src: [], x: { alt: 'words' } });
  assert.deepEqual(publicLine({ id: 'media/a', kind: 'x', label: 'A', src: [], prov: { by: 'ingest/x', v: 1 }, x: { set: 'c' } }), { id: 'media/a', kind: 'x', label: 'A', src: [] });
});

test('a year keeps its precision in the record, in the list and in the graph; a card is named when it has been read', () => {
  const made = (lines: ReadonlyMap<string, Rec>, cards?: ReadonlySet<string>) => apiFiles({ store: loadStore(), lines, origin: 'https://testland.islam.museum', leads: built().leads, cards });
  const change = new Map<string, Rec>([...built().lines] as [string, Rec][]);
  const person = [...change.keys()].find((id) => id.startsWith('person/'))!;
  change.set('object/test-cup', { ...change.get('object/test-cup')!, start: { y: 232, p: 'circa' }, end: { y: 300, p: 'century' }, x: { conjectured: true, tensions: ['read', 'waits', 7] } } as unknown as Rec);
  change.set(person, { ...change.get(person)!, start: { y: 700, p: 'decade' }, end: { y: 760 } } as Rec);
  const out = made(change, new Set(['read']));
  const get = (f: string) => JSON.parse(String(out.get(f)));
  const doc = json('openapi/v1.json');
  for (const [id, want] of [['object/test-cup', { start: 232, end: 300, start_precision: 'circa', end_precision: 'century' }], [person, { born: 700, died: 760, start_precision: 'decade' }]] as const) {
    const nodes = String(out.get('api/v1/graph/nodes.ndjson')).trim().split('\n').map((l) => JSON.parse(l));
    const places = [get(`api/v1/${id}.json`), get(`api/v1/${id.split('/')[0]}/index.json`).items.find((r: Rec) => r.id === id), nodes.find((r) => r.id === id)];
    for (const [i, r] of places.entries()) {
      assert.deepEqual(Object.fromEntries(['start', 'end', 'born', 'died', 'start_precision', 'end_precision'].filter((k) => r[k] !== undefined).map((k) => [k, r[k]])), want, `${id} ${i}`);
      assert.deepEqual(schemaFaults({ $ref: `#/components/schemas/${i ? 'Row' : 'Record'}` }, r, doc), []);
    }
  }
  assert.deepEqual(get('api/v1/object/test-cup.json').data.x, { conjectured: true, tensions: ['read'] });
  assert.deepEqual(JSON.parse(String(made(change).get('api/v1/object/test-cup.json'))).data.x, { conjectured: true });
});

test('the text of a source that asks for credit stands in the file of the record with its licence, and in no list; a text of islam.museum says its own', () => {
  const store = loadStore();
  const id = 'object/test-cup';
  const source = [...store.byId.values()].find((s) => s.id.startsWith('source/') && s.lic && store.schema.licences[s.lic]?.attribution)!;
  const lines = new Map<string, Rec>([...built().lines] as [string, Rec][]);
  const made = (change: object) => {
    const line = { ...lines.get(id)!, ...change } as unknown as Rec;
    Object.assign(store.byId.get(id)!, { own: undefined, x: undefined, ...change });
    const out = apiFiles({ store, lines: new Map([...lines, [id, line]]), origin: 'https://testland.islam.museum', leads: built().leads });
    const get = (f: string) => JSON.parse(String(out.get(f)));
    return { record: get(`api/v1/${id}.json`), row: get('api/v1/object/index.json').items.find((r: Rec) => r.id === id), node: String(out.get('api/v1/graph/nodes.ndjson')).split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((r) => r.id === id) };
  };
  const credited = made({ desc: 'Words of the holder.', src: [{ id: source.id }], x: { ds: [0] } });
  assert.deepEqual([credited.record.summary, credited.row.summary, credited.node.summary], [{ en: 'Words of the holder.' }, {}, {}]);
  assert.equal(credited.record.license.description, licenceName(store, source));
  assert.ok(credited.record.license.credit.some((c: { source: string }) => c.source === source.id));
  const im = made({ desc: 'Words of islam.museum.', own: 'im', prov: { by: 'ingest/im', v: 1 } });
  assert.deepEqual([im.record.license.description, im.row.summary], [IM_TEXT_LICENCE, { en: 'Words of islam.museum.' }]);
});

test('the page says what differs, what a missing record means and where a doubt stands; its lists have marks', () => {
  const page = text.get('about/api/index.html')!;
  assert.match(page, /follow those of/);
  assert.match(page, /Some things differ from museum to museum/);
  assert.doesNotMatch(page, /can read this one/);
  assert.match(page, /missing is not recorded yet/);
  assert.match(page, /<code>start_precision<\/code>/);
  assert.match(page, /<div class="api-part"><ul/);
  assert.match(readFileSync(join(tmp, 'one', 'assets/site.css'), 'utf8'), /\.api-part ul\{list-style:disc/);
});

test('a museum of many records keeps them in packs, with the same words in them', () => {
  const store = loadStore();
  const lines = built().lines as ReadonlyMap<string, Rec>;
  const input = { store, lines, origin: 'https://testland.islam.museum', leads: built().leads };
  const single = apiFiles(input);
  const packed = apiFiles({ ...input, packFrom: 10 });
  const packs = [...packed.keys()].filter((f) => f.startsWith('api/v1/packs/'));
  assert.equal(packs.length, PACKS);
  const ids = apiIds(store);
  for (const id of ids) {
    assert.equal(packed.has(`api/v1/${id}.json`), false);
    assert.equal(`${fromPack(packed.get(packOf(id)) as string, id)}\n`, single.get(`api/v1/${id}.json`), id);
  }
  // The lists are the same in both forms.
  assert.deepEqual([...packed.keys()].filter((f) => !f.includes('/packs/')), [...single.keys()].filter((f) => !ids.includes(f.slice('api/v1/'.length, -'.json'.length))));
});

test('the check finds each fault', () => {
  const path = 'api/v1/object/test-cup.json';
  const cup = json(path);
  const says = (change: Record<string, string | undefined>, want: RegExp, more: Partial<Built> = {}) => {
    const found = apiFaults(built(change, more)).map((p) => `${p.file}: ${p.message}`).join('\n');
    assert.match(found, want);
  };
  const edit = (x: object) => ({ [path]: JSON.stringify({ ...cup, ...x }) });
  says({ [path]: undefined }, /test-cup\.json: the open API has no such file/);
  says({ 'api/v1/object/ghost.json': JSON.stringify(cup) }, /ghost\.json: a record that is not in the open data/);
  says(edit({ data: { ...cup.data, label: 'Another' } }), /not the one of the open data/);
  says(edit({ extra: 1 }), /has "extra", which the description does not name/);
  says(edit({ license: undefined }), /has no "license"/);
  says(edit({ data: { ...cup.data, prov: { by: 'x' } } }), /belongs to the harvest/);
  says(edit({ summary: { en: 'see /Volumes/disk/x' } }), /belongs to the harvest or to this machine/);
  says(edit({ url: 'https://testland.islam.museum/object/none/' }), /which the build did not make/);
  says(edit({ connections: [{ ...cup.connections[0], to: 'person/ghost' }] }), /leads to person\/ghost/);
  says({}, /names object\/test-cup, which waits for its second reader/, { waiting: ['object/test-cup'] });
  says({}, /the museum is being filled, and the file does not say it/, { filling: true });
  says({ 'api/v1/object/index.json': JSON.stringify({ ...json('api/v1/object/index.json'), items: [] }) }, /records, and the open data has/);
  says({ 'about/api/index.html': undefined }, /has no page about the open API/);
  says({ 'robots.txt': 'User-agent: *\n' }, /robots\.txt: it does not name/);
  says({ 'index.html': text.get('index.html')!.replaceAll('/about/api/', '/about/') }, /the footer does not lead/);
  says({ '.well-known/api-catalog': '{"linkset":[]}' }, /the catalogue does not lead/);
  const veiled = json('api/v1/media/test-4.json');
  says({ 'api/v1/media/test-4.json': JSON.stringify({ ...veiled, pictures: [{ ...veiled.pictures[0], files: ['https://testland.islam.museum/media/x.avif'] }] }) }, /stands behind a notice/);
});

test('the head of a record names its file; another page names the API alone; robots.txt stays valid', () => {
  const alternate = (f: string) => /<link rel="alternate" type="application\/json" href="([^"]+)">/.exec(text.get(f)!)?.[1];
  assert.equal(alternate('object/test-cup/index.html'), '/api/v1/object/test-cup.json');
  // A record that has its page at an address of the museum's own.
  assert.equal(alternate('shire/test-north/index.html'), '/api/v1/area/test-north.json');
  for (const f of ['index.html', 'about/index.html', '404.html']) assert.equal(alternate(f), undefined, f);
  for (const line of text.get('robots.txt')!.split('\n')) assert.match(line, /^$|^#|^[A-Za-z-]+: \S/);
  assert.match(text.get('llms.txt')!, /\/v1\/graph\/mcp/);
});

test('the links at the foot: after the open data, or at the end of the list of the pages about the museum; once; and a footer without a list stops the build', () => {
  const page = (foot: string) => `<main></main><footer class="site-foot">${foot}</footer>`;
  const data = '<li><a href="/about/data/">Data</a></li>';
  const last = '<li><a href="/x/">X</a></li>';
  assert.equal(withFootLinks('a', page(`<ul>${data}${last}</ul>`)), page(`<ul>${data}${footLinks()}${last}</ul>`));
  const about = '<ul><li><a href="/about/">About</a></li><li><a href="/x/">X</a></li>';
  assert.equal(withFootLinks('a', page(`${about}</ul><ul>${last}</ul>`)), page(`${about}${footLinks()}</ul><ul>${last}</ul>`));
  const own = page('<p><a href="/about/api/">API</a></p>');
  assert.equal(withFootLinks('a', own), own);
  assert.throws(() => withFootLinks('a/index.html', page('<p><a href="/about/">About</a></p>')), /a\/index\.html: the footer has no list/);
  for (const [f, html] of text) if (f.endsWith('.html')) assert.equal(html.split('href="/about/api/#mcp"').length, f === 'about/api/index.html' ? 2 : 2, f);
});

test('the reader of the schemas refuses what it does not know, and a document with a hole', () => {
  assert.throws(() => schemaFaults({ oneOf: [] }, 1, {}), /does not know/);
  assert.deepEqual(schemaFaults({ type: 'integer' }, 1.5, {}), ['$: must be integer, not number']);
  const doc = json('openapi/v1.json');
  assert.deepEqual(openapiFaults(doc), []);
  assert.match(openapiFaults({ ...doc, paths: { '/x/{y}': { get: { operationId: 'a', responses: { 200: { description: 'x', content: { a: { schema: { $ref: '#/components/schemas/None' } } } } } } } } }).join('\n'), /parameters of the path[\s\S]*leads nowhere/);
});
