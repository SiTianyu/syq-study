import { describe, expect, it } from 'vitest';
import { stripJsonFence } from './openai-compat.js';

describe('stripJsonFence', () => {
  it('passes plain JSON through unchanged', () => {
    const s = '{"entries":[{"char":"春"}]}';
    expect(stripJsonFence(s)).toBe(s);
  });

  it('strips a ```json fence', () => {
    const raw = '```json\n{"a":1}\n```';
    expect(stripJsonFence(raw)).toBe('{"a":1}');
  });

  it('strips a bare ``` fence', () => {
    const raw = '```\n{"a":1}\n```';
    expect(stripJsonFence(raw)).toBe('{"a":1}');
  });

  it('handles surrounding whitespace and multi-line content', () => {
    const raw = '  ```json\n{\n  "a": 1\n}\n```  ';
    expect(stripJsonFence(raw)).toBe('{\n  "a": 1\n}');
  });

  it('leaves content with no closing fence intact (trimmed)', () => {
    const raw = '  {"a":1}  ';
    expect(stripJsonFence(raw)).toBe('{"a":1}');
  });
});
