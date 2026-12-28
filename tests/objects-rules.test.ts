// The rules of the importer of museum objects, each with made-up files that show what it is for (contracts/objects.md). The tests of the records
// and of the adapters are in objects.test.ts. A rule that is switched off fails a test here: the list stands in the pull request of order E-13.
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { holderDate, holderDates } from '../tools/ingest/lib/holder-date.ts';
import { claimWord, holderWords } from '../tools/ingest/lib/holder-words.ts';
import * as read from '../tools/ingest/lib/holders-read.ts';
import { classOfLine, mayCopy } from '../tools/ingest/lib/licence-class.ts';
import { objectKind } from '../tools/ingest/lib/object-kind.ts';
import { objectOrigin, type OriginSettings, type PlaceRow } from '../tools/ingest/lib/object-origin.ts';
import { pictureBarred } from '../tools/ingest/lib/picture.ts';
import type { Rec } from '../tools/ingest/lib/types.ts';
import { ofModernDead, tieOfView } from '../tools/ingest/objects.ts';
import { pictureRule } from '../tools/safety/pictures/rule.ts';
import { json, objectsMuseum, settingsOf, text } from './lib/objects-museum.ts';

const AT = { record: 'museums/x/metadata/1.json', pictures: [] };

// ── Places: never more than the holder says (section 4). ──────────────────────────────────────────────────
const row = (word: string, id: string): PlaceRow => ({ word, name: word, id, line: 'wikidata/x.jsonl' });
const SETTINGS: OriginSettings = {
  home: ['testland', 'testville', 'hillfort', 'old-ford'], elsewhere: ['otherland'], cultures: [],
  places: [row('testland', 'Q1'), row('testville', 'Q2'), row('hillfort', 'Q3'), row('old-ford', 'Q4')],
};
const inside = (a: PlaceRow, b: PlaceRow): boolean => b.id === 'Q1' && a.id !== 'Q1';
const from = (places: (string | read.PlaceSaid)[], opts = {}) => objectOrigin({ places: places.map((p) => (typeof p === 'string' ? { text: p, says: 'origin' as const } : p)), cultures: [] }, SETTINGS, opts);
const edges = (d: ReturnType<typeof objectOrigin>) => d.edges.map(([p, r]) => `${p} ${r.word}`);
const si = (t: string, says: read.PlaceSays = 'origin'): read.PlaceSaid => ({ text: t, says, narrowFirst: true });

