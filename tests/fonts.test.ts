// The typefaces: the reader of character maps, the text that a page asks of its faces, the check `fonts`, the weight of the files, and the
// command that cuts them. The fonts are made here (tests/lib/tiny-font.ts).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { findFontFaults, fontBudget, type FontInput } from '../tools/check/fonts.ts';
import { readCmap } from '../tools/fonts/cmap.ts';
import { scriptsOf, sourceMark, type SourceFace } from '../tools/fonts/faces.ts';
import { CUTS, sortIntoCuts } from '../tools/fonts/ranges.ts';
import { readStyles, scriptOfLang, textOf } from '../tools/fonts/text.ts';
import { tinyTtf, tinyWoff2 } from './lib/tiny-font.ts';

const ENGINE = join(import.meta.dirname, '..');
const ASCII = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
const range = (text: string) => [...new Set([...text].map((c) => c.codePointAt(0)!))].sort((a, b) => a - b).map((c) => `U+${c.toString(16).toUpperCase()}`).join(', ');
const ROLES = { reading: 'Tiny Serif', interface: 'Tiny Sans', arabic: ['Tiny Arabic'] };
const SCRIPTS = [{ id: 'arab', lang: 'ar' }];
const CSS = 'body{font:400 1rem/1.5 "Tiny Serif",serif}nav{font-family:var(--ui)}:root{--ui:Tiny Sans,"Tiny Serif",sans-serif}:lang(ar){font-family:"Tiny Arabic","Tiny Serif",serif}';
const page = (body: string) => `<!doctype html><html lang="en" dir="ltr"><head><title>𒀀</title></head><body>${body}</body></html>`;

type Case = { body?: string; css?: string; held?: Record<string, string>; scripts?: FontInput['config']['scripts']; budgets?: unknown; slug?: string; change?: (root: string) => void };
/** A museum with three tiny faces and one page, and what the check says of it. */
function look(t: TestContext, { body = '<p>Tale</p>', css = CSS, held = {}, scripts = SCRIPTS, budgets = { fonts: 100_000 }, slug = 'turkey', change }: Case) {
  const root = mkdtempSync(join(tmpdir(), 'fonts-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (f: string, data: string | Buffer) => { mkdirSync(dirname(join(root, f)), { recursive: true }); writeFileSync(join(root, f), data); };
  const text: Record<string, string> = { 'Tiny Serif': `${ASCII}ṣʿ`, 'Tiny Sans': ASCII, 'Tiny Arabic': ' ابت', ...held };
  const faces: SourceFace[] = Object.keys(text).map((family) => ({ family, file: `${family}.ttf`, weight: '400', licence: 'OFL.txt', ...(family === 'Tiny Hebrew' ? { subsets: ['hebr'] } : {}) }));
  const rows = faces.map((face) => {
    const src = Buffer.from(face.family);
    const file = `text/${face.family.replace(' ', '-')}.woff2`;
    put(`site/fonts/src/${face.file}`, src);
    put(`dist/assets/fonts/${file}`, tinyWoff2(text[face.family]!));
    const of = scriptsOf(face.family, ROLES, faces, scripts);
    return { family: face.family, weight: '400', style: 'normal', subset: 'latin', file, range: range(text[face.family]!), scripts: of, source: sourceMark(face, src, of) };
  });
  put('site/design.json', JSON.stringify({ faces: ROLES }));
  put('site/fonts/sources.json', JSON.stringify({ faces }));
  put('site/fonts/fonts.json', JSON.stringify(rows));
  put('dist/index.html', page(body));
  put('dist/assets/site.css', `${rows.map((r) => `@font-face{font-family:"${r.family}";src:url("/assets/fonts/${r.file}") format("woff2");unicode-range:${r.range}}`).join('\n')}\n${css}`);
  change?.(root);
  const got = findFontFaults({ root, dist: join(root, 'dist'), config: { country: { slug, name: '', wikidata: '', iso: '' }, scripts, budgets } });
  return { fonts: got.fonts.map((p) => `${p.file}: ${p.message}`), weight: got.weight.map((p) => `${p.file}: ${p.message}`), note: got.note };
}

test('cmap: the characters of a TrueType and a WOFF2 file, in both forms of the table', () => {
  const codes = (b: Buffer) => [...readCmap(b)].map((c) => String.fromCodePoint(c)).join('');
  assert.equal(codes(tinyTtf('ab𒀀')), 'ab𒀀');
  assert.equal(codes(tinyWoff2('aبz𒀀')), 'azب𒀀');
  assert.equal(codes(tinyWoff2('aبz', 4)), 'azب');
  assert.throws(() => readCmap(Buffer.from('no font at all')), /no TrueType, OpenType or WOFF2 font/);
});

test('cuts: every character goes into one cut, the face’s own scripts first', () => {
  const cuts = sortIntoCuts([...'aṣ→⟨ب\u200cꜣ'].map((c) => c.codePointAt(0)!), ['arab']);
  assert.deepEqual([...cuts].map(([name, codes]) => [name, String.fromCodePoint(...codes)]), [['latin', 'a→'], ['latin-ext', 'ṣ'], ['latin-more', 'ꜣ'], ['signs', '⟨'], ['arab', 'ب\u200c']]);
  const latin = CUTS.filter((c) => !c.script).flatMap((c) => c.ranges.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i)));
  assert.equal(new Set(latin).size, latin.length, 'no character is in two cuts of the Latin script');
});

