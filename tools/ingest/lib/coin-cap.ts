// The cap on the coins of one cabinet (contracts/objects.md, section 11; the founder, 26 December 2026): at most 12 coins for each pair of
// mint and period of the museum. The order uses nothing but the number, the mint, the date and the count of pictures, so two runs on the
// same harvest give the same coins. Pure.
import type { Span } from './object-date.ts';

export const MAX_COINS = 12;
export type Coin = { number: string; mint: string; date: Span; pictures: number };
export type Capped = {
  /** The numbers of the coins that are imported. */
  chosen: Set<string>;
  /** How many coins are left out, by "<mint> | <period>". */
  beyond: Map<string, number>;
};

/** The setting `coins_per_mint_and_period`: a whole number from 1 to 12. A museum may lower it and never raise it. */
export function capOf(value: unknown): number {
  if (value === undefined) return MAX_COINS;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > MAX_COINS) throw new Error(`"coins_per_mint_and_period" of ingest/objects.json is a whole number from 1 to ${MAX_COINS}, not ${JSON.stringify(value)}`);
  return value;
}

/** `chapterOf`: the chapter of a year (`chapterForYear`). */
export function capCoins(coins: readonly Coin[], cap: unknown, chapterOf: (year: number) => { id: string } | undefined): Capped {
  const most = capOf(cap);
  const groups = new Map<string, Coin[]>();
  for (const c of coins) {
    const { start, end } = c.date;
    const year = start && end ? Math.floor((start.y + end.y) / 2) : (start ?? end)?.y;
    const period = (year === undefined ? undefined : chapterOf(year)?.id) ?? 'no date';
    const key = `${c.mint} | ${period}`;
    const of = groups.get(key);
    if (of) of.push(c); else groups.set(key, [c]);
  }
  const out: Capped = { chosen: new Set(), beyond: new Map() };
  for (const [key, of] of [...groups].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    // First those with both pictures, then the others; inside each part by the number, as a number, from the lowest up.
    const sorted = [...of].sort((a, b) => Number(b.pictures >= 2) - Number(a.pictures >= 2) || Number(a.number) - Number(b.number) || (a.number < b.number ? -1 : 1));
    for (const c of sorted.slice(0, most)) out.chosen.add(c.number);
    if (sorted.length > most) out.beyond.set(key, sorted.length - most);
  }
  return out;
}
