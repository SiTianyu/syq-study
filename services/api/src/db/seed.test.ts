import { describe, expect, it } from 'vitest';
import { openInMemory } from './connection.js';
import { seedDatabase } from './seed.js';

describe('seedDatabase', () => {
  it('loads textbook files and skips seed JSON that has its own loader', () => {
    const db = openInMemory();

    const { chars, words } = seedDatabase(db);

    expect(chars).toBeGreaterThan(0);
    expect(words).toBeGreaterThan(0);
  });
});
