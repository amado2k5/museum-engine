// A museum that stands at its public address while it is still being filled (docs/decisions.md, E34): `opening` of museum.json, from the build to the
// announcement. The test museum is built twice, with the field and without it, and published into a bucket in memory.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { REGISTERED, fakeS3, testStore } from './deploy/helpers.js';
import { factsOf } from '../tools/deploy/facts.mjs';
import { main as indexnow } from '../tools/deploy/indexnow.mjs';
import { asServed, assertOpenEnvironment, environment, targetOf } from '../tools/deploy/lib/environments.mjs';
import { main as publish } from '../tools/deploy/publish.mjs';
import { main as publishMedia } from '../tools/deploy/publish-media.mjs';
import { main as publishTiles } from '../tools/deploy/publish-tiles.mjs';
import { main as countries } from '../tools/deploy/countries.mjs';
import { main as facts } from '../tools/deploy/facts.mjs';
import { main as smoke } from '../tools/deploy/smoke.mjs';
import { main as wrangler } from '../tools/deploy/wrangler-config.mjs';
import { ENGINE, MUSEUMS, checkConfig } from '../tools/lib/config.mjs';
import { listen } from '../tools/dev/serve.mjs';

const OPENING = { state: 'filling', since: '2026-12-27', decided_by: 'the founder', robots: 'open' };
const CLOSED = { ...OPENING, robots: 'closed' };
const LINE = 'This museum is still being filled. What stands here has its sources.';
const NOTE = /<p class="filling" role="note">[\s\S]*?<\/p>\n/;
const LOW = /\n<p class="filling low" role="note">[\s\S]*?<\/p>/;

