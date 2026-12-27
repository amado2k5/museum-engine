// The line of a museum that stands at its public address while it is still being filled (`opening` of museum.json, docs/decisions.md, E34).
//
// The engine puts it into every page at one place, the writer of the files (out.ts): just before `<main id="main"`, which every page of every museum has (the
// check `html`). So no museum changes a template, and a museum adds nothing to a page by hand. The line stands outside `<main>`, and the engine makes the search
// texts, the quotations, the preview cards and the text that a second reader signs from the records and the texts, never from the written page: none of them holds it.
// Its look is made of the museum's own tokens (--ink2, --rule) and of what the page inherits; a museum may set `.filling` in its own sheet, which comes later.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { config, isFilling } from '../../tools/lib/config.mjs';
import { ROOT } from '../../tools/lib/paths.ts';
import { h } from './html.ts';
import { t } from './strings.ts';

/** The rules of the line. They stand before the museum's own sheet. A colour is always a token of the museum: a museum without the token inherits. */
export const FILLING_CSS = '.filling{margin:0;padding:.3rem 1rem;max-width:none;border-block-end:1px solid var(--rule,currentColor);color:var(--ink2,inherit);font-size:max(.8rem,12px);line-height:1.4;text-align:center;text-wrap:balance}\n';

const MAIN = '<main id="main"';
const ABOUT = '/about/';
/** Whether the museum has a page about itself: its address stands in the list of the museum's own pages. */
const hasAbout = (): boolean => { const f = join(ROOT, 'site', 'addresses.lock'); return existsSync(f) && readFileSync(f, 'utf8').split('\n').includes(ABOUT); };

/** The line itself. `about`: with a link to the page about the museum. */
export const fillingLine = (about: boolean): string => h`<p class="filling" role="note">${t('filling.line')}${about ? h` <a href="${ABOUT}">${t('filling.about')}</a>` : ''}</p>
`.s;

/** Puts the line into one page. A page without the place for it stops the build: no page may be silent about it. */
export function withFilling(path: string, html: string, about: boolean): string {
  const at = html.indexOf(MAIN);
  if (at < 0) throw new Error(`${path} has no ${MAIN}…>, so the line "${t('filling.line')}" has no place on it`);
  // The page about the museum does not lead to itself.
  return html.slice(0, at) + fillingLine(about && path !== `${ABOUT.slice(1)}index.html`) + html.slice(at);
}

/** What the build does with each page before it is written; nothing for a museum that is not being filled. */
export function fillingOf(c: Parameters<typeof isFilling>[0] = config()): ((path: string, html: string) => string) | undefined {
  if (!isFilling(c)) return undefined;
  const about = hasAbout();
  return (path, html) => withFilling(path, html, about);
}