test('text: the words of the body and four attributes count, each character under the script that sets it', () => {
  const of = (body: string) => { const { need, faults } = textOf(page(body), new Map([['ar', 'arab']])); return { faults, ...Object.fromEntries([...need].map(([s, c]) => [s, [...c].sort((a, b) => a - b).map((x) => String.fromCodePoint(x)).join('')])) }; };
  assert.deepEqual(of('<p title="b">a&amp;&#x1E63;</p><img alt="c"><i aria-label="d"></i><script>x</script><!-- y --><a href="/z">e</a>'), { faults: [], latn: '&abcdeṣ' });
  // A space and a digit go with the letters around them, or with the language of the element.
  assert.deepEqual(of('<bdi lang="ar">ب 1</bdi><bdi lang="ar">٣2،</bdi>'), { faults: [], arab: ' 12،ب٣' });
  assert.deepEqual(of('<bdi lang="ar">ب</bdi> 7'), { faults: [], arab: 'ب', latn: ' 7' });
  // Joiners and marks of direction are not drawn.
  assert.deepEqual(of('a\u200c\u2067\n'), { faults: [], latn: 'a' });
  assert.match(of('a&foo;').faults.join(), /the entity &foo; is not read/);
  assert.equal(scriptOfLang('ota-Arab', new Map()), 'arab');
  assert.equal(scriptOfLang('ar-Latn', new Map([['ar', 'arab']])), 'latn');
});

test('styles: font stacks are read from both properties and through custom properties', () => {
  const s = readStyles(['.a{font:italic 700 clamp(1rem, 2vw, 2rem) / 1.2 Charis SIL, "A, B", serif}.b{font-family:var(--x, Zed), serif}.c{font:inherit}', '@media print{:root{--y:Why,serif}.d{font-family:var(--y)}}.e::before{content:"\\2192";text-transform:uppercase}']);
  assert.deepEqual(s.stacks.map((x) => x.families), [['Charis SIL', 'A, B', 'serif'], ['Zed', 'serif'], ['Why', 'serif']]);
  assert.equal(s.content, '→');
  assert.equal(s.capitals, true);
});

test('fonts: a page whose characters are all covered passes', (t) => {
  const got = look(t, { body: '<nav>Home</nav><p>Qaṣr ʿAmra <bdi lang="ar" dir="rtl">باب</bdi></p>' });
  assert.deepEqual(got.fonts, []);
  assert.deepEqual(got.weight, []);
  assert.match(got.note!, /3 files/);
});

test('fonts: a letter outside the face fails with the page, the letter, its number and the face', (t) => {
  assert.match(look(t, { body: '<p>Ḥama</p>' }).fonts.join('\n'), /^dist\/index\.html: "Ḥ" \(U\+1E24\) would fall to a typeface of the device: Tiny Serif and Tiny Sans set the Latin script here/);
  assert.match(look(t, { body: '<img alt="ۋ">' }).fonts.join('\n'), /"ۋ" \(U\+06CB\).*Tiny Arabic sets the Arabic script here/);
  // An Arabic letter that only the Latin face holds is not covered: that face does not set the script.
  assert.match(look(t, { body: '<bdi lang="ar">پ</bdi>', held: { 'Tiny Serif': `${ASCII}پ` } }).fonts.join('\n'), /U\+067E/);
  // Capitals that a style makes, and a sign that a style prints.
  assert.match(look(t, { body: '<p>ṣ</p>', css: `${CSS}h1{text-transform:uppercase}` }).fonts.join('\n'), /U\+1E62/);
  assert.match(look(t, { css: `${CSS}li::before{content:"\\2713"}` }).fonts.join('\n'), /U\+2713/);
});

