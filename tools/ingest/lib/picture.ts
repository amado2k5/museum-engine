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

/** Every host that an address names: its own, and that of an address inside it (a copy in an archive of the web). Nothing when the address cannot be read. */
function hostsOf(address: unknown): string[] | undefined {
  if (typeof address !== 'string' || !address.trim()) return undefined;
  let text = address.trim();
  // "//ids.si.edu/x.jpg" and "ids.si.edu/x.jpg" name their host too.
  if (text.startsWith('//')) text = `https:${text}`; else if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = `https://${text}`;
  if (!URL.canParse(text)) return undefined;
  const url = new URL(text);
  const own = url.hostname.replace(/\.$/, '');
  if (!/^https?:$/.test(url.protocol) || !own.includes('.')) return undefined;
  let rest = `${url.pathname}${url.search}`;
  for (let i = 0; i < 2; i++) try { rest = decodeURIComponent(rest); } catch { break; }
  const inside = rest.toLowerCase().split(/[/?&=#\s]+/).map((x) => x.replace(/^[^@]*@/, '').replace(/:\d*$/, '').replace(/\.$/, '')).filter((x) => /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(x));
  return [own, ...inside];
}

/** Whether no picture of this line is copied: by its `source`, by a host of its `source_url`, or because that address cannot be read. */
export function pictureBarred(line: Pick<ManifestLine, 'source' | 'source_url'>, rows: readonly BarredRow[] = noPicturesFrom()): boolean {
  if (rows.some((r) => r.source === line.source)) return true;
  const hosts = hostsOf(line.source_url);
  return !hosts || hosts.some((host) => rows.some((r) => r.hosts.some((h) => covers(h, host))));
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
