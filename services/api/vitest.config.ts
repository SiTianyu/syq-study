import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // Persisted-image tests write here; the suite cleans it up afterwards.
    env: { IMAGE_DIR: '.test-images' },
  },
});
