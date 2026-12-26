// The records of the museum, for the question which media files may go to the bucket (tools/media/lib/withheld.ts, `uploadRule`). The checks ask the same before;
// this is the last look, at the moment of the upload, and it does not trust that a check ran.
import { readReviews } from '../../check/depiction.ts';
import { records } from '../../check/lib.ts';
import { readLinks } from '../../ingest/lib/pictures.ts';
import type { Rec } from '../../ingest/lib/types.ts';
import { schema } from '../../lib/schema.ts';
import { unreadRecords } from '../../media/lib/unread.ts';
import { uploadRule } from '../../media/lib/withheld.ts';
import { loadStories, storyRecord } from '../../../site/lib/story.ts';

/** Returns the reason why a key of the media index may not be uploaded, or nothing. Reads data/, derived/pictures/ and the stories of the museum. */
export function readUploadRule(): (key: string) => string | undefined {
  const links = new Map<string, string[]>();
  for (const l of readLinks()) links.set(l.id, [...(links.get(l.id) ?? []), ...l.img]);
  const all: Rec[] = [];
  for (const { rec } of records()) {
    const more = links.get(rec.id);
    all.push(more ? { ...rec, img: [...new Set([...(rec.img ?? []), ...more])] } : rec);
  }
  for (const s of loadStories()) all.push(storyRecord(s, () => true) as unknown as Rec);
  return uploadRule(all, schema('licences').classes as Record<string, { copy?: boolean }>, new Set(readReviews().entries.map((e) => e.id)), unreadRecords());
}
