// The words of the Dutch of the Rijksmuseum and of the German of Berlin, which the engine's English and French lists do not read
// (contracts/objects.md, section 8). Whole words, any capitals. They over-count on purpose: a wrong flag costs one look, a missing flag
// costs a published picture. Pure.
import { wordPattern } from './commons-places.ts';

const REMAINS = wordPattern(['schedel', 'skelet', 'mummie', 'lijk', 'lijken', 'menselijke resten', 'schädel', 'skelett', 'mumie', 'menschliche überreste']);
const PROPHETS = wordPattern(['profeet', 'mohammed', 'mohamed', 'mozes', 'abraham', 'noach', 'jona', 'jonas', 'jozef', 'david', 'salomo', 'christus', 'jezus', 'prophet', 'moses', 'noah', 'jesus']);
const DEAD = wordPattern(['gesneuvelde*', 'gesneuveld', 'gewonde*', 'gevangene*', 'krijgsgevangene*', 'gefallene*', 'verwundete*', 'gefangene*']);

/** The first word of each list that stands in one of the texts. */
export type Hits = { remains?: string; prophet?: string; dead?: string };
export function dutchGermanWords(...texts: (string | undefined)[]): Hits {
  const t = texts.filter(Boolean).join(' | ').normalize('NFC');
  const out: Hits = {};
  const [r, p, d] = [REMAINS.exec(t), PROPHETS.exec(t), DEAD.exec(t)];
  if (r) out.remains = r[0];
  if (p) out.prophet = p[0];
  if (d) out.dead = d[0];
  return out;
}
