// How one derived file is made from the bytes of an original. The derive tool (tools/media/derive.ts) and the tool of the looking copies (tools/media/look.ts) both use it, so
// that the copy a reader looked at is byte for byte the file that the museum shows: the hash of the one ("saw") is the hash of the other.
import { mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import sharp, { type Sharp } from 'sharp';
import { ENCODE, MAX_PIXELS } from './format.ts';

/**
 * `rotate()` applies the EXIF orientation. With no `keepMetadata`, sharp converts to sRGB through the embedded colour profile and writes no metadata. A transparent picture is put
 * on white: a plate must stay readable on the dark theme.
 */
export const openPicture = (input: Buffer): Sharp => sharp(input, { limitInputPixels: MAX_PIXELS }).rotate().flatten({ background: '#ffffff' });

/** Writes a file beside its place first, so that a run that is stopped leaves no half of one. Gives its size. */
export async function writePicture(pipeline: Sharp, file: string): Promise<number> {
  mkdirSync(dirname(file), { recursive: true });
  const part = file + '.part';
  const info = await pipeline.toFile(part);
  if (!info.size) { rmSync(part, { force: true }); throw new Error('the encoder wrote an empty file'); }
  renameSync(part, file);
  return info.size;
}
/** One width of a picture, never enlarged. */
export const writeWidth = (input: Buffer, width: number, file: string): Promise<number> => writePicture(openPicture(input).resize({ width, withoutEnlargement: true }).avif(ENCODE), file);
