import { describe, expect, it } from 'vitest';
import { openInMemory } from './connection.js';
import { dedupeStudents } from './dedupe-students.js';

describe('dedupeStudents', () => {
  it('keeps the earliest student, cascades the rest, and renames the survivor', () => {
    const db = openInMemory();
    const ins = db.prepare(`INSERT INTO students (id, name, age, grade, term, created_at) VALUES (?, ?, 7, 1, 'first', ?)`);
    ins.run('a', '早', '2026-01-01 00:00:00');
    ins.run('b', '晚', '2026-02-01 00:00:00');
    db.prepare(
      `INSERT INTO wrong_records (id, student_id, source, question_type, title)
       VALUES ('w', 'b', 'practice', 'fill-blank', 't')`,
    ).run();

    expect(dedupeStudents(db)).toEqual({ kept: 'a', deleted: ['b'] });
    expect(db.prepare('SELECT id, name FROM students').all()).toEqual([{ id: 'a', name: '司越齐' }]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM wrong_records').get()).toEqual({ n: 0 });
  });
});
