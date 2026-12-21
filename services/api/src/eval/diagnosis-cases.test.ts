import { describe, expect, it } from 'vitest';
import { openInMemory } from '../db/connection.js';
import { loadCases } from './diagnosis-cases.js';

describe('diagnosis eval cases', () => {
  const cases = loadCases();
  const db = openInMemory();
  const kps = new Map(
    (db.prepare('SELECT id, subject, grade FROM knowledge_points').all() as Array<{
      id: string;
      subject: string;
      grade: number | null;
    }>).map((r) => [r.id, r]),
  );

  it('has 10 chinese and 20 math cases with unique ids', () => {
    expect(cases.filter((c) => c.subject === 'chinese')).toHaveLength(10);
    expect(cases.filter((c) => c.subject === 'math')).toHaveLength(20);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
  });

  it('points every case at an existing knowledge point of the same subject and grade', () => {
    for (const c of cases) {
      const kp = kps.get(c.expectedKnowledgePointId);
      expect(kp, c.id).toBeDefined();
      expect(kp?.subject, c.id).toBe(c.subject);
      expect(kp?.grade, c.id).toBe(c.grade);
    }
  });
});