test('place: a doubt in brackets belongs to the place before it', () => {
  for (const t of ['Testville(?)', 'Testville (?)', 'Testville (probably)', 'Testville (uncertain)', 'Testville (not certain)', 'Oldland, Testland(?), Old period', 'Testville [?]']) {
    const d = from([t]);
    assert.deepEqual([d.origin, edges(d), d.facts[0]!.v], ['home', [], t], t);
  }
  assert.deepEqual(edges(from(['Testland, Testville (?)'])), ['from_place testland']);
  assert.deepEqual(edges(from(['Testville (possibly Hillfort)'])), ['from_place testville'], 'the doubt is of the bracket alone');
});
test('place: a bracket after a place is the more exact one', () => assert.deepEqual(edges(from(['Testland (Testville), Old Period'])), ['from_place testville']));
test('place: "likely" is a doubt', () => assert.deepEqual(edges(from(['Wide Sea, likely Testland'])), []));
test('place: a thing from near a town is not from the town', () => {
  assert.deepEqual(edges(from([si('near Testville, Testland', 'made')])), ['from_place testland']);
  assert.deepEqual(edges(from([si('Testville, vicinity of, Testland')])), ['from_place testland']);
  assert.deepEqual(edges(from(['Near East, Testland'])), ['from_place testland']);
});
test('place: the Smithsonian writes the town before the country', () => {
  assert.deepEqual(edges(from([si('Testville, Testland')])), ['from_place testville']);
  assert.deepEqual(edges(from([si('Possibly Testville, Testland')])), ['from_place testland'], 'the country is in no doubt');
  assert.deepEqual(edges(from([si('Testville, possibly Testland')])), [], 'a doubt of the country is one of the town');
  assert.equal(from([si('Testville, Testland')]).exact, true);
});
test('place: several places give no edge, and all their words stand', () => {
  const two = from([{ text: 'Farland', says: 'made' }, { text: 'Testland: Testville', says: 'made' }]);
  assert.deepEqual([two.origin, edges(two), two.facts], ['home', [], [{ k: 'place of origin', v: 'Farland; Testland: Testville' }]]);
  assert.deepEqual(edges(from([{ text: 'Farland, Testland', says: 'origin', list: true }])), [], 'the commas of Minneapolis are a list');
  assert.deepEqual(edges(from(['Farland; Testland'])), []);
  assert.deepEqual(edges(from(['Testville and Farville'])), []);
  assert.deepEqual(edges(from(['Testville/Farville'])), []);
  assert.deepEqual(edges(from([{ text: 'Testville', says: 'made' }, { text: 'Parijs', says: 'made', wikidata: 'Q90' }])), [], 'one that the holder names by a number');
});
test('place: of several, one that holds the others is no second place', () => {
  assert.deepEqual(edges(from([{ text: 'Testland', says: 'made' }, { text: 'Testland: Testville', says: 'made' }])), ['made_in testville']);
  assert.deepEqual(edges(from([{ text: 'Testland: Hillfort', says: 'made' }, { text: 'Testland: Testville', says: 'made' }])), ['made_in testland'], 'what both name');
  assert.deepEqual(edges(from(['Testland, Testville', { text: 'Old period', says: 'origin', culture: true }])), ['from_place testville'], 'a period is no place');
  const pair: read.PlaceSaid = { text: 'Testville, Testland', says: 'origin', list: true };
  assert.deepEqual([edges(from([pair])), edges(from([pair], { inside }))], [[], ['from_place testville']], 'the records of the museum say what lies in what');
});
test('place: another land that holds the name of the country is not the country', () => {
  for (const t of ['Testland-Farland', 'Farland-Testland', 'Testland–Farland', 'Greater Testland', 'Coele-Testland', 'Roman Testland', 'Testland Palaestina', 'Testland/Farland']) {
    const d = from([t]);
    assert.deepEqual([d.origin, edges(d), d.facts[0]!.v], ['both', [], t], t);
  }
  const wide = objectOrigin({ places: [{ text: 'Greater Testland, Riverton', says: 'origin' }], cultures: [] }, { ...SETTINGS, home: [...SETTINGS.home, 'riverton'] });
  assert.deepEqual([wide.origin, edges(wide)], ['home', []], 'a town without a row does not lend its edge to the wider land');
  assert.deepEqual(edges(from(['Testland, Old-Ford'])), ['from_place old-ford'], 'a town with a hyphen is one place');
  assert.deepEqual(edges(from(['al-Testville'])), ['from_place testville'], 'an article makes no second land');
});
test('place: a town of another land that is called after the town of the lists', () => {
  assert.equal(from(['United States: New York, Testville']).origin, 'elsewhere');
  assert.equal(from(['Cameroon, Testville']).origin, 'elsewhere');
  assert.equal(from([{ text: 'United States, Testland', says: 'origin', list: true }]).origin, 'both', 'a list of two countries');
  assert.equal(from(['United States or Testland']).origin, 'both');
  assert.deepEqual(edges(from(['Testland: Testville of Farland'])), [], 'another town of the same name');
  const d = from(['Testland: Oldshire, Testville']);
  assert.deepEqual([d.origin, edges(d), d.beside, d.facts[0]!.v], ['home', [], ['testville, beside "Oldshire"'], 'Testland: Oldshire, Testville']);
});
test('place: a statement gives an edge only when every word of it is understood', () => {
  // No list of the engine holds one of these words. A doubt, a copy, another land: the importer cannot tell, and says nothing.
  for (const t of ['Testville, presumably', 'presumably Testville', 'Testland, reputedly Testville', 'reputedly Testland', 'school of Testville', 'style of Testland', 'copy after Testville', 'mogelijk Testville', 'Testland, mogelijk',
    'Testville, New York', 'Testville (New York)', 'Testland, Farville', 'Testville workshop', 'Zorblax Testville']) {
    const d = from([t]);
    assert.deepEqual([d.origin, edges(d), d.facts[0]!.v], ['home', [], t], t);
    assert.ok(d.beside.length === 1, `${t}: a person sees the word`);
  }
  const taught = (t: string) => edges(objectOrigin({ places: [{ text: t, says: 'origin' }], cultures: [] }, { ...SETTINGS, beside: ['farville', 'oldname'] }));
  assert.deepEqual([taught('Testland, Farville'), taught('Testville (ancient Oldname)'), taught('Testville (ancient Othername)')], [['from_place testland'], ['from_place testville'], []], 'a word that a person taught');
  const numbered = (text: string) => edges(from([{ text, says: 'made', wikidata: 'Q2' }]));
  assert.deepEqual([numbered('Testville'), numbered('Testville (Testland)'), numbered('mogelijk Testville')], [['made_in testville'], ['made_in testville'], []], 'a number does not hide the words beside it');
});
test('place: what says when, which side or which wider land takes nothing from a place', () => {
  for (const t of ['Northern Testville', 'Asia, Testville', 'Byzantium, Testville, early Byzantine period, 6th century', 'Testville, Ayyubid period (1171–1260)', 'Testville, late 8th - early 9th centuries', 'Testville, Umayyad period (661–750) or Abbasid period (750–1258)',
    'Testville, Burji Zorblax period, 15th Century', 'Testland, Testville, Reign of Zorblax Imams', 'Testville, Roman', 'Roman or Byzantine, Testville', 'Ottoman Empire (present day Testville)']) assert.deepEqual(edges(from([t])), ['from_place testville'], t);
  for (const t of ['Testville, school of the Zorblax and other period', 'Testville, copy of the Mamluk period']) assert.deepEqual(edges(from([t])), [], t);
});
test('chicago: the line on the maker names another place, or a doubt', () => {
  const aic = (place_of_origin: string, artist_display: string | null, artist_title = '') => objectOrigin(read.readAic({ ...json('aic.json'), place_of_origin, artist_display, artist_title }, AT), SETTINGS, { inside });
  for (const [said, origin] of [['Roman; Farland or Testland', 'home'], ['Roman; Eastern Sea', 'home'], ['Roman, probably Testland', 'home'], ['Possibly Testland', 'home'], ['Roman; coast of Testland or Farland', 'home'],
    ['Roman; probably Otherland', 'both'], ['Byzantine; Testland or Otherland', 'both']] as const) {
    const d = aic('Testland', said);
    assert.deepEqual([d.origin, edges(d), d.facts], [origin, [], [{ k: 'place of origin', v: `Testland; ${said}` }]], said);
  }
  for (const said of ['Roman', 'Islamic', 'Testland', 'Roman; Testland', null]) {
    const d = aic('Testland', said);
    assert.deepEqual([edges(d), d.facts], [['from_place testland'], [{ k: 'place of origin', v: 'Testland' }]], String(said));
  }
  assert.deepEqual(edges(aic('Testland', 'Roman; Testville (Testland)')), ['from_place testville'], 'a more exact place without a doubt');
  assert.deepEqual(edges(aic('Testland', 'A. Person\nOtherlandish, 1804–1876', 'A. Person')), ['from_place testland'], 'the nationality of a named person is no word on the place');
  assert.equal(aic('Otherland', 'Testlander; Testland').origin, 'elsewhere', 'the line on the maker brings nothing in');
});
test('berlin: the find place of a coin stands beside its mint', () => {
  const coin = (findspot: object, mint: object[] = json('berlin-muenzkabinett.json').mint) => objectOrigin(read.readBerlin({ ...json('berlin-muenzkabinett.json'), mint, findspot }, AT), { ...SETTINGS, beside: ['test region'] });
  const abroad = coin({ country_name_de: 'Anderland', country_name_en: 'Otherland', findspot_name: 'Farville (Oldname)' });
  assert.deepEqual([abroad.origin, edges(abroad), abroad.facts], ['home', ['minted_at testville'], [{ k: 'place of origin', v: 'Testland, Test Region, Testville' }, { k: 'find place', v: 'Otherland, Farville (Oldname)' }]]);
  const here = coin({ country_name_en: 'Testland', findspot_name: 'Hillfort' }, [{ country_name_en: 'Otherland', mint_name_en: 'Farville' }]);
  assert.deepEqual([here.origin, edges(here)], ['home', ['found_at hillfort']]);
  assert.deepEqual(read.readBerlin(json('berlin-muenzkabinett.json'), AT).places.length, 1);
});
test('place: where a thing was collected is no origin when the holder says where it was made', () => {
  assert.equal(from([{ text: 'Otherland', says: 'made' }, { text: 'Testland', says: 'collected' }]).origin, 'elsewhere');
  assert.equal(from([{ text: 'Testland', says: 'collected' }]).origin, 'home');
  assert.equal(from([{ text: 'possibly Otherland', says: 'made' }, { text: 'Testland', says: 'collected' }]).origin, 'both', 'a doubt stays a doubt');
});

