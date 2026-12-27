// The importer of museum objects (contracts/objects.md, work order E-13). Everything here is made up: the files in tests/fixtures/objects/
// have the shape of the holders' files and no text of a real holder.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { capCoins, type Coin } from '../tools/ingest/lib/coin-cap.ts';
import { holderDate } from '../tools/ingest/lib/holder-date.ts';
import { holderWords } from '../tools/ingest/lib/holder-words.ts';
import * as read from '../tools/ingest/lib/holders-read.ts';
import { objectOrigin, type OriginSettings } from '../tools/ingest/lib/object-origin.ts';
import { pictureBarred, pictureFile } from '../tools/ingest/lib/picture.ts';
import { cutTitle, readSettings } from '../tools/ingest/objects.ts';
import { pictureRule } from '../tools/safety/pictures/rule.ts';
import { json, objectsMuseum, png, settingsOf, text } from './lib/objects-museum.ts';

const AT = { record: 'museums/x/metadata/1.json', pictures: [] };

// ── The dates of section 6: one test for each row of its table. ───────────────────────────────────────────
const years = (h: ReturnType<typeof holderDate>) => [h.span.start?.y, h.span.end?.y, h.span.start?.p, h.how];
const NOTE = 'the holder\'s own years';
test('date 1: "ca. 1250"', () => assert.deepEqual(years(holderDate('ca. 1250')), [1250, 1250, 'circa', 'text']));
test('date 2: "13th century"', () => assert.deepEqual(years(holderDate('13th century')), [1201, 1300, 'century', 'text']));
test('date 3: a year of the Hijra alone', () => {
  const h = holderDate('AH 648');
  assert.deepEqual(years(h), [1250, 1250, 'circa', 'hijri']);
  assert.equal(h.span.start!.note, 'AH 648, which is 1250 to 1251');
});
test('date 4: a year of the Hijra with the common era', () => assert.deepEqual(years(holderDate('AH 648/1250–51 CE', 1250, 1251)), [1250, 1251, 'year', 'text']));
test('date 5: "dated 715 AH/1315 CE"', () => assert.deepEqual(years(holderDate('dated 715 AH/1315 CE', 1314, 1316)), [1315, 1315, 'year', 'text']));
test('date 6: a German date', () => assert.deepEqual(years(holderDate('ca. 311-300 v. Chr.', -311, -300)), [-311, -300, 'circa', 'text']));
test('date 7: "1100s" of Cleveland is the 12th century', () => assert.deepEqual(years(holderDate('1100s', 1100, 1199)), [1101, 1200, 'century', 'text']));
test('date 8: "1000s-1100s" of Cleveland', () => assert.deepEqual(years(holderDate('1000s-1100s', 1000, 1199)), [1001, 1200, 'century', 'text']));
test('date 9: two centuries named, the numbers of the holder reach further', () => {
  const h = holderDate('late 18th century and early 19th century', 1750, 1850);
  assert.deepEqual(years(h), [1750, 1850, 'circa', 'wider']);
  assert.ok(h.span.start!.note);
});
test('date 10: numbers without words', () => {
  const h = holderDate(undefined, -550, -331);
  assert.deepEqual(years(h), [-550, -331, 'circa', 'numbers']);
  assert.equal(h.span.start!.note, NOTE);
});
test('date 11: numbers wider than 500 years give no date', () => assert.deepEqual(holderDate(undefined, -10000, 637), { span: {}, how: 'too-wide' }));
test('date 12: words that cannot be read, without numbers', () => assert.deepEqual(holderDate('Seljuk period'), { span: {}, how: 'unread' }));

