import { resolve } from 'node:path';
import { config } from '../config.js';
import { applySchema, openDatabase, type DB } from './connection.js';
import { seedDatabase } from './seed.js';

/**
 * Drop every user table and recreate the schema from `schema.sql`.
 * Destructive — wipes all rows. Intended for the `reset` CLI only,
 * never exposed over HTTP.
 */
export function resetDatabase(db: DB): { dropped: number } {
  // Foreign keys must be toggled outside a transaction, and turned off so
  // DROP order across FK references doesn't matter.
  db.pragma('foreign_keys = OFF');

  const tables = db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`)
    .all() as Array<{ name: string }>;

  const drop = db.transaction(() => {
    for (const { name } of tables) {
      db.exec(`DROP TABLE IF EXISTS "${name}"`);
    }
  });
  drop();

  applySchema(db);
  db.pragma('foreign_keys = ON');

  return { dropped: tables.length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const reseed = process.argv.includes('--seed');
  const target = resolve(config.DATABASE_PATH);

  const db = openDatabase();
  const { dropped } = resetDatabase(db);
  console.log(`reset ${target} — dropped ${dropped} tables, schema recreated`);

  if (reseed) {
    const { chars, words } = seedDatabase(db);
    console.log(`reseeded ${chars} chars, ${words} words`);
  }

  db.close();
}