test('fonts: a rule whose faces do not hold what the script needs is found, although another face has it', (t) => {
  const got = look(t, { body: '<p>ʿAmra</p>', css: CSS.replace('Tiny Sans,"Tiny Serif",sans-serif', 'Tiny Sans,sans-serif') }).fonts;
  assert.equal(got.length, 1);
  assert.match(got[0]!, /the rule "nav" \(Tiny Sans, sans-serif\) names no face that holds "ʿ" \(U\+02BF\) of the Latin script, first shown on dist\/index\.html: name Tiny Serif after Tiny Sans/);
  assert.match(look(t, { css: `${CSS}code{font-family:monospace}` }).fonts.join(), /"code" sets its text in monospace, and none of these is a face of the museum/);
  assert.match(look(t, { css: CSS.replace(/:lang.*/, '') }).fonts.join(), /no rule of the styles names Tiny Arabic/);
});

test('fonts: a declared script without a face fails, with text and without', (t) => {
  const scripts = [...SCRIPTS, { id: 'hebr', lang: 'he' }];
  const got = look(t, { scripts, body: '<bdi lang="he">א</bdi>' }).fonts.join('\n');
  assert.match(got, /declares the script "hebr" \(Hebrew\), and no face sets it/);
  assert.match(got, /"א" \(U\+05D0\).*no face of the manifest sets the Hebrew script/);
  assert.deepEqual(look(t, { scripts, body: '<bdi lang="he">א</bdi>', held: { 'Tiny Hebrew': 'א' }, css: `${CSS}:lang(he){font-family:Tiny Hebrew}` }).fonts, []);
});

test('fonts: private-use and unassigned characters fail, in the test museum too', (t) => {
  assert.match(look(t, { body: '<p>\ue000</p>' }).fonts.join('\n'), /U\+E000 is a private-use character/);
  const bare: Case = { slug: 'testland', change: (root) => { rmSync(join(root, 'site/fonts'), { recursive: true }); rmSync(join(root, 'dist/assets/fonts'), { recursive: true }); } };
  assert.deepEqual(look(t, bare).fonts, []);
  assert.match(look(t, { ...bare, body: '<p>\u0378</p>' }).fonts.join('\n'), /U\+0378 is no assigned character/);
  // No other museum may do without typefaces.
  assert.match(look(t, { ...bare, slug: 'turkey' }).fonts.join('\n'), /has no typefaces of its own/);
});

test('fonts: a stale manifest is found, whatever changed', (t) => {
  const said = (change: (root: string) => void) => look(t, { change }).fonts.join('\n');
  const edit = (f: string, from: string | RegExp, to: string) => (root: string) => { const at = join(root, f); const old = readFileSync(at, 'utf8'); const now = old.replace(from, to); assert.notEqual(now, old); writeFileSync(at, now); };
  assert.match(said((r) => writeFileSync(join(r, 'dist/assets/fonts/text/Tiny-Serif.woff2'), tinyWoff2('abc'))), /stale: text\/Tiny-Serif\.woff2 holds other characters than the manifest states/);
  assert.match(said((r) => rmSync(join(r, 'dist/assets/fonts/text/Tiny-Sans.woff2'))), /names text\/Tiny-Sans\.woff2, which is not in the build/);
  assert.match(said((r) => writeFileSync(join(r, 'dist/assets/fonts/text/extra.woff2'), tinyWoff2('a'))), /serves text\/extra\.woff2, which the manifest does not name/);
  assert.match(said((r) => writeFileSync(join(r, 'site/fonts/src/Tiny Serif.ttf'), 'a new version')), /stale: Tiny Serif .* has no file that was cut from this source/);
  assert.match(said(edit('site/design.json', '"interface":"Tiny Sans"', '"interface":"Tiny Serif"')), /stale: Tiny Sans/);
  assert.match(said(edit('site/design.json', 'Tiny Serif', 'New Serif')), /names New Serif, and the manifest has no file of it/);
  assert.match(said(edit('dist/assets/site.css', /unicode-range:U\+20, /, 'unicode-range:')), /unicode-range of text\/Tiny-Serif\.woff2 in the built styles differs/);
});