// ── Where an object comes from: section 4. ────────────────────────────────────────────────────────────────
const row = (word: string, id: string) => ({ word, name: word, id, line: 'wikidata/x.jsonl' });
const SETTINGS: OriginSettings = {
  home: ['testland', 'testville', 'testlandic'], elsewhere: ['otherland', 'iran*', 'iraq*'], cultures: ['seljuk'],
  places: [row('testland', 'Q1'), row('testville', 'Q2')],
};
const at = (text: string, says: read.PlaceSays = 'origin', more: Partial<read.PlaceSaid> = {}, cultures: string[] = []) => objectOrigin({ places: [{ text, says, ...more }], cultures }, SETTINGS);
const edges = (d: ReturnType<typeof objectOrigin>) => d.edges.map(([p, r]) => `${p} ${r.word}`);

test('rule 1, home: an object with its edge to the most exact place', () => {
  const d = at('Testland, Testville');
  assert.equal(d.origin, 'home');
  assert.deepEqual(edges(d), ['from_place testville']);
  assert.deepEqual(d.facts, [{ k: 'place of origin', v: 'Testland, Testville' }]);
});
test('rule 1, both: "Iraq or Iran" gives no edge, and the words stand', () => {
  const d = objectOrigin({ places: [{ text: 'Iraq or Iran', says: 'origin' }], cultures: [] }, { ...SETTINGS, home: ['iraq'], elsewhere: ['iran*'] });
  assert.deepEqual([d.origin, d.edges, d.facts], ['both', [], [{ k: 'place of origin', v: 'Iraq or Iran' }]]);
});
test('rule 1, elsewhere: "Iran, Seljuk Period" is no object of Turkey', () => {
  const d = objectOrigin({ places: [{ text: 'Iran, Seljuk Period', says: 'origin', culture: true }], cultures: ['Iran, Seljuk Period'] }, { ...SETTINGS, home: ['turkey', 'anatolia*'] });
  assert.deepEqual([d.origin, d.edges], ['elsewhere', []]);
});
test('rule 1, neither, with a word of "cultures": an object without a place edge', () => {
  const d = at('Seljuk', 'origin', { culture: true }, ['Seljuk']);
  assert.deepEqual([d.origin, d.edges, d.facts], ['culture', [], [{ k: 'culture', v: 'Seljuk' }]]);
});
test('rule 1, neither: held', () => assert.equal(at('Atlantis').origin, 'held'));
test('rule 1: culture is read only when every place field is empty', () => {
  assert.equal(objectOrigin({ places: [], cultures: ['Testlandic'] }, SETTINGS).origin, 'home');
  assert.equal(at('Otherland', 'origin', {}, ['Testlandic']).origin, 'elsewhere');
});
test('rule 2: "Made in" gives made_in', () => assert.deepEqual(edges(at('Testland', 'made')), ['made_in testland']));
test('rule 2: "Excavated in" gives found_at', () => assert.deepEqual(edges(at('Testland', 'found')), ['found_at testland']));
test('rule 2: a mint gives minted_at', () => assert.deepEqual(edges(at('Testland, Testville', 'minted')), ['minted_at testville']));
test('rule 2: "Testland, Testville" of Cleveland gives from_place', () => assert.deepEqual(edges(at('Testland, Testville', 'origin', { culture: true })), ['from_place testville']));
test('rule 2: at most two edges, found and made', () => {
  const d = objectOrigin({ places: [{ text: 'Testville', says: 'found' }, { text: 'Testland', says: 'made' }, { text: 'Testland', says: 'origin' }], cultures: [] }, SETTINGS);
  assert.deepEqual(edges(d), ['found_at testville', 'made_in testland']);
});
test('rule 2: "Probably made in" gives no edge to the doubted place, and its words stand in the fact', () => {
  const d = at('Testland', 'made', { doubt: 'Probably made in' });
  assert.deepEqual([d.origin, d.edges, d.facts], ['home', [], [{ k: 'place of origin', v: 'Probably made in Testland' }]]);
});
test('rule 2: a doubted city leaves the wider country with from_place', () => {
  const d = at('Testland, probably from Testville', 'made');
  assert.deepEqual(edges(d), ['from_place testland']);
  assert.equal(d.facts[0]!.v, 'Testland, probably from Testville');
});
test('rule 2: a doubt before the country holds for the city too', () => assert.deepEqual(edges(at('probably Testland, Testville')), []));
test('rule 2: a place used or collected gives a fact and no edge', () => {
  assert.deepEqual([edges(at('Testland', 'used')), at('Testland', 'used').facts], [[], [{ k: 'place used', v: 'Testland' }]]);
  assert.deepEqual(at('Testland', 'collected').facts, [{ k: 'place collected', v: 'Testland' }]);
});
test('rule 2: a place that is only shown is no origin', () => {
  const d = at('Testland', 'depicted');
  assert.deepEqual([d.origin, d.edges, d.facts], ['held', [], []]);
});
test('rule 2: no edge carries a caveat, and a word without a row is listed', () => {
  for (const d of [at('Testland'), at('Testland', 'made'), at('Testland', 'found')]) for (const e of d.edges) assert.equal(e.length, 2);
  assert.deepEqual(at('Testland, Nowheretown').unknown, ['Nowheretown']);
});
test('rule 2: a number of the holder joins by the number alone', () => {
  assert.deepEqual(edges(at('Testville', 'made', { wikidata: 'Q1' })), ['made_in testland']);
  const d = at('Testville', 'made', { wikidata: 'Q77' });
  assert.deepEqual([d.edges, d.unknown], [[], ['Q77 (Testville)']]);
});

