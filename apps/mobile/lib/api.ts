import type {
  Attempt,
  AttemptInput,
  Char,
  Exercise,
  ImportConfirmInput,
  ImportConfirmResult,
  ImportPreview,
  Student,
  StudentInput,
  WrongAnswer,
} from '@syq/shared';
import { getApiUrl } from './storage';

class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const base = await getApiUrl();
  if (!base) throw new ApiError(0, 'API URL not configured');
  const res = await fetch(`${base.replace(/\/$/, '')}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new ApiError(res.status, `${res.status}: ${body || res.statusText}`);
  }
  return (await res.json()) as T;
}

export const api = {
  health: (): Promise<{ ok: boolean }> => request('/health'),

  createStudent: (input: StudentInput): Promise<Student> =>
    request('/api/students', { method: 'POST', body: JSON.stringify(input) }),

  getStudent: (id: string): Promise<Student> => request(`/api/students/${id}`),

  updateStudent: (id: string, input: Partial<StudentInput>): Promise<Student> =>
    request(`/api/students/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),

  nextExercise: (studentId: string, type?: Exercise['type']): Promise<Exercise> =>
    request(
      `/api/exercises/next?studentId=${encodeURIComponent(studentId)}${type ? `&type=${type}` : ''}`,
    ),

  submitAttempt: (input: AttemptInput): Promise<Pick<Attempt, 'id'>> =>
    request('/api/attempts', { method: 'POST', body: JSON.stringify(input) }),

  wrongAnswers: (studentId: string): Promise<WrongAnswer[]> =>
    request(`/api/wrong-answers?studentId=${encodeURIComponent(studentId)}`),

  chars: (opts: { grade?: number; term?: 'first' | 'second' } = {}): Promise<Char[]> => {
    const q = new URLSearchParams();
    if (opts.grade != null) q.set('grade', String(opts.grade));
    if (opts.term) q.set('term', opts.term);
    const qs = q.toString();
    return request(`/api/chars${qs ? `?${qs}` : ''}`);
  },

  importMarkdown: (body: {
    text: string;
    grade?: number;
    term?: 'first' | 'second';
    unit?: number;
  }): Promise<ImportPreview> =>
    request('/api/import/markdown', { method: 'POST', body: JSON.stringify(body) }),

  importConfirm: (body: ImportConfirmInput): Promise<ImportConfirmResult> =>
    request('/api/import/confirm', { method: 'POST', body: JSON.stringify(body) }),

  extractFromImage: async (
    image: Blob | string,
    opts: { grade: number; term: 'first' | 'second'; unit?: number },
  ): Promise<ImportPreview> => {
    const base = await getApiUrl();
    if (!base) throw new ApiError(0, 'API URL not configured');
    const form = new FormData();
    if (typeof image === 'string') {
      form.append('image', {
        uri: image,
        type: 'image/jpeg',
        name: 'photo.jpg',
      } as unknown as Blob);
    } else {
      form.append('image', image, 'photo.jpg');
    }
    form.append('grade', String(opts.grade));
    form.append('term', opts.term);
    form.append('unit', String(opts.unit ?? 1));
    form.append('schema', 'word-list');

    const url = `${base.replace(/\/$/, '')}/api/llm/extract-from-image`;
    const res = await fetch(url, { method: 'POST', body: form });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new ApiError(res.status, `${res.status}: ${body || res.statusText}`);
    }
    return (await res.json()) as ImportPreview;
  },
};

export { ApiError };