// ── The adapters: the words of the holder before the place. ───────────────────────────────────────────────
const met = (change: object) => read.readMet({ ...json('met.json'), ...change }, AT);
const smithsonian = (freetext: object, more: object = {}) => {
  const f = JSON.parse(text('smithsonian.jsonl').trim());
  Object.assign(f.content.freetext, freetext); Object.assign(f, more);
  return read.readSmithsonian(f, AT, 'nmah');
};
const factOf = (o: read.HolderObject, k: string): string[] => o.facts.filter((f) => f.k === k).map((f) => f.v);
test('met: "Attributed to" keeps its edge, and its words stand in the fact', () => {
  const d = objectOrigin(met({ geographyType: 'Attributed to' }), SETTINGS);
  assert.deepEqual([edges(d), d.facts[0]!.v], [['from_place testville'], 'Attributed to Testland, Testville']);
  const other = objectOrigin(met({ geographyType: 'Designed in' }), SETTINGS);
  assert.deepEqual([edges(other), other.facts[0]!.v], [[], 'Designed in Testland, Testville'], 'words before the place that nobody taught the importer');
});
test('met: "Minted in" is the mint', () => assert.deepEqual(edges(objectOrigin(met({ geographyType: 'Minted in' }), SETTINGS)), ['minted_at testville']));
test('met: "Possibly made in" is a doubt', () => assert.deepEqual(edges(objectOrigin(met({ geographyType: 'Possibly made in' }), SETTINGS)), []));
test('minneapolis: several countries give no edge', () => {
  const mia = (country: string) => objectOrigin(read.readMia({ record: { ...json('mia.json').record, country } }, AT), SETTINGS);
  assert.deepEqual([edges(mia('Farland, Testland')), mia('Farland, Testland').facts[0]!.v, edges(mia('Testland'))], [[], 'Farland, Testland', ['from_place testland']]);
});
test('smithsonian: "possibly made in" and "probably made in" are read, and give no edge', () => {
  for (const label of ['possibly made in', 'probably made in']) {
    const d = objectOrigin(smithsonian({ place: [{ label, content: 'Testland' }] }), SETTINGS);
    assert.deepEqual([d.origin, edges(d), d.facts[0]!.v], ['home', [], `${label} Testland`]);
  }
});
test('smithsonian: the order of a place follows its form', () => {
  const place = (content: string) => edges(objectOrigin(smithsonian({ place: [{ label: 'made in', content }] }), SETTINGS));
  assert.deepEqual([place('Testville, Testland'), place('Testland: Testville')], [['made_in testville'], ['made_in testville']]);
});
test('smithsonian: the number of the thing, not of the gift', () => {
  const o = smithsonian({ identifier: [{ label: 'accession number', content: '1984.0218' }, { label: 'ID Number', content: '1984.0218.20' }] });
  assert.deepEqual([o.accession, factOf(o, 'accession number')], ['1984.0218.20', ['1984.0218.20']]);
});
test('rijksmuseum: the two times of a print are both kept', () => {
  const f = json('rijksmuseum.json');
  const time = (a: number, b: number) => ({ begin_of_the_begin: `${a}-01-01T00:00:00Z`, end_of_the_end: `${b}-12-31T23:59:59Z`, identified_by: [{ type: 'Name', content: `${a} - ${b}` }] });
  f.record.produced_by.timespan = [time(1591, 1600), time(1653, 1654)];
  const { dates } = read.readRijksmuseum(f, AT);
  assert.deepEqual(dates, { text: '1591 - 1600; 1653 - 1654', begin: 1591, end: 1654 });
});

// ── Dates: no year that the holder does not give (section 6). ─────────────────────────────────────────────
const years = (h: ReturnType<typeof holderDate>) => [h.span.start?.y, h.span.end?.y];
test('date: the days of two months are no years', () => {
  assert.deepEqual(years(holderDate('April 24–May 16, 1868')), [1868, 1868]);
  assert.deepEqual(years(holderDate('24 April - 16 May 1868')), [1868, 1868]);
  assert.deepEqual(years(holderDate('1925-04-02 - 1925-07-01')), [1925, 1925]);
});
test('date: a year outside the numbers of the holder never passes', () => {
  assert.deepEqual(years(holderDate('last quarter of 3rd century BCE–middle of 1st century BCE', -225, -50)), [-225, -50]);
  assert.deepEqual(years(holderDate('c. 1893 - in or before c. 1898', 1893, 1898)), [1893, 1898]);
  assert.deepEqual(years(holderDate('1860s', 1865, 1875)), [1865, 1875], 'the words reach out of the numbers on one side');
  assert.deepEqual(holderDate('12th century', 1300, 1400), { span: {}, how: 'against the numbers' });
  assert.deepEqual(holderDate('1868', 1870, 1880), { span: {}, how: 'against the numbers' });
  assert.deepEqual(years(holderDate('13th century', 1200, 1299)), [1201, 1300], 'a century and its two numbers');
});
test('date: a bound of the words stays a bound where the number agrees', () => {
  assert.deepEqual(years(holderDate('before 1350', 1300, 1350)), [undefined, 1350]);
  assert.deepEqual(years(holderDate('after 600 CE', 600, 0)), [600, undefined]);
});
test('date: "1800s" is the century for every holder', () => assert.deepEqual([years(holderDate('1800s')), holderDate('1800s').span.start!.p], [[1801, 1900], 'century']));
test('date: a doubt of the holder stands beside the years', () => {
  for (const t of ['2nd century?', 'possibly 2nd century']) assert.deepEqual([years(holderDate(t)), holderDate(t).span.start!.note], [[101, 200], `in doubt at the holder: "${t}"`]);
  assert.equal(holderDate('2nd century').span.start!.note, undefined);
});
test('date: a span that runs back into another era without its word is not read', () => {
  assert.deepEqual(holderDate('1925-04'), { span: {}, how: 'unread' });
  assert.deepEqual(years(holderDate('1539–1075 BCE')), [-1539, -1075]);
});
test('date: several dates agree, or the thing has none', () => {
  assert.deepEqual(years(holderDates(['295 BC', '312 - 280 BCE'])), [-312, -280], 'the one that holds the other');
  assert.deepEqual(years(holderDates(['204 AH', '819 - 820'])), [819, 820]);
  assert.deepEqual(years(holderDates(['72', 'ca. 72 AD'])), [72, 72]);
  for (const t of [['1900', '1950'], ['-0182 - -0187', '182 - 187'], ['500 AH', '819 - 820'], ['a word', '1900']]) assert.deepEqual(holderDates(t), { span: {}, how: 'several' }, t.join(' | '));
});
test('date: every date of the Smithsonian stands in the fact', () => {
  const o = smithsonian({ date: [{ label: 'Date made', content: '295 BC' }, { label: 'date made', content: '312 - 280 BCE' }] });
  assert.deepEqual([o.dates.texts, factOf(o, 'date in the words of the holder')], [['295 BC', '312 - 280 BCE'], ['295 BC; 312 - 280 BCE']]);
});

