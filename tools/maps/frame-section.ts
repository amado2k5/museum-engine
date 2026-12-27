// The section of the museum's frames that allows an overlay: "05-editorial-frames.md, section 2, The Golan" (contracts/maps.md, section 5).
// The section must be there, and the row of its table when one is named. build-geo.py asks the same.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const FRAMES_FILE = 'docs/engineering/05-editorial-frames.md';
const FORM = /^(?:(?:docs\/engineering\/)?05-editorial-frames\.md, )?section (\d+(?:\.\d+)?)(?:, (.+))?$/;

/** Why the "frame" of an overlay is no section of the museum's frames, or undefined. */
export function frameFault(root: string, frame: string): string | undefined {
  const m = FORM.exec(frame);
  if (!m) return `has the frame "${frame}", and a frame is "05-editorial-frames.md, section 2", with the name of a row of its table when one is meant`;
  const file = join(root, FRAMES_FILE);
  if (!existsSync(file)) return `names a section of ${FRAMES_FILE}, and the museum has no such file`;
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  const from = lines.findIndex((l) => /^#{2,4} /.test(l) && l.replace(/^#+ /, '').split(' ')[0]!.replace(/\.$/, '') === m[1]);
  if (from < 0) return `names section ${m[1]} of ${FRAMES_FILE}, and there is none`;
  const depth = /^#+/.exec(lines[from]!)![0].length;
  const next = lines.findIndex((l, i) => i > from && /^#+ /.test(l) && /^#+/.exec(l)![0].length <= depth);
  const rows = lines.slice(from + 1, next < 0 ? undefined : next).filter((l) => l.startsWith('|')).map((l) => l.split('|')[1]!.replace(/[*_`]/g, '').trim());
  return m[2] === undefined || rows.includes(m[2]) ? undefined : `names the row "${m[2]}" of section ${m[1]} of ${FRAMES_FILE}, and no table there has it`;
}
