import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { zodToJsonSchema } from './json-schema.js';
import { toolSpecs } from './tools/index.js';

describe('zodToJsonSchema', () => {
  it('maps objects with required/optional/default fields, arrays and bounds', () => {
    const schema = z.object({
      a: z.string().describe('desc'),
      b: z.number().int().min(1).max(3).default(2),
      c: z.array(z.object({ x: z.string() })).min(1).max(2),
      d: z.enum(['p', 'q']).optional(),
    });
    expect(zodToJsonSchema(schema)).toEqual({
      type: 'object',
      properties: {
        a: { type: 'string', description: 'desc' },
        b: { type: 'integer', minimum: 1, maximum: 3 },
        c: {
          type: 'array',
          items: { type: 'object', properties: { x: { type: 'string' } }, required: ['x'] },
          minItems: 1,
          maxItems: 2,
        },
        d: { type: 'string', enum: ['p', 'q'] },
      },
      required: ['a', 'c'],
    });
  });

  it('throws on a node it does not understand', () => {
    expect(() => zodToJsonSchema(z.union([z.string(), z.number()]))).toThrow(/unsupported/);
  });
});

describe('tool registry specs', () => {
  it('exposes the six tools with object parameter schemas', () => {
    expect(toolSpecs.map((t) => t.name).sort()).toEqual([
      'ask_parent',
      'check_answer',
      'finish',
      'generate_variants',
      'get_learning_context',
      'record_diagnosis',
    ]);
    for (const t of toolSpecs) expect(t.parameters.type).toBe('object');
  });
});
