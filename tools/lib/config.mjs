// The one place that says which museum a tool works on, and where that museum is hosted.
//
// A museum is a repository with a file `museum.json` at its root. The engine is a separate checkout (in a museum's
// repository it stands in the folder `.engine/`). Every tool reads the museum from here and holds no name of a
// country of its own, so one engine serves every museum.
//
// The hosting of a museum is computed from its slug and from nothing else: no option, no environment variable and
// no file of a museum can point a tool at another museum's folder, bucket or host (docs/decisions.md, E4).
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/** The engine checkout. */
export const ENGINE = resolve(import.meta.dirname, '..', '..');

/** The name that every HTTP client of the engine's tools gives. */
export const USER_AGENT = 'islam.museum research (https://islam.museum)';

const REGISTRY = JSON.parse(readFileSync(join(ENGINE, 'registry', 'countries.json'), 'utf8'));

/** The zone of every museum, and the owner of every repository. */
export const ZONE = REGISTRY.zone;
export const OWNER = REGISTRY.owner;
/** The two shared buckets, by environment. */
export const BUCKETS = Object.freeze({ ...REGISTRY.buckets });
/** Bucket folders that no tool of this engine may touch. */
export const CLOSED_PREFIXES = Object.freeze([...REGISTRY.closed]);

/** The museums that the engine serves: slug → { slug, name, wikidata, iso, order }. The test museum is among them. */
export const MUSEUMS = Object.freeze(Object.fromEntries(
  [...REGISTRY.museums, REGISTRY.test_museum].map((m) => [m.slug, Object.freeze({ ...m })]),
));

/**
 * The root of the museum: the folder named by MUSEUM_ROOT, or the nearest folder from the working directory upward
 * that holds museum.json. A tool that finds no museum stops: it never falls back to another folder.
 */
export function museumRoot(from = process.cwd()) {
  if (process.env.MUSEUM_ROOT) {
    const root = resolve(process.env.MUSEUM_ROOT);
    if (!existsSync(join(root, 'museum.json'))) throw new Error(`MUSEUM_ROOT names ${root}, which holds no museum.json`);
    return root;
  }
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'museum.json'))) return dir;
    if (dirname(dir) === dir) break;
  }
  throw new Error('No museum here: run the tool inside a museum repository (a folder with museum.json), or set MUSEUM_ROOT');
}

const fail = (msg) => { throw new Error(`museum.json: ${msg}`); };
const isText = (v) => typeof v === 'string' && v.trim() !== '';

/**
 * Checks the shape of museum.json and returns it. The country must be one that the engine serves, with the Wikidata
 * id and the ISO code of the registry: a museum cannot name itself into another museum's place.
 */
export function checkConfig(raw) {
  if (!raw || typeof raw !== 'object') fail('the file must hold one JSON object');
  const c = raw.country;
  if (!c || !isText(c.slug)) fail('"country": { "slug", "name", "wikidata", "iso" } is required');
  const known = MUSEUMS[c.slug];
  if (!known) fail(`the engine serves no museum with the slug "${c.slug}" (registry/countries.json)`);
  for (const k of ['name', 'wikidata', 'iso']) {
    if (c[k] !== known[k]) fail(`country.${k} is "${c[k]}", and the registry says "${known[k]}" for ${c.slug}`);
  }
  if (!raw.engine || !isText(raw.engine.ref)) fail('"engine": { "ref" } must name the version of the engine that the museum uses');
  if (raw.lang !== 'en') fail('"lang" must be "en": English is the first language of every museum');
  for (const k of ['title', 'short_title', 'tagline']) if (!isText(raw[k])) fail(`"${k}" is required`);
  if (!raw.themes || !isText(raw.themes.dark) || !isText(raw.themes.light)) fail('"themes": { "dark", "light" } must name the two themes');
  const f = raw.map?.frame;
  if (!Array.isArray(f) || f.length !== 4 || f.some((n) => typeof n !== 'number') || !(f[0] < f[2]) || !(f[1] < f[3])) {
    fail('"map": { "frame": [west, south, east, north] } is required, in degrees');
  }
  if (!Array.isArray(raw.scripts) || !raw.scripts.every((s) => isText(s.id) && isText(s.lang))) {
    fail('"scripts" must list the scripts that the museum shows as text: [{ "id", "lang" }, …]');
  }
  return raw;
}

