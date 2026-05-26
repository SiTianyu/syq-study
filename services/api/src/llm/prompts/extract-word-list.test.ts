import { describe, expect, it } from 'vitest';
import { buildExtractWordListPrompt } from './extract-word-list.js';

describe('buildExtractWordListPrompt', () => {
  it('includes grade/term and JSON example', () => {
    const p = buildExtractWordListPrompt({ grade: 1, term: 'first' });
    expect(p).toContain('一年级');
    expect(p).toContain('上册');
    expect(p).toContain('"entries"');
    expect(p).toContain('"char"');
  });
});
