import type { MultipartFields } from '@fastify/multipart';

/** Read a text field value from a parsed multipart request. */
export function fieldValue(fields: MultipartFields, name: string): string | undefined {
  const f = fields[name];
  if (!f) return undefined;
  const item = Array.isArray(f) ? f[0] : f;
  if (item && typeof item === 'object' && 'value' in item) {
    return String(item.value);
  }
  return undefined;
}