const tmp = mkdtempSync(join(tmpdir(), 'filling-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
for (const dir of ['site', 'tools', 'node_modules']) symlinkSync(join(ENGINE, dir), join(tmp, dir));
const museum = join(tmp, 'fixture');
cpSync(join(ENGINE, 'fixture'), museum, { recursive: true, filter: (from) => !from.startsWith(join(ENGINE, 'fixture', 'dist')) });
execFileSync('git', ['init', '-q'], { cwd: museum });
const plain = JSON.parse(readFileSync(join(museum, 'museum.json'), 'utf8'));
const set = (more) => writeFileSync(join(museum, 'museum.json'), JSON.stringify({ ...plain, ...more }));
const run = (...args) => {
  try { return { code: 0, out: execFileSync(process.execPath, [join(ENGINE, 'bin', 'museum.ts'), ...args], { env: { ...process.env, MUSEUM_ROOT: museum, MUSEUM_WORK: join(tmp, 'work'), MUSEUM_EDITION_DAY: '2026-12-26' }, encoding: 'utf8', stdio: 'pipe' }) }; }
  catch (e) { return { code: e.status, out: e.stdout + e.stderr }; }
};
/** Runs a deploy tool inside the museum, as a workflow does. */
const inside = async (work) => { const was = process.env.MUSEUM_ROOT; process.env.MUSEUM_ROOT = museum; try { return await work(); } finally { process.env.MUSEUM_ROOT = was; } };

const [full, filling] = [join(tmp, 'full'), join(tmp, 'filling')];
assert.equal(run('build', '--out', full).code, 0);
set({ opening: OPENING });
{ const r = run('build', '--out', filling); assert.equal(r.code, 0, r.out); }
const files = (dir) => readdirSync(dir, { recursive: true }).filter((f) => statSync(join(dir, f)).isFile()).sort();
const pages = files(full).filter((f) => f.endsWith('.html'));

test('museum.json: the field may be left out, and is checked strictly when it is there', () => {
  assert.equal(checkConfig(structuredClone(plain)).opening, undefined);
  assert.deepEqual(checkConfig({ ...plain, opening: OPENING }).opening, OPENING);
  for (const [bad, says] of [[null, /must be an object/], ['filling', /must be an object/], [[], /must be an object/], [{ ...OPENING, state: 'open' }, /"opening\.state" must be "filling"/], [{ ...OPENING, state: undefined }, /"opening\.state"/],
    [{ state: 'filling', decided_by: 'x', robots: 'open' }, /"opening\.since" must be the day/], [{ ...OPENING, since: '27 December 2026' }, /"opening\.since"/], [{ ...OPENING, since: '2026-02-30' }, /"opening\.since"/], [{ ...OPENING, since: 20261227 }, /"opening\.since"/],
    [{ ...OPENING, robots: undefined }, /"opening\.robots" must be "open"/], [{ ...OPENING, robots: 'allow' }, /"opening\.robots"/], [{ ...OPENING, robots: true }, /"opening\.robots"/],
    [{ ...OPENING, decided_by: ' ' }, /who decided it/], [{ ...OPENING, until: '2027-01-01' }, /"opening\.until" is no setting/]]) assert.throws(() => checkConfig({ ...plain, opening: bad }), says, JSON.stringify(bad));
});

test('every page says it once, just before <main>, and a museum without the field has no byte of it', () => {
  assert.ok(pages.length > 50 && pages.includes('404.html') && pages.includes('index.html'));
  for (const f of pages) {
    const [a, b] = [full, filling].map((dir) => readFileSync(join(dir, f), 'utf8'));
    assert.ok(!a.includes('class="filling"'), f);
    assert.equal(b.split('class="filling"').length, 2, f);
    assert.match(b, /<p class="filling" role="note">[^\n]*<\/p>\n<main id="main"/, f);
    // Once before the content and once after it, for low screens; the sheet shows one of the two.
    assert.equal(b.split('class="filling low"').length, 2, f);
    assert.match(b, /<\/main>\n<p class="filling low" role="note">[^\n]*<\/p>/, f);
    for (const note of [NOTE, LOW]) assert.ok(note.exec(b)[0].includes(LINE), f);
    // The page about the museum does not lead to itself; every other page leads to it.
    for (const note of [NOTE, LOW]) assert.equal(note.exec(b)[0].includes('<a href="/about/">About this museum</a>'), f !== 'about/index.html', f);
    // Nothing else of the page is another one: its head, its card and its text are the same.
    assert.equal(b.replace(NOTE, '').replace(LOW, ''), a, f);
  }
});

test('no search text, no list, no open data and no other file changes, but the style sheet, the two inventories and the two files of the open API that say it', () => {
  assert.deepEqual(files(filling), files(full));
  const other = files(full).filter((f) => !f.endsWith('.html') && !readFileSync(join(full, f)).equals(readFileSync(join(filling, f))));
  assert.deepEqual(other.filter((f) => f !== '_meta/build.json'), ['_meta/manifest.json', 'api/v1/index.json', 'api/v1/meta/coverage.json', 'assets/site.css']);
  // The front door of the open API and its counts say it to programs, in the words of the line, and say nothing else that is new.
  for (const f of ['api/v1/index.json', 'api/v1/meta/coverage.json']) {
    const { opening, ...rest } = JSON.parse(readFileSync(join(filling, f), 'utf8'));
    assert.equal(opening.state, 'filling');
    assert.deepEqual(rest, JSON.parse(readFileSync(join(full, f), 'utf8')));
  }
  const [a, b] = [full, filling].map((dir) => readFileSync(join(dir, 'assets/site.css'), 'utf8'));
  assert.ok(b.endsWith(a) && b.startsWith('.filling{'));
  // Every colour of the line is a token of the museum, and the content security policy of a page allows the whole of it.
  assert.doesNotMatch(b.slice(0, b.length - a.length), /#[0-9a-f]{3}|rgb|url\(/i);
});

test('the text that a second reader signs is the same with the field and without it', () => {
  const lines = readFileSync(join(museum, 'content/reviews/pages.json'), 'utf8');
  const ids = [...lines.matchAll(/"id": ?"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(ids.length);
  const read = () => ids.map((id) => execFileSync(process.execPath, [join(ENGINE, 'tools/check/second-reader.ts'), id], { env: { ...process.env, MUSEUM_ROOT: museum }, encoding: 'utf8' }));
  set({ opening: OPENING });
  const [withField, check] = [read(), run('check', 'second-reader')];
  set({});
  assert.deepEqual(withField, read());
  for (const text of withField) { assert.match(text, /\nsaw: \w+\n$/); assert.ok(!text.includes(LINE)); }
  assert.equal(check.code, 0, check.out);
});

test('a museum may say the sentence in its own words', () => {
  const file = join(museum, 'site/strings/en.json');
  const was = readFileSync(file, 'utf8');
  try {
    set({ opening: OPENING });
    writeFileSync(file, JSON.stringify({ ...JSON.parse(was), 'filling.line': 'Testland is still being written.' }));
    const dist = join(tmp, 'own');
    assert.equal(run('build', '--out', dist).code, 0);
    assert.match(readFileSync(join(dist, 'index.html'), 'utf8'), /role="note">Testland is still being written\. <a/);
  } finally { writeFileSync(file, was); }
});

test('check:launch: the points of fullness are printed and counted and do not stop it; a broken build does', () => {
  const four = ['coverage', 'places-complete', 'ready', 'registry'];
  const floors = { ...plain.floors, chapter_words: 99999, stories: 999, guides: 999, start_people: 999, typed_queries: 999 };
  assert.equal(run('build').code, 0);
  set({ floors });
  const strict = run('check:launch', ...four);
  assert.equal(strict.code, 1);
  assert.match(strict.out, /FAIL {2}coverage/);
  assert.match(strict.out, /FAIL {2}ready {11}4 problem/);
  assert.doesNotMatch(strict.out, /being filled/);
  set({ floors, opening: OPENING });
  const open = run('check:launch', ...four);
  assert.equal(open.code, 0, open.out);
  assert.match(open.out, /^open {2}coverage +\d+ point\(s\) open while the museum is being filled/m);
  assert.match(open.out, /^open {2}ready +4 point\(s\) open/m);
  assert.match(open.out, /museum\.json: \d+ stories; the floor is 999/);
  assert.match(open.out, /\nNo check of 4 failed\.\n\d+ points of fullness open while the museum is being filled/);
  // What is broken fails in the same check, beside the points that wait.
  const packs = join(museum, 'derived/media/packs.json');
  const kept = readFileSync(packs);
  rmSync(packs);
  set({ floors: { ...floors, min_nodes: 999999 }, opening: OPENING });
  rmSync(join(museum, 'dist'), { recursive: true, force: true });
  const broken = run('check:launch', ...four);
  writeFileSync(packs, kept);
  assert.equal(broken.code, 1);
  assert.match(broken.out, /FAIL {2}ready +3 problem\(s\)/);
  for (const says of [/packs\.json: the index of the media packs is not in git/, /the graph of the records has \d+ nodes; the floor is 999999/, /dist\/: the site is not built/]) assert.match(broken.out, says);
  assert.match(broken.out, /^open {2}ready +4 point/m);
  assert.match(broken.out, /1 of 4 checks failed/);
  set({ opening: OPENING });
});

test('a museum that is being filled is open to crawlers or closed, as its field says, and the smoke test of production asks for exactly that', async () => {
  for (const slug of Object.keys(MUSEUMS)) {
    assert.equal(targetOf('production', { slug, config: { opening: CLOSED } }).robots, 'noindex');
    for (const config of [{}, null, { opening: OPENING }]) assert.deepEqual(targetOf('production', { slug, config }), environment('production', slug));
    for (const config of [{}, { opening: OPENING }]) assert.equal(asServed(environment('uat', slug), config).robots, 'noindex');
  }
  const out = join(tmp, 'site.toml');
  const robots = () => inside(() => { wrangler(['--environment', 'production', '--worker', 'site', '--out', out], { log: () => {} }); return /^ROBOTS = "(.*)"$/m.exec(readFileSync(out, 'utf8'))[1]; });
  // The smoke test of production, against the code of the Worker with one setting or the other.
  const ask = async (dist, mode) => {
    const { origin, close } = await listen({ slug: 'testland', dist, robots: mode });
    const lines = [];
    const here = (url, init) => fetch(String(url).replace('https://testland.islam.museum', origin), init);
    try { await inside(() => smoke(['--environment', 'production', '--dist', dist, '--sample', '2', '--tiles', join(museum, 'derived/tiles/tiles.json')], { env: {}, log: (l) => lines.push(l), fetch: here })); }
    finally { await close(); }
    return lines.filter((l) => /X-Robots-Tag is|Content-Signal|robots\.txt (?:allows|closes|names)/.test(l));
  };
  const SIGNAL = 'ai-train=yes, search=yes, ai-input=yes';
  const open = ['ok    X-Robots-Tag is "all"', `ok    Content-Signal is "${SIGNAL}"`, 'ok    /robots.txt allows every crawler', 'ok    /robots.txt has the Content-Signal line', 'ok    /robots.txt names the sitemap'];
  const closed = ['ok    X-Robots-Tag is "noindex, nofollow"', 'ok    no Content-Signal is sent', 'ok    /robots.txt has no Content-Signal line', 'ok    /robots.txt closes the whole site'];
  // Being filled and open, being filled and closed, and full.
  for (const [opening, dist, mode, wants] of [[OPENING, filling, 'allow', open], [CLOSED, filling, 'noindex', closed], [undefined, full, 'allow', open]]) {
    set(opening ? { opening } : {});
    assert.equal(await robots(), mode);
    assert.deepEqual(await ask(dist, mode), wants);
    // A host with the other setting fails each of these questions.
    const other = await ask(dist, mode === 'allow' ? 'noindex' : 'allow');
    for (const says of ['X-Robots-Tag is', 'Content-Signal is', 'robots.txt has', mode === 'allow' ? 'robots.txt allows' : 'robots.txt closes']) assert.ok(other.some((l) => l.startsWith('FAIL') && l.includes(says)), `${says}\n${other.join('\n')}`);
  }
});

test('IndexNow is told of an open museum that is being filled, not of a closed one, and the first deploy without the field announces every page', async () => {
  const s3 = fakeS3();
  const sent = [];
  const send = async (_url, init) => { sent.push(...JSON.parse(init.body).urlList); return new Response('', { status: 200 }); };
  const deploy = async (dist, time, ...more) => {
    const changed = join(tmp, 'changed.txt');
    const lines = [];
    await inside(async () => {
      await publish(['--environment', 'production', '--dist', dist, '--time', time, '--max-writes', '100000', '--min-pages', '1', '--changed-out', changed, ...more], { env: {}, log: () => {}, makeStore: (target) => testStore(s3, { bucket: target.bucket }) });
      assert.equal(await indexnow(['--paths', changed], { env: { INDEXNOW_KEY: 'abcdef0123456789' }, log: (l) => lines.push(l), fetch: send }), 0);
    });
    return lines.join('\n');
  };
  const every = pages.filter((f) => f !== '404.html').map((f) => `https://testland.islam.museum/${f.slice(0, -'index.html'.length)}`).sort();
  set({ opening: CLOSED });
  for (const [time, ...more] of [['2026-12-27T10:00:00Z'], ['2026-12-27T11:00:00Z', '--announce-all']]) assert.match(await deploy(filling, time, ...more), /^IndexNow: skipped\. https:\/\/testland\.islam\.museum is still being filled and keeps crawlers away.*with announce_all neither/);
  assert.deepEqual(sent, []);
  // The same museum, opened to crawlers before it is full: a deploy with announce_all tells of every page.
  set({ opening: OPENING });
  assert.match(await deploy(filling, '2026-12-28T10:00:00Z', '--announce-all'), /IndexNow received \d+ addresses/);
  assert.deepEqual(sent.toSorted(), every);
  sent.length = 0;
  set({});
  assert.match(await deploy(full, '2027-02-01T10:00:00Z'), /IndexNow received \d+ addresses/);
  assert.deepEqual(sent.toSorted(), every);
  // The deploy after that announces only what changed.
  sent.length = 0;
  await deploy(full, '2027-02-02T10:00:00Z');
  assert.deepEqual(sent, []);
});

test('UAT is closed: every way to it stops with the founder\'s day, before a key is read or a bucket is asked', async () => {
  const says = /^The founder closed UAT on 27 December 2026\. Nothing was uploaded and nothing was deployed: choose production\. A later decision opens it again in one place, "closed_environments" in registry\/countries\.json of the engine$/;
  const refused = (error) => says.test(error.message);
  const every = Object.keys(MUSEUMS).filter((slug) => slug !== 'testland');
  assert.deepEqual(every, REGISTERED);
  for (const slug of every) {
    assert.throws(() => assertOpenEnvironment('uat', slug), refused);
    assert.throws(() => targetOf('uat', { slug, config: null }), refused);
    assert.doesNotThrow(() => assertOpenEnvironment('production', slug));
  }
  const quiet = { env: {}, log: () => {} };
  assert.throws(() => countries(['--countries', 'turkey,iraq', '--environment', 'uat'], quiet), refused);
  assert.equal(countries(['--countries', 'turkey,iraq', '--environment', 'production'], quiet).length, 2);
  assert.throws(() => countries(['--countries', 'turkey', '--environment', 'staging'], quiet), /unknown environment/);
  const yemen = { country: { slug: 'yemen', name: 'Yemen', wikidata: MUSEUMS.yemen.wikidata, iso: MUSEUMS.yemen.iso } };
  const never = { ...quiet, makeStore: () => assert.fail('a bucket was asked'), download: () => assert.fail('a file was fetched') };
  await inside(async () => {
    set({ ...yemen, opening: OPENING });
    assert.throws(() => facts(['--repository', 'amado2k5/yemen-museum', '--environment', 'uat'], quiet), refused);
    assert.equal(facts(['--repository', 'amado2k5/yemen-museum', '--environment', 'production'], quiet).opening, 'filling');
    assert.equal(facts(['--repository', 'amado2k5/yemen-museum'], quiet).robots, 'open');
    set({ ...yemen, opening: CLOSED });
    assert.equal(facts(['--repository', 'amado2k5/yemen-museum'], quiet).robots, 'closed');
    for (const tool of [publish, publishMedia, publishTiles]) await assert.rejects(tool(['--environment', 'uat'], never), refused);
    assert.throws(() => wrangler(['--environment', 'uat', '--worker', 'site', '--out', join(tmp, 'x.toml')], quiet), refused);
    set(yemen);
    assert.equal(facts(['--repository', 'amado2k5/yemen-museum'], quiet).opening, 'full');
  });
  set({});
  assert.equal(factsOf('yemen', 'amado2k5/yemen-museum').country, 'yemen');
});