// ── The cap on the coins: section 11. ─────────────────────────────────────────────────────────────────────
const coin = (number: string, pictures = 2, mint = 'm', year: number | null = 100): Coin => ({ number, mint, date: year === null ? {} : { start: { y: year }, end: { y: year } }, pictures });
const chapter = (y: number) => ({ id: y < 500 ? 'one' : 'two' });
const run = (coins: Coin[], cap?: unknown) => capCoins(coins, cap, chapter);
const many = (n: number) => Array.from({ length: n }, (_, i) => coin(String(i + 1)));

test('cap: of 15 coins of one mint and period 12 are chosen', () => {
  const r = run(many(15));
  assert.equal(r.chosen.size, 12);
  assert.deepEqual([...r.beyond], [['m | one', 3]]);
});
test('cap: a coin with both pictures comes before one with a lower number and one', () => assert.deepEqual([...run([coin('1', 1), coin('2', 2)], 1).chosen], ['2']));
test('cap: number 9 comes before number 10', () => assert.deepEqual([...run([coin('10'), coin('9')], 1).chosen], ['9']));
test('cap: the same coins in another order give the same choice', () => assert.deepEqual([...run(many(15).reverse()).chosen].sort(), [...run(many(15)).chosen].sort()));
test('cap: two periods of one mint have a cap each', () => assert.equal(run([coin('1'), coin('2', 2, 'm', 900)], 1).chosen.size, 2));
test('cap: coins without a date are a group of their own', () => {
  const r = run([coin('1'), coin('2', 2, 'm', null), coin('3', 2, 'm', null)], 1);
  assert.deepEqual([...r.chosen].sort(), ['1', '2']);
  assert.deepEqual([...r.beyond], [['m | no date', 1]]);
});
test('cap: 0, 13 and 2.5 stop the step', () => { for (const cap of [0, 13, 2.5]) assert.throws(() => run(many(3), cap), /whole number from 1 to 12/); });
test('cap: a cap of 5 gives five', () => assert.equal(run(many(9), 5).chosen.size, 5));

// ── The Dutch and German words: section 8. ────────────────────────────────────────────────────────────────
test('words: "Schedel van een man" is human remains', () => assert.equal(holderWords('Schedel van een man').remains?.toLowerCase(), 'schedel'));
test('words: "De profeet Mohammed" is a prophet', () => assert.equal(holderWords('De profeet Mohammed').prophet?.toLowerCase(), 'profeet'));
test('words: "Brieventas" and "Skull Cap" give nothing', () => { for (const t of ['Brieventas', 'Skull Cap']) assert.deepEqual(holderWords(t), {}); });
test('words: the dead of war, in any capitals', () => assert.ok(holderWords('GESNEUVELDE SOLDATEN').dead));