// ── Provenance: nothing is lost (section 3). ──────────────────────────────────────────────────────────────
test('provenance: every entry, its notes and the mark of the holder', () => {
  const o = read.readCleveland({ ...json('cleveland.json'), is_nazi_era_provenance: true, provenance: [{ description: 'Owner A', date: 'by 1930', footnotes: ['Taken from Owner A by force.'] }, { description: 'Owner B' }] }, AT);
  assert.deepEqual(factOf(o, 'provenance'), ['Owner A, by 1930', 'Taken from Owner A by force.', 'Owner B', 'is_nazi_era_provenance: true']);
});
test('provenance: the rows and the earlier owners of the Smithsonian, in their order', () => {
  const o = smithsonian({ notes: [{ label: 'Provenance', content: 'To 1908' }, { label: 'Provenance', content: 'Owner A, to 1908 [1]' }, { label: 'Previous custodian or owner', content: 'Owner A' }, { label: 'Provenance', content: '[1] A claim was settled.' }] });
  assert.deepEqual([factOf(o, 'provenance'), factOf(o, 'previous owner')], [['To 1908', 'Owner A, to 1908 [1]', '[1] A claim was settled.'], ['Owner A']]);
});
test('provenance: Berlin and Washington', () => {
  assert.deepEqual(factOf(read.readBerlin({ ...json('berlin-muenzkabinett.json'), provenienz_extern: ['Sammlung A'] }, AT), 'provenance'), ['Sammlung A']);
  assert.deepEqual(factOf(read.readNga({ ...read.readCsv(text('nga.csv'))[0], provenancetext: 'Owner A.' }, AT), 'provenance'), ['Owner A.']);
});
test('provenance: the words of a taking or of a claim are noticed', () => {
  for (const t of ['Looted in 1914', 'confiscated by the police', 'restituted to the heirs', '1941 beschlagnahmt', 'Raubkunst', 'œuvre spoliée', 'in 1942 geroofd']) assert.ok(claimWord(t), t);
  assert.equal(claimWord('Purchased from Owner A, 1908', undefined), undefined);
});

// ── The holder's own word on the rights, and the licence line: the stricter holds (section 7). ────────────
const closedCases: [string, read.HolderObject, read.HolderObject][] = [
  ['met', met({ isPublicDomain: false }), met({ isPublicDomain: true, rightsAndReproduction: '' })],
  ['met, a line of rights', met({ rightsAndReproduction: '© The Artist' }), met({})],
  ['cleveland', read.readCleveland({ ...json('cleveland.json'), share_license_status: 'Copyrighted' }, AT), read.readCleveland({ ...json('cleveland.json'), share_license_status: 'CC0' }, AT)],
  ['cleveland, a copyright', read.readCleveland({ ...json('cleveland.json'), copyright: '© The Artist' }, AT), read.readCleveland(json('cleveland.json'), AT)],
  ['berlin', read.readBerlin({ ...json('berlin-muenzkabinett.json'), image_restriction: 'restricted' }, AT), read.readBerlin({ ...json('berlin-muenzkabinett.json'), image_restriction: 'free' }, AT)],
  ['berlin, the image right', read.readBerlin({ ...json('berlin-muenzkabinett.json'), image_right: { short: 'CC BY-NC-SA 3.0' } }, AT), read.readBerlin({ ...json('berlin-muenzkabinett.json'), image_right: { short: 'PDM 1.0' } }, AT)],
  ['princeton', read.readPrinceton({ record: { ...json('princeton.json').record, nowebuse: 'True' } }, AT), read.readPrinceton({ record: { ...json('princeton.json').record, nowebuse: 'False' } }, AT)],
  ['princeton, a restriction', read.readPrinceton({ record: { ...json('princeton.json').record, restrictions: 'Restricted' } }, AT), read.readPrinceton({ record: { ...json('princeton.json').record, restrictions: null } }, AT)],
  ['princeton, the note of the harvest', read.readPrinceton({ ...json('princeton.json'), _harvest: { image_open: false } }, AT), read.readPrinceton({ ...json('princeton.json'), _harvest: { image_open: true } }, AT)],
  ['aic', read.readAic({ ...json('aic.json'), is_public_domain: false }, AT), read.readAic({ ...json('aic.json'), is_public_domain: true }, AT)],
  ['mia', read.readMia({ ...json('mia.json'), _harvest: { image_open: false } }, AT), read.readMia(json('mia.json'), AT)],
  ['wellcome', read.readWellcome({ ...json('wellcome.json'), locations: [{ license: { id: 'cc-by-nc' } }] }, AT), read.readWellcome({ ...json('wellcome.json'), locations: [{ license: { id: 'cc-by' } }] }, AT)],
];
for (const [name, shut, open] of closedCases) test(`rights: ${name}`, () => assert.deepEqual([Boolean(shut.closed), open.closed], [true, undefined]));

