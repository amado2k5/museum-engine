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
import { rightmost } from '../tools/fonts/selectors.ts';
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
  put('site/fonts/src/OFL.txt', 'A licence of a test.\n');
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

test('fonts: the first family of every rule is a face of the museum', (t) => {
  for (const [css, said] of [
    [CSS.replace('"Tiny Serif",serif}nav', 'Georgia,"Tiny Serif",serif}nav'), /the rule "body" names Georgia before Tiny Serif: the first family sets the text/],
    [CSS.replace('--ui:Tiny Sans', '--ui:system-ui,Tiny Sans'), /the rule "nav" names system-ui before Tiny Sans/],
    [CSS.replace('"Tiny Arabic","Tiny Serif"', '"Geeza Pro","Tiny Arabic"'), /the rule ":lang\(ar\)" names Geeza Pro before Tiny Arabic/],
    [CSS.replace('body{font:400 1rem/1.5 "Tiny Serif",serif}', 'body{font:400 1rem/1.5 "Tiny Arabic","Tiny Serif"}'), /the rule "body" .* sets the page, and its first family does not set the Latin script/],
  ] as const) assert.match(look(t, { css }).fonts.join('\n'), said);
  // Behind the faces of the museum they may stand.
  assert.deepEqual(look(t, { css: CSS.replace('"Tiny Serif",serif}nav', '"Tiny Serif","Tiny Serif Fallback",Georgia,serif}nav') }).fonts, []);
});

