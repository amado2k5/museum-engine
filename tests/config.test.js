// The hosting of every museum, compared for all of them at once (Egypt's handover, sections 2 and 7): the bucket
// folder, the Worker names, the hosts, the name of the IndexNow secret, the rate-limit namespace and the heartbeat.
// A wrong value here would let one museum overwrite another, so nothing in this table may repeat.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { BUCKETS, CLOSED_PREFIXES, ENGINE, FLOORS, MUSEUMS, checkConfig, family, hosting, ownsKey, upperOf } from '../tools/lib/config.mjs';

const REGISTRY = JSON.parse(readFileSync(join(ENGINE, 'registry', 'countries.json'), 'utf8'));
/** Every museum of the registry, however many there are. */
const EVERY = REGISTRY.museums.map((m) => m.slug);
/**
 * Eight is right here and stays so: these museums are deployed, with the orders 3 to 10. The order gives the rate-limit namespace and the minute of the
 * heartbeat, so a museum that is added stands behind them, and none of them moves or goes.
 */
const FIRST_EIGHT = ['turkey', 'iraq', 'syria', 'indonesia', 'pakistan', 'yemen', 'sudan', 'algeria'];
// What the two sisters with engines of their own hold in the shared account (their Wrangler files, 26 December 2026).
const SISTERS = {
  prefixes: ['egypt/', 'morocco/'],
  workers: ['egypt-museum', 'egypt-museum-uat', 'egypt-museum-graph', 'egypt-museum-graph-uat', 'morocco-museum', 'morocco-museum-uat', 'morocco-museum-graph', 'morocco-museum-graph-uat'],
  hosts: ['egypt.islam.museum', 'uat-egypt.islam.museum', 'morocco.islam.museum', 'uat-morocco.islam.museum', 'islam.museum', 'uat.islam.museum'],
  namespaces: ['7311', '7312', '7321', '7322'],
};

test('the registry names the first eight museums in their places, and every museum once', () => {
  assert.deepEqual(REGISTRY.museums.slice(0, 8).map((m) => [m.slug, m.order]), FIRST_EIGHT.map((slug, i) => [slug, i + 3]));
  assert.equal(new Set(EVERY).size, EVERY.length);
  assert.equal(new Set(REGISTRY.museums.map((m) => m.wikidata)).size, EVERY.length);
  assert.equal(new Set(REGISTRY.museums.map((m) => m.iso)).size, EVERY.length);
  assert.equal(new Set([...REGISTRY.museums, ...REGISTRY.sisters].map((m) => m.order)).size, EVERY.length + REGISTRY.sisters.length);
});

test('every value of the hosting follows from the slug', () => {
  for (const slug of EVERY) {
    const h = hosting(slug);
    assert.equal(h.prefix, `${slug}/`);
    assert.equal(h.repository, `amado2k5/${slug}-museum`);
    assert.equal(h.indexnowSecret, `${upperOf(slug)}_INDEXNOW_KEY`);
    const { production: p, uat: u } = h.environments;
    assert.equal(p.bucket, 'islam-museum-search');
    assert.equal(u.bucket, 'islam-museum-uat');
    assert.equal(p.host, `${slug}.islam.museum`);
    assert.equal(u.host, `uat-${slug}.islam.museum`);
    assert.equal(p.origin, `https://${slug}.islam.museum`);
    assert.deepEqual([p.worker, u.worker, p.graphWorker, u.graphWorker], [`${slug}-museum`, `${slug}-museum-uat`, `${slug}-museum-graph`, `${slug}-museum-graph-uat`]);
    assert.equal(p.prefix, h.prefix);
    assert.equal(u.prefix, h.prefix);
    assert.equal(p.robots, 'allow');
    assert.equal(u.robots, 'noindex');
    assert.deepEqual([p.rateLimitNamespace, u.rateLimitNamespace], [1, 2].map((n) => String(7300 + MUSEUMS[slug].order * 10 + n)));
    const hour = MUSEUMS[slug].order > 30 ? 5 : 4;
    for (const env of [p, u]) {
      const [minute, scheduledHour, ...days] = env.heartbeatCron.split(' ');
      assert.match(minute, /^\d{1,2}$/);
      assert.equal(scheduledHour, String(hour));
      assert.deepEqual(days, ['*', '*', '*']);
    }
    assert.ok(Number(p.heartbeatCron.split(' ')[0]) < 60 && Number(u.heartbeatCron.split(' ')[0]) < 60);
  }
});