const mayShow = (license: string, license_class = 'cc0'): boolean => mayCopy(classOfLine({ license, license_class } as Parameters<typeof classOfLine>[0]), 'picture');
test('licence line: one that clears the text and not the photograph clears no picture', () => {
  for (const l of ['CC0 1.0 for texts; photographs © the artist', 'CC0 1.0 (text); image © 2004 A Society', 'CC0 1.0; Bild: Rechte vorbehalten', 'CC0 1.0 (Made-up Open Access, isPublicDomain=false)', 'CC0 1.0 (records)',
    'CC0 1.0 (tombstone information)', 'CC0 1.0, images on request', 'CC0 1.0; Abbildungen auf Anfrage', 'CC0 1.0; photographies © A Person']) assert.equal(mayShow(l), false, l);
  for (const l of ['CC0 1.0 (Made-up Open Access, isPublicDomain=true)', 'CC0 1.0 (open data and open-access images)']) assert.equal(mayShow(l), true, l);
  assert.equal(mayShow('Photo © A Person, CC BY 4.0', 'cc-by'), true, 'a name before a licence of the photograph is a credit');
  assert.equal(mayShow('Public Domain Mark 1.0 (made-up cabinet, image files)', 'pdm'), true);
});
test('barred hosts: an address of another form, a copy in an archive, and one that cannot be read', () => {
  const barred = (source_url: unknown) => pictureBarred({ source: 'other', source_url } as Parameters<typeof pictureBarred>[0]);
  for (const u of ['//ids.si.edu/x.jpg', 'ids.si.edu/x', 'https://web.archive.org/web/2020/https://ids.si.edu/x.jpg', 'https://web.archive.org/web/2020id_/https%3A%2F%2Fids.si.edu%2Fx', '', undefined, 'nonsense', 'file:///x.jpg']) assert.equal(barred(u), true, String(u));
  for (const u of ['https://example.org/ids.jpg', '//example.org/x.jpg', 'https://upload.example.org/a/ab/Rijksmuseum_x.jpg']) assert.equal(barred(u), false, u);
});

// ── The words that keep a picture back, for each of the twelve holders in the fields and the languages that it uses (section 8). ───
type Case = { file: (change: Record<string, unknown>) => unknown; read: (f: unknown) => read.HolderObject; prophet: object; remains: object; dead: object };
const inRecord = (f: string) => (change: object) => { const x = json(f); return { ...x, record: { ...x.record, ...change } }; };
const flat = (f: string) => (change: object) => ({ ...json(f), ...change });
const note = (label: string, content: string) => ({ notes: [{ label, content }] });
const subject = (...labels: string[]) => ({ subjects: [...json('wellcome.json').source.subjects, ...labels.map((label) => ({ label, concepts: [{ type: 'Concept', label }] }))] });
const nlTitle = (content: string) => ({ identified_by: [json('rijksmuseum.json').record.identified_by[0], { type: 'Name', content, language: [{ id: 'http://vocab.getty.edu/aat/300388256' }] }] });
const nlText = (content: string) => ({ referred_to_by: [{ classified_as: [{ id: 'http://vocab.getty.edu/aat/300435452' }], content, language: [{ id: 'http://vocab.getty.edu/aat/300388256' }] }] });
const HOLDERS: Record<string, Case> = {
  met: { file: flat('met.json'), read: (f) => read.readMet(f, AT), prophet: { tags: [{ term: 'Christ', AAT_URL: 'http://x.org/1' }] }, remains: { tags: [{ term: 'Skulls' }] }, dead: { tags: [{ term: 'Prisoners of war' }] } },
  cleveland: { file: flat('cleveland.json'), read: (f) => read.readCleveland(f, AT), prophet: { alternate_titles: ['Muhammad'] }, remains: { did_you_know: 'It holds human bones.' }, dead: { artlens_description: 'Corpses after a battle.' } },
  rijksmuseum: { file: inRecord('rijksmuseum.json'), read: (f) => read.readRijksmuseum(f, AT), prophet: nlTitle('Christuskop'), remains: nlText('Een doodshoofd op een tafel.'), dead: nlTitle('Dode soldaten in Testville') },
  'berlin-muenzkabinett': { file: flat('berlin-muenzkabinett.json'), read: (f) => read.readBerlin(f, AT), prophet: { avers: { image_description: 'Büste des Christus Pantokrator' } }, remains: { revers: { image_description: 'Totenkopf' } }, dead: { revers: { image_description: 'Gefallene Soldaten' } } },
  princeton: { file: inRecord('princeton.json'), read: (f) => read.readPrinceton(f, AT), prophet: { terms: [{ term: 'Jesus Christ', aatid: 1 }] }, remains: { texts: [{ textpurpose: 'Gallery Label', textentryhtml: '<p>Death mask of a man.</p>' }] }, dead: { texts: [{ textpurpose: 'Description', textentryhtml: 'Refugees in a camp' }] } },
  walters: { file: (c) => ({ object: { ...json('walters.json').object, ...c } }), read: (f) => read.readWalters(f, AT), prophet: { Keywords: 'men; Ali receives the envoys' }, remains: { Description: 'A trophy head.' }, dead: { Keywords: 'soldiers; executions' } },
  aic: { file: flat('aic.json'), read: (f) => read.readAic(f, AT), prophet: { subject_titles: ['Virgin Mary'] }, remains: { term_titles: ['bones'] }, dead: { subject_titles: ['prisoners'] } },
  mia: { file: inRecord('mia.json'), read: (f) => read.readMia(f, AT), prophet: { text: 'A sheet with Mohomet and Saladin.' }, remains: { title: 'Bones' }, dead: { text: 'Wounded men.' } },
  nga: { file: (c) => ({ ...read.readCsv(text('nga.csv'))[0], ...c }), read: (f) => read.readNga(f, AT), prophet: { title: 'Muhammad\'s Call to Prophecy, Testville' }, remains: { title: 'Totenmaske, Testville' }, dead: { title: 'Prisoners at Testville' } },
  smithsonian: { file: (c) => { const f = JSON.parse(text('smithsonian.jsonl').trim()); Object.assign(f.content.freetext, c); return f; }, read: (f) => read.readSmithsonian(f, AT, 'nmah'), prophet: { topic: [{ label: 'Topic', content: 'Jesus' }] }, remains: note('Description (Brief)', 'A shrunken head.'), dead: { name: [{ label: 'Sitter', content: 'Unidentified detainee' }] } },
  'penn-museum': { file: (c) => ({ ...read.readCsv(text('penn.csv'))[0], ...c }), read: (f) => read.readPenn(f, AT), prophet: { iconography: 'Christ; cross' }, remains: { description: 'Death mask' }, dead: { description: 'Casualties of the war' } },
  wellcome: { file: (c) => ({ ...json('wellcome.json'), source: { ...json('wellcome.json').source, ...c } }), read: (f) => read.readWellcome(f, AT), prophet: subject('Jésus-Christ'), remains: subject('Crâne humain'), dead: subject('Prisoners of war') },
};
const undated = holderDate(undefined);
const thing = (h: string, what: 'prophet' | 'remains' | 'dead') => HOLDERS[h]!.read(HOLDERS[h]!.file(HOLDERS[h]![what] as Record<string, unknown>));
for (const h of Object.keys(HOLDERS)) test(`words of the dead of modern times: ${h}`, () => {
  assert.ok(ofModernDead(thing(h, 'dead'), undated));
  assert.equal(ofModernDead(thing(h, 'dead'), holderDate('1650')), undefined, 'older than photographs');
  assert.equal(ofModernDead(HOLDERS[h]!.read(HOLDERS[h]!.file({})), undated), undefined);
});
test('words: the titles that no list caught', () => {
  for (const t of ['Muhammad', 'The Prophet Muhammad', 'Mohomet and Saladin', 'Muhammad\'s call to prophecy', 'Ali receives the messengers', 'Christuskopf', 'Büste Christi', 'Le Christ', 'De profeet', 'Muttergottes mit Kind']) assert.ok(holderWords(t).prophet, t);
  for (const t of ['Totenkopf', 'Bones', 'Death mask', 'Trophy head', 'Mumienkopf', 'Skeletten']) assert.ok(holderWords(t).remains, t);
  for (const t of ['Leiche', 'Leichen im Feld', 'Dode soldaten', 'Refugees in a camp', 'Hingerichtete', 'Vluchtelingen']) assert.ok(holderWords(t).dead, t);
  for (const t of ['Coin of Muhammad ibn Qalawun', 'Bowl of Ali the potter', 'Comb of bone', 'Dode Zee', 'Das Tote Meer']) assert.deepEqual(holderWords(t), {}, t);
});

