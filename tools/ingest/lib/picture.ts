// What every importer of pictures shares (contracts/objects.md, section 7): the holders whose pictures are never copied, the size and the
// file of a picture, its credit, the fact of its licence and its text. It knows nothing of objects: the family `commons` uses it too.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { baseOfMediaId } from '../../check/media-review.ts';
import { ENGINE } from '../../lib/paths.ts';
import { schema } from '../../lib/schema.ts';
import { FORMAT } from '../../media/lib/format.ts';
import { MIN_SIDE } from '../../media/lib/probe.ts';
import { widthsFor } from '../../media/lib/widths.ts';
import type { ManifestLine } from './manifest.ts';
import type { Rec } from './types.ts';

export type BarredRow = { source?: string; hosts: string[]; why: string };
export const NO_PICTURES_FILE = 'schema/no-pictures-from.json';
let barred: BarredRow[] | undefined;
/** The engine's own list: a museum has no file of this name and cannot change it. */
export function noPicturesFrom(): BarredRow[] {
  return barred ??= (JSON.parse(readFileSync(join(ENGINE, NO_PICTURES_FILE), 'utf8')) as { no_pictures_from: BarredRow[] }).no_pictures_from;
}

/** A host of the list covers its subdomains; one that begins with `www.` covers itself alone. */
const covers = (listed: string, host: string): boolean => host === listed || (!listed.startsWith('www.') && host.endsWith(`.${listed}`));

/** Whether no picture of this line is copied: by its `source`, or by the host of its `source_url`. */
export function pictureBarred(line: Pick<ManifestLine, 'source' | 'source_url'>, rows: readonly BarredRow[] = noPicturesFrom()): boolean {
  const host = URL.canParse(line.source_url) ? new URL(line.source_url).hostname.replace(/\.$/, '') : '';
  return rows.some((r) => r.source === line.source || (host !== '' && r.hosts.some((h) => covers(h, host))));
}

export type Read = { file: NonNullable<Rec['file']> } | { why: string };
/** The file of the record of a picture from the bytes of the original: turned when the orientation is 5 or more. */
export async function pictureFile(id: string, bytes: Buffer): Promise<Read> {
  const m = await sharp(bytes).metadata().catch(() => undefined);
  if (!m?.width || !m.height) return { why: 'is no picture that can be read' };
  const [ow, oh] = (m.orientation ?? 1) >= 5 ? [m.height, m.width] : [m.width, m.height];
  if (Math.max(ow, oh) < MIN_SIDE) return { why: `has ${ow} × ${oh} pixels; the longer side needs ${MIN_SIDE}` };
  return { file: { base: baseOfMediaId(id), w: widthsFor(ow), ow, oh, fmt: FORMAT } };
}

const parts = (of: readonly (string | undefined)[]): string => of.filter(Boolean).join(', ');

/** The credit of a picture: that of its manifest line, word for word, when it has one; else the holder, its credit line and its number. */
export function pictureCredit(line: Pick<ManifestLine, 'credit'>, holder: { label?: string; creditLine?: string; accession?: string; photographer?: string }): string {
  return line.credit ?? parts([holder.label, holder.creditLine, holder.accession, holder.photographer && `photograph: ${holder.photographer}`]);
}

/** The fact of the licence: "CC0 1.0", "CC BY 4.0". */
export function licenceFact(cls: string, version?: string): { k: 'licence'; v: string; s: 0 } {
  const label = (schema('licences').classes as Record<string, { label: string }>)[cls]?.label ?? cls;
  return { k: 'licence', v: version && cls.startsWith('cc-by') ? `${label} ${version}` : label, s: 0 };
}

/** The text for people who do not see the picture: what the thing is, its place and its date in the holder's words. It says nothing of what the picture shows. */
export const pictureText = (label: string, place?: string, date?: string): string => parts([label, place, date]);
