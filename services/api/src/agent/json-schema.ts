import { z } from 'zod';

type JsonSchema = Record<string, unknown>;

/**
 * Minimal zod → JSON Schema for tool parameters. Covers only the node types
 * the agent tools use and throws on anything else, so a new tool cannot
 * silently ship a wrong schema to the model.
 */
export function zodToJsonSchema(schema: z.ZodTypeAny): JsonSchema {
  const withDescription = (out: JsonSchema): JsonSchema =>
    schema.description ? { ...out, description: schema.description } : out;

  if (schema instanceof z.ZodString) return withDescription({ type: 'string' });
  if (schema instanceof z.ZodBoolean) return withDescription({ type: 'boolean' });
  if (schema instanceof z.ZodNumber) {
    const out: JsonSchema = { type: schema.isInt ? 'integer' : 'number' };
    if (schema.minValue !== null) out.minimum = schema.minValue;
    if (schema.maxValue !== null) out.maximum = schema.maxValue;
    return withDescription(out);
  }
  if (schema instanceof z.ZodEnum) return withDescription({ type: 'string', enum: schema.options });
  if (schema instanceof z.ZodArray) {
    const out: JsonSchema = { type: 'array', items: zodToJsonSchema(schema.element) };
    if (schema._def.minLength) out.minItems = schema._def.minLength.value;
    if (schema._def.maxLength) out.maxItems = schema._def.maxLength.value;
    return withDescription(out);
  }
  if (schema instanceof z.ZodOptional) return zodToJsonSchema(schema.unwrap());
  if (schema instanceof z.ZodDefault) return zodToJsonSchema(schema.removeDefault());
  if (schema instanceof z.ZodObject) {
    const shape = schema.shape as Record<string, z.ZodTypeAny>;
    const required = Object.entries(shape)
      .filter(([, v]) => !v.isOptional())
      .map(([k]) => k);
    return withDescription({
      type: 'object',
      properties: Object.fromEntries(Object.entries(shape).map(([k, v]) => [k, zodToJsonSchema(v)])),
      required,
    });
  }
  throw new Error(`zodToJsonSchema: unsupported node ${schema.constructor.name}`);
}
