import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { nanoid } from 'nanoid';
import { config } from '../config.js';
import type { DB } from '../db/connection.js';

interface ImageRow {
  id: string;
  mime: string;
}

/** Resolve the on-disk image directory (defaults next to the SQLite db). */
export function imageDir(): string {
  if (config.IMAGE_DIR) return resolve(config.IMAGE_DIR);
  return resolve(dirname(config.DATABASE_PATH), 'images');
}

function imagePath(id: string): string {
  return resolve(imageDir(), id);
}

/**
 * Persist an image to disk + DB, deduplicated by sha256. If an identical image
 * already exists (and its file is still present), returns the existing id and
 * writes nothing new.
 */
export function saveImage(db: DB, buf: Buffer, mime: string): { id: string } {
  const sha256 = createHash('sha256').update(buf).digest('hex');

  const existing = db
    .prepare('SELECT id FROM images WHERE sha256 = ? LIMIT 1')
    .get(sha256) as { id: string } | undefined;
  if (existing && existsSync(imagePath(existing.id))) {
    return { id: existing.id };
  }

  const dir = imageDir();
  mkdirSync(dir, { recursive: true });

  const id = nanoid(16);
  writeFileSync(imagePath(id), buf);
  db.prepare(
    'INSERT INTO images (id, sha256, mime, byte_size) VALUES (?, ?, ?, ?)',
  ).run(id, sha256, mime, buf.byteLength);

  return { id };
}

/** Look up an image's on-disk path + mime, or null if unknown / file missing. */
export function loadImage(db: DB, id: string): { path: string; mime: string } | null {
  const row = db.prepare('SELECT id, mime FROM images WHERE id = ?').get(id) as
    | ImageRow
    | undefined;
  if (!row) return null;
  const path = imagePath(row.id);
  if (!existsSync(path)) return null;
  return { path, mime: row.mime };
}