// ── The adapters: a full file and one with everything missing for each holder. ────────────────────────────
type Read = (file: unknown, at: read.Where) => read.HolderObject;
const bare = (o: read.HolderObject): void => {
  assert.equal(o.number, '');
  assert.deepEqual([o.titles, o.places, o.cultures, o.facts], [[], [], [], []]);
};
const pairs = (o: read.HolderObject) => Object.fromEntries(o.facts.map((f) => [f.k, f.v]));
const holders: [string, Read, () => unknown, (o: read.HolderObject) => void][] = [
  ['met', read.readMet, () => json('met.json'), (o) => {
    assert.deepEqual([o.number, o.accession, o.kind.name, o.places], ['900001', '90.1.1', 'Bowl', [{ text: 'Testland, Testville', says: 'made' }]]);
    assert.equal(pairs(o).medium, 'Earthenware');
  }],
  ['cleveland', read.readCleveland, () => json('cleveland.json'), (o) => {
    assert.deepEqual(o.places, [{ text: 'Testland, Testville', says: 'origin', culture: true }]);
    assert.equal(o.ext.wikidata, 'Q90000009');
    assert.equal(pairs(o).provenance, 'A made-up dealer, by 1960');
    assert.equal(o.kind.classification, 'Sculpture');
  }],
  ['rijksmuseum', read.readRijksmuseum, () => json('rijksmuseum.json'), (o) => {
    assert.deepEqual([o.number, o.ext.rijksmuseum, o.kind.name], ['TEST-MP-1', '90000003', 'coin']);
    assert.deepEqual(o.places, [{ text: 'Testville', says: 'minted', wikidata: 'Q90000001' }]);
    assert.deepEqual([o.dates.begin, o.dates.end, o.dates.text], [1678, 1688, '1678 - 1688']);
    assert.equal(pairs(o).dimensions, 'diameter 1.3 cm; weight 0.55 g');
    assert.equal(o.titles[0]!.lang, 'nl');
  }],
  ['berlin-muenzkabinett', read.readBerlin, () => json('berlin-muenzkabinett.json'), (o) => {
    assert.deepEqual(o.places, [{ text: 'Testland, Test Region, Testville', says: 'minted' }]);
    assert.equal(pairs(o).acquisition, '1900/1, Kauf');
    assert.equal(o.titles[0]!.lang, 'de');
  }],
  ['princeton', read.readPrinceton, () => json('princeton.json'), (o) => {
    assert.deepEqual(o.places, [{ text: 'Testland', says: 'made' }, { text: 'Testville', says: 'depicted' }]);
    assert.equal(pairs(o).provenance, 'A made-up owner.');
    assert.ok(!JSON.stringify(o).includes('15000'), 'daterange is a section of a gallery');
  }],
  ['walters', read.readWalters, () => json('walters.json'), (o) => assert.deepEqual([o.places, o.cultures, o.dates.begin], [[], ['Testlandic'], '-2334'])],
  ['aic', read.readAic, () => json('aic.json'), (o) => assert.deepEqual([o.places, pairs(o)['credit line']], [[{ text: 'Testland', says: 'origin' }], 'Test Endowment'])],
  ['mia', read.readMia, () => json('mia.json'), (o) => assert.deepEqual([o.places[0]!.text, o.dates.text, o.dates.begin], ['Otherland, Testland', '19th century', undefined])],
  ['nga', read.readNga, () => read.readCsv(text('nga.csv'))[0], (o) => assert.equal(o.titles[0]!.t, 'Made-up View of Testville, "Old Town"')],
  ['smithsonian', ((f, w) => read.readSmithsonian(f, w, 'nmah')) as Read, () => JSON.parse(text('smithsonian.jsonl').split('\n').find((l) => l.trim())!), (o) => {
    assert.deepEqual(o.places, [{ text: 'Testland: Testville', says: 'made' }]);
    assert.equal(o.accession, 'NU.1');
  }],
  ['penn-museum', read.readPenn, () => read.readCsv(text('penn.csv'))[0], (o) => assert.deepEqual([o.number, o.kind.name, o.dates.begin], ['99-1-1', 'Bowl', '-1200'])],
  ['wellcome', read.readWellcome, () => json('wellcome.json'), (o) => assert.deepEqual(o.places, [{ text: 'Testville', says: 'depicted' }])],
];
for (const [name, adapter, file, full] of holders) {
  test(`adapter ${name}: a full file`, () => full(adapter(file(), AT)));
  test(`adapter ${name}: everything missing`, () => {
    const o = adapter({}, { record: '', pictures: [] });
    bare(o);
    assert.equal(adapter({ title: '  ', culture: [], record: {}, object: null }, { record: '' }).titles.length, 0);
  });
}
test('adapter rijksmuseum: "notation" as an object and as a list', () => {
  const f = json('rijksmuseum.json');
  f.record.classified_as = { notation: [{ '@language': 'nl', '@value': 'mas' }] };
  f.record.produced_by.technique = { notation: { '@language': 'en', '@value': 'casting' } };
  const o = read.readRijksmuseum(f, AT);
  assert.deepEqual([o.kind.name, pairs(o).technique, pairs(o).medium], ['mas', 'casting', 'gold (metal)']);
});
test('adapter smithsonian: a file with blank lines, and "Accession Date" gives no date', () => {
  const lines = text('smithsonian.jsonl').split('\n').filter((l) => l.trim());
  assert.equal(lines.length, 1);
  assert.ok(text('smithsonian.jsonl').startsWith('\n'), 'the file begins with a blank line');
  const o = read.readSmithsonian(JSON.parse(lines[0]!), AT, 'nmah');
  assert.equal(o.dates.text, '12th century');
  const f = JSON.parse(lines[0]!);
  f.content.freetext.date.pop();
  assert.equal(read.readSmithsonian(f, AT, 'nmah').dates.text, undefined);
});
test('a title is cut at a word to 90 letters', () => {
  const t = cutTitle('word '.repeat(40).trim());
  assert.ok(t.length <= 91 && t.endsWith('word…'));
});
test('the settings without "home" or "elsewhere" stop the step', () => {
  assert.throws(() => readSettings('{"v":1,"elsewhere":["otherland"]}'), /home/);
  assert.throws(() => readSettings('{"v":1,"home":["testland"]}'), /elsewhere/);
});

