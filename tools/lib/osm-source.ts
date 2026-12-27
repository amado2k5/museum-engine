// Whether a file of shapes comes from OpenStreetMap: no border is drawn from it (decision E30; contracts/maps.md, section 5).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENGINE } from './config.mjs';

const NAMED = new RegExp((JSON.parse(readFileSync(join(ENGINE, 'tools', 'maps', 'osm-sources.json'), 'utf8')) as { pattern: string }).pattern, 'i');
/** The licence of the file, and everything that it says of its source: names and addresses. */
export const fromOpenStreetMap = (licence: string, ...said: (string | undefined)[]): boolean => /\bODbL\b|open (?:data commons )?(?:open )?database licen[cs]e/i.test(licence) || said.some((s) => s !== undefined && NAMED.test(s));
