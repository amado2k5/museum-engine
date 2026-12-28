// The reasons of the public domain of Wikimedia Commons, and the statement of a public institution (contracts/commons.md, section 4, rules 2 and 4).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { commonsLicence, creditLine, type Sidecar } from '../tools/ingest/lib/commons-media.ts';
import { classOfLine, mayCopy } from '../tools/ingest/lib/licence-class.ts';
import { harvestStarted, institutionReason, INSTITUTIONS, PD_REASONS, pdGroup, pdReason, statedYear, templateNames, unknownReasons } from '../tools/ingest/lib/pd-reason.ts';
import { heldMark, photographLicence, photographSidecar, thingAlone, type PhotographLicence } from '../tools/ingest/lib/photograph.ts';

const blocks = [...readFileSync(join(import.meta.dirname, '..', 'contracts', 'commons.md'), 'utf8').matchAll(/```json\n([\s\S]*?)```/g)].flatMap((m) => { try { return [JSON.parse(m[1]!) as Record<string, unknown>]; } catch { return []; } });
test('the two lists are those of the contract, name for name', () => {
  assert.deepEqual(PD_REASONS, blocks.find((b) => 'died_100' in b));
  assert.deepEqual(INSTITUTIONS, blocks.find((b) => 'public' in b && 'private' in b));
});

for (const [names, reason, words] of [
  [['PD-old-100-expired'], 'died_100', 1], [['Author died more than 100 years ago public domain images'], 'died_100', 1], [['PD-old-70-expired'], 'age_and_us', 1],
  [['PD-old-70', 'PD US expired'], 'age_and_us', 2], [['PD-self'], 'released', 1], [['CC-Zero'], 'released', 1], [['PD US Marines'], 'government', 1],
] as const) test(`${names.join(' and ')}: copied, ${reason}`, () => {
  const found = pdReason(['Istanbul', ...names, 'CC-PD-Mark']);
  assert.equal(found?.reason, reason);
  assert.deepEqual(found!.words, [...names]);
  assert.equal(found!.words.length, words);
});
for (const [names, group] of [
  [['Author died more than 70 years ago public domain images'], 'age'], [['PD US expired'], 'us'], [['PD-Art (PD-old)'], 'old'], [['PD Old'], 'old'], [['PD France'], 'one-law'], [['PD-Ottoman'], 'one-law'], [['Istanbul'], 'none'], [['pd-old-100-expired'], undefined],
] as const) test(`${names.join(' and ')} alone: not copied${group ? `, ${group}` : ''}`, () => {
  assert.equal(pdReason(names), undefined);
  if (group) assert.equal(pdGroup(names), group);
});
test('CC-PD-Mark is a mark and no reason', () => assert.equal(pdReason(['CC-PD-Mark']), undefined));

test('templates: a list, a text with strokes, sub-pages, underscores and the first letter', () => {
  assert.deepEqual(templateNames(['Box-shadow', 'PD-Layout', 'PD-old-100-expired/en', 'PD-old-100-expired']), ['Box-shadow', 'PD-Layout', 'PD-old-100-expired']);
  assert.deepEqual(templateNames('Box-shadow|PD-old-100-expired/en|PD-old-100-expired'), ['Box-shadow', 'PD-old-100-expired']);
  assert.deepEqual(templateNames(['pD-old_100']), ['PD-old 100']);
  assert.deepEqual(templateNames(undefined), []);
  assert.deepEqual(pdReason(templateNames(['PD-old-100-expired/en'])), undefined);
  assert.deepEqual(pdReason(templateNames(['Box-shadow', 'PD-Layout', 'PD-old-100-expired', 'PD-old-100-expired/en'])), pdReason(['PD-old-100-expired']));
});
test('an unknown name that begins with PD- opens nothing and is counted; a helper is not', () => {
  assert.equal(pdReason(['PD-Atlantis']), undefined);
  assert.deepEqual(unknownReasons(['PD-Atlantis', 'Box-shadow', 'PD-Layout', 'PD-old-text', 'PD-old-100-expired']), ['PD-Atlantis']);
});
test('the harvest has started: any state of the row but NOT STARTED', () => {
  const table = '| Country | State |\n|---|---|\n| turkey | GROWING | x |\n| **yemen** | NOT STARTED | x |\n| iraq | FINAL | x |';
  assert.deepEqual(['turkey', 'yemen', 'iraq', 'mali'].map((c) => harvestStarted(table, c)), [true, false, true, false]);
  assert.equal(harvestStarted(undefined, 'turkey'), false);
});