test('weight: the typefaces that a page can load count against budgets.fonts', (t) => {
  assert.equal(fontBudget({ fonts: 5 }), 5);
  for (const wrong of [undefined, { scripts: 5 }, { fonts: 0 }]) assert.match(String(fontBudget(wrong)), /states no budget/);
  assert.match(look(t, { budgets: { scripts: 5 } }).weight.join(), /museum\.json: the museum serves typefaces and states no budget/);
  const latin = tinyWoff2(`${ASCII}ṣʿ`).length + tinyWoff2(ASCII).length;
  assert.deepEqual(look(t, { budgets: { fonts: latin } }).weight, []);
  assert.match(look(t, { budgets: { fonts: latin - 1 } }).weight.join(), new RegExp(`dist/index\\.html: the page can load ${latin} bytes of typefaces .*budget of the museum is ${latin - 1}$`));
  // The Arabic file counts on a page that shows Arabic, or that asks for it in its head.
  assert.equal(look(t, { budgets: { fonts: latin }, body: '<bdi lang="ar">ب</bdi><p>a</p>' }).weight.length, 1);
  assert.equal(look(t, { budgets: { fonts: latin }, body: '<link rel="preload" href="/assets/fonts/text/Tiny-Arabic.woff2"><p>a</p>' }).weight.length, 1);
});

