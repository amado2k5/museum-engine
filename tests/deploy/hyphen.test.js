// A museum whose slug holds a hyphen, from its slug to its host, its Workers, its folder, its secret, the matrix of the list deploy, its callers and
// the guard of its folder (docs/decisions.md, E39). The registry holds no such museum yet. So this test makes a copy of the engine's tools in a
// temporary folder, as tests/graph/records-only.test.ts does, and puts made-up rows into the registry of the copy: the tools run as they are, and no
// invented museum stands in registry/countries.json. Only the slugs matter here; a row of the same slug in the registry is left out of the copy.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { ENGINE, SLUG_FORM, upperOf } from '../../tools/lib/config.mjs';
import { prefixProblem } from '../../workers/site/src/route.js';
import { REGISTERED } from './helpers.js';

/** Two pairs where one slug begins like the other, and one slug alone. */
const MADE = ['guinea', 'guinea-bissau', 'niger', 'nigeria', 'saudi-arabia'];
/** What GitHub can hold as the name of a secret: written out, so that the function is not compared with itself. */
const SECRET = {
  guinea: 'GUINEA_INDEXNOW_KEY', 'guinea-bissau': 'GUINEA_BISSAU_INDEXNOW_KEY', niger: 'NIGER_INDEXNOW_KEY', nigeria: 'NIGERIA_INDEXNOW_KEY',
  'saudi-arabia': 'SAUDI_ARABIA_INDEXNOW_KEY',
};
const PAIRS = [['guinea', 'guinea-bissau'], ['guinea-bissau', 'guinea'], ['niger', 'nigeria'], ['nigeria', 'niger']];
const row = (slug, i) => ({ slug, name: `Made-up ${i}`, wikidata: `Q0${i}`, iso: `Z${i}`, order: 50 + i, live: false });

/** Slugs of a wrong form that somebody may write into the registry one day. */
const WRONG_ROWS = ['guinea--bissau', 'guinea-', 'guinea_bissau', 'guinea.bissau', 'guinea2'];
/** The tools of this test, with every file that they import. Only these are copied: the whole engine would take minutes on a slow drive. */
const FILES = [
  'package.json', 'tools/lib/config.mjs', 'tools/safety/guard.ts', 'tools/safety/blocked.ts', 'tools/safety/normalise.ts',
  'tools/deploy/countries.mjs', 'tools/deploy/facts.mjs', 'tools/deploy/wrangler-config.mjs', 'tools/deploy/lib/args.mjs', 'tools/deploy/lib/environments.mjs', 'tools/deploy/lib/guard.mjs',
  'tools/workflows/callers.mjs', 'workers/site/src/route.js', 'workers/site/wrangler.template.toml', 'workers/graph/wrangler.template.toml',
];
const root = mkdtempSync(join(tmpdir(), 'museum-hyphen-'));
after(() => rmSync(root, { recursive: true, force: true }));
for (const file of FILES) cpSync(join(ENGINE, file), join(root, file));
const registry = JSON.parse(readFileSync(join(ENGINE, 'registry', 'countries.json'), 'utf8'));
const others = registry.museums.filter(({ slug }) => !MADE.includes(slug));
mkdirSync(join(root, 'registry'));
writeFileSync(join(root, 'registry', 'countries.json'), JSON.stringify({ ...registry, museums: [...others, ...[...MADE, ...WRONG_ROWS].map(row)] }));
const load = (path) => import(pathToFileURL(join(root, path)).href);
const { MUSEUMS, checkConfig, hosting, ownsKey } = await load('tools/lib/config.mjs');
const { assertKey } = await load('tools/deploy/lib/guard.mjs');
const { matrixOf, oneMuseum } = await load('tools/deploy/countries.mjs');
const { factsOf } = await load('tools/deploy/facts.mjs');
const { wranglerConfig } = await load('tools/deploy/wrangler-config.mjs');
const { checkCallers } = await load('tools/workflows/callers.mjs');
const { hostProblem, layout } = await load('workers/site/src/route.js');