// ── Kinds: a wrong kind is a wrong flag (tools/ingest/lib/object-kind.ts). ────────────────────────────────
test('kind: a skull cap is a cap, a silk with medallions a cloth, a panel of cloth a cloth, a pillar figurine a figurine', () => {
  assert.equal(objectKind({ name: 'Skull Cap', classification: 'Accessories (worn)' }), 'clothing');
  assert.equal(objectKind({ title: 'Silk with animals in medallions', classification: 'Textile' }), 'textile');
  assert.equal(objectKind({ name: 'Silk dress' }), 'clothing');
  assert.equal(objectKind({ name: 'Panel', classification: 'Textiles' }), 'textile');
  assert.equal(objectKind({ name: 'Panel', classification: 'Wood' }), 'woodwork');
  assert.equal(objectKind({ title: 'Female "Pillar Figurine"', classification: 'Ceramic' }), 'figurine');
});

// ── Views: what ties a picture to the country (section 4, rule 3). ────────────────────────────────────────
const view = (title: string, change: Record<string, unknown> = {}) => tieOfView({ ...HOLDERS.nga!.read(HOLDERS.nga!.file({ title })), ...change } as read.HolderObject, SETTINGS.home);
test('view: the title names the place, and not a person of that name', () => {
  assert.equal(view('The Ruins of Testville'), 'Testville');
  assert.equal(view('Saint Paul Escapes from Testville'), 'Testville');
  for (const t of ['A Gift to a Sleeping Man', 'Robe de testville', 'Voila mamzelle testville', 'Mlle Testville', 'Saint John of Testville', 'Saint John before the Gate; Saint John of Testville']) assert.equal(view(t), undefined, t);
  assert.equal(view('Portrait of Anna Testville', { people: ['Testville, Anna, 1880-1950'] }), undefined);
  assert.equal(view('A street', { places: [{ text: 'Testville', says: 'depicted' }] }), 'Testville');
});

// ── The page: never a machine address (section 5). ────────────────────────────────────────────────────────
test('page: one table of patterns, and nothing where the number is missing', () => {
  assert.equal(read.readAic(json('aic.json'), AT).page, 'https://www.artic.edu/artworks/90007');
  assert.equal(HOLDERS.nga!.read(HOLDERS.nga!.file({})).page, 'https://www.nga.gov/collection/art-object-page.90009.html');
  assert.equal(read.readWellcome(json('wellcome.json'), AT).page, 'https://wellcomecollection.org/works/test0001');
  assert.equal(HOLDERS.wellcome!.read(HOLDERS.wellcome!.file({ id: undefined })).page, '', 'the number of the image is no number of the work');
  assert.deepEqual(Object.keys(read.PAGES), ['aic', 'nga', 'wellcome']);
});

// ── The whole step: what stands in the records. ───────────────────────────────────────────────────────────
const csv = (rows: Record<string, unknown>[]): string => [Object.keys(rows[0]!), ...rows.map((r) => Object.values(r))].map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n') + '\n';
const PDM = { license: 'Public Domain Mark 1.0', license_class: 'pdm' };