/** A museum that can be cut: sources, a build of two pages, and the records of nobody. */
function museum(t: TestContext): { root: string; run: (words: string[], env?: Record<string, string>) => { status: number | null; out: string } } {
  const root = mkdtempSync(join(tmpdir(), 'subset-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (f: string, data: string | Buffer) => { mkdirSync(dirname(join(root, f)), { recursive: true }); writeFileSync(join(root, f), data); };
  cpSync(join(ENGINE, 'fixture', 'schema'), join(root, 'schema'), { recursive: true });
  put('museum.json', JSON.stringify({ ...JSON.parse(readFileSync(join(ENGINE, 'fixture', 'museum.json'), 'utf8')), scripts: SCRIPTS, budgets: { scripts: 1, fonts: 100_000 } }));
  put('site/design.json', JSON.stringify({ faces: ROLES }));
  put('site/fonts/sources.json', JSON.stringify({ faces: [['Tiny Serif', 'serif.ttf'], ['Tiny Sans', 'sans.ttf'], ['Tiny Arabic', 'arabic.ttf']].map(([family, file]) => ({ family, file, weight: '400', licence: 'OFL.txt' })) }));
  put('site/fonts/src/OFL.txt', 'A licence of a test.\n');
  put('site/fonts/src/serif.ttf', tinyTtf(`${ASCII}ṣʿḤŽ“”‘’…–—·`, 'Tiny Serif'));
  put('site/fonts/src/sans.ttf', tinyTtf(`${ASCII}…`, 'Tiny Sans'));
  put('site/fonts/src/arabic.ttf', tinyTtf(' ابتثج\u200c', 'Tiny Arabic'));
  mkdirSync(join(root, 'site/styles'));
  put('dist/index.html', page('<p>Qaṣr <bdi lang="ar">باب ا</bdi></p>'));
  put('dist/a/index.html', page('<p>ʿAmra</p>'));
  put('dist/assets/site.css', CSS);
  return { root, run: (words, env = {}) => { const r = spawnSync(process.execPath, [join(ENGINE, 'bin/museum.ts'), ...words], { env: { ...process.env, MUSEUM_ROOT: root, ...env }, encoding: 'utf8' }); return { status: r.status, out: r.stdout + r.stderr }; } };
}

test('fonts:subset: without the Python packages or a build it stops with the way to go on', (t) => {
  const { root, run } = museum(t);
  // Python without its site packages, whatever this machine has.
  const bare = join(root, 'python');
  writeFileSync(bare, '#!/bin/sh\nexec python3 -S -E "$@"\n');
  chmodSync(bare, 0o755);
  for (const [python, said] of [[bare, /needs the Python package fonttools \S+; here it is missing/], [join(root, 'nowhere'), /does not run/]] as const) {
    const got = run(['fonts:subset'], { MUSEUM_PYTHON: python });
    assert.equal(got.status, 1, got.out);
    assert.match(got.out, said);
    assert.match(got.out, /uv pip install .*requirements\.txt/);
  }
  rmSync(join(root, 'dist'), { recursive: true });
  assert.match(run(['fonts:subset']).out, /Run `museum build` first.*--whole/);
  rmSync(join(root, 'site/fonts/src/sans.ttf'));
  assert.match(run(['fonts:subset']).out, /Tiny Sans \(sans\.ttf\): the file is not in site\/fonts\/src/);
});

const python = process.env.MUSEUM_PYTHON || 'python3';
const wants = readFileSync(join(ENGINE, 'tools/fonts/requirements.txt'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#'));
const ready = spawnSync(python, ['-c', `from importlib.metadata import version\nfor p in ${JSON.stringify(wants)}:\n    n, v = p.split("==")\n    assert version(n) == v`]).status === 0;
test('fonts:subset: the same pages give the same files, and the check passes on them', { skip: ready ? false : `${wants.join(' and ')} are not installed for ${python}` }, (t) => {
  const { root, run } = museum(t);
  const cut = () => { const got = run(['fonts:subset'], { MUSEUM_PYTHON: python }); assert.equal(got.status, 0, got.out); return Object.fromEntries((readdirSync(join(root, 'site/fonts/text')) as string[]).sort().map((f) => [f, readFileSync(join(root, 'site/fonts/text', f)).toString('base64')])); };
  const first = cut();
  const [manifest, css] = ['site/fonts/fonts.json', 'site/styles/fonts.css'].map((f) => readFileSync(join(root, f), 'utf8')) as [string, string];
  assert.deepEqual(cut(), first);
  assert.equal(readFileSync(join(root, 'site/fonts/fonts.json'), 'utf8'), manifest);
  assert.equal(readFileSync(join(root, 'site/styles/fonts.css'), 'utf8'), css);
  const rows = JSON.parse(manifest) as { family: string; subset: string; file: string; scripts: string[] }[];
  const letters = (family: string, subset: string) => [...readCmap(readFileSync(join(root, 'site/fonts', rows.find((r) => r.family === family && r.subset === subset)!.file)))].map((c) => String.fromCodePoint(c)).join('');
  // The letters that no page shows are gone, and ASCII is whole.
  assert.equal(letters('Tiny Serif', 'latin-ext'), 'ʿṣ');
  assert.ok(letters('Tiny Serif', 'latin').startsWith(ASCII));
  assert.equal(letters('Tiny Arabic', 'arab'), 'اب\u200c');
  assert.equal(letters('Tiny Arabic', 'latin'), ' ');
  // The next build serves the files and the rules, and the check passes.
  cpSync(join(root, 'site/fonts/text'), join(root, 'dist/assets/fonts/text'), { recursive: true });
  writeFileSync(join(root, 'dist/assets/site.css'), css + CSS);
  const good = run(['check:built', 'fonts']);
  assert.equal(good.status, 0, good.out);
  // A new letter on a page: the check fails until the faces are cut again.
  writeFileSync(join(root, 'dist/a/index.html'), page('<p>Ḥama</p>'));
  assert.match(run(['check:built', 'fonts']).out, /dist\/a\/index\.html: "Ḥ" \(U\+1E24\)/);
  cut();
  assert.match(readFileSync(join(root, 'site/fonts/fonts.json'), 'utf8'), /U\+1E24/);
  // A letter that no source holds is named by the command.
  writeFileSync(join(root, 'dist/a/index.html'), page('<p>ẞ</p>'));
  const gone = run(['fonts:subset'], { MUSEUM_PYTHON: python });
  assert.equal(gone.status, 1);
  assert.match(gone.out, /latn: "ẞ" \(U\+1E9E\) in no face of the script/);
  // Without a build, the whole ranges are cut.
  rmSync(join(root, 'dist'), { recursive: true });
  const whole = run(['fonts:subset', '--whole'], { MUSEUM_PYTHON: python });
  assert.equal(whole.status, 0, whole.out);
  assert.match(readFileSync(join(root, 'site/fonts/fonts.json'), 'utf8'), /U\+062A/);
});
