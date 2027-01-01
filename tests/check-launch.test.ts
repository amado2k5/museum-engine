// The launch checks: they name what stands between the museum and its opening, and never pass on an empty museum.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Check } from '../tools/check/lib.ts';
import { listLaunchPoints } from '../tools/check/run.ts';
import { runList } from '../tools/check/runner.ts';
import { hasCountryName, coverageFaults, coverageOf, LAUNCH, MAY_WAIT, mayWait, measure, MEDIA_PACKS, noListYet, openNotes, unitFaults, wayFaults, type Coverage } from '../tools/check/launch.ts';
import { load } from '../site/lib/store.ts';
import { ENGINE, ROOT } from '../tools/lib/paths.ts';

const FLOORS = { chapter_words: 10, chapter_citations: 2, chapter_pages: 3, cornerstone_accounts: 1, major_accounts: 0.5 };
const share = (records: number, pages: number, accounts: number, pictures = 0) => ({ records, pages, accounts, pictures });
const coverage = (more: Partial<Coverage> = {}): Coverage => ({
  about: '', classes: {}, importance: { 1: share(2, 2, 2), 2: share(4, 4, 2), 3: share(9, 9, 0) },
  chapters: { 'period/one': { ...share(5, 3, 0), words: 10, citations: 2 } }, ...more,
});

test('the words of an account are its words: no front part, no marker, no address', () => {
  assert.deepEqual(measure('---\ntitle: Not counted\n---\nOne two {cite:a} [three](/place/x/) well-known.{cite:b}'), { words: 4, citations: 2 });
  assert.deepEqual(measure(''), { words: 0, citations: 0 });
});

test('a museum at its floors passes, and each number under its floor is one fault that names both', () => {
  assert.deepEqual(coverageFaults(coverage(), FLOORS), []);
  assert.deepEqual(coverageFaults(coverage({ chapters: { 'period/one': { ...share(5, 2, 0), words: 9, citations: 1 } } }), FLOORS, () => 'Chapter One'), [
    'the account of Chapter One has 9 words; the floor is 10', 'the account of Chapter One has 1 citations; the floor is 2', 'Chapter One has 2 record pages; the floor is 3']);
  assert.deepEqual(coverageFaults(coverage({ importance: { 1: share(2, 2, 1), 2: share(4, 4, 1), 3: share(0, 0, 0) } }), FLOORS), [
    '1 of 2 cornerstone records have an account; the floor is 100%', '1 of 4 major records have an account; the floor is 50%']);
});

test('a floor that the museum does not state is a fault, and never a default of the engine', () => {
  const faults = coverageFaults(coverage(), {});
  assert.equal(faults.length, 5);
  for (const [i, k] of Object.keys(FLOORS).entries()) assert.ok(faults[i]!.includes(`"floors.${k}"`), faults[i]);
  assert.equal(wayFaults({ stories: 9, guides: 9, start_people: 9, typed_queries: 9 }, {}).length, 4);
});

test('the coverage of the test museum counts each record once in its class, and media and sources in none', () => {
  const store = load();
  const c = coverageOf(store);
  assert.ok(!c.classes.media && !c.classes.source);
  for (const [cls, x] of Object.entries(c.classes)) {
    assert.equal(x.records, store.byClass.get(cls)!.length, cls);
    assert.ok(x.pages <= x.records && x.accounts <= x.records && x.pictures <= x.records, cls);
  }
  assert.deepEqual(Object.keys(c.chapters), store.chapters.map((x) => x.id));
  const none = coverageOf(store, () => undefined);
  assert.equal(none.importance[1].accounts + none.importance[2].accounts + none.importance[3].accounts, 0);
});

test('a declared Latin language counts for the name of a unit', () => {
  const declared = [{ id: 'latn', lang: 'sq' }];
  assert.equal(hasCountryName([{ t: 'Durrës', lang: 'sq' }], declared), true);
  assert.equal(hasCountryName([{ t: 'Berat', lang: 'sq' }], declared), true);
  assert.equal(hasCountryName([{ t: 'Unité', lang: 'fr' }], declared), false);
  assert.equal(hasCountryName([{ t: '123', lang: 'sq' }], declared), false);
  assert.equal(hasCountryName([{ t: 'Durrës', lang: 'sq' }], []), false);
});

test('a unit of the country needs a page, its names, a position and a line for every chapter', () => {
  const u = { unit: 'T1', kind: 'province', name: 'Unit One' };
  const chapters = ['period/one', 'period/two'];
  const whole = { page: true, label: 'Unit One', names: [{ t: '\u0648\u062d\u062f\u0629', lang: 'ar' }], geo: [1, 2] as [number, number], x: { chapter_lines: { 'period/one': 'A line.', 'period/two': 'A line.' } } };
  assert.deepEqual(unitFaults(u, whole, chapters), []);
  assert.deepEqual(unitFaults(u, undefined, chapters), ['Unit One (province T1) has no record']);
  assert.match(unitFaults(u, { ...whole, page: false }, chapters).join(), /has no page/);
  assert.match(unitFaults(u, { ...whole, names: [{ t: 'Unité', lang: 'fr' }] }, chapters).join(), /no name in a script of the country/);
  assert.match(unitFaults(u, { ...whole, geo: undefined }, chapters).join(), /no position/);
  assert.deepEqual(unitFaults(u, { ...whole, x: { chapter_lines: { 'period/one': 'A line.', 'period/two': ' ' } } }, chapters), ['Unit One has no line for 1 of 2 chapters (period/two)']);
});