test('the whole step: the rules, each with a made-up record', async (t) => {
  const made = (h: string, change: object): any => HOLDERS[h]!.file(change as Record<string, unknown>);
  const m = await objectsMuseum(t, ({ put, image, met: file }) => {
    for (const [i, what] of (['prophet', 'remains', 'dead'] as const).entries()) {
      const n = 101 + i;
      const c = Object.fromEntries(Object.entries(HOLDERS).map(([h, x]) => [h, x[what]])) as Record<string, any>;
      file(n, { ...c.met, objectDate: '', objectBeginDate: 0, objectEndDate: 0 });
      put('cleveland', `cleveland-open-access/metadata/${n}.json`, JSON.stringify(made('cleveland', { ...c.cleveland, id: n, accession_number: `1.${n}`, external_resources: {}, creation_date: '', creation_date_earliest: null, creation_date_latest: null })));
      image('cleveland', `cleveland-open-access/images/${n}.jpg`);
      const rijks = made('rijksmuseum', c.rijksmuseum); rijks.record.id = `https://id.rijksmuseum.nl/${n}`;
      rijks.record.identified_by = [{ ...json('rijksmuseum.json').record.identified_by[0], content: `R-${n}` }, ...rijks.record.identified_by.slice(1)];
      put('rijksmuseum', `museums/rijksmuseum/metadata/R-${n}.json`, JSON.stringify(rijks));
      const b = `images/berlin-muenzkabinett/${n}/${n}`;
      put('berlin-muenzkabinett', `${b}.json`, JSON.stringify(made('berlin-muenzkabinett', { ...c['berlin-muenzkabinett'], ikmk_mds_id: String(n), date_verbal: '', year_start: '0', year_end: '0', mint: [{ ...json('berlin-muenzkabinett.json').mint[0], mint_nomisma_id: `x/${n}` }] })));
      image('berlin-muenzkabinett', `${b}_vs.jpg`, PDM);
      const p = made('princeton', { ...c.princeton, objectid: n, objectnumber: `y-${n}`, displaydate: '', datebegin: 0, dateend: 0 });
      put('princeton', `museums/princeton/metadata/${n}.json`, JSON.stringify(p)); image('princeton', `museums/princeton/images/${n}.jpg`);
      put('walters', `museums/walters/metadata/${n}.json`, JSON.stringify(made('walters', { ...c.walters, ObjectID: String(n), Culture: 'Testland' })));
      put('aic', `museums/aic/metadata/${n}.json`, JSON.stringify(made('aic', { ...c.aic, id: n })));
      const mia = made('mia', { ...c.mia, id: n, country: 'Testland' }); put('mia', `museums/mia/metadata/${n}.json`, JSON.stringify(mia));
      image('nga', `images/nga/${n}/x.jpg`);
      put('wellcome', `museums/wellcome/metadata/w${n}.json`, JSON.stringify(made('wellcome', { ...c.wellcome, id: `work${n}` }))); image('wellcome', `museums/wellcome/images/w${n}.jpg`, PDM);
    }
    const kinds = ['prophet', 'remains', 'dead'] as const;
    put('nga', 'datasets/nga/objects.csv', csv([
      ...kinds.map((k, i) => ({ ...made('nga', { ...HOLDERS.nga![k], objectid: 101 + i, displaydate: '', beginyear: '', endyear: '' }) })),
      made('nga', { objectid: 111, title: 'Voila mamzelle testville' }), made('nga', { objectid: 112, title: 'Testville rhubarb' }), made('nga', { objectid: 113, title: 'The Gate of Testville', provenancetext: 'Owner A.' })]), { kind: 'dataset-file' });
    for (const n of [111, 112, 113]) image('nga', `images/nga/${n}/x.jpg`);
    const line = (n: number, change: object) => { const f = made('smithsonian', change); f.content.descriptiveNonRepeating.record_ID = `nmah_${n}`; return JSON.stringify(f); };
    put('smithsonian', 'museums/smithsonian/nmah/records.jsonl', [...kinds.map((k, i) => line(101 + i, HOLDERS.smithsonian![k])), line(130, { date: [{ label: 'Date made', content: '1900' }, { label: 'date made', content: '1950' }] }), line(131, { date: [{ label: 'Date made', content: '1900' }, { label: 'date made', content: 'ca. 1900' }] })].join('\n'));
    put('smithsonian', 'museums/smithsonian/sil/records.jsonl', line(120, {}));
    put('penn-museum', 'museums/penn/penn-museum-testland.csv', csv([
      ...kinds.map((k, i) => made('penn-museum', { ...HOLDERS['penn-museum']![k], identifier: `9-${101 + i}` })),
      made('penn-museum', { identifier: '9-120', placeName: 'Testland,near Testville' }), made('penn-museum', { identifier: '9-121' })]), { kind: 'dataset-file', license: 'CC BY 4.0 (made-up)', license_class: 'cc-by' });

    // The licences and the holder's own word.
    file(201, { title: 'Made-up Bowl with a line for texts' }, { license: 'CC0 1.0 for texts; photographs © the artist' });
    file(202, { title: 'Made-up Bowl that the holder closes', isPublicDomain: false });
    file(203, { title: 'Made-up Bowl from a barred host' }, { source_url: '//ids.si.edu/x.jpg' });
    put('met', 'met-open-access/metadata/204.json', JSON.stringify({ ...json('met.json'), objectID: 204 }), { license: 'metadata: made-up open API (facts); image: not saved', license_class: 'read-only' });
    // The marks of the harvest.
    put('met', 'met-open-access/metadata/211.json', JSON.stringify({ ...json('met.json'), objectID: 211 }), { human_remains: true });
    put('met', 'met-open-access/metadata/212.json', JSON.stringify({ ...json('met.json'), objectID: 212 }), { image_withheld: 'depicts-prophet-or-companion' });
    put('met', 'met-open-access/metadata/213.json', JSON.stringify({ ...json('met.json'), objectID: 213 }), { image_withheld: 'at the request of a community' });
    put('met', 'met-open-access/metadata/214.json', JSON.stringify({ ...json('met.json'), objectID: 214 }), { sensitive: 'a secret object' });
    for (const n of [213, 214]) image('met', `met-open-access/images/${n}.jpg`);
    // Figures of saints; a thing made elsewhere; a highlight; a thing of the place that holds the town.
    file(221, { title: 'Plaque with the Head of a Saint' });
    file(222, { title: 'Made-up Bowl of another land', country: 'Otherland', city: '' });
    file(223, { title: 'Made-up Bowl that the holder shows first', isHighlight: true });
    const pair = made('mia', { id: 224, country: 'Testville, Testland', title: 'Made-up Cloth of the town' }); put('mia', 'museums/mia/metadata/224.json', JSON.stringify(pair));
    // Two coins of one mint and period; the second record file of a coin.
    for (const n of [231, 232]) put('berlin-muenzkabinett', `images/berlin-muenzkabinett/${n}/${n}.json`, JSON.stringify({ ...json('berlin-muenzkabinett.json'), ikmk_mds_id: String(n) }));
    put('berlin-muenzkabinett', 'images/berlin-muenzkabinett/233/233.jsonld', JSON.stringify({ ...json('berlin-muenzkabinett.json'), ikmk_mds_id: '233', mint: [{ country_name_en: 'Testland', mint_nomisma_id: 'x/233' }] }));
    // Wellcome: a phrase of not_the_country; a file without the number of the work.
    put('wellcome', 'museums/wellcome/metadata/w241.json', JSON.stringify(made('wellcome', { title: 'Testville rhubarb' }))); image('wellcome', 'museums/wellcome/images/w241.jpg', PDM);
    put('wellcome', 'museums/wellcome/metadata/w242.json', JSON.stringify(made('wellcome', { id: undefined, title: 'A gate' }))); image('wellcome', 'museums/wellcome/images/w242.jpg', PDM);
    file(243, { title: 'Made-up Bowl without a page', objectURL: '' }, false);
    file(244, { title: 'Made-up Bowl that was confiscated in 1914' }, false);
    file(245, { title: 'Made-up Bowl of a namesake', city: 'Testville, New York' }, false);
  }, settingsOf({ not_the_country: ['testville rhubarb'], coins_per_mint_and_period: 1, places: [
    { word: 'testville', name: 'Testville', id: 'Q90000001', line: 'wikidata/entities/test.jsonl' }, { word: 'testland', name: 'Testland', id: 'Q90000002', line: 'wikidata/entities/test.jsonl' }] }), { land: true });

  const run = m.ingest();
  const flags = (id: string): string[] | undefined => { const r = m.record(id); assert.ok(r, `${id} is missing\n${run.text.slice(-3000)}`); return r.flags; };
  const report = m.read('ingest/reports/objects.md');
  const object = (h: string, n: number) => `object/${{ met: `met-${n}`, cleveland: `cleveland-${n}`, rijksmuseum: `rijksmuseum-r-${n}`, 'berlin-muenzkabinett': `berlin-${n}`, princeton: `princeton-${n}`, walters: `walters-${n}`, aic: `aic-${n}`, mia: `mia-${n}`, smithsonian: `si-nmah-${n}`, 'penn-museum': `penn-9-${n}` }[h]}`;

  await t.test('a prophet and human remains: every holder of objects', () => {
    for (const h of Object.keys(HOLDERS).filter((x) => x !== 'nga' && x !== 'wellcome')) {
      assert.ok(flags(object(h, 101))?.includes('prophet-depiction'), `${h}: prophet`);
      if (h === 'penn-museum') assert.ok(!m.record(object(h, 102)), 'Penn: not imported'); else assert.ok(flags(object(h, 102))?.includes('human-remains'), `${h}: remains`);
    }
  });
  await t.test('their pictures: none of a prophet has a file, none of remains is without its flag, none of the modern dead has a record', () => {
    for (const p of ['met-%', 'cleveland-%', 'berlin-%-vs', 'princeton-%', 'nga-%', 'wellcome-w%']) {
      const id = (n: number) => `media/${p.replace('%', String(n))}`;
      assert.ok(flags(id(101))?.includes('prophet-depiction') && !m.record(id(101))!.file, id(101));
      assert.ok(flags(id(102))?.includes('human-remains'), id(102));
      assert.ok(!m.record(id(103)), id(103));
    }
    assert.match(report, /pictures left out: modern dead, wounded or detained \(1\)/);
  });
  await t.test('licences: the stricter holds', () => {
    for (const n of [201, 202, 203]) assert.ok(m.record(`object/met-${n}`) && !m.record(`media/met-${n}`), String(n));
    assert.match(report, /`media\/met-202`: isPublicDomain: false/);
    assert.match(report, /pictures refused by the licence: 1/);
    assert.ok(!m.record('object/met-204'), 'a record file that may not be copied');
    assert.match(report, /records whose licence line stops them[^]*?met-open-access\/metadata\/204\.json/, 'the importer holds it before the gate');
  });
  await t.test('marks of the harvest: a reason that nobody knows holds the picture back', () => {
    assert.deepEqual([211, 212, 213, 214].map((n) => flags(`object/met-${n}`)), [['human-remains'], ['prophet-depiction'], ['image-withheld'], ['image-withheld']]);
    const state = (n: number) => pictureRule([m.record(`object/met-${n}`), m.record(`media/met-${n}`)] as Rec[]).of(`media/met-${n}`).state;
    assert.deepEqual([state(213), state(214)], ['waiting', 'waiting']);
  });
  await t.test('a saint: the thing has no flag, and its picture waits', () => {
    assert.deepEqual([flags('object/met-221'), flags('media/met-221')], [undefined, ['image-withheld']]);
    assert.equal(pictureRule([m.record('object/met-221'), m.record('media/met-221')] as Rec[]).of('media/met-221').state, 'waiting');
  });
  await t.test('views: with a tie to the country alone', () => {
    for (const id of ['met-222', 'nga-111', 'nga-112', 'wellcome-w241']) assert.ok(!m.record(`media/${id}`), id);
    const seen = m.record('media/nga-113')!;
    assert.deepEqual([seen.page, seen.facts!.some((f) => f.k === 'provenance' && f.v === 'Owner A.')], ['https://www.nga.gov/collection/art-object-page.113.html', true]);
  });
  await t.test('pages: no machine address as the page of the holder', () => {
    assert.ok(!m.record('media/wellcome-w242'), 'a picture needs a page');
    assert.equal(m.record('object/aic-101')!.src[0]!.url, 'https://www.artic.edu/artworks/101');
    assert.equal(m.record('object/met-243')!.src[0]!.url, 'https://example.org/met-open-access/metadata/243.json', 'the source of the data');
  });
  await t.test('what is read at all: units, record files, coins, places near a town', () => {
    for (const id of ['object/si-nmah-120', 'object/berlin-233', 'object/penn-9-120']) assert.ok(!m.record(id), id);
    assert.ok(m.record('object/penn-9-121'));
    assert.equal([231, 232].filter((n) => m.record(`object/berlin-${n}`)).length, 1);
    assert.ok((m.record('object/met-223')!.imp ?? 3) < (m.record('object/met-243')!.imp ?? 3), 'a thing that the holder shows first');
    assert.deepEqual(m.record('object/mia-224')!.rel![0], ['from_place', 'place/testville', { s: 0 }]);
  });
  await t.test('several dates that do not agree make no date', () => {
    assert.deepEqual([m.record('object/si-nmah-130')!.start, m.record('object/si-nmah-130')!.end], [undefined, undefined]);
    assert.ok(m.record('object/si-nmah-130')!.facts!.some((f) => f.v === '1900; 1950'));
    assert.equal(m.record('object/si-nmah-131')!.start!.y, 1900);
  });
  await t.test('a town beside unknown words is reported', () => {
    assert.match(report, /places not joined, because a word beside them is not understood[^\n]* \(\d+\)/);
    assert.ok(!m.record('object/met-245')!.rel!.some((e) => e[0] !== 'held_by'));
  });
  await t.test('a word of a taking is reported', () => assert.match(report, /met 244: "confiscated"/));

  await t.test('a file that is away keeps its record, and a holder that is turned off loses its own', () => {
    m.publish();
    rmSync(join(m.raw, 'met-open-access/metadata/243.json'));
    const s = m.json<Record<string, unknown>>('ingest/objects.json');
    m.write('ingest/objects.json', { ...s, holders: (s.holders as string[]).filter((h) => h !== 'walters') });
    const second = m.ingest(['--on', '2026-12-28']);
    assert.ok(m.record('object/met-243'), second.text.slice(-3000));
    assert.ok(!m.record('object/walters-101') && !m.record('object/walters-102'), second.text.slice(-3000));
  });
});