const WRONG = ['', '-', '-guinea', 'guinea-', 'guinea--bissau', 'guinea.bissau', 'guinea/bissau', 'guinea_bissau', 'guinea bissau', 'guinea-2', 'guinea2', 'Guinea-bissau', 'guinea-Bissau', 'guinée', '../guinea', 'guinea-bissau/', 'guinea\n', '\nguinea', 'guinea-\nbissau'];

test('the form of a slug: small letters, with single hyphens between them, in the tools, the Worker and the workflow alike', () => {
  const checks = readFileSync(join(ENGINE, '.github/workflows/deploy-countries.yml'), 'utf8').match(/"\$SLUG" =~ (\S+) \]\]/g);
  assert.equal(checks.length, 2);
  assert.equal(new Set(checks).size, 1);
  // The pattern has the same meaning in the shell and here. The shell itself runs it in workflows.test.js.
  const inWorkflow = new RegExp(/=~ (\S+) /.exec(checks[0])[1]);
  for (const slug of [...REGISTERED, ...MADE, 'burkina-faso', 'sierra-leone', 'a-b-c']) {
    assert.ok(SLUG_FORM.test(slug) && inWorkflow.test(slug), slug);
    assert.equal(prefixProblem(`${slug}/`), null, slug);
  }
  for (const slug of WRONG) {
    assert.ok(!SLUG_FORM.test(slug) && !inWorkflow.test(slug), JSON.stringify(slug));
    assert.match(prefixProblem(`${slug}/`), /^PREFIX is not the folder of a museum/, JSON.stringify(slug));
    assert.throws(() => upperOf(slug), /is no slug of a museum/, JSON.stringify(slug));
  }
  for (const slug of [undefined, null, 7, ['guinea']]) assert.throws(() => upperOf(slug), /is no slug of a museum/);
});

test('a slug of a wrong form in the registry gives no host, no folder, no matrix and no secret', () => {
  for (const slug of WRONG_ROWS) {
    assert.ok(Object.hasOwn(MUSEUMS, slug));
    assert.throws(() => hosting(slug), /is no slug of a museum/, slug);
    for (const guard of [ownsKey, assertKey]) assert.throws(() => guard(`${slug}/site/index.html`, slug), /is no slug of a museum/, slug);
    assert.throws(() => matrixOf(slug), /is no slug of a museum/, slug);
  }
});

