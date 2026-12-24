import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { EnglishWord, WrongRecord } from '@syq/shared';
import { openInMemory, type DB } from '../db/connection.js';
import { buildServer } from '../server.js';

const STUDENT_ID = 'stu-test';

describe('english routes', () => {
  let app: FastifyInstance;
  let db: DB;

  beforeAll(async () => {
    db = openInMemory();
    db.prepare(
      'INSERT INTO students (id, name, age, grade, term) VALUES (?, ?, ?, ?, ?)',
    ).run(STUDENT_ID, '测试', 7, 1, 'first');
    app = await buildServer({ db });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    db.prepare("DELETE FROM wrong_records WHERE subject = 'english'").run();
  });

  const postResults = (results: unknown[]) =>
    app.inject({
      method: 'POST',
      url: '/api/english/results',
      payload: { studentId: STUDENT_ID, results },
    });

  const englishRecords = async () =>
    (
      await app.inject({
        method: 'GET',
        url: `/api/wrong-records?studentId=${STUDENT_ID}&subject=english`,
      })
    ).json() as WrongRecord[];

  it('seeds the 8 starter words and returns them for mode=all', async () => {
    expect(db.prepare('SELECT COUNT(*) AS n FROM english_words').get()).toEqual({ n: 8 });
    const res = await app.inject({
      method: 'GET',
      url: `/api/english/words?studentId=${STUDENT_ID}&mode=all&limit=8`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveLength(8);
  });

  it('records a miss, then bumps miss_count on a second miss', async () => {
    const miss = { wordId: 'en-ball', correct: false, givenMeaning: '汽车；轿车' };
    expect((await postResults([miss])).statusCode).toBe(204);

    const [rec] = await englishRecords();
    expect(rec).toMatchObject({
      subject: 'english',
      source: 'practice',
      questionType: 'word-match',
      charId: null,
      title: '单词消消乐：ball',
      prompt: 'ball',
      givenAnswer: '汽车；轿车',
      expectedAnswer: '球；舞会',
      missCount: 1,
    });

    await postResults([miss]);
    const records = await englishRecords();
    expect(records).toHaveLength(1);
    expect(records[0]!.missCount).toBe(2);
  });

  it('decrements miss_count on correct and resolves at 1', async () => {
    const miss = { wordId: 'en-car', correct: false, givenMeaning: '球；舞会' };
    await postResults([miss, miss]);
    await postResults([{ wordId: 'en-car', correct: true }]);
    expect((await englishRecords())[0]!.missCount).toBe(1);

    await postResults([{ wordId: 'en-car', correct: true }]);
    expect(await englishRecords()).toHaveLength(0);
    const row = db.prepare("SELECT resolved_at FROM wrong_records WHERE prompt = 'car'").get() as {
      resolved_at: string | null;
    };
    expect(row.resolved_at).not.toBeNull();
  });

  it('mode=review returns only words with unresolved misses', async () => {
    await postResults([{ wordId: 'en-doll', correct: false, givenMeaning: '汽车；轿车' }]);
    const res = await app.inject({
      method: 'GET',
      url: `/api/english/words?studentId=${STUDENT_ID}&mode=review`,
    });
    expect((res.json() as EnglishWord[]).map((w) => w.word)).toEqual(['doll']);
  });

  it('creates a word, rejects duplicates case-insensitively, and rejects empty fields', async () => {
    const post = (payload: Record<string, string>) =>
      app.inject({ method: 'POST', url: '/api/english/words', payload });

    const created = await post({ word: ' Apple ', meaning: '苹果' });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ word: 'Apple', meaning: '苹果' });

    expect((await post({ word: 'APPLE', meaning: '苹果' })).statusCode).toBe(409);
    expect((await post({ word: 'pear', meaning: '  ' })).statusCode).toBe(400);
    expect((await post({ word: '', meaning: '梨' })).statusCode).toBe(400);
  });

  it('wrong-records subject filter separates english from chinese', async () => {
    await postResults([{ wordId: 'en-sad', correct: false, givenMeaning: '饥饿的' }]);
    const chinese = await app.inject({
      method: 'GET',
      url: `/api/wrong-records?studentId=${STUDENT_ID}&subject=chinese`,
    });
    expect((chinese.json() as WrongRecord[]).some((r) => r.subject === 'english')).toBe(false);
    expect(await englishRecords()).toHaveLength(1);
  });

  it('refuses to diagnose an english record', async () => {
    await postResults([{ wordId: 'en-boat', correct: false, givenMeaning: '汽车；轿车' }]);
    const [rec] = await englishRecords();
    const res = await app.inject({
      method: 'POST',
      url: '/api/diagnoses',
      payload: { wrongRecordId: rec!.id },
    });
    expect(res.statusCode).toBe(400);
  });

  it('deletes one word by id and 404s on an unknown id', async () => {
    db.prepare("INSERT INTO english_words (id, word, meaning) VALUES ('en-del', 'delword', '删')").run();
    const del = await app.inject({ method: 'DELETE', url: '/api/english/words/en-del' });
    expect(del.statusCode).toBe(204);
    expect(db.prepare("SELECT 1 FROM english_words WHERE id = 'en-del'").get()).toBeUndefined();
    const again = await app.inject({ method: 'DELETE', url: '/api/english/words/en-del' });
    expect(again.statusCode).toBe(404);
  });

  describe('POST /words/import', () => {
    const importText = (text: string) =>
      app.inject({ method: 'POST', url: '/api/english/words/import', payload: { text } });

    it('adds new words, skips duplicates (case-insensitive, incl. within the paste), reports invalid lines', async () => {
      const res = await importText(
        'zebra 斑马\nHow Many 多少\nBALL 别的意思\nzebra 重复\n没有英文\n',
      );
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ added: 2, duplicates: 2, invalid: ['没有英文'] });

      const rows = db
        .prepare("SELECT word, meaning FROM english_words WHERE word IN ('zebra','how many','ball')")
        .all();
      expect(rows).toEqual(
        expect.arrayContaining([
          { word: 'zebra', meaning: '斑马' },
          { word: 'How Many', meaning: '多少' },
          { word: 'ball', meaning: '球；舞会' },
        ]),
      );
    });

    it('rejects a missing text field', async () => {
      const res = await app.inject({ method: 'POST', url: '/api/english/words/import', payload: {} });
      expect(res.statusCode).toBe(400);
    });
  });
});
