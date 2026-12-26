#!/usr/bin/env node
// Turns the list of museums that a person typed into the matrix of .github/workflows/deploy-countries.yml.
// Every slug must be a museum of registry/countries.json. One wrong name stops the whole list: a run that quietly
// left one museum out would look finished.
//
//   node tools/deploy/countries.mjs --countries turkey,iraq
//
// The output `matrix` (GITHUB_OUTPUT) is a JSON list of { country, upper, repository }.
import { appendFileSync } from 'node:fs';
import { MUSEUMS } from '../lib/config.mjs';
import { isMain, parseArgs } from './lib/args.mjs';
import { hosting } from './lib/environments.mjs';
import { TEST_MUSEUM } from './lib/guard.mjs';

/** The matrix of a list such as "turkey, iraq". */
export function matrixOf(text) {
  const slugs = String(text ?? '').split(',').map((word) => word.trim()).filter(Boolean);
  const known = Object.keys(MUSEUMS).filter((slug) => slug !== TEST_MUSEUM);
  if (!slugs.length) throw new Error(`name at least one museum: ${known.join(', ')}`);
  const wrong = slugs.filter((slug) => !known.includes(slug));
  if (wrong.length) throw new Error(`not a museum of this engine: ${wrong.map((slug) => JSON.stringify(slug)).join(', ')}. The museums are ${known.join(', ')}`);
  const twice = slugs.filter((slug, i) => slugs.indexOf(slug) !== i);
  if (twice.length) throw new Error(`named twice: ${[...new Set(twice)].join(', ')}`);
  return slugs.map((slug) => ({ country: slug, upper: slug.toUpperCase(), repository: hosting(slug).repository }));
}

export function main(argv, { env = process.env, log = console.log } = {}) {
  const matrix = matrixOf(parseArgs(argv, { values: ['countries'] }).countries);
  log(`${matrix.length} museum(s): ${matrix.map((one) => one.repository).join(', ')}`);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `matrix=${JSON.stringify(matrix)}\n`);
  return matrix;
}

if (isMain(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(error.usage ? 2 : 1);
  }
}
