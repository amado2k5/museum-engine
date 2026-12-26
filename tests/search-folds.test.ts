// The folds of names. Each row of FOLDS is proved by a pair of spellings that are in real use: the pair is one name with
// the fold and two names without it. A museum selects its folds in schema/search-folds.json.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FOLDS, norm, skeleton, useRules, WORDS } from '../site/scripts/search-keys.js';

const plain = norm;
const PAIRS: Record<string, { by: (s: string) => string; pairs: [string, string][]; with?: string[] }> = {
  latin: { by: plain, pairs: [['Diyarbakır', 'Diyarbakir'], ['Đakovo', 'Dakovo'], ['Tromsø', 'Tromso']] },
  signs: { by: plain, pairs: [['Ṣanʿāʾ', 'Sana'], ["Ma'rib", 'Marib'], ['Ta’izz', 'Taizz']] },
  arabic: { by: plain, pairs: [['مكة', 'مكه'], ['مصطفى', 'مصطفي'], ['کراچی', 'كراچي']] },
  hebrew: { by: plain, pairs: [['ירושלים', 'ירושלימ']] },
  egyptological: { by: plain, pairs: [['ꜥnḫ', 'anh'], ['Rꜥ', 'Ra']] },
  'indonesian-old': { by: skeleton, pairs: [['soerabaja', 'surabaya'], ['djakarta', 'jakarta'], ['tjirebon', 'cirebon'], ['jogjakarta', 'yogyakarta']] },
  'french-dj': { by: skeleton, pairs: [['djelfa', 'jelfa'], ['tchad', 'chad']] },
  digraphs: { by: skeleton, pairs: [['khan', 'xan'], ['dhamar', 'damar']] },
  'jim-qaf': { by: skeleton, pairs: [['qasr', 'gasr'], ['girga', 'jirja']] },
  'z-s': { by: skeleton, pairs: [['tizi', 'tisi']] },
  'v-f': { by: skeleton, pairs: [['sivas', 'sifas']] },
  vowels: { by: skeleton, pairs: [['muhammad', 'mohamed'], ['oujda', 'wujda']] },
};

test('every fold has a pair here, and every pair a fold', () => assert.deepEqual(Object.keys(PAIRS).sort(), Object.keys(FOLDS).sort()));

for (const [id, { by, pairs }] of Object.entries(PAIRS)) {
  test(`the fold ${id}: two spellings are one name with it, and two without it`, () => {
    for (const [a, b] of pairs) {
      // Every other fold stays off, so the pair proves this fold alone.
      useRules({ folds: [id], words: [] });
      assert.ok(by(a), a);
      assert.equal(by(a), by(b), `${a} = ${b}`);
      useRules({ folds: [], words: [] });
      assert.notEqual(plain(a), plain(b), `${a} ≠ ${b} without the fold`);
      assert.equal(skeleton(a), '', 'a museum that selects no fold of sounds has no list of similar spellings');
    }
  });
}

test('a fold that is not selected does nothing: each museum keeps the letters that tell its names apart', () => {
  useRules({ folds: ['latin', 'indonesian-old'], words: ['en'] });
  assert.notEqual(skeleton('qasr'), skeleton('gasr'));
  useRules({ folds: ['latin', 'jim-qaf'], words: ['en'] });
  assert.notEqual(skeleton('soerabaja'), skeleton('surabaya'));
});

test('a fold, a list of words or a kind of word that the engine does not have stops the build', () => {
  assert.throws(() => useRules({ folds: ['no-such-fold'] }), /no-such-fold/);
  assert.throws(() => useRules({ words: ['xx'] }), /"xx"; the engine has: en, ar/);
  assert.throws(() => useRules({ own: { odd: 'x' } as never }), /the lists are/);
  assert.deepEqual(Object.keys(WORDS), ['en', 'ar']);
});
