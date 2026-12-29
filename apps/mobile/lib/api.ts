import type {
  Attempt,
  AttemptInput,
  Char,
  CreateDiagnosisResponse,
  CreateMathWorksheetInput,
  CreateMathWorksheetResult,
  DiagnosisDetail,
  DrillAnswer,
  DrillLesson,
  DrillProgress,
  DrillRound,
  DrillRoundMode,
  DrillRoundResult,
  Exercise,
  ExtractedQuestion,
  ExtractQuestionsResult,
  HomeworkReview,
  HomeworkReviewItemPatch,
  ImportConfirmInput,
  ImportConfirmResult,
  ImportPreview,
  KnowledgePoint,
  MathGrade,
  MathMark,
  MathTopic,
  MathWorksheet,
  MathWorksheetItem,
  MathWorksheetSummary,
  ReplaceMathItemResult,
  Student,
  StudentInput,
  ProbeOutcome,
  StudentProfile,
  Subject,
  EnglishImportResult,
  EnglishMatchResult,
  EnglishWord,
  ErrorType,
  VariantOutcome,
  WrongRecord,
  WrongRecordSubject,
} from '@syq/shared';
import type { PickedImage } from '../components/ImagePicker';
import { getApiUrl } from './storage';
import { appendImageToFormData } from './upload-image';

class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