test('fonts: text is judged by the stack that reaches it, not by a rule that sets something else', (t) => {
  // Arabic without its language stands in the Latin face of the page.
  assert.match(look(t, { body: '<p>باب</p>' }).fonts.join('\n'), /the text in "en" is set by the rule "body" \(Tiny Serif, serif\), which names no face that holds "ا" \(U\+0627\), "ب" \(U\+0628\), first shown on dist\/index\.html: name Tiny Arabic there/);
  // The language is there, and only an unrelated rule names the Arabic face.
  const unrelated = look(t, { body: '<bdi lang="ar" dir="rtl">باب</bdi>', css: CSS.replace(':lang(ar)', '.poem') }).fonts.join('\n');
  assert.match(unrelated, /no rule of the styles gives the Arabic script a typeface by its language: `:lang\(ar\) /);
  assert.match(unrelated, /the text in "ar" is set by the rule "body"/);
  // The selectors that do reach it.
  for (const by of ['[lang="ar"]', 'bdi[lang|=ar]', ':is(:lang(ar),:lang(fa))', 'bdi', '[dir=rtl]', 'html [lang^="ar"]']) assert.deepEqual(look(t, { body: '<p>a <bdi lang="ar" dir="rtl">ب <b>ا</b></bdi></p>', css: CSS.replace(':lang(ar)', by) }).fonts, [], by);
  for (const by of ['.x [lang=ar]', ':lang(ar)::before', '@media print{:lang(ar)', 'p:lang(ar)']) assert.match(look(t, { body: '<bdi lang="ar" dir="rtl">ب</bdi>', css: CSS.replace(/:lang\(ar\)(.*)$/, (_m, rest) => `${by}${rest}${by.startsWith('@') ? '}' : ''}`) }).fonts.join('\n'), /the Arabic script a typeface by its language/, by);
  // A narrower rule for the language is read too, and so is a rule for the language that names the wrong face first.
  assert.match(look(t, { body: '<bdi lang="ar">ب</bdi>', css: `${CSS}.card [lang=ar]{font-family:"Tiny Serif"}` }).fonts.join('\n'), /is set by the rule "\.card \[lang=ar\]"/);
  assert.match(look(t, { css: CSS.replace('"Tiny Arabic","Tiny Serif"', '"Tiny Serif","Tiny Arabic"') }).fonts.join('\n'), /sets the Arabic script, and Tiny Serif is no face for it: name Tiny Arabic first/);
  // A language inside a language: the nearest one that a rule names.
  assert.match(look(t, { body: '<bdi lang="ar">ب <i lang="en">ṣ</i></bdi>', css: CSS.replace('"Tiny Arabic","Tiny Serif"', '"Tiny Arabic"') }).fonts.join('\n'), /the italics in "en" is set by the rule ":lang\(ar\)" .*U\+1E63/);
  // The page itself needs a stack, and a rule for a part of it must hold the Latin letters.
  assert.match(look(t, { css: CSS.replace('body{', 'main{') }).fonts.join('\n'), /no rule of the styles gives the page a typeface/);
  assert.match(look(t, { css: `${CSS}h1{font-family:"Tiny Arabic",serif}` }).fonts.join('\n'), /the rule "h1" \(Tiny Arabic, serif\) names no face that holds .* of the Latin script/);
  assert.match(look(t, { css: `${CSS}*{font-family:"Tiny Serif"}` }).fonts.join('\n'), /the rule "\*" gives every element a typeface/);
});

test('fonts: text that stands outside the words of the body is read', (t) => {
  const lost = (o: Case) => look(t, o).fonts.join('\n');
  for (const body of ['<input type="submit" value="Ḥ">', '<button value="Ḥ">a</button>', '<select><option label="Ḥ">a</option></select>', '<optgroup label="Ḥ"></optgroup>', '<img alt=Ḥ src=x>', '<img alt=\'Ḥ\'>']) assert.match(lost({ body }), /"Ḥ" \(U\+1E24\) would fall/, body);
  assert.deepEqual(look(t, { body: '<input type="hidden" value="Ḥ"><p data-x="Ḥ">a</p>' }).fonts, []);
  assert.match(lost({ body: '<p data-x="Ḥ">a</p>', css: `${CSS}p::after{content:" " attr(data-x)}` }), /U\+1E24\) would fall/);
  assert.match(lost({ css: `${CSS}q{quotes:"⟪" "⟫"}` }), /U\+27EA/);
  assert.match(lost({ body: '<style>p::before{content:"Ḥ"}</style>' }), /U\+1E24\) would fall/);
  // Typefaces in the page itself, and those of the system.
  assert.match(lost({ body: '<p style="font-family:Arial">a</p>' }), /the rule "p\[style\]" sets its text in Arial, and none of these is a face of the museum/);
  assert.match(lost({ body: '<bdi lang="ar" style="font-family:Tiny Serif">ب</bdi>' }), /is set by the rule "bdi\[lang\|=ar\]" \(Tiny Serif\)/);
  assert.match(lost({ body: '<style>h2{font:700 1rem Verdana}</style>' }), /"h2" sets its text in Verdana/);
  for (const word of ['caption', 'menu', 'status-bar', '-apple-system-body']) assert.match(lost({ css: `${CSS}label{font:${word}}` }), new RegExp(`"label" sets its text in ${word}`));
  assert.deepEqual(look(t, { css: `${CSS}label{font:inherit}` }).fonts, []);
  // Every style sheet of the museum, whatever its name.
  for (const name of ['page2.css', 'Print.css', 'more/x.css']) assert.match(lost({ change: (root) => { mkdirSync(join(root, 'dist/assets/more'), { recursive: true }); writeFileSync(join(root, 'dist/assets', name), 'code{font-family:monospace}'); } }), /"code" sets its text in monospace/, name);
});

test('fonts: the text that a script puts into a page is read from its files', (t) => {
  const put = (file: string, value: unknown) => (root: string) => { const at = join(root, 'dist', file); mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, JSON.stringify(value)); };
  const row = { v: 1, r: [['/place/x/', 'Ḥama', 'Town · ب', 1]] };
  assert.match(look(t, { change: put('search/sk/hm.json', row) }).fonts.join('\n'), /^dist\/search\/sk\/hm\.json: "Ḥ" \(U\+1E24\) would fall/);
  assert.match(look(t, { change: put('search/text/p/0.json', { p: [['/x/', 'a', 'b', '', 'ۋ']] }) }).fonts.join('\n'), /^dist\/search\/text\/p\/0\.json: "ۋ"/);
  // The rules of the search are shown to nobody, and an address is no text.
  assert.deepEqual(look(t, { change: put('search/index.json', { rules: ['Ḥ'] }) }).fonts, []);
  assert.deepEqual(look(t, { change: put('search/sk/a.json', ['/Ḥ/']) }).fonts, []);
  // A page that asks only for names does not show the passages.
  assert.deepEqual(look(t, { change: (root) => { put('search/text/p/0.json', ['ۋ'])(root); writeFileSync(join(root, 'site/check-pages.json'), JSON.stringify({ families: {}, scripted: [{ fills: 'x', service: 'graph' }] })); } }).fonts, []);
});

/** Gives a tiny face more files: [family, style, subset, characters]. */
const files = (root: string, more: [string, string, string, string][], drop?: string) => {
  const at = join(root, 'site/fonts/fonts.json');
  let rows = JSON.parse(readFileSync(at, 'utf8')) as { family: string; style: string; subset: string; file: string; range: string }[];
  if (drop) rows = rows.filter((r) => r.family !== drop);
  let css = readFileSync(join(root, 'dist/assets/site.css'), 'utf8');
  const first = JSON.parse(readFileSync(at, 'utf8')) as typeof rows;
  if (drop) { rmSync(join(root, 'dist/assets/fonts', first.find((r) => r.family === drop)!.file)); css = css.replace(new RegExp(`@font-face\\{font-family:"${drop}".*\\n`), ''); }
  for (const [family, style, subset, text] of more) {
    const file = `text/${family}-${style}-${subset}.woff2`.replaceAll(' ', '-');
    writeFileSync(join(root, 'dist/assets/fonts', file), tinyWoff2(text));
    rows.push({ ...first.find((r) => r.family === family)!, style, subset, file, range: range(text) });
    css = `@font-face{font-family:"${family}";src:url("/assets/fonts/${file}");unicode-range:${range(text)}}\n${css}`;
  }
  writeFileSync(at, JSON.stringify(rows));
  writeFileSync(join(root, 'dist/assets/site.css'), css);
};

test('fonts: italics are checked on their own', (t) => {
  const change = (root: string) => files(root, [['Tiny Serif', 'italic', 'latin', ASCII]]);
  const said = /the italics in "en" is set by the rule "body" \(Tiny Serif, serif\), and the italic files of Tiny Serif do not hold "ṣ" \(U\+1E63\)/;
  assert.match(look(t, { body: '<p>a <i>Qaṣr</i></p>', change }).fonts.join('\n'), said);
  assert.deepEqual(look(t, { body: '<p>Qaṣr <i>a</i></p>', change }).fonts, []);
  // A family without an italic file is slanted by the browser.
  assert.deepEqual(look(t, { body: '<p><em>Qaṣr</em></p>' }).fonts, []);
  // A rule that slants, on an element and on what stands in it; and one that sets an <em> upright.
  assert.match(look(t, { body: '<p class="note x">a <b>ṣ</b></p>', change, css: `${CSS}main .note{font-style:italic}` }).fonts.join('\n'), said);
  assert.match(look(t, { body: '<h2>ṣ</h2>', change, css: `${CSS}h2{font:italic 1rem "Tiny Serif"}` }).fonts.join('\n'), said);
  assert.deepEqual(look(t, { body: '<p><em>Qaṣr</em></p>', change, css: `${CSS}em{font-style:normal}` }).fonts, []);
});

test('fonts: a letter and its mark must stand in one file', (t) => {
  const body = '<p>h\u0331</p>';
  const cutApart = (root: string) => files(root, [['Tiny Serif', 'normal', 'latin', ASCII], ['Tiny Serif', 'normal', 'latin-ext', 'ṣʿ\u0331']], 'Tiny Serif');
  const css = CSS.replace('Tiny Sans,"Tiny Serif"', '"Tiny Serif",Tiny Sans');
  assert.match(look(t, { body, css, change: cutApart }).fonts.join('\n'), /the text in "en": no file of Tiny Serif holds a letter together with the mark on it: "h" \(U\+0068\) with U\+0331, first shown on dist\/index\.html; run `museum fonts:subset`/);
  const together = (root: string) => files(root, [['Tiny Serif', 'normal', 'latin', `${ASCII}\u0331`], ['Tiny Serif', 'normal', 'latin-ext', 'ṣʿ']], 'Tiny Serif');
  assert.deepEqual(look(t, { body, css, change: together }).fonts, []);
});

test('cuts: a combining mark goes into every file that holds a letter which it follows', () => {
  const codes = (x: string) => [...x].map((c) => c.codePointAt(0)!);
  const cuts = (text: string, marks: [string, string][], scripts: string[] = []) => [...sortIntoCuts(codes(text), scripts, new Map(marks.map(([m, bases]) => [m.codePointAt(0)!, new Set(codes(bases))])))].map(([name, c]) => [name, String.fromCodePoint(...c)]);
  assert.deepEqual(cuts('hṣ\u0331', [['\u0331', 'h']]), [['latin', 'h\u0331'], ['latin-ext', 'ṣ']]);
  assert.deepEqual(cuts('hṣꜣ\u0331', [['\u0331', 'hṣꜣ']]), [['latin', 'h\u0331'], ['latin-ext', '\u0331ṣ'], ['latin-more', '\u0331ꜣ']]);
  assert.deepEqual(cuts('ب\u0301', [['\u0301', 'ب']], ['arab']), [['arab', '\u0301ب']]);
  // A mark alone stays where it belongs.
  assert.deepEqual(cuts('h\u0331', []), [['latin', 'h'], ['latin-ext', '\u0331']]);
  // The pages say which letter a mark follows; a second mark belongs to the same letter, and a capital has the same marks.
  const { marks } = textOf(page('<p>h\u0331a\u0304\u0301</p>'), new Map());
  assert.deepEqual([...marks].map(([m, b]) => [m, String.fromCodePoint(...b)]), [[0x331, 'h'], [0x304, 'a'], [0x301, 'a']]);
});

test('selectors: the last part of a selector says whom it means', () => {
  const [a, b] = rightmost('.x > bdi[lang|="ar"], :root :where(em, .y)') as [ReturnType<typeof rightmost>[number], ReturnType<typeof rightmost>[number]];
  assert.deepEqual([a.tag, a.prefix, a.more, a.languages[0]?.value], ['bdi', true, false, 'ar']);
  assert.deepEqual([b.tag, b.prefix, b.more], ['em', false, false]);
  assert.deepEqual(rightmost('.x:is(em)').map((c) => [c.tag, c.classes]), [['em', ['x']]]);
  assert.equal(rightmost('a:hover')[0]!.more, true);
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
  assert.match(said((r) => rmSync(join(r, 'site/fonts/src/OFL.txt'))), /Tiny Serif \(Tiny Serif\.ttf\): its licence is not in site\/fonts\/src\//);
  assert.match(said((r) => rmSync(join(r, 'site/fonts/src/Tiny Sans.ttf'))), /Tiny Sans \(Tiny Sans\.ttf\): the file is not in site\/fonts\/src\//);
  assert.match(said(edit('dist/assets/site.css', /^/, '@font-face{font-family:"Tiny Serif";src:local("Georgia")}')), /gives the name Tiny Serif to something that the manifest does not name \(a typeface of the device\)/);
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
  put('site/fonts/src/serif.ttf', tinyTtf(`${ASCII}\u0331ṣʿḤŽ“”‘’…–—·`, 'Tiny Serif'));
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
  // A letter and its mark come out in one file, and a browser finds them there by the ranges of the style sheet.
  writeFileSync(join(root, 'dist/a/index.html'), page('<p>h\u0331</p>'));
  assert.match(run(['check:built', 'fonts']).out, /U\+0331/);
  cut();
  const cutNow = JSON.parse(readFileSync(join(root, 'site/fonts/fonts.json'), 'utf8')) as { family: string; subset: string; file: string; range: string }[];
  const latinFile = cutNow.find((r) => r.family === 'Tiny Serif' && r.subset === 'latin')!;
  assert.ok([0x68, 0x331].every((c) => readCmap(readFileSync(join(root, 'site/fonts', latinFile.file))).has(c)));
  assert.match(latinFile.range, /U\+0331/);
  rmSync(join(root, 'dist/assets/fonts/text'), { recursive: true });
  cpSync(join(root, 'site/fonts/text'), join(root, 'dist/assets/fonts/text'), { recursive: true });
  writeFileSync(join(root, 'dist/assets/site.css'), readFileSync(join(root, 'site/styles/fonts.css'), 'utf8') + CSS);
  const joined = run(['check:built', 'fonts']);
  assert.equal(joined.status, 0, joined.out);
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