const line = (license: string, license_class = 'pd') => ({ license, license_class });
const named = pdReason(['PD-self'])!;
test('the reader: a bare "Public domain" is copied with a reason and refused without one', () => {
  assert.equal(mayCopy(classOfLine(line('Public domain')), 'picture'), false);
  assert.equal(classOfLine(line('Public domain')).sort, 'public domain without a reason');
  assert.equal(mayCopy(classOfLine(line('Public domain'), undefined, undefined, named), 'picture'), true);
});
test('the reader: a reason opens the class pd alone, and no statement that closes the work', () => {
  for (const l of [line('All rights reserved'), line('No restrictions'), line('CC BY-NC 4.0', 'cc-by'), line('Public domain', 'other')]) assert.equal(mayCopy(classOfLine(l, undefined, undefined, named), 'picture'), false, JSON.stringify(l));
});

const FLICKR = 'https://www.flickr.com/commons/usage/';
const loc = (more: Partial<Sidecar> = {}): Sidecar => ({ title: 'File:A view.jpg', pageid: 1, license: 'No restrictions', license_url: FLICKR, artist: 'The Library of Congress', date: '1890-01-01 00:00', categories: "Istanbul|Files from Flickr's 'The Commons'", ...more }) as Sidecar;
const account = (name: string, more: Partial<Sidecar> = {}) => loc({ artist: 'A. Photographer', credit: `https://www.flickr.com/photos/${name}/123/`, ...more });
test('No restrictions, the Library of Congress, 1890: copied, and the credit line names the institution', () => {
  const by = institutionReason(loc());
  assert.deepEqual(by, { name: 'the Library of Congress' });
  assert.match(creditLine(loc(), 'the Library of Congress'), /by the statement of the Library of Congress/);
  const lic = commonsLicence(loc(), undefined, 'the Library of Congress');
  assert.deepEqual([lic.cls, lic.copy], ['pd', true]);
  assert.equal(commonsLicence(loc()).copy, false);
});
for (const [what, s, want] of [
  ['1930', loc({ date: '1930' }), 'date'], ['between 1925 and 1935', loc({ date: 'between 1925 and 1935' }), 'date'], ['no date', loc({ date: undefined }), 'date'], ['Taken in 1915', loc({ date: 'Taken in 1915' }), 'date'],
  ['without the category of the programme', loc({ categories: 'Istanbul' }), 'institution'], ['the account of the Internet Archive', account('internetarchivebookimages', { date: '1885' }), 'institution'],
  ['a scan of 2014 with a category of 1915', account('statelibraryofnsw', { date: '2014-02-25 10:00:54', categories: "1915 in Turkey|Files from Flickr's 'The Commons'" }), 'date'],
  ['the account of SALT', account('saltonline', { date: '1921' }), 'private'],
  ['the Brooklyn Museum', loc({ license_url: '', artist: 'x', date: '1903', categories: 'Media contributed by the Brooklyn Museum', credit: 'Brooklyn Museum' }), 'private'],
] as const) test(`No restrictions, ${what}: out, ${want}`, () => { const by = institutionReason(s); assert.equal('out' in by && by.out, want); });
test('No restrictions, between circa 1860 and circa 1880: copied', () => assert.deepEqual(institutionReason(loc({ date: 'between circa 1860 and circa 1880date QS:P,+1860' })), { name: 'the Library of Congress' }));
test('No restrictions, the account of an institution and the name of a photographer: copied', () => assert.deepEqual(institutionReason(account('statelibraryofnsw', { date: '1915' })), { name: 'the State Library of New South Wales' }));
test('a stated year is the whole text, or none', () => assert.deepEqual(['1915', '1915-04-25', 'circa 1915', '1915 or 1916', 'between 1880 and 1860'].map((d) => statedYear(d)), [1915, 1915, undefined, undefined, undefined]));

// ── Repairs after the second reader of E-14: the rights of the photograph beside those of the thing in it. ─────────

