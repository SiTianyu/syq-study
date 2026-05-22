import type {
  Attempt,
  AttemptInput,
  Exercise,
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

  nextExercise: (studentId: string): Promise<Exercise> =>
    request(`/api/exercises/next?studentId=${encodeURIComponent(studentId)}`),

  submitAttempt: (input: AttemptInput): Promise<Pick<Attempt, 'id'>> =>
    request('/api/attempts', { method: 'POST', body: JSON.stringify(input) }),

  wrongAnswers: (studentId: string): Promise<WrongAnswer[]> =>
    request(`/api/wrong-answers?studentId=${encodeURIComponent(studentId)}`),
};

export { ApiError };
