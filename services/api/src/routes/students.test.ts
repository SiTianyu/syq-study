import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { openInMemory, type DB } from '../db/connection.js';
import { buildServer } from '../server.js';

let db: DB;
let app: FastifyInstance;

beforeEach(async () => {
  db = openInMemory();
  app = await buildServer({ db });
});

afterEach(async () => {
  await app.close();
});

describe('GET /api/students/current', () => {
  it('creates the fixed student on first call and reuses it afterwards', async () => {
    const first = (await app.inject({ method: 'GET', url: '/api/students/current' })).json();
    const second = (await app.inject({ method: 'GET', url: '/api/students/current' })).json();

    expect(first.name).toBe('司越齐');
    expect(second.id).toBe(first.id);
    expect(db.prepare('SELECT COUNT(*) AS n FROM students').get()).toEqual({ n: 1 });
  });

  it('returns an existing 司越齐 row instead of creating another', async () => {
    db.prepare(`INSERT INTO students (id, name, age, grade, term) VALUES ('old', '司越齐', 7, 2, 'second')`).run();
    const res = (await app.inject({ method: 'GET', url: '/api/students/current' })).json();
    expect(res).toMatchObject({ id: 'old', grade: 2, term: 'second' });
  });

  it('no longer exposes student creation', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/students', payload: { name: 'x', age: 6, grade: 1, term: 'first' } });
    expect(res.statusCode).toBe(404);
  });
});
