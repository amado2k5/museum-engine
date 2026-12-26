// check:claims. Every figure that the site states about itself is read from the data of the build (Egypt's handover: a page
// said "1,200 places" for months after the museum had 40,000). Two sides:
//
// - in the sources, no text and no template of the museum holds a typed figure of its own holdings;
// - in the built site, every figure stands in an element with `data-claim="<name>"`, and its number is the one that the
//   data gives today.
//
// The privacy page names what the page really loads: the host adds one script to every page at the edge (pitfall B4).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadStories } from '../../site/lib/story.ts';
import { DIST, isText, read, records, trackedFiles, type Check, type Problem } from './lib.ts';

/** The words for what a museum holds. A number before one of them is a statement of the museum about itself. */
const HOLDINGS = 'records?|sources?|places?|people|persons|objects?|events?|monuments?|stories|story|pictures?|photographs?|books?|holders?|routes?|topics?|works?|states?|groups?|chapters?|areas?|pages?|museums?';
const TYPED = new RegExp(`(?<![\\w.,–-])(\\d{1,3}(?:[,\\u202f ]\\d{3})+|\\d+)\\+? (?:[a-z-]+ ){0,2}(?:${HOLDINGS})\\b`, 'gi');

/** The figures of the museum's holdings that are typed by hand in a text. */
export function typedFigures(text: string): string[] {
  return [...text.matchAll(TYPED)].map((m) => m[0]);
}

/** The files whose words speak for the museum: its strings, its templates and the texts of its own pages. Accounts and stories speak of history. */
const speaks = (file: string): boolean => (file.startsWith('site/') && !file.startsWith('site/fonts/') && isText(file)) || file.startsWith('content/en/pages/');

export const claimsCheck: Check = {
  name: 'claims',
  about: 'no text or template of the museum holds a typed figure of its own holdings',
  run() {
    const problems: Problem[] = [];
    for (const file of trackedFiles().filter(speaks)) {
      read(file).toString('utf8').split('\n').forEach((line, i) => {
        // A comment is for the reader of the code.
        if (/^\s*(?:\/\/|\/?\*)/.test(line)) return;
        for (const said of typedFigures(line)) problems.push({ file, line: i + 1, message: `"${said}" is typed by hand: print the number from the data, in an element with data-claim` });
      });
    }
    return problems;
  },
};

/** The figures that a museum may state, from its data. `data-claim="records:place"` is the number of the records of one class. */
export function claimValues(): Map<string, number> {
  const out = new Map<string, number>([['records', 0], ['data-sources', 0], ['stories', 0]]);
  const add = (k: string) => out.set(k, (out.get(k) ?? 0) + 1);
  for (const { rec } of records()) {
    const cls = rec.id.slice(0, rec.id.indexOf('/'));
    add(`records:${cls}`);
    if (cls !== 'media') add('records');
    if (cls === 'source' && ['dataset', 'museum-collection'].includes(rec.kind)) add('data-sources');
  }
  for (const _ of loadStories()) { add('records'); add('records:story'); add('stories'); }
  return out;
}

/** What is wrong with the figures of one built page. */
export function claimProblems(html: string, values: Map<string, number>, aboutPage = false): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<([a-z]+)\b[^>]*\sdata-claim="([^"]*)"[^>]*>([^<]*)<\/\1>/g)) {
    const want = values.get(m[2]!);
    const said = Number(m[3]!.replace(/[^\d]/g, ''));
    if (want === undefined) out.push(`the claim "${m[2]}" is none that the engine can count`);
    else if (!/\d/.test(m[3]!) || said !== want) out.push(`the page says ${m[3]!.trim() || 'nothing'} for "${m[2]}"; the data has ${want}`);
  }
  if (aboutPage) {
    const plain = html.slice(html.indexOf('<main')).replace(/<footer[\s\S]*$/, '').replace(/<([a-z]+)\b[^>]*\sdata-claim="[^"]*"[^>]*>[^<]*<\/\1>/g, '').replace(/<[^>]+>/g, '');
    for (const said of typedFigures(plain)) out.push(`"${said}" is a figure of the museum about itself without data-claim`);
  }
  return out;
}

/** The script that the host adds to every page at the edge. The privacy page must name it. */
export const EDGE_SCRIPT = '/.webmcp/bridge.js';

export const CLAIMS_CHECK: Check = {
  name: 'claims',
  about: 'every figure of the site about itself is the number that the data gives, and the privacy page names the script that the host adds',
  run() {
    if (!existsSync(join(DIST, 'index.html'))) return [{ file: 'dist/', message: 'the site is not built; run `museum build` first' }];
    const problems: Problem[] = [];
    const values = claimValues();
    let privacy = false;
    const walk = (dir: string, base: string) => {
      for (const e of readdirSync(join(DIST, dir), { withFileTypes: true })) {
        const at = dir ? `${dir}/${e.name}` : e.name;
        if (e.isDirectory()) { if (!at.startsWith('data')) walk(at, base); continue; }
        if (!e.name.endsWith('.html')) continue;
        const html = readFileSync(join(DIST, at), 'utf8');
        if (at.includes('privacy') && html.includes(EDGE_SCRIPT)) privacy = true;
        const about = at.startsWith('about/');
        if (about || html.includes('data-claim=')) for (const message of claimProblems(html, values, about)) problems.push({ file: `dist/${at}`, message });
      }
    };
    walk('', '');
    if (!privacy) problems.push({ file: 'dist/', message: `no privacy page names ${EDGE_SCRIPT}, the script that the host adds to every page` });
    return problems;
  },
};