const IGO = { cls: 'cc-by-sa', version: '3.0', name: 'CC BY-SA 3.0 IGO', url: 'https://creativecommons.org/licenses/by-sa/3.0/igo/', words: ['CC-BY-SA-3.0-IGO'] } as PhotographLicence;
test('the licence of the photograph: a CC or CC0 name is read, and the strictest that can be copied wins', () => {
  assert.deepEqual(photographLicence(['PD-old-100-expired', 'CC-BY-SA-3.0-IGO']), IGO);
  assert.deepEqual((photographLicence(['Cc-by-4.0', 'Cc-by-sa-3.0']) as PhotographLicence).cls, 'cc-by-sa');
  assert.deepEqual((photographLicence(['Cc-by-sa-3.0,2.5,2.0,1.0']) as PhotographLicence).version, '3.0');
  assert.deepEqual(photographLicence(['PD-old-100-expired', 'Box-shadow']), undefined);
  assert.deepEqual(photographLicence(['GFDL']), { hold: 'GFDL' });
  assert.deepEqual((photographLicence(['Cc-by-sa-3.0-migrated']) as PhotographLicence).name, 'CC BY-SA 3.0');
  assert.deepEqual(photographLicence(['CC-BY-SA']), { hold: 'CC-BY-SA' }, 'a licence without a version opens nothing');
});
test('two licences: the file keeps the licence of the photograph and names its maker', () => {
  const s = { title: 'File:Test carpet.jpg', license: 'Public domain', artist: 'Unknown author', credit: 'Photograph by A. Photographer from the Test Museum', date: '2010', categories: 'Carpets in Testland' } as Sidecar;
  const file = photographSidecar(s, IGO, ['Self-published work']);
  assert.equal(file?.license, 'CC BY-SA 3.0 IGO');
  assert.equal(file?.photographer, 'A. Photographer');
  assert.match(creditLine(file!), /photograph: A\. Photographer/);
  assert.equal(photographSidecar({ ...s, credit: 'Own work' }, IGO, []), undefined, 'no maker is named');
  assert.equal(photographSidecar({ ...s, credit: 'The Test Museum' }, IGO, [])?.photographer, 'The Test Museum', 'a named holder can be credited');
  assert.equal(photographSidecar(s, { ...IGO, cls: 'cc0', name: 'CC0' }, [])?.license, 'CC0', 'CC0 asks for no name');
});
test('a reason that speaks only of the object is held: a coin, a carpet and a building, but not a scan of a flat work', () => {
  const names = ['PD-old-100-expired'];
  const at = (title: string, categories = '', date = '2010') => ({ title, artist: 'Unknown author', credit: 'A museum', date, categories } as Sidecar);
  assert.equal(thingAlone(at('File:Gold coin of Testland.jpg', 'Coins of Testland'), names), 'coin');
  assert.equal(thingAlone(at('File:Test carpet.jpg', 'Carpets in Testland'), names), 'carpet');
  assert.equal(thingAlone(at('File:Test mosque in 2010.jpg', 'Mosques in Testland'), names), 'mosque');
  assert.equal(thingAlone(at('File:Test painting.jpg', 'Paintings of Testland'), names), undefined, 'the picture itself is the work');
  assert.equal(thingAlone(at('File:Gold coin of Testland.jpg', 'Coins of Testland'), [...names, 'PD-Art (PD-old-100-expired)']), undefined, 'Commons marks it flat');
  assert.equal(thingAlone(at('File:Test mosque in 1880.jpg', 'Mosques in Testland', '1880'), names), undefined, 'an old photograph is the work');
});
test('a running deletion request, a disputed licence and missing permission are held', () => {
  assert.deepEqual(heldMark(['Deletion requests October 2026'], []), { group: 'disputed', word: 'Deletion requests October 2026' });
  assert.deepEqual(heldMark(['Items with disputed copyright'], []), { group: 'disputed', word: 'Items with disputed copyright' });
  assert.deepEqual(heldMark([], ['Delete']), { group: 'disputed', word: 'Delete' });
  assert.deepEqual(heldMark([], ['Wrong license']), { group: 'disputed', word: 'Wrong license' });
  assert.deepEqual(heldMark([], ['No permission since']), { group: 'disputed', word: 'No permission since' });
  assert.equal(heldMark(['Testland photographs'], ['Information']), undefined);
});