// ── Pictures: section 7. ──────────────────────────────────────────────────────────────────────────────────
test('a picture of 900 × 688 pixels has the widths 400 and 900', async () => {
  assert.deepEqual(await pictureFile('media/met-1', await png(900, 688)), { file: { base: 'met/1', w: [400, 900], ow: 900, oh: 688, fmt: 'avif' } });
  assert.ok('why' in await pictureFile('media/met-1', await png(150, 100)));
});
test('the holders whose pictures are never copied', () => {
  const barred = (source: string, url: string) => pictureBarred({ source, source_url: url });
  assert.ok(barred('rijksmuseum', 'https://example.org/x.jpg'));
  assert.ok(barred('other', 'https://iiif.micr.io/a/full.jpg'));
  assert.ok(barred('other', 'https://ids.si.edu/a'));
  assert.ok(barred('other', 'https://www.penn.museum/a'));
  assert.ok(!barred('penn-museum', 'https://collections.penn.museum/a'));
  assert.ok(!barred('berlin-muenzkabinett', 'https://ikmk.smb.museum/a'));
});

// ── The whole step on a scratch copy of the test museum (step 11 of the order). ───────────────────────────
const museum = (t: { after(f: () => void): void }) => objectsMuseum(t, ({ put, image, met: file }) => {
  const met = (n: number, change: object) => file(n, change, false);
  const metPicture = (n: number) => image('met', `met-open-access/images/${n}.jpg`);
  met(1, { title: 'Made-up Bowl of home' }); metPicture(1);
  met(2, { title: 'Made-up Bowl of two lands', country: 'Testland or Otherland', city: '' });
  met(3, { title: 'Made-up Bowl of another land', country: 'Otherland', city: '' });
  met(4, { title: 'Made-up Bowl in doubt', geographyType: 'Probably made in', city: '' });
  met(5, { title: 'Made-up Skull', objectName: 'Skull', medium: 'Bone' }); metPicture(5);
  met(6, { title: 'Made-up Sarcophagus', objectName: 'Sarcophagus', medium: 'Stone' });
  put('mia', 'museums/mia/metadata/7.json', JSON.stringify(json('mia.json')), { license: 'metadata CC0 1.0; image not saved (not public domain)' });
  met(8, { title: 'Made-up Bowl to be withdrawn' });
  put('wellcome', 'museums/wellcome/metadata/test0001.json', JSON.stringify(json('wellcome.json')));
  image('wellcome', 'museums/wellcome/images/test0001.jpg', { license: 'Public Domain Mark', license_class: 'pdm', credit: 'A made-up credit, word for word' });
  put('berlin-muenzkabinett', 'images/berlin-muenzkabinett/10/10.json', JSON.stringify({ ...json('berlin-muenzkabinett.json'), ikmk_mds_id: '10' }), { license: 'CC BY-SA 4.0 (made-up catalogue data)', license_class: 'cc-by-sa' });
  for (const side of ['vs', 'rs']) image('berlin-muenzkabinett', `images/berlin-muenzkabinett/10/10_${side}.jpg`, { license: 'Public Domain Mark 1.0', license_class: 'pdm' });
  put('rijksmuseum', 'museums/rijksmuseum/metadata/TEST-MP-1.json', JSON.stringify(json('rijksmuseum.json')));
  image('rijksmuseum', 'museums/rijksmuseum/images/TEST-MP-1.jpg', { license: 'Public Domain Mark', license_class: 'pdm' });
  put('penn-museum', 'museums/penn/penn-museum-testland.csv', text('penn.csv'), { kind: 'dataset-file', license: 'CC BY 4.0 (made-up)', license_class: 'cc-by' });
}, settingsOf({ holders: ['met', 'mia', 'wellcome', 'berlin-muenzkabinett', 'rijksmuseum', 'penn-museum'] }));