test('no two museums share a folder, a host, a Worker or a rate-limit namespace, and none takes a sister\'s', () => {
  const seen = { prefixes: [...SISTERS.prefixes], workers: [...SISTERS.workers], hosts: [...SISTERS.hosts], namespaces: [...SISTERS.namespaces] };
  for (const slug of EVERY) {
    const h = hosting(slug);
    seen.prefixes.push(h.prefix);
    for (const e of Object.values(h.environments)) {
      seen.workers.push(e.worker, e.graphWorker);
      seen.hosts.push(e.host);
      seen.namespaces.push(e.rateLimitNamespace);
    }
  }
  for (const [kind, list] of Object.entries(seen)) assert.equal(new Set(list).size, list.length, `a ${kind} value repeats: ${list.join(' ')}`);
  // No folder is the beginning of another: "iraq/" must never match a key of "iraq-…/".
  for (const a of seen.prefixes) for (const b of seen.prefixes) if (a !== b) assert.ok(!b.startsWith(a), `${a} begins ${b}`);
});

test('the folders of the sisters with their own engines are closed', () => {
  assert.deepEqual([...CLOSED_PREFIXES].sort(), ['egypt/', 'morocco/']);
  for (const slug of ['egypt', 'morocco', 'islam', 'site', '', 'Turkey', 'turkey/', '../turkey']) assert.throws(() => hosting(slug), /serves no museum|belongs to a sister/);
  assert.equal(MUSEUMS.egypt, undefined);
  assert.equal(MUSEUMS.morocco, undefined);
});

test('a museum owns only the keys of its own folder', () => {
  assert.ok(ownsKey('turkey/site/index.html', 'turkey'));
  assert.ok(ownsKey('turkey/_meta/manifest.json', 'turkey'));
  for (const key of ['egypt/site/index.html', 'morocco/site/index.html', 'iraq/site/index.html', 'site/index.html', 'turkey', 'turkey/', '/turkey/site/x', 'turkey/../egypt/site/x', 'turkey-uat/site/x', 'Turkey/site/x', '', undefined, null, 7]) {
    assert.equal(ownsKey(key, 'turkey'), false, `turkey must not own ${String(key)}`);
  }
  for (const a of EVERY) for (const b of EVERY) assert.equal(ownsKey(`${b}/site/index.html`, a), a === b);
});

test('the two buckets are the two shared buckets of islam.museum', () => {
  assert.deepEqual({ ...BUCKETS }, { production: 'islam-museum-search', uat: 'islam-museum-uat' });
});

test('museum.json cannot name a museum into another museum\'s place', () => {
  const good = { country: { slug: 'iraq', name: 'Iraq', wikidata: 'Q796', iso: 'IQ' }, engine: { ref: 'v0.1.0' }, lang: 'en', title: 't', short_title: 's', tagline: 'g', themes: { dark: 'd', light: 'l' }, scripts: [{ id: 'arab', lang: 'ar' }], map: { frame: [38, 29, 49, 38] } };
  assert.equal(checkConfig(structuredClone(good)).country.slug, 'iraq');
  assert.throws(() => checkConfig({ ...good, country: { ...good.country, slug: 'egypt' } }), /serves no museum/);
  assert.throws(() => checkConfig({ ...good, country: { ...good.country, wikidata: 'Q43' } }), /registry says/);
  assert.throws(() => checkConfig({ ...good, country: { ...good.country, iso: 'TR' } }), /registry says/);
  assert.throws(() => checkConfig({ ...good, lang: 'ar' }), /English/);
  assert.throws(() => checkConfig({ ...good, map: { frame: [49, 29, 38, 38] } }), /frame/);
  assert.throws(() => checkConfig({ ...good, engine: {} }), /engine/);
});

