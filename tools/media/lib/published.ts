// Which files a media record publishes. Pure functions: no file access.
import type { Rec } from '../../ingest/lib/types.ts';
import { keysOf } from './widths.ts';

/** True for a picture that must never be made, packed or shown. */
export function isHidden(rec: Pick<Rec, 'flags'>): boolean {
  return Boolean(rec.flags?.includes('prophet-depiction'));
}

/**
 * True for a record whose pictures wait for a review: it shows or is human remains, or islam.museum withholds its pictures,
 * and nobody has looked yet (`x.reviewed`, written from the list `seen` of schema/media-review/). Until then no file of the
 * picture is made, packed, uploaded or shown.
 */
export function waitsForReview(rec: Pick<Rec, 'flags' | 'x'>): boolean {
  const mark = (rec.x as { reviewed?: { by?: string; at?: string } } | undefined)?.reviewed;
  return Boolean(rec.flags?.some((f) => f === 'human-remains' || f === 'image-withheld')) && !(mark?.by && mark.at);
}

/** The base of a media record's picture: from its file, or, for a hidden picture, from `x.base`. */
export function baseOf(rec: Pick<Rec, 'file' | 'x'>): string | undefined {
  const x = (rec.x as { base?: unknown } | undefined)?.base;
  return rec.file?.base ?? (typeof x === 'string' ? x : undefined);
}

/** The kinds of media record that open, turn or play, and the one type of file that each may have. */
export const PLAY_TYPES: Readonly<Record<string, string>> = { model: '.glb', film: '.mp4', sound: '.m4a' };

/**
 * The name of a record's original in the probe index. Most pictures are published under the name that the harvest
 * gives them. A plate is published under the number of its library, and `x.original` names the harvested file.
 */
export function originalOf(rec: Pick<Rec, 'file' | 'x'>): string | undefined {
  const x = (rec.x as { original?: unknown } | undefined)?.original;
  return typeof x === 'string' ? x : rec.file?.base;
}

/**
 * The key of the preview card of a record (`cards/person/<slug>.jpg`, tools/media/share.ts), or nothing. `lead` is the
 * media record of its first picture. A record under a caution has none (`underCaution`): its page takes the card of the museum.
 */
export function cardKey(rec: Pick<Rec, 'id' | 'flags' | 'x'>, lead: Pick<Rec, 'file' | 'flags' | 'x'> | undefined): string | undefined {
  return lead?.file?.base && !underCaution(rec) && !underCaution(lead) ? `cards/${rec.id}.jpg` : undefined;
}
/** The flags of a record or a picture that no card shows. */
const CLOSED: readonly string[] = ['prophet-depiction', 'no-depiction', 'human-remains', 'image-withheld', 'contested'];
/**
 * True for a record or a picture that no preview card shows, because nobody chose to see it in a chat: a person who is never
 * shown, human remains, a picture behind a notice, a contested subject, and every record under an editorial frame (`x.frame`,
 * the slug of the frame; docs/engineering/08-editorial-method.md, section 7).
 */
export function underCaution(rec: Pick<Rec, 'flags' | 'x'>): boolean {
  return Boolean((rec.x as { frame?: unknown } | undefined)?.frame) || Boolean(rec.flags?.some((f) => CLOSED.includes(f)));
}

/**
 * The keys of the files that a media record publishes: one for each width of its picture, the veil for human
 * remains, and the model, film or sound itself. A hidden picture publishes nothing.
 */
export function publishedKeys(rec: Pick<Rec, 'file' | 'play' | 'flags' | 'x'>): string[] {
  if (isHidden(rec) || waitsForReview(rec)) return [];
  const keys = rec.file
    ? keysOf({ base: rec.file.base, w: rec.file.w ?? [], fmt: rec.file.fmt }, Boolean(rec.flags?.includes('human-remains')))
    : [];
  if (rec.play) keys.push(rec.play.key);
  return keys;
}

/** True when a key of the index belongs to the picture with this base: `met/5-960.avif` belongs to `met/5`. */
export function keyOfBase(key: string, base: string): boolean {
  return key.startsWith(base + '-') && /^(?:\d+|veil)\.[a-z0-9]+$/.test(key.slice(base.length + 1));
}

/** The base of a key: `met/546454-960.avif` gives `met/546454`. The key of a card has no base: it belongs to a record. */
export function baseOfKey(key: string): string {
  return key.replace(/-(?:\d+|veil)\.[a-z0-9]+$/, '');
}