test('the whole step: the records of the contract, a second run that writes nothing, a withdrawn line that takes its record back', async (t) => {
  const m = await museum(t);
  const plan = m.ingest(['--plan']);
  assert.equal(plan.code, 0, plan.text);
  assert.match(plan.text, /write {2}object\/met-1\b/);
  assert.match(plan.text, /This was a plan: nothing was written but ingest\/reports\/manifest\.md\./);
  assert.ok(!m.record('object/met-1') && !m.has('ingest/reports/objects.md'), 'a plan writes nothing');

  const first = m.ingest();
  const records = (id: string) => m.record(id);
  const home = records('object/met-1')!;
  assert.ok(home, first.text);
  assert.deepEqual(home.rel, [['made_in', 'place/testville', { s: 0 }], ['held_by', 'holder/metropolitan-museum-of-art', { s: 0 }]]);
  assert.deepEqual([home.src[0]!.id, home.prov.by, home.img, 'desc' in home], ['source/met-open-access', 'ingest/objects-met', ['media/met-1'], false]);
  assert.equal(records('media/met-1')!.desc, 'Made-up Bowl of home, Testland, Testville, 13th century');
  assert.deepEqual(records('media/met-1')!.facts, [{ k: 'licence', v: 'CC0 1.0', s: 0 }]);
  assert.equal(records('media/met-1')!.credit, 'The Made-up Holder met-open-access, Test Fund, 1990, 90.1');

  const both = records('object/met-2')!;
  assert.deepEqual(both.rel, [['held_by', 'holder/metropolitan-museum-of-art', { s: 0 }]]);
  assert.ok(!records('object/met-3'), 'made elsewhere');
  assert.deepEqual(records('object/met-4')!.rel!.map((e) => e[0]), ['held_by']);
  assert.ok(records('object/met-4')!.facts!.some((f) => f.k === 'place of origin' && String(f.v).startsWith('Probably made in')));
  assert.ok(records('object/met-5')!.flags?.includes('human-remains'));
  assert.ok(records('object/met-6') && !records('object/met-6')!.flags, 'a funerary object is no human remains');
  assert.ok(!records('object/mia-90008'), 'a line that may not be copied');
  assert.ok(records('object/met-8'));

  assert.equal(records('media/wellcome-test0001')!.kind, 'image');
  assert.deepEqual(records('media/wellcome-test0001')!.rel, [['depicts', 'place/testville', { s: 0 }]]);
  assert.equal(records('media/wellcome-test0001')!.credit, 'A made-up credit, word for word');
  const coinRecord = records('object/berlin-10')!;
  assert.deepEqual(coinRecord.img, ['media/berlin-10-vs', 'media/berlin-10-rs']);
  assert.equal(coinRecord.label, 'Coin from Testville, 440 BCE to 420 BCE');
  assert.ok(records('media/berlin-10-rs')!.credit!.endsWith('photograph: B Made-up Person'));
  const rijks = records('object/rijksmuseum-test-mp-1')!;
  assert.ok(rijks && !rijks.img && !records('media/rijksmuseum-test-mp-1'), 'its picture is never copied');
  assert.equal(rijks.label, 'Coin from Testville, 1678 to 1688');
  assert.deepEqual(rijks.rel![0], ['minted_at', 'place/testville', { s: 0 }]);

  assert.ok(records('object/penn-99-1-1') && records('object/penn-99-1-2'));
  assert.equal(records('object/penn-99-1-2')!.label, 'Jar');
  for (const n of [3, 4, 5]) assert.ok(!records(`object/penn-99-1-${n}`), `row ${n} of Penn`);

  // The rule of the pictures: a holder's picture of its own object is shown; a view that states no year waits.
  const rule = pictureRule([home, records('media/met-1')!, records('media/wellcome-test0001')!]);
  assert.equal(rule.of('media/met-1').state, 'shown');
  assert.equal(rule.of('media/wellcome-test0001').state, 'waiting');

  const report = m.read('ingest/reports/objects.md');
  assert.match(report, /pictures left out by no_pictures_from: 1/);
  assert.match(report, /things from graves/);
  assert.match(report, /penn-museum: left out at step 4 of section 11: 1/);

  const before = m.snapshot();
  const second = m.ingest(['--on', '2026-12-28']);
  assert.match(second.text, /objects: nothing new/);
  assert.deepEqual(m.snapshot(), before);

  m.harvest('harvest_manifest-withdrawn.jsonl', { source: 'met', source_id: '8', local_path: 'met-open-access/metadata/8.json', license_class: 'withdrawn', timestamp_utc: '2026-12-29T10:00:00Z', withdrawn: 'made up' });
  const third = m.ingest(['--on', '2026-12-29']);
  assert.ok(!m.record('object/met-8') && m.record('object/met-1'), third.text);
});

