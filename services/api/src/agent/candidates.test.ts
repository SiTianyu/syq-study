import { describe, expect, it } from 'vitest';
import { openInMemory } from '../db/connection.js';
import { candidateKnowledgePoints } from './candidates.js';

describe('candidateKnowledgePoints', () => {
  const db = openInMemory();

  it.each([1, 2, 3])('math grade %i has candidates', (grade) => {
    expect(candidateKnowledgePoints(db, 'math', grade).length).toBeGreaterThan(0);
  });

  it('grade 3 math includes thinking leaves but not the thinking parent', () => {
    const ids = candidateKnowledgePoints(db, 'math', 3).map((c) => c.id);
    expect(ids).toContain('math.g3.thinking.interval');
    expect(ids).toContain('math.g3.thinking.assume');
    expect(ids).toContain('math.g3.div1');
    expect(ids).not.toContain('math.g3.thinking');
    expect(ids).not.toContain('math.g3');
  });

  it('grade 2 math gains the 二下 nodes and its thinking leaves', () => {
    const ids = candidateKnowledgePoints(db, 'math', 2).map((c) => c.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'math.g2.remainder',
        'math.g2.mixed',
        'math.g2.numbers10k',
        'math.g2.mass',
        'math.g2.thinking.pattern',
        'math.g2.thinking.age',
      ]),
    );
    expect(ids).not.toContain('math.g2.thinking');
  });
});