test('one function makes the name in capitals, and no other line of the engine does', () => {
  assert.deepEqual(['turkey', 'saudi-arabia', 'a-b-c'].map(upperOf), ['TURKEY', 'SAUDI_ARABIA', 'A_B_C']);
  // Every line of the engine's programs and workflows that makes capitals or an underscore, and then those that make them of a slug or of a hyphen.
  const lines = execFileSync('git', ['grep', '-hiE', "upper(case)?|\\btr\\b|\\^\\^|['\"/]_['\"]|//-/", '--', 'tools', 'workers', 'bin', 'site', 'museum-template', '.github'], { cwd: ENGINE, encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').map((line) => line.trim());
  const MAKES = /\b(?:slug|country|museum)\b[^;,]*\.(?:toUpperCase|toLocaleUpperCase|upper)\(|(['"])-\1, ?(['"])_\2|\/-\/g?, ?(['"])_\3|\btr\b[^|]*(?:a-z|:lower:|- _)|\$\{\w+\^\^\}|\$\{\w+\/\/-\/_\}/i;
  const makers = lines.filter((line) => MAKES.test(line));
  assert.deepEqual(makers, ["return slug.replaceAll('-', '_').toUpperCase();"]);
  // The search finds what it looks for.
  for (const bad of ['upper: slug.toUpperCase()', "name.replaceAll('-', '_')", "name.replace(/-/g, '_')", "tr 'a-z-' 'A-Z_'", '${SLUG^^}', '${SLUG//-/_}']) assert.match(bad, MAKES);
});

test('host, Workers, folder, repository and secret of a slug with a hyphen', () => {
  const h = hosting('saudi-arabia');
  const { production: p, uat: u } = h.environments;
  assert.deepEqual([h.prefix, h.repository, h.indexnowSecret], ['saudi-arabia/', 'amado2k5/saudi-arabia-museum', 'SAUDI_ARABIA_INDEXNOW_KEY']);
  assert.deepEqual([p.host, p.origin, p.worker, p.graphWorker, p.prefix], ['saudi-arabia.islam.museum', 'https://saudi-arabia.islam.museum', 'saudi-arabia-museum', 'saudi-arabia-museum-graph', 'saudi-arabia/']);
  assert.deepEqual([u.host, u.origin, u.worker, u.graphWorker, u.prefix], ['uat-saudi-arabia.islam.museum', 'https://uat-saudi-arabia.islam.museum', 'saudi-arabia-museum-uat', 'saudi-arabia-museum-graph-uat', 'saudi-arabia/']);
  for (const slug of MADE) {
    assert.equal(hosting(slug).indexnowSecret, SECRET[slug]);
    assert.match(hosting(slug).indexnowSecret, /^[A-Z][A-Z0-9_]*$/);
    // A label of a host has 63 signs at most.
    for (const { host } of Object.values(hosting(slug).environments)) assert.match(host, /^[a-z](?:[a-z-]{0,61}[a-z])?\.islam\.museum$/);
  }
  // No two museums share a value, the present ones among them.
  const all = Object.keys(MUSEUMS).filter((slug) => !WRONG_ROWS.includes(slug)).map((slug) => hosting(slug));
  for (const of of [(one) => [one.indexnowSecret], (one) => [one.prefix], (one) => [one.repository], (one) => Object.values(one.environments).flatMap((e) => [e.worker, e.graphWorker]), (one) => Object.values(one.environments).map((e) => e.host)]) {
    const values = all.flatMap(of);
    assert.equal(new Set(values).size, values.length, values.join(' '));
  }
  const { slug, name, wikidata, iso } = MUSEUMS['saudi-arabia'];
  const museum = { country: { slug, name, wikidata, iso }, engine: { ref: 'v0.1.0' }, lang: 'en', title: 't', short_title: 's', tagline: 'g', themes: { dark: 'd', light: 'l' }, scripts: [{ id: 'arab', lang: 'ar' }], map: { frame: [34, 16, 56, 33] } };
  assert.equal(checkConfig(museum).country.slug, 'saudi-arabia');
});

test('the configuration of both Workers names the museum with its hyphen, and the Worker takes it', () => {
  for (const slug of MADE) {
    for (const [environmentName, before, suffix] of [['production', '', ''], ['uat', 'uat-', '-uat']]) {
      const [site, graph] = ['site', 'graph'].map((worker) => wranglerConfig({ slug, environmentName, worker }));
      const host = `${before}${slug}.islam.museum`;
      for (const text of [site, graph]) for (const line of [`PREFIX = "${slug}/"`, `HOST = "${host}"`]) assert.ok(text.split('\n').includes(line), `${slug} ${environmentName}: ${line}`);
      for (const line of [`name = "${slug}-museum${suffix}"`, `service = "${slug}-museum-graph${suffix}"`, `routes = [{ pattern = "${host}", custom_domain = true }]`]) assert.ok(site.split('\n').includes(line), line);
      for (const line of [`name = "${slug}-museum-graph${suffix}"`, `MUSEUM = "${slug}-museum"`]) assert.ok(graph.split('\n').includes(line), line);
      assert.equal(hostProblem({ PREFIX: `${slug}/`, HOST: host }), null);
    }
    assert.equal(layout(`${slug}/`).site, `${slug}/site/`);
  }
});

test('the matrix of the list deploy and the facts of a run', () => {
  assert.deepEqual(matrixOf('saudi-arabia, turkey,guinea-bissau'), [
    { country: 'saudi-arabia', upper: 'SAUDI_ARABIA', repository: 'amado2k5/saudi-arabia-museum' },
    { country: 'turkey', upper: 'TURKEY', repository: 'amado2k5/turkey-museum' },
    { country: 'guinea-bissau', upper: 'GUINEA_BISSAU', repository: 'amado2k5/guinea-bissau-museum' },
  ]);
  for (const bad of ['saudi', 'saudi_arabia', 'saudi--arabia', 'saudi-arabia-', '-saudi-arabia', 'Saudi-Arabia', 'saudi arabia', 'bissau']) assert.throws(() => matrixOf(bad), /not a museum of this engine/, bad);
  assert.deepEqual(factsOf('saudi-arabia', 'amado2k5/saudi-arabia-museum'), { country: 'saudi-arabia', upper: 'SAUDI_ARABIA', host: 'saudi-arabia.islam.museum', origin: 'https://saudi-arabia.islam.museum', uat_origin: 'https://uat-saudi-arabia.islam.museum' });
  // The workflows make the name of the secret from `upper`: it is the one that hosting() gives, and the check of the secrets takes no other.
  for (const slug of MADE) {
    assert.equal(`${matrixOf(slug)[0].upper}_INDEXNOW_KEY`, SECRET[slug]);
    assert.equal(`${factsOf(slug, `amado2k5/${slug}-museum`).upper}_INDEXNOW_KEY`, SECRET[slug]);
    assert.equal(oneMuseum(slug, SECRET[slug]), slug);
  }
  assert.throws(() => oneMuseum('saudi-arabia', 'SAUDI-ARABIA_INDEXNOW_KEY'), /is SAUDI_ARABIA_INDEXNOW_KEY: no other secret is read/);
  for (const [slug, other] of PAIRS) {
    assert.throws(() => oneMuseum(slug, SECRET[other]), /no other secret is read/);
    assert.throws(() => factsOf(slug, `amado2k5/${other}-museum`), /whose repository is/);
  }
});

test('the callers of a museum name its slug and its secret whole', () => {
  for (const slug of MADE) {
    const files = checkCallers(slug);
    assert.equal(Object.keys(files).length, 3);
    for (const text of Object.values(files)) assert.deepEqual([...text.matchAll(/^ {6}museum: (.*)$/gm)].map((m) => m[1]), [slug]);
    assert.deepEqual([...files['.github/workflows/cloudflare-check.yml'].matchAll(/^ {6}indexnow_secret: (.*)$/gm)].map((m) => m[1]), [SECRET[slug]]);
  }
});

test('two slugs where one begins like the other: neither may touch the folder of the other', () => {
  const plain = ['site/index.html', 'media/met/1-960.avif', 'tiles/land.pmtiles', '_meta/manifest.json'];
  for (const slug of MADE) for (const rest of plain) assert.equal(assertKey(`${slug}/${rest}`, slug), `${slug}/${rest}`);
  for (const [slug, other] of PAIRS) {
    for (const rest of plain) {
      const theirs = `${other}/${rest}`;
      assert.equal(ownsKey(theirs, slug), false, `${slug} -> ${theirs}`);
      assert.throws(() => assertKey(theirs, slug), /refusing to touch/, `${slug} -> ${theirs}`);
      assert.throws(() => assertKey(`${slug}/site/../../${theirs}`, slug), /refusing to touch/);
    }
    assert.equal(hostProblem({ PREFIX: `${slug}/`, HOST: `${other}.islam.museum` }), 'HOST and PREFIX name two museums');
  }
  // The beginning of a name is no folder: without the slash, or with a part of the longer name.
  for (const key of ['guinea-/site/index.html', 'guinea-bissa/site/index.html', 'guinea-bissau', 'guinea-bissau/', 'guinea/bissau/site/index.html']) {
    for (const slug of ['guinea', 'guinea-bissau']) assert.throws(() => assertKey(key, slug), /refusing to touch/, `${slug} -> ${key}`);
  }
});
