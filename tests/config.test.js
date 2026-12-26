// The hosting of every museum, compared for all of them at once (Egypt's handover, sections 2 and 7): the bucket
// folder, the Worker names, the hosts, the name of the IndexNow secret, the rate-limit namespace and the heartbeat.
// A wrong value here would let one museum overwrite another, so nothing in this table may repeat.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { BUCKETS, CLOSED_PREFIXES, ENGINE, MUSEUMS, checkConfig, family, hosting, ownsKey } from '../tools/lib/config.mjs';

const REGISTRY = JSON.parse(readFileSync(join(ENGINE, 'registry', 'countries.json'), 'utf8'));
const EIGHT = ['turkey', 'iraq', 'syria', 'indonesia', 'pakistan', 'yemen', 'sudan', 'algeria'];
// What the two sisters with engines of their own hold in the shared account (their Wrangler files, 26 December 2026).
const SISTERS = {
  prefixes: ['egypt/', 'morocco/'],
  workers: ['egypt-museum', 'egypt-museum-uat', 'egypt-museum-graph', 'egypt-museum-graph-uat', 'morocco-museum', 'morocco-museum-uat', 'morocco-museum-graph', 'morocco-museum-graph-uat'],
  hosts: ['egypt.islam.museum', 'uat-egypt.islam.museum', 'morocco.islam.museum', 'uat-morocco.islam.museum', 'islam.museum', 'uat.islam.museum'],
  namespaces: ['7311', '7312', '7321', '7322'],
};

test('the registry names exactly the eight museums, each once', () => {
  assert.deepEqual(REGISTRY.museums.map((m) => m.slug), EIGHT);
  assert.equal(new Set(REGISTRY.museums.map((m) => m.wikidata)).size, 8);
  assert.equal(new Set(REGISTRY.museums.map((m) => m.iso)).size, 8);
  assert.equal(new Set([...REGISTRY.museums, ...REGISTRY.sisters].map((m) => m.order)).size, 10);
});

test('every value of the hosting follows from the slug', () => {
  for (const slug of EIGHT) {
    const h = hosting(slug);
    assert.equal(h.prefix, `${slug}/`);
    assert.equal(h.repository, `amado2k5/${slug}-museum`);
    assert.equal(h.indexnowSecret, `${slug.toUpperCase()}_INDEXNOW_KEY`);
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
    assert.match(p.rateLimitNamespace, /^7[34]\d[12]$/);
    assert.match(p.heartbeatCron, /^\d{1,2} 4 \* \* \*$/);
    assert.ok(Number(p.heartbeatCron.split(' ')[0]) < 60 && Number(u.heartbeatCron.split(' ')[0]) < 60);
  }
});

test('no two museums share a folder, a host, a Worker or a rate-limit namespace, and none takes a sister\'s', () => {
  const seen = { prefixes: [...SISTERS.prefixes], workers: [...SISTERS.workers], hosts: [...SISTERS.hosts], namespaces: [...SISTERS.namespaces] };
  for (const slug of EIGHT) {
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
  for (const a of EIGHT) for (const b of EIGHT) assert.equal(ownsKey(`${b}/site/index.html`, a), a === b);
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

test('a museum links only to sisters that are live', () => {
  const live = family('turkey').sisters.map((s) => s.slug);
  const expected = [...REGISTRY.sisters, ...REGISTRY.museums].filter((m) => m.live && m.slug !== 'turkey').sort((a, b) => a.order - b.order).map((m) => m.slug);
  assert.deepEqual(live, expected);
  assert.ok(!live.includes('turkey'));
});