let cached;
/** The configuration of the museum that the tool runs in. */
export function config() {
  if (cached) return cached;
  const root = museumRoot();
  cached = checkConfig(JSON.parse(readFileSync(join(root, 'museum.json'), 'utf8')));
  return cached;
}

/** The country of the museum: { slug, name, wikidata, iso }. */
export function country() {
  return config().country;
}

/**
 * Everything about the hosting of a museum, from its slug. The two environments have the same shape:
 * production is the public host, UAT is never indexed and never announced.
 *
 * These values change together and are never written a second time anywhere (Egypt's handover, section 2): the
 * bucket folder, the Worker names, the host, the name of the IndexNow secret, the rate-limit namespace of the graph
 * Worker and the minute of its daily heartbeat. tests/config.test.js compares them for every museum. The id of the
 * graph database is the one value that cannot be computed: the museum writes it in museum.json (`graph.instance`).
 *
 * The rate-limit namespace is a number of the Cloudflare account, shared by all museums. Egypt has 7311 and 7312,
 * Morocco 7321 and 7322; a museum of this engine has 7300 + 10 × its order in the family + 1 (production) or 2 (UAT).
 * The heartbeat runs once a day at 04:mm UTC; the minute moves with the order, so ten museums do not ask at once.
 */
export function hosting(slug = country().slug) {
  const museum = MUSEUMS[slug];
  if (!museum) throw new Error(`The engine serves no museum with the slug "${slug}"`);
  const prefix = `${slug}/`;
  if (CLOSED_PREFIXES.includes(prefix)) throw new Error(`The folder ${prefix} belongs to a sister museum with an engine of its own`);
  const order = museum.order ?? 0;
  const env = (name, host, suffix, robots, n) => Object.freeze({
    name,
    bucket: BUCKETS[name],
    prefix,
    host,
    origin: `https://${host}`,
    worker: `${slug}-museum${suffix}`,
    graphWorker: `${slug}-museum-graph${suffix}`,
    robots,
    rateLimitNamespace: String(7300 + order * 10 + n),
    heartbeatCron: `${(n === 1 ? 23 : 53) + order} 4 * * *`.replace(/^(\d+)/, (m) => String(Number(m) % 60)),
  });
  return Object.freeze({
    slug,
    prefix,
    repository: `${OWNER}/${slug}-museum`,
    mediaRelease: 'media-packs',
    indexnowSecret: `${slug.toUpperCase()}_INDEXNOW_KEY`,
    environments: Object.freeze({
      production: env('production', `${slug}.${ZONE}`, '', 'allow', 1),
      uat: env('uat', `uat-${slug}.${ZONE}`, '-uat', 'noindex', 2),
    }),
  });
}

/**
 * Whether a bucket key belongs to the museum: it lies inside the museum's own folder and nowhere else. Every tool
 * that writes or deletes asks here first, so a wrong folder can never overwrite another museum.
 */
export function ownsKey(key, slug = country().slug) {
  const { prefix } = hosting(slug);
  return typeof key === 'string' && key.startsWith(prefix) && key.length > prefix.length && !key.includes('..') && !key.startsWith('/');
}

/** One environment of the museum, or an error that says which names exist. */
export function environment(name, slug = country().slug) {
  const all = hosting(slug).environments;
  if (!Object.hasOwn(all, name)) {
    throw Object.assign(new Error(`unknown environment "${name}": a museum has ${Object.keys(all).join(' and ')}`), { usage: true });
  }
  return all[name];
}

/**
 * The other museums of the family, for the links between them: the parent and every sister that is live, in the
 * order of the family. A museum that is not public yet is left out, so no page leads to a host that does not answer.
 */
export function family(slug = country().slug) {
  const rest = REGISTRY.museums.filter((m) => m.slug !== slug && m.live).map((m) => ({ slug: m.slug, name: m.name, url: `https://${m.slug}.${ZONE}/`, order: m.order }));
  const older = REGISTRY.sisters.filter((m) => m.live).map((m) => ({ slug: m.slug, name: m.name, url: m.url, order: m.order }));
  return { parent: { ...REGISTRY.parent }, sisters: [...older, ...rest].sort((a, b) => a.order - b.order) };
}
