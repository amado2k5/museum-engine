// The private lists (tools/safety/private/, docs/engineering/03-data-and-ingest.md, section 6a). Every number here is made up and far above any item of Wikidata.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { CHECKS } from '../tools/check/run.ts';
import { markFaults } from '../tools/safety/private/check.ts';
import { LIST_FILES, numbersIn, privateFolder, privateHit, readPrivateLists } from '../tools/safety/private/lists.ts';
import { ENGINE, TestMuseum } from './lib/ingest-museum.ts';

const [TIED, OFFICE, REMOVED] = ['Q999000000001', 'Q999000000003', 'Q999000000004'];
const DAY = ['--on', '2026-12-28'];
const person = (slug: string, label: string, more: object = {}) => ({ id: `person/${slug}`, kind: 'person', label, src: [{ id: 'source/test-book', loc: 'p. 40' }], ...more });
const wd = (q: string) => ({ ext: { wikidata: q } });
/** A museum with one step of its own that gives these records in every run. */
const giving = (t: { after(f: () => void): void }, recs: object[], code = ''): TestMuseum => {
  const m = new TestMuseum(t);
  m.steps({ name: 'first-objects', run: 'selected', stage: 'objects', list: 'first' }, m.partial('people', recs.map((rec) => ({ rec })), { all: true, whole: true, code }));
  return m;
};
/** Every file that the repository would hold. */
const inside = (m: TestMuseum) => Object.entries(m.snapshot()).filter(([f]) => !/^ingest\/people\.json$|^tools\//.test(f));

test('the lists of the tests are made up, and a list that is missing, broken or empty stops with the name of its file and nothing of what it holds', () => {
  assert.equal(readPrivateLists(join(ENGINE, 'tests/fixtures/private')).tied.size, 2);
  const before = process.env.MUSEUM_PRIVATE;
  delete process.env.MUSEUM_PRIVATE;
  try { assert.equal(privateFolder(), join(ENGINE, 'tests/fixtures/private'), 'the test museum never reads the real folder'); } finally { if (before !== undefined) process.env.MUSEUM_PRIVATE = before; }
  const dir = mkdtempSync(join(tmpdir(), 'private-'));
  try {
    const good: Record<string, string> = Object.fromEntries(LIST_FILES.map((f) => [f, readFileSync(join(ENGINE, 'tests/fixtures/private', f), 'utf8')]));
    const put = (files: Record<string, string>) => { for (const f of LIST_FILES) { rmSync(join(dir, f), { force: true }); if (files[f] !== undefined) writeFileSync(join(dir, f), files[f]); } };
    const message = (): string => { try { readPrivateLists(dir); return ''; } catch (e) { return (e as Error).message; } };
    put(good);
    assert.equal(message(), '');
    for (const f of LIST_FILES) {
      const { [f]: _, ...rest } = good;
      put(rest);
      assert.match(message(), new RegExp(`${f.replace('.', '\\.')} is not there`));
      for (const bad of [`["${TIED}", `, `{"ids": ["${TIED}"]}`, `["${TIED}", "a name"]`, `["${TIED.toLowerCase()}"]`, 'null']) {
        put({ ...good, [f]: bad });
        assert.ok(message().includes(f), `${f}: ${bad.length} signs`);
        assert.doesNotMatch(message(), /9990|a name/, 'no message quotes a list');
      }
    }
    put({ ...good, 'hard-block-ids.json': '[]' });
    assert.match(message(), /is empty/);
    // The list of offices may have nobody.
    put({ ...good, 'office-only-ids.json': '[]' });
    assert.equal(message(), '');
    // The removed biographies may not: an empty list, or one that the tool did not make, would switch the protection off without a word.
    const commit = 'a'.repeat(40);
    for (const [bad, says] of [['[]', /is not \{ "v": 1/], [{ v: 1, commit, wikidata: [], names: [] }, /is empty/], [{ v: 1, commit: 'x', wikidata: [REMOVED], names: [] }, /names no commit/], [{ v: 1, wikidata: [REMOVED], names: ['a b'] }, /names no commit/],
      [{ v: 1, commit, wikidata: [REMOVED] }, /is not \{ "v": 1/], [{ v: 1, commit, names: ['a b'] }, /is no plain list/]] as const) {
      put({ ...good, 'removed-biographies.json': typeof bad === 'string' ? bad : JSON.stringify(bad) });
      assert.match(message(), says);
    }
    put({ ...good, 'removed-biographies.json': JSON.stringify({ v: 1, commit, wikidata: [REMOVED], names: [] }) });
    assert.equal(message(), '');
    // The hash says that a list changed, in whatever order it is written.
    put(good);
    const { hash } = readPrivateLists(dir);
    put({ ...good, 'hard-block-ids.json': '["Q999000000002", "Q999000000001"]' });
    assert.equal(readPrivateLists(dir).hash, hash);
    put({ ...good, 'hard-block-ids.json': '["Q999000000001"]' });
    assert.notEqual(readPrivateLists(dir).hash, hash);
  } finally { rmSync(dir, { recursive: true }); }
});

test('a list that is made up for the tests is no list for any museum but the test museum', () => {
  const folder = join(ENGINE, 'tests/fixtures/private');
  assert.equal(readPrivateLists(folder, 'testland').removed.size, 1);
  for (const slug of ['turkey', 'algeria']) assert.throws(() => readPrivateLists(folder, slug), /removed-biographies\.json is made up for the tests\. Nothing is imported/);
});

test('a number is found in every form, and a record is asked by its own number and by the item that it rests on', () => {
  assert.deepEqual([...numbersIn('a/Q12.json wiki/Q13 "Q14", some-name-q15 Q16a xQ17 Q0 Q18')], ['Q12', 'Q13', 'Q14', 'Q15', 'Q18']);
  const l = readPrivateLists(join(ENGINE, 'tests/fixtures/private'));
  const why = (r: Parameters<typeof privateHit>[0]) => privateHit(r, l)?.why;
  assert.equal(why({ id: 'group/a', ...wd(TIED) }), 'tied by a link');
  assert.equal(why({ id: 'object/a', src: [{ id: 'source/wikidata', loc: TIED }] }), 'tied by a link');
  assert.equal(why({ id: 'object/a', src: [{ id: 'source/wikidata', url: `https://www.wikidata.org/wiki/${TIED}` }] }), 'tied by a link');
  assert.equal(why({ id: 'person/a', ...wd(OFFICE) }), 'an office only');
  assert.equal(why({ id: 'person/a', ...wd(REMOVED) }), 'a removed biography');
  assert.equal(why({ id: 'person/a', label: 'Somebody', names: [{ t: 'Made-Up  Removed Person' }] }), 'the name of a removed biography');
  assert.equal(why({ id: 'place/a', label: 'Made Up Removed Person' }), undefined, 'a removed biography is a person');
  assert.equal(why({ id: 'person/a', label: 'Made Up Removed Person the Younger', ...wd('Q999000000099') }), undefined);
});

test('the gate refuses what a private list holds: no record, no relation, and in the repository one number', (t) => {
  const m = giving(t, [
    person('test-one-tied', 'Test One Tied', wd(TIED)), person('test-two-office', 'Test Two Office', wd(OFFICE)), person('test-three-gone', 'Test Three Gone', wd(REMOVED)), person('made-up', 'Made Up Removed Person'),
    person('test-four-free', 'Test Four Free', { ...wd('Q999000000099'), rel: [['student_of', 'person/test-one-tied'], ['student_of', 'person/test-ruler-one']] }),
  ], "gate.hold('`person/test-one-tied`', 'a row of the importer'); gate.join('`person/test-four-free`, student_of', { name: 'Test One Tied', ext: { wikidata: { id: 'Q999000000001', line: '' } } }, ['person']);");
  const plan = m.ingest(['--plan']);
  assert.doesNotMatch(plan.text, /test-one-tied|test-three-gone|Q99900000000[1-4]/, plan.text);
  const got = m.ingest([...DAY, '--blocked-report', m.out]);
  assert.match(got.text, /the private lists held back 4 record\(s\), in all steps and all lists together/);
  for (const slug of ['test-one-tied', 'test-two-office', 'test-three-gone', 'made-up']) assert.equal(m.record(`person/${slug}`), undefined, slug);
  assert.deepEqual(m.record('person/test-four-free')!.rel, [['student_of', 'person/test-ruler-one']]);
  for (const [f, text] of inside(m)) assert.doesNotMatch(text, /Q99900000000[1-4]|test-one-tied|test-two-office|test-three-gone|person\/made-up|One Tied/, f);
  assert.match(m.read('ingest/reports/held.md'), /## The private lists\n\n- 4 record\(s\) are held back, in all steps and all lists together/);
  assert.doesNotMatch(got.text, /Q99900000000[1-4]|One Tied/);
  const out = JSON.parse(readFileSync(m.out, 'utf8')) as { private: Record<string, { item: string; why: string }[]> };
  assert.deepEqual(out.private.people!.map((r) => [r.item, r.why]), [[TIED, 'tied by a link'], [OFFICE, 'an office only'], [REMOVED, 'a removed biography'], ['person/made-up', 'the name of a removed biography']]);
});

test('the report on the manifests counts a file of a listed number and shows nothing of it, not even that something is left out', (t) => {
  const m = new TestMuseum(t);
  const line = (path: string) => m.file(path, '{}');
  const lines = ['wikidata/other-Q999000000077.json', `wikidata/zubar-made-up-${TIED}.json`, `wikidata/${OFFICE.toLowerCase()}-kef.json`].map(line);
  m.harvest('harvest_manifest-more.jsonl', ...lines);
  for (const l of lines) rmSync(join(m.raw, l.local_path as string));
  const got = m.ingest(DAY);
  const text = m.read('ingest/reports/manifest.md');
  assert.match(text, /the file is not there: 3, such as `wikidata\/other-Q999000000077\.json`\n/);
  for (const said of [text, got.text]) assert.doesNotMatch(said, /zubar|-kef|Q…|Q99900000000[1-4]/i);
  // When no path is left that may be shown, the count stands alone.
  m.harvest('harvest_manifest-more.jsonl', ...lines.slice(1));
  m.ingest(DAY);
  assert.match(m.read('ingest/reports/manifest.md'), /the file is not there: 2\n/);
});

test('no error names a record that a private list holds back: the lists are asked first', (t) => {
  const twice = person('test-one-tied', 'Test One Tied', wd(TIED));
  for (const recs of [[person('test-one-tied', 'Test One Tied', { ...wd(TIED), x: { alt: 'A text.' } })], [person('test-one-tied', 'Test One Tied', { ...wd(TIED), x: { chapter_none: [] } })], [twice, twice]]) {
    const got = giving(t, recs).ingest(DAY);
    assert.doesNotMatch(got.text, /test-one-tied|One Tied|Q99900000000[1-4]/);
    assert.match(got.text, /the private lists held back 1 record/);
  }
  // Of any other record the error still says which one it is.
  assert.match(giving(t, [person('test-free', 'Test Free', { x: { alt: 'A text.' } })]).ingest(DAY).text, /person\/test-free: x\.alt is the museum's own word/);
});

test('a list that changes runs every step again, and takes out the record that stands in it now, also where the step gives only what is new', (t) => {
  for (const whole of [true, false]) {
    const m = new TestMuseum(t);
    m.steps({ name: 'first-objects', run: 'selected', stage: 'objects', list: 'first' },
      m.partial('people', [{ rec: person('test-five', 'Test Five', wd('Q999000000005')) }, { rec: person('test-six', 'Test Six', { rel: [['student_of', 'person/test-five']] }) }], { all: true, whole }));
    assert.equal(m.ingest(DAY).code, 0);
    assert.ok(m.record('person/test-five'));
    assert.match(m.ingest(DAY).text, /people: nothing new/);
    // The step that gives only what is new gives neither of the two today.
    if (!whole) m.write('ingest/people.json', { want: [], give: [] });
    writeFileSync(join(m.private, 'hard-block-ids.json'), '["Q999000000001", "Q999000000005"]');
    const got = m.ingest(DAY);
    assert.doesNotMatch(got.text, /nothing new/);
    assert.equal(m.record('person/test-five'), undefined, `whole: ${whole}`);
    assert.equal(m.record('person/test-six')!.rel, undefined);
    assert.doesNotMatch(m.read('ingest/state.json'), /test-five/, 'nothing waits for it');
    for (const f of ['held.md', 'withdrawn-2026-12-28.md']) if (m.has(`ingest/reports/${f}`)) assert.doesNotMatch(m.read(`ingest/reports/${f}`), /test-five|Q999000000005/, f);
  }
});

test('an import without a private list stops before it writes a byte, a plan too', (t) => {
  const m = new TestMuseum(t);
  const before = m.snapshot();
  for (const f of LIST_FILES) {
    const text = readFileSync(join(m.private, f), 'utf8');
    rmSync(join(m.private, f));
    for (const args of [DAY, ['--plan']]) {
      const got = m.ingest(args);
      assert.equal(got.code, 1);
      assert.match(got.text, new RegExp(`${f.replace('.', '\\.')} is not there\\. Nothing is imported`));
    }
    writeFileSync(join(m.private, f), text);
  }
  assert.deepEqual(m.snapshot(), before);
  assert.ok(!existsSync(join(m.dir, 'work')));
});

test('museum private:check counts and names nothing; at none it writes the mark, and the check asks for it after a change', (t) => {
  const m = new TestMuseum(t, { fresh: false });
  const check = () => m.museum(['check', 'private-lists']);
  assert.equal(check().code, 0, check().text);
  const mark = m.read('ingest/reports/private-lists.json');
  // The files are those of the mark, so it stays as it is and no day is asked for.
  assert.match(m.museum(['private:check']).text, /the mark of 2026-12-\d\d is true/);
  assert.equal(m.read('ingest/reports/private-lists.json'), mark);

  // A number in a text, in a slug, and in the name of a file.
  for (const [file, text] of [['content/en/note.md', `See ${TIED}.`], ['content/en/note.md', `See person/a-name-${REMOVED!.toLowerCase()}.`], [`schema/${OFFICE}.json`, '{}']] as const) {
    m.write(file, text);
    const got = m.museum(['private:check', ...DAY]);
    assert.equal(got.code, 1);
    assert.match(got.text, /^1 Wikidata number\(s\) of this museum stand in a private list/);
    assert.doesNotMatch(got.text, /9990|a-name/);
    assert.equal((JSON.parse(readFileSync(join(m.dir, 'work/ingest/private-places.json'), 'utf8')) as { places: { file: string }[] }).places[0]!.file, file);
    assert.equal(m.read('ingest/reports/private-lists.json'), mark);
    rmSync(join(m.root, file));
  }
  m.write('content/en/note.md', 'A new text.');
  assert.match(check().text, /FAIL {2}private-lists[\s\S]*changed since the mark/);
  assert.match(m.museum(['private:check']).text, /--on 2026-12-27/);
  assert.equal(m.museum(['private:check', ...DAY]).code, 0);
  assert.equal(check().code, 0);
  const now = m.json<Record<string, string>>('ingest/reports/private-lists.json');
  assert.equal(now.on, '2026-12-28');
  assert.deepEqual(Object.keys(now), ['v', 'about', 'on', 'lists', 'files']);
  rmSync(join(m.root, 'ingest/reports/private-lists.json'));
  assert.match(check().text, /the mark is missing/);
});

test('the check needs no list, and it is one of `museum check`', () => {
  assert.ok(CHECKS.sources.some((c) => c.name === 'private-lists'));
  const h = 'a'.repeat(64);
  assert.deepEqual(markFaults({ v: 1, on: '2026-12-26', lists: h, files: h }, h), []);
  assert.equal(markFaults({ v: 1, on: '2026-12-26', lists: h, files: h }, 'b'.repeat(64)).length, 1);
  assert.equal(markFaults({ v: 1, on: '2026-12-26', files: h }, h).length, 1, 'a mark without the hash of the lists is none');
});
