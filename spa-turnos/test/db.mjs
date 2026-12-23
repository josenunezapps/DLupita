import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
export function makeDB() {
  const db = new DatabaseSync(':memory:'); db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  class S { constructor(s, a = []) { this.s = s; this.a = a; } bind(...a) { return new S(this.s, a); }
    async first() { return db.prepare(this.s).get(...this.a) ?? null; } async all() { return { results: db.prepare(this.s).all(...this.a) }; } async run() { db.prepare(this.s).run(...this.a); return {}; } }
  return { raw: db, prepare: s => new S(s), async batch(l) { db.exec('BEGIN'); try { for (const x of l) db.prepare(x.s).run(...x.a); db.exec('COMMIT'); return []; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}