/** The four doubles of a slice: made by hand, published, and made again by the importer of the holder. */
test('a thing of the slice that the importer makes again: its old address leads to the new record, by the tool', async (t) => {
  const m = await objectsMuseum(t, ({ met }) => { met(1, { title: 'Made-up Altar' }); met(2, { title: 'Made-up Pair, left', accessionNumber: '90.9' }); met(3, { title: 'Made-up Pair, right', accessionNumber: '90.9' }); }, settingsOf({ holders: ['met'] }));
  const slice = { name: 'first-objects', run: 'selected', stage: 'objects', list: 'first' };
  const objects = { name: 'objects', run: 'objects', stage: 'objects' };
  const byHand = (id: string, number: string) => ({ id, kind: 'vessel', label: 'A made-up thing', desc: 'A made-up thing.', rel: [['found_at', 'place/testville', { s: 0 }], ['held_by', 'holder/metropolitan-museum-of-art', { s: 0 }]],
    facts: [{ k: 'accession number', v: number, s: 0 }], src: [{ id: 'source/test-collection', line: 'objects/cup.json' }] });
  const hand = ['object/altar-90-1', 'object/pair-90-9', 'object/bowl-of-nobody'];
  m.steps(slice);
  m.list((l) => { l.records.push(...[byHand(hand[0]!, '90.1'), byHand(hand[1]!, '90.9'), byHand(hand[2]!, '77.7')] as unknown as typeof l.records); });
  const before = m.ingest();
  for (const id of hand) assert.ok(m.record(id), before.text.slice(-3000));
  m.publish();

  // The run that brings the holder's records takes the three out of the slice. The step of the slice comes first, and knows nothing of the new records.
  m.steps(slice, objects);
  m.list((l) => { l.records = l.records.filter((r) => !hand.includes(r.id)); });
  const got = m.ingest(['--on', '2026-12-28']);
  const { former } = m.json<{ former: Record<string, string> }>('schema/former.json');
  assert.deepEqual(hand.map((id) => former[id]), ['object/met-1', 'place/testville', 'place/testville'], got.text.slice(-3000));
  assert.match(m.read('ingest/reports/withdrawn-2026-12-28.md'), /`object\/altar-90-1` leads to `object\/met-1`: the same thing/);
});

