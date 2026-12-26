// Every record of the museum, each with the shard group ("object/selected-first") that it stands in. A run of the importer
// works on it in memory, and `write` puts back the groups that changed. Only the gate has the key that writing needs.
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DATA } from '../../lib/paths.ts';
import { readJsonl, recordLine, writeShards } from './jsonl.ts';
import { classOf, type Rec } from './types.ts';

export class Shards {
  readonly recs = new Map<string, Rec>();
  private shard = new Map<string, string>();
  private touched = new Set<string>();

  static load(dir: string = DATA): Shards {
    const s = new Shards();
    if (!existsSync(dir)) return s;
    for (const cls of readdirSync(dir).sort()) {
      if (cls.startsWith('.')) continue;
      for (const f of readdirSync(join(dir, cls)).sort()) {
        const source = /^([^.].*)-\d\d\.jsonl$/.exec(f)?.[1];
        if (source) for (const r of readJsonl<Rec>(join(dir, cls, f))) { s.recs.set(r.id, r); s.shard.set(r.id, source); }
      }
    }
    return s;
  }

  shardOf(id: string): string | undefined { return this.shard.get(id); }
  ofShard(source: string): Rec[] { return [...this.recs.values()].filter((r) => this.shard.get(r.id) === source); }

  /** Puts a record in. It counts as a change only when its line differs. True: it does. */
  put(rec: Rec, source: string = this.shard.get(rec.id) ?? ''): boolean {
    if (!source) throw new Error(`${rec.id} has no shard`);
    const next = JSON.parse(recordLine(rec)) as Rec;
    const old = this.recs.get(rec.id);
    if (old && this.shard.get(rec.id) === source && JSON.stringify(old) === JSON.stringify(next)) return false;
    this.recs.set(rec.id, next);
    this.shard.set(rec.id, source);
    this.touched.add(`${classOf(rec.id)}/${source}`);
    return true;
  }

  drop(id: string): void {
    const source = this.shard.get(id);
    if (source === undefined) return;
    this.recs.delete(id);
    this.shard.delete(id);
    this.touched.add(`${classOf(id)}/${source}`);
  }

  /** Writes the groups that changed; a group without a record has no file. Returns their names. */
  write(key: symbol, dir: string = DATA): string[] {
    const groups = [...this.touched].sort();
    for (const g of groups) {
      const [cls, source] = [g.slice(0, g.indexOf('/')), g.slice(g.indexOf('/') + 1)];
      const recs = [...this.recs.values()].filter((r) => this.shard.get(r.id) === source && r.id.startsWith(`${cls}/`));
      if (recs.length) { writeShards(cls, source, recs, undefined, key); continue; }
      for (const f of readdirSync(join(dir, cls))) if (f.startsWith(`${source}-`) && /^-\d\d\.jsonl$/.test(f.slice(source.length))) rmSync(join(dir, cls, f));
    }
    this.touched.clear();
    return groups;
  }
}