// A fetch TypeError means no response at all (backend down); browsers report that as a vague CORS error.
async function fetchOrExplain(url: string, init: RequestInit, base: string): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (err) {
    if (err instanceof TypeError) {
      throw new ApiError(0, `连不上后端 ${base}，请确认 API 已启动，或在设置里检查地址`);
    }
    throw err;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const base = await getApiUrl();
  if (!base) throw new ApiError(0, 'API URL not configured');
  const res = await fetchOrExplain(`${base.replace(/\/$/, '')}${path}`, {
    ...init,
    headers: {
      ...(init.body != null ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  }, base);
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new ApiError(res.status, `${res.status}: ${body || res.statusText}`);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  health: (): Promise<{ ok: boolean }> => request('/health'),

  currentStudent: (): Promise<Student> => request('/api/students/current'),

  getStudent: (id: string): Promise<Student> => request(`/api/students/${id}`),

  updateStudent: (id: string, input: Partial<StudentInput>): Promise<Student> =>
    request(`/api/students/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),

  nextExercise: (studentId: string, type?: Exercise['type']): Promise<Exercise> =>
    request(
      `/api/exercises/next?studentId=${encodeURIComponent(studentId)}${type ? `&type=${type}` : ''}`,
    ),

  submitAttempt: (input: AttemptInput): Promise<Pick<Attempt, 'id'>> =>
    request('/api/attempts', { method: 'POST', body: JSON.stringify(input) }),

  wrongRecords: (
    studentId: string,
    opts: { source?: string; subject?: WrongRecordSubject } = {},
  ): Promise<WrongRecord[]> => {
    const q = new URLSearchParams({ studentId });
    if (opts.source) q.set('source', opts.source);
    if (opts.subject) q.set('subject', opts.subject);
    return request(`/api/wrong-records?${q.toString()}`);
  },

  englishWords: (studentId: string, mode: 'all' | 'review', limit = 8): Promise<EnglishWord[]> =>
    request(`/api/english/words?studentId=${encodeURIComponent(studentId)}&mode=${mode}&limit=${limit}`),

  englishWordLibrary: (): Promise<EnglishWord[]> => request('/api/english/words/all'),

  addEnglishWord: (input: { word: string; meaning: string }): Promise<EnglishWord> =>
    request('/api/english/words', { method: 'POST', body: JSON.stringify(input) }),

  deleteEnglishWord: (id: string): Promise<void> =>
    request(`/api/english/words/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  importEnglishWords: (text: string): Promise<EnglishImportResult> =>
    request('/api/english/words/import', { method: 'POST', body: JSON.stringify({ text }) }),

  submitEnglishResults: (studentId: string, results: EnglishMatchResult[]): Promise<void> =>
    request('/api/english/results', { method: 'POST', body: JSON.stringify({ studentId, results }) }),

  studentProfile: (studentId: string, subject: Subject): Promise<StudentProfile> =>
    request(`/api/students/${encodeURIComponent(studentId)}/profile?subject=${subject}`),

  gradeHomework: async (
    image: PickedImage,
    opts: { studentId: string; subject: Subject },
  ): Promise<HomeworkReview> => {
    const base = await getApiUrl();
    if (!base) throw new ApiError(0, 'API URL not configured');
    const form = new FormData();
    // Text fields must come before the file: @fastify/multipart req.file() only exposes prior parts.
    form.append('studentId', opts.studentId);
    form.append('subject', opts.subject);
    appendImageToFormData(form, image);

    const url = `${base.replace(/\/$/, '')}/api/homework-reviews/grade`;
    const res = await fetchOrExplain(url, { method: 'POST', body: form }, base);
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new ApiError(res.status, `${res.status}: ${body || res.statusText}`);
    }
    return (await res.json()) as HomeworkReview;
  },

  getHomeworkReview: (id: string): Promise<HomeworkReview> =>
    request(`/api/homework-reviews/${encodeURIComponent(id)}`),

  patchHomeworkItems: (
    id: string,
    items: HomeworkReviewItemPatch[],
  ): Promise<HomeworkReview> =>
    request(`/api/homework-reviews/${encodeURIComponent(id)}/items`, {
      method: 'PATCH',
      body: JSON.stringify({ items }),
    }),

  confirmHomeworkReview: (
    id: string,
  ): Promise<{ review: HomeworkReview; wrongCount: number }> =>
    request(`/api/homework-reviews/${encodeURIComponent(id)}/confirm`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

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
    image: PickedImage,
    opts: { grade: number; term: 'first' | 'second'; unit?: number },
  ): Promise<ImportPreview> => {
    const base = await getApiUrl();
    if (!base) throw new ApiError(0, 'API URL not configured');
    const form = new FormData();
    form.append('grade', String(opts.grade));
    form.append('term', opts.term);
    form.append('unit', String(opts.unit ?? 1));
    form.append('schema', 'word-list');
    appendImageToFormData(form, image);

    const url = `${base.replace(/\/$/, '')}/api/llm/extract-from-image`;
    const res = await fetchOrExplain(url, { method: 'POST', body: form }, base);
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new ApiError(res.status, `${res.status}: ${body || res.statusText}`);
    }
    return (await res.json()) as ImportPreview;
  },

  // Question-bank capture (phase 3.5).
  extractQuestions: async (
    image: PickedImage,
    opts: { studentId: string; subject: Subject },
  ): Promise<ExtractQuestionsResult> => {
    const base = await getApiUrl();
    if (!base) throw new ApiError(0, 'API URL not configured');
    const form = new FormData();
    form.append('studentId', opts.studentId);
    form.append('subject', opts.subject);
    appendImageToFormData(form, image);

    const url = `${base.replace(/\/$/, '')}/api/questions/extract`;
    const res = await fetchOrExplain(url, { method: 'POST', body: form }, base);
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new ApiError(res.status, `${res.status}: ${body || res.statusText}`);
    }
    return (await res.json()) as ExtractQuestionsResult;
  },

  createQuestions: async (
    image: PickedImage,
    opts: { studentId: string; subject: Subject; questions: ExtractedQuestion[] },
  ): Promise<WrongRecord[]> => {
    const base = await getApiUrl();
    if (!base) throw new ApiError(0, 'API URL not configured');
    const form = new FormData();
    form.append('studentId', opts.studentId);
    form.append('subject', opts.subject);
    form.append('questions', JSON.stringify(opts.questions));
    appendImageToFormData(form, image);

    const url = `${base.replace(/\/$/, '')}/api/questions`;
    const res = await fetchOrExplain(url, { method: 'POST', body: form }, base);
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new ApiError(res.status, `${res.status}: ${body || res.statusText}`);
    }
    return (await res.json()) as WrongRecord[];
  },

  questionBank: (studentId: string, subject?: Subject): Promise<WrongRecord[]> =>
    request(
      `/api/questions?studentId=${encodeURIComponent(studentId)}${subject ? `&subject=${subject}` : ''}`,
    ),

  // Diagnosis (phase C). A 409 means the record already has an open session; its id is in the body.
  startDiagnosis: async (wrongRecordId: string): Promise<CreateDiagnosisResponse> => {
    try {
      return await request('/api/diagnoses', {
        method: 'POST',
        body: JSON.stringify({ wrongRecordId }),
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const body = JSON.parse(err.message.slice('409: '.length)) as { sessionId?: string };
        if (body.sessionId) return { sessionId: body.sessionId };
      }
      throw err;
    }
  },

  getDiagnosis: (id: string): Promise<DiagnosisDetail> =>
    request(`/api/diagnoses/${encodeURIComponent(id)}`),

  diagnosisCandidates: (id: string): Promise<KnowledgePoint[]> =>
    request(`/api/diagnoses/${encodeURIComponent(id)}/candidates`),

  answerProbe: (
    id: string,
    body: { probeId: string; outcome: ProbeOutcome; parentNote?: string },
  ): Promise<{ status: string }> =>
    request(`/api/diagnoses/${encodeURIComponent(id)}/probes`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  correctDiagnosis: (
    id: string,
    body: { knowledgePointId?: string; errorType?: ErrorType },
  ): Promise<DiagnosisDetail> =>
    request(`/api/diagnoses/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  answerVariant: (
    id: string,
    variantId: string,
    outcome: VariantOutcome,
  ): Promise<{ resolvedWrongRecord: boolean }> =>
    request(`/api/diagnoses/${encodeURIComponent(id)}/variants/${encodeURIComponent(variantId)}`, {
      method: 'POST',
      body: JSON.stringify({ outcome }),
    }),

  // Math thinking-question worksheets.
  mathTopics: (grade: MathGrade): Promise<MathTopic[]> =>
    request(`/api/math/topics?grade=${grade}`),

  createMathWorksheet: (input: CreateMathWorksheetInput): Promise<CreateMathWorksheetResult> =>
    request('/api/math/worksheets', { method: 'POST', body: JSON.stringify(input) }),

  mathBankItems: (studentId: string): Promise<MathWorksheetItem[]> =>
    request(`/api/math/items?studentId=${encodeURIComponent(studentId)}`),

  mathWorksheets: (studentId: string): Promise<MathWorksheetSummary[]> =>
    request(`/api/math/worksheets?studentId=${encodeURIComponent(studentId)}`),

  mathWorksheet: (id: string): Promise<MathWorksheet> =>
    request(`/api/math/worksheets/${encodeURIComponent(id)}`),

  deleteMathWorksheet: (id: string): Promise<void> =>
    request(`/api/math/worksheets/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  replaceMathItem: (worksheetId: string, itemId: string): Promise<ReplaceMathItemResult> =>
    request(
      `/api/math/worksheets/${encodeURIComponent(worksheetId)}/items/${encodeURIComponent(itemId)}/replace`,
      { method: 'POST' },
    ),

  approveMathItem: (worksheetId: string, itemId: string): Promise<MathWorksheet> =>
    request(
      `/api/math/worksheets/${encodeURIComponent(worksheetId)}/items/${encodeURIComponent(itemId)}/approve`,
      { method: 'POST' },
    ),

  deleteMathItem: (worksheetId: string, itemId: string): Promise<MathWorksheet> =>
    request(
      `/api/math/worksheets/${encodeURIComponent(worksheetId)}/items/${encodeURIComponent(itemId)}`,
      { method: 'DELETE' },
    ),

  markMathWorksheet: (id: string, marks: MathMark[]): Promise<MathWorksheet> =>
    request(`/api/math/worksheets/${encodeURIComponent(id)}/marks`, {
      method: 'POST',
      body: JSON.stringify({ marks }),
    }),

  mathPrintUrl: async (id: string, part: 'questions' | 'answers'): Promise<string | null> => {
    const base = await getApiUrl();
    if (!base) return null;
    return `${base.replace(/\/$/, '')}/api/math/worksheets/${encodeURIComponent(id)}/print?part=${part}`;
  },

  drillProgress: (studentId: string): Promise<DrillProgress> =>
    request(`/api/math/drill/progress?studentId=${encodeURIComponent(studentId)}`),

  resetDrill: (studentId: string): Promise<DrillProgress> =>
    request('/api/math/drill/reset', { method: 'POST', body: JSON.stringify({ studentId }) }),

  drillLesson: (levelId: string): Promise<DrillLesson> =>
    request(`/api/math/drill/levels/${encodeURIComponent(levelId)}/lesson`),

  createDrillRound: (input: {
    studentId: string;
    mode: DrillRoundMode;
    levelId?: string;
  }): Promise<DrillRound> =>
    request('/api/math/drill/rounds', { method: 'POST', body: JSON.stringify(input) }),

  submitDrillRound: (id: string, answers: DrillAnswer[]): Promise<DrillRoundResult> =>
    request(`/api/math/drill/rounds/${encodeURIComponent(id)}/submit`, {
      method: 'POST',
      body: JSON.stringify({ answers }),
    }),

  imageUrl: async (id: string): Promise<string | null> => {
    const base = await getApiUrl();
    if (!base) return null;
    return `${base.replace(/\/$/, '')}/api/images/${encodeURIComponent(id)}`;
  },
};

export { ApiError };