test('the search for a twin reads no file again for a number that leads to the record itself', async (t) => {
  const m = await museum(t);
  const counted = join(m.dir, 'reads.mjs');
  // Every read of a file of the harvest, one line for each.
  writeFileSync(counted, `import { createRequire, syncBuiltinESMExports } from 'node:module'; import { join } from 'node:path';
const fs = createRequire(import.meta.url)('node:fs'); const read = fs.readFileSync, add = fs.appendFileSync;
fs.readFileSync = function (p, ...a) { if (/metadata\\/1\\.json$/.test(String(p))) add(join(${JSON.stringify(m.dir)}, 'reads.txt'), new Error().stack.includes('#twins') ? 'twin\\n' : 'read\\n'); return read.call(this, p, ...a); };
syncBuiltinESMExports();`);
  const r = m.ingest(undefined, { NODE_OPTIONS: `--import=${counted}` });
  assert.ok(m.record('object/met-1'), r.text.slice(-2000));
  const reads = readFileSync(join(m.dir, 'reads.txt'), 'utf8').split('\n').filter(Boolean);
  assert.ok(reads.includes('read'), 'the file is read');
  assert.deepEqual(reads.filter((x) => x === 'twin'), []);
});

test('the settings: "beside" takes no doubt and no other land', () => {
  const of = (beside: unknown) => readSettings(JSON.stringify({ v: 1, home: ['testland'], elsewhere: ['otherland'], beside }));
  assert.deepEqual(of(['oldname']).beside, ['oldname']);
  for (const wrong of ['oldname', ['Oldname'], ['ab'], ['probably'], ['near oldname'], ['otherland']]) assert.throws(() => of(wrong), /"beside"/, JSON.stringify(wrong));
});

test('the step stops when a holder has no row, and says which', async (t) => {
  const m = await museum(t);
  const holders = m.json<{ holders: { id: string }[] }>('schema/holders.json');
  m.write('schema/holders.json', { ...holders, holders: holders.holders.filter((h) => !/metropolitan|penn/.test(h.id)) });
  const r = m.ingest(['--plan']);
  assert.notEqual(r.code, 0);
  assert.match(r.text, /holder\/metropolitan-museum-of-art/);
  assert.match(r.text, /holder\/penn-museum/);
});