test('a note to verify is found with its line, and the ways into the museum are held to their floors', () => {
  assert.deepEqual(openNotes('A claim.\n<!-- verify-at-launch: the year of the test -->\nMore.'), [{ line: 2, says: 'the year of the test' }]);
  assert.deepEqual(openNotes('A claim. <!-- a note -->'), []);
  const floors = { stories: 2, guides: 1, start_people: 0, typed_queries: 0 };
  assert.deepEqual(wayFaults({ stories: 2, guides: 1, start_people: 0, typed_queries: 0 }, floors), []);
  assert.deepEqual(wayFaults({ stories: 1, guides: 1, start_people: 0, typed_queries: 0 }, floors), ['1 stories; the floor is 2']);
});

test('the index of the media packs is the file that the deploy looks for, and its tool is there', () => {
  assert.equal(MEDIA_PACKS, 'derived/media/packs.json');
  assert.ok(existsSync(join(ENGINE, 'tools', 'media', 'pack.ts')));
  assert.ok(existsSync(join(ROOT, MEDIA_PACKS)), 'the test museum has one');
  assert.deepEqual(LAUNCH.map((c) => c.name), ['flags-lock', 'verified', 'coverage', 'places-complete', 'ready', 'registry', 'second-reader', 'own-voice', 'protected-folder']);
});

test('the list of the open points names each one, a check that stops included, and says so when there is none', async () => {
  const lines: string[] = [];
  const say = (line: string) => { lines.push(line); };
  const check = (name: string, run: Check['run']): Check => ({ name, about: name, run });
  assert.equal(await listLaunchPoints(say, [check('one', () => [{ file: 'a.md', line: 3, message: 'is open' }, { file: 'b.json', message: 'is missing' }]), check('two', () => { throw new Error('no file'); })]), 3);
  assert.deepEqual(lines, ['- a.md:3: is open', '- b.json: is missing', '- museum: the check "two" stopped: no file', '\n3 points between this museum and its launch.']);
  lines.length = 0;
  assert.equal(await listLaunchPoints(say, [check('one', () => [])]), 0);
  assert.deepEqual(lines, ['Nothing stands between this museum and its launch.']);
});

test('a museum without its administrative list is not full yet, and a list that cannot be used is a fault', () => {
  assert.equal(noListYet({}), true);
  for (const broken of [{ units: [] }, { unit_key: 'x' }, { about: 'a list' }]) assert.equal(noListYet(broken), false);
});

test('while the museum is being filled four checks may wait, by name and by point, and nothing else ever does', async () => {
  const filling = { opening: { state: 'filling' as const, since: '2026-12-27', decided_by: 'the founder', robots: 'open' as const } };
  const point = { file: 'a', message: 'is open', fullness: true as const };
  const fault = { file: 'b', message: 'is broken' };
  // A check that is added to the launch later is not in this list, and whoever puts it there changes this test.
  assert.deepEqual([...MAY_WAIT], ['coverage', 'places-complete', 'ready', 'registry']);
  for (const { name } of LAUNCH) {
    assert.equal(mayWait(name, point, filling), MAY_WAIT.has(name), name);
    assert.equal(mayWait(name, fault, filling), false, name);
    assert.equal(mayWait(name, point, {}), false, name);
  }
  assert.equal(mayWait('a-later-check', point, filling), false);
  const ask = async (list: Check[], c: Parameters<typeof mayWait>[2] = filling) => { const lines: string[] = []; const code = await runList(list, [], (l) => lines.push(l), 'museum check:launch', (name, p) => mayWait(name, p, c)); return { code, out: lines.join('\n') }; };
  const check = (name: string, run: Check['run']): Check => ({ name, about: name, run });
  const open = await ask([check('coverage', () => [point]), check('verified', () => [])]);
  assert.equal(open.code, 0);
  assert.match(open.out, /open {2}coverage +1 point\(s\) open while the museum is being filled[^\n]*\n {6}a: is open\n/);
  assert.match(open.out, /No check of 2 failed\.\n1 point of fullness open/);
  assert.equal((await ask([check('coverage', () => [point])], {})).code, 1);
  // A check of the four that stops is a check that failed, and so is one with a fault beside its points.
  assert.equal((await ask([check('coverage', () => { throw new Error('no file'); })])).code, 1);
  const both = await ask([check('ready', () => [point, fault])]);
  assert.equal(both.code, 1);
  assert.match(both.out, /FAIL {2}ready +1 problem\(s\)[^\n]*\n {6}b: is broken\nopen {2}ready +1 point/);
  for (const name of LAUNCH.map((c) => c.name).filter((n) => !MAY_WAIT.has(n))) assert.equal((await ask([check(name, () => [point])])).code, 1, name);
});
