// A class with an address of its own (`standsFor` of site/museum.ts, decision E16). Testland shows its areas as shires. The
// links, the redirect, the sitemap, llms.txt and the search must agree on the one page of each record.
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { build, loadMuseum } from '../site/build.ts';
import { addressOf, classAddress, idOfAddress, placeOwn, useStandsFor } from '../site/lib/address.ts';
import { Notes, prose } from '../site/lib/prose.ts';
import { load } from '../site/lib/store.ts';
import { classOf, useRules, type Index } from '../site/scripts/search-keys.js';

const dist = mkdtempSync(join(tmpdir(), 'stands-for-'));
after(() => rmSync(dist, { recursive: true, force: true }));
await build({ out: dist });
const read = (file: string): string => readFileSync(join(dist, file), 'utf8');
const files = (readdirSync(dist, { recursive: true }) as string[]).filter((f) => f.endsWith('.html'));

test('the link, the redirect and the sitemap agree on the own address of a record', () => {
  const areas = load().byClass.get('area')!;
  assert.ok(areas.length);
  const map = (JSON.parse(read('_meta/redirects.json')) as { map: Record<string, string> }).map;
  const sitemap = read('sitemaps/pages-01.xml');
  const pages = files.map((f) => read(f)).join('\n');
  for (const r of areas) {
    const own = `/shire/${r.slug}/`;
    assert.equal(r.url, own);
    assert.equal(map[`/area/${r.slug}/`], own);
    assert.ok(files.includes(join('shire', r.slug, 'index.html')));
    assert.ok(!files.includes(join('area', r.slug, 'index.html')));
    assert.match(sitemap, new RegExp(`<loc>[^<]*${own}</loc>`));
    assert.ok(pages.includes(`href="${own}"`));
  }
  assert.doesNotMatch(sitemap, /\/area\//);
  assert.doesNotMatch(pages, /["/]\/?area\/test-/, 'no link takes the way through the redirect');
  const llms = read('llms.txt');
  assert.match(llms, /The records of the class area have addresses of their own, such as \S+\/shire\/test-north\//);
  assert.doesNotMatch(/Classes: .*/.exec(llms)![0], /\barea\b/);
});

test('a record for which the function gives nothing keeps its page under the class, and gets no redirect', () => {
  const store = load();
  const map = (JSON.parse(read('_meta/redirects.json')) as { map: Record<string, string> }).map;
  const sitemap = read('sitemaps/pages-01.xml');
  const pages = files.map((f) => read(f)).join('\n');
  for (const [id, url] of [['topic/test-script', '/script/test-script/'], ['topic/test-craft', '/topic/test-craft/']] as const) {
    assert.equal(store.byId.get(id)!.url, url);
    assert.ok(files.includes(join(url.slice(1), 'index.html')));
    assert.ok(sitemap.includes(`${url}</loc>`));
    assert.ok(pages.includes(`href="${url}"`));
  }
  assert.equal(map['/topic/test-script/'], '/script/test-script/');
  assert.ok(!('/topic/test-craft/' in map));
  assert.ok(!files.includes(join('topic', 'test-script', 'index.html')));
  assert.ok(!pages.includes('/topic/test-script/'));
  const llms = read('llms.txt');
  assert.match(/Classes: .*/.exec(llms)![0], /\btopic\b/);
  assert.match(llms, /Some records of the class topic have addresses of their own, such as \S+\/script\/test-script\//);
  for (const nothing of [null, undefined]) {
    const r = { id: 'topic/a', cls: 'topic', url: '/topic/a/' };
    useStandsFor({ topic: () => nothing });
    placeOwn([r]);
    assert.equal(r.url, '/topic/a/');
  }
});

test('the search knows the class of an own address', () => {
  const index = JSON.parse(read('search/index.json')) as Index;
  useRules(index.rules);
  assert.equal(classOf('/script/test-script/'), 'topic');
  assert.equal(classOf('/topic/test-craft/'), 'topic');
  assert.equal(classOf('/shire/test-north/'), 'area');
  assert.ok(files.length);
});

test('an address leads to the record from both sides, and a text that names the class address links straight to the page', async () => {
  await loadMuseum();
  load();
  assert.equal(addressOf('area/test-north'), '/shire/test-north/');
  assert.equal(classAddress('area/test-north'), '/area/test-north/');
  for (const url of ['/shire/test-north/', '/area/test-north/', '/shire/test-north/#a-x']) assert.equal(idOfAddress(url), 'area/test-north');
  assert.match(prose('The [north](/area/test-north/#h-chapters) and [a town](/place/test-town-alpha/).', new Notes()).s, /href="\/shire\/test-north\/#h-chapters".*href="\/place\/test-town-alpha\/"/);
});

test('an own address that cannot be one stops the build', () => {
  const rec = (slug: string, more: object = {}) => ({ id: `area/${slug}`, cls: 'area', url: `/area/${slug}/`, ...more });
  const place = (url: string, ...recs: ReturnType<typeof rec>[]) => () => { useStandsFor({ area: () => url }); placeOwn(recs); };
  assert.throws(place('/Shire/a', rec('a')), /lower-case words/);
  assert.throws(place('/shire/a/', rec('a'), rec('b')), /already the address of area\/a/);
  assert.throws(place('/place/a/', rec('a')), /word of a class/);
  assert.throws(place('/shire/a/', rec('a', { flags: ['no-depiction'] })), /never shown in a picture/);
  assert.throws(() => useStandsFor({ media: () => '/x/' }), /has no pages/);
  // A record below the floor has no page: its address stays, and leads to its row.
  const low = rec('a', { low: true });
  place('/shire/a/', low)();
  assert.equal(low.url, '/area/a/');
});
