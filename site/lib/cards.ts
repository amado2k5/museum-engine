// The preview card: the picture that a chat, a feed or a search result shows when somebody sends a link to a page. It is
// a JPEG of 1200 × 630, because many of these programs show no AVIF (Morocco D36). tools/media/share.ts makes the cards;
// the head of a page names them. Both ask here which records have one.
import { guarded, neverShown, picturesOf } from './labels.ts';
import type { R, Store } from './store.ts';

export const CARD_SIZE = { width: 1200, height: 630 } as const;
/** The card of every page that has none of its own. The museum draws it. */
export const MUSEUM_CARD = '/share.jpg';

/**
 * The address of the card of a record, or nothing. A person who is never shown, a record that is or shows human
 * remains, and a record whose lead picture stands behind a notice have no card: nobody chose to see it in a chat.
 */
export function cardOf(store: Pick<Store, 'byId'>, r: Pick<R, 'id' | 'flags' | 'img'>): string | undefined {
  if (neverShown(r) || guarded(r)) return undefined;
  const first = picturesOf(r)[0];
  const m = first ? store.byId.get(first) : undefined;
  return m?.file && !guarded(m) ? `/media/cards/${r.id}.jpg` : undefined;
}