const HOME = { country: { slug: 'iraq', name: 'Iraq', wikidata: 'Q796', iso: 'IQ' }, engine: { ref: 'v0.1.0' }, lang: 'en', title: 't', short_title: 's', tagline: 'g', themes: { dark: 'd', light: 'l' }, scripts: [{ id: 'arab', lang: 'ar' }], map: { frame: [38, 29, 49, 38] } };
const withMap = (outside) => checkConfig({ ...HOME, map: { ...HOME.map, outside } });
const withLetters = (letters, id = 'latn') => checkConfig({ ...HOME, scripts: [...HOME.scripts, { id, lang: 'x-Latn', letters }] });
const withFloors = (floors) => checkConfig({ ...HOME, floors });

test('map.outside is a list of record ids, each once', () => {
  assert.deepEqual(withMap(['place/a-town', 'monument/b2']).map.outside, ['place/a-town', 'monument/b2']);
  assert.deepEqual(withMap([]).map.outside, []);
  for (const bad of ['place/a-town', { a: 1 }, null]) assert.throws(() => withMap(bad), /"map\.outside" must be a list/, JSON.stringify(bad));
  for (const bad of ['a-town', 'Place/a', 'place/', '/place/a/', 'place/a/b', 7, null]) assert.throws(() => withMap([bad]), /is no record id/, JSON.stringify(bad));
  assert.throws(() => withMap(['place/a', 'place/a']), /twice/);
});

test('letters belong to the script latn alone, and are Latin letters outside a to z', () => {
  assert.equal(withLetters('ɣḍṭʷʿ\u0323').scripts[1].letters, 'ɣḍṭʷʿ\u0323');
  assert.throws(() => withLetters('ɣ', 'grek'), /"latn" alone/);
  for (const bad of ['', 7, null, ['ɣ']]) assert.throws(() => withLetters(bad), /one or more letters/, JSON.stringify(bad));
  for (const bad of ['ɣ ', 'aɣ', 'γ', 'ɣ,ḍ', 'ɣ]', '1']) assert.throws(() => withLetters(bad), /Latin letters outside a–z/, bad);
  assert.throws(() => withLetters('ɣɣ'), /twice/);
});

test('floors have the names that a tool reads, and numbers that can be a floor', () => {
  assert.deepEqual(withFloors({ min_pages: 5, major_accounts: 0.5 }).floors, { min_pages: 5, major_accounts: 0.5 });
  for (const name of ['min_page', 'Stories', 'constructor']) assert.throws(() => withFloors({ [name]: 1 }), new RegExp(`"floors\\.${name}" is no floor.*min_pages`), name);
  for (const bad of [-1, 1.5, '5', null]) assert.throws(() => withFloors({ stories: bad }), /a whole number/, JSON.stringify(bad));
  for (const bad of [-0.1, 1.1, 20, '1']) assert.throws(() => withFloors({ cornerstone_accounts: bad }), /a share from 0 to 1/, JSON.stringify(bad));
  for (const bad of [[], 5, null]) assert.throws(() => withFloors(bad), /"floors" must be an object/, JSON.stringify(bad));
});

test('the list of floors names every number that a tool asks for, and no other', () => {
  const asked = new Set();
  const walk = (dir) => { for (const e of readdirSync(join(ENGINE, dir), { withFileTypes: true })) {
    if (e.isDirectory()) walk(join(dir, e.name));
    else if (/\.(ts|mjs|js)$/.test(e.name)) {
      const text = readFileSync(join(ENGINE, dir, e.name), 'utf8');
      for (const m of text.matchAll(/\b(?:floorNumber|floor)\('([a-z_]+)'|numberOf\([^\n]*?, '([a-z_]+)', museum\)|\['([a-z_]+)', '[12]', '[a-z]+ records'\]/g)) asked.add(m[1] ?? m[2] ?? m[3]);
      const ways = /export type Ways = \{([^}]+)\}/.exec(text);
      for (const m of ways?.[1].matchAll(/([a-z_]+): number/g) ?? []) asked.add(m[1]);
    }
  } };
  for (const dir of ['tools', 'site']) walk(dir);
  assert.deepEqual([...asked].sort(), Object.keys(FLOORS).sort());
});

test('a museum links only to sisters that are live', () => {
  const live = family('turkey').sisters.map((s) => s.slug);
  const expected = [...REGISTRY.sisters, ...REGISTRY.museums].filter((m) => m.live && m.slug !== 'turkey').sort((a, b) => a.order - b.order).map((m) => m.slug);
  assert.deepEqual(live, expected);
  assert.ok(!live.includes('turkey'));
});
