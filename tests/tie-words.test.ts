// What a source says about a tie stands beside the tie on both pages: its doubt, its note, its rough years.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { connections, rowOf } from '../site/kit/views.ts';
import { rowItem } from '../site/reference/lists.ts';
import type { R, Store } from '../site/lib/store.ts';
import { tiesWords, tieWords, visitorNote } from '../site/lib/tie-words.ts';

test('a tie with nothing to say gives no word: exact years alone are no news', () => {
  for (const q of [undefined, {}, { s: 0 }, { from: 1204, to: 1211, s: 0 }, { from: { y: 1204, p: 'year' }, to: { y: 1211, p: 'day', m: 3, d: 2 } }, { note: '' }, { note: '  ' }, { note: 7 }]) assert.equal(tieWords(q), '');
});

test('a doubt, a note, and the years in front of a note that speaks of them', () => {
  assert.equal(tieWords({ cert: 'probable', s: 0 }), 'in the source: probable');
  assert.equal(tieWords({ note: 'The town was held after 1308.' }), 'The town was held after 1308.');
  assert.equal(tieWords({ from: 820, to: 856, note: 'about; the years are disputed' }), '820–856 CE: about; the years are disputed');
  assert.equal(tieWords({ cert: 'possibly', note: 'the plan is lost' }), 'in the source: possibly; the plan is lost');
  assert.equal(tieWords({ note: 'as the chronicle says{cite:chronicle p. 4}' }), 'as the chronicle says');
});

test('the years of a tie say their precision and their own note', () => {
  assert.equal(tieWords({ from: { y: 820, p: 'circa' }, to: 856 }), 'c. 820–856 CE');
  assert.equal(tieWords({ from: { y: 1150, p: 'century' } }), 'from the 12th century');
  assert.equal(tieWords({ from: { y: 1800, note: 'before' } }), 'before 1800');
  assert.equal(tieWords({ from: { y: 1700, note: 'after' }, to: { y: 1800, note: 'before' } }), 'after 1700 – before 1800');
  assert.equal(tieWords({ from: { y: 1155, note: 'traditional' } }), 'from 1155: traditional');
  assert.equal(tieWords({ from: 1155, to: { y: 1190, p: 'circa', note: 'AH 586' } }), '1155–c. 1190: about 1190 (AH 586)');
});

test('a note that is not for a visitor stays out by rule, and the rest of the tie stays', () => {
  for (const note of ['TODO: find the page', 'verify-at-launch: the year', 'the year is to be checked', 'for the second reader', 'see data/person/kings.jsonl', 'https://example.org/x', 'ask name@example.org', 'call +20 2 2345 6789', '<!-- draft -->']) {
    assert.equal(visitorNote(note), '', note);
    assert.equal(tieWords({ cert: 'probable', note }), 'in the source: probable', note);
    assert.equal(tieWords({ from: { y: 1155, note } }), '', note);
  }
  for (const note of ['until about 1190', 'The years are disputed; another reader gives 1160–1190.', 'He confirmed the treaty of 1308.', 'the date is not certain', 'Emir and/or governor']) assert.equal(visitorNote(note), note);
});

test('several statements of one tie: one without a doubt counts, and no note of it is lost', () => {
  assert.equal(tiesWords([{ cert: 'near' }, { s: 0 }]), '');
  assert.equal(tiesWords([{ cert: 'near', note: 'an old label' }, { note: 'the dig report' }]), 'the dig report');
  assert.equal(tiesWords([{ from: 1192, to: 1195, note: 'first reign' }, { from: 1204, to: 1211 }]), '1192–1195: first reign');
  assert.equal(tiesWords([{ cert: 'near' }, { cert: 'possibly' }]), 'in the source: near');
});

test('the note stands on the pages of both ends, also for a place inside a unit and a tie that reads the same both ways, and it is escaped', () => {
  const rec = (id: string, kind: string, rel: unknown[] = []): R =>
    ({ id, cls: id.split('/')[0], slug: id.split('/')[1], url: `/${id}/`, kind, label: id, rel, inb: [], src: [], imp: 3 }) as unknown as R;
  const town = rec('place/town', 'town', [['located_in', 'place/unit', { s: 0, note: 'until 1923' }], ['namesake_near', 'place/other', { s: 0, cert: 'possibly' }]]);
  const king = rec('person/king', 'ruler', [['ruler_of', 'state/realm', { from: 820, to: 856, note: 'about <b>"820"</b> & later' }]]);
  const [unit, other, realm] = [rec('place/unit', 'province'), rec('place/other', 'town'), rec('state/realm', 'state')];
  for (const [from, to] of [[town, unit], [town, other], [king, realm]] as const) to.inb = from.rel!.filter((e) => e[1] === to.id).map((e) => [e[0], from.id, e[2]]) as R['inb'];
  const store = {
    byId: new Map([town, king, unit, other, realm].map((x) => [x.id, x])), admin: { levels: [{ kind: 'province', rank: 1 }] },
    schema: {
      predicates: { located_in: { out: 'In', in: 'Here' }, namesake_near: { out: 'Like name', in: 'Like name', sym: true }, ruler_of: { out: 'Ruler of', in: 'Rulers' } },
      classes: { place: { plural: 'places' }, person: { plural: 'persons' }, state: { plural: 'states' } }, kinds: {},
    },
  } as unknown as Store;
  const said = (r: R): string[] => connections(store, r).flatMap((g) => [...g.cert.values()]);
  assert.deepEqual(said(unit), ['until 1923']);
  assert.deepEqual(said(other), ['in the source: possibly']);
  assert.deepEqual(said(town).sort(), ['in the source: possibly', 'until 1923']);
  assert.deepEqual(said(king), said(realm));
  const [g] = connections(store, realm);
  const html = rowItem(store, { ...rowOf(store, king, { from: realm.id, cert: g!.cert }), thumb: false }).s;
  assert.ok(html.includes('820–856 CE: about &lt;b&gt;&quot;820&quot;&lt;/b&gt; &amp; later'), html);
  assert.equal(rowOf(store, king).doubt, '');
  // A list that is no group of ties passes `from` alone: the row names the tie. A group without a word for this record gives none.
  assert.equal(rowOf(store, king, { from: realm.id }).doubt, 'Rulers: 820–856 CE: about <b>"820"</b> & later');
  assert.equal(rowOf(store, realm, { from: king.id }).doubt, 'Ruler of: 820–856 CE: about <b>"820"</b> & later');
  assert.equal(rowOf(store, town, { from: other.id }).doubt, 'Like name: in the source: possibly');
  assert.equal(rowOf(store, king, { from: other.id }).doubt, '');
  assert.equal(rowOf(store, king, { from: realm.id, cert: new Map() }).doubt, '');
});
