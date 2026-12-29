import { ApiError } from './api';

/** ApiError messages are `<status>: <raw body>`; show the server's Chinese `message` when there is one. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError && err.status > 0) {
    const body = err.message.slice(`${err.status}: `.length);
    try {
      const parsed = JSON.parse(body) as { message?: unknown };
      if (typeof parsed.message === 'string') return parsed.message;
    } catch {
      return err.message;
    }
  }
  return err instanceof Error ? err.message : String(err);
}
