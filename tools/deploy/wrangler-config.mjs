#!/usr/bin/env node
// Writes the Wrangler configuration of one Worker of one museum in one environment, from the template of the Worker
// (workers/<worker>/wrangler.template.toml) and from hosting(slug). No configuration file of a museum is in git: a
// file that somebody copied would carry the names, the timers and the counters of the museum it was copied from.
//
//   node tools/deploy/wrangler-config.mjs --environment <production|uat> --worker <site|graph> --out <file>
//        [--country <slug>] [--graph-instance <id>] [--allow-empty-graph-instance]
//
// The museum is the one of museum.json, or --country; when both are there they must agree.
// The id of the graph database is the one value that cannot be computed. It is `graph.instance` of museum.json, or
// --graph-instance; when both are there they must agree. The graph Worker refuses every database without it, so the
// tool stops when it is empty, unless --allow-empty-graph-instance is given (for a test on this machine).
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENGINE, ZONE } from '../lib/config.mjs';
import { isMain, parseArgs } from './lib/args.mjs';
import { hosting, museumOf } from './lib/environments.mjs';

export const WORKERS = Object.freeze(['site', 'graph']);
const INSTANCE = /^[a-z0-9][a-z0-9-]{0,62}$/;
const usage = (message) => Object.assign(new Error(message), { usage: true });

/** The text of the configuration file. `main` of the file is the full path of the Worker in this engine. */
export function wranglerConfig({ slug, environmentName, worker, graphInstance = '', allowEmptyGraphInstance = false }) {
  if (!WORKERS.includes(worker)) throw usage(`--worker is ${WORKERS.join(' or ')}, not "${worker}"`);
  const museum = hosting(slug);
  if (!Object.hasOwn(museum.environments, environmentName)) throw usage(`--environment is ${Object.keys(museum.environments).join(' or ')}, not "${environmentName}"`);
  const env = museum.environments[environmentName];
  if (graphInstance !== '' && !INSTANCE.test(graphInstance)) throw new Error('the id of the graph database is the first part of its host name: lower-case letters, digits and dashes');
  if (worker === 'graph' && graphInstance === '' && !allowEmptyGraphInstance) {
    throw new Error(`${museum.repository}: the id of the graph database is not known. It is the first part of the host name in NEO4J_URI (the Aura console shows it): write it in museum.json as "graph": { "instance": "<id>" }`);
  }
  const values = {
    SLUG: slug,
    ENVIRONMENT: env.name,
    WORKFLOW: env.name === 'uat' ? 'deploy-uat.yml' : 'deploy.yml',
    ZONE,
    HOST: env.host,
    PREFIX: env.prefix,
    BUCKET: env.bucket,
    ROBOTS: env.robots,
    WORKER: env.worker,
    GRAPH_WORKER: env.graphWorker,
    STAMP: museum.environments.production.worker,
    CRON: env.heartbeatCron,
    RATE_LIMIT_NAMESPACE: env.rateLimitNamespace,
    ORIGINS: Object.values(museum.environments).map((e) => e.origin).join(','),
    GRAPH_INSTANCE: graphInstance,
    MAIN: join(ENGINE, 'workers', worker, 'src', 'index.js'),
  };
  const template = readFileSync(join(ENGINE, 'workers', worker, 'wrangler.template.toml'), 'utf8');
  return template.replace(/\{\{([A-Z_]+)\}\}/g, (_, name) => {
    if (!Object.hasOwn(values, name)) throw new Error(`workers/${worker}/wrangler.template.toml asks for {{${name}}}, which nothing gives`);
    // A quote, a backslash or a line end would leave the string of the TOML file.
    if (/["\\\n\r]/.test(values[name])) throw new Error(`the value of ${name} cannot stand in a configuration file`);
    return values[name];
  });
}

const USAGE = 'usage: node tools/deploy/wrangler-config.mjs --environment <production|uat> --worker <site|graph> --out <file> [--country <slug>] [--graph-instance <id>] [--allow-empty-graph-instance]';

export function main(argv, { log = console.log } = {}) {
  const options = parseArgs(argv, { values: ['country', 'environment', 'worker', 'out', 'graph-instance'], flags: ['allow-empty-graph-instance'] });
  for (const name of ['environment', 'worker', 'out']) if (!options[name]) throw usage(`--${name} is needed`);
  const { slug, config } = museumOf(options.country);
  const written = config?.graph?.instance ?? '';
  const given = options['graph-instance'] ?? '';
  if (written && given && written !== given) throw usage(`--graph-instance says "${given}", and graph.instance of museum.json says "${written}": they must agree`);
  writeFileSync(options.out, wranglerConfig({
    slug, environmentName: options.environment, worker: options.worker, graphInstance: given || written,
    allowEmptyGraphInstance: Boolean(options['allow-empty-graph-instance']),
  }));
  log(`${options.out}: the ${options.worker} Worker of ${slug}, ${options.environment}`);
}

if (isMain(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.usage ? `${error.message}\n${USAGE}` : `::error::${error.message}`);
    process.exit(error.usage ? 2 : 1);
  }
}
