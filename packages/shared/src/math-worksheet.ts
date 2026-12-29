export type MathGrade = 2 | 3;
export type MathDifficulty = 1 | 2 | 3;
export type MathQuestionOrigin = 'template' | 'llm';
export type MathMarkOutcome = 'correct' | 'hinted' | 'wrong' | 'cannot';

export const MATH_LEVEL_LABEL: Record<MathDifficulty, string> = { 1: '基础', 2: '提高', 3: '挑战' };

export const MATH_QUESTIONS_PER_LEVEL = 2;

/** Every new worksheet has this many questions, which also caps how many topics it can cover. */
export const MATH_WORKSHEET_ITEM_COUNT = MATH_QUESTIONS_PER_LEVEL * 3;

/** `id` is the knowledge point id. */
export interface MathTopic {
  id: string;
  grade: MathGrade;
  name: string;
  description: string;
}

export interface MathWorksheetItem {
  id: string;
  worksheetId: string;
  /** 1-based question number, shared by the app and the printed sheets. */
  seq: number;
  knowledgePointId: string;
  topicName: string;
  origin: MathQuestionOrigin;
  prompt: string;
  expectedAnswer: string;
  solution: string;
  difficulty: MathDifficulty;
  /** LLM-written and not yet approved by a parent; blocks printing. */
  needsReview: boolean;
  outcome: MathMarkOutcome | null;
  markedAt: string | null;
  wrongRecordId: string | null;
}

export interface MathWorksheetSummary {
  id: string;
  studentId: string;
  title: string;
  grade: MathGrade;
  createdAt: string;
  itemCount: number;
  markedCount: number;
}

export interface MathWorksheet extends MathWorksheetSummary {
  items: MathWorksheetItem[];
}

export interface CreateMathWorksheetInput {
  studentId: string;
  grade: MathGrade;
  /** 1 to MATH_WORKSHEET_ITEM_COUNT distinct topics of that grade. */
  topicIds: string[];
}

export interface CreateMathWorksheetResult {
  worksheet: MathWorksheet;
  /** Larger than worksheet.itemCount when a topic without a template came up short. */
  requestedCount: number;
  templateFallback?: MathTemplateFallback;
}

/** Questions that came from a program template because the LLM could not deliver them. */
export interface MathTemplateFallback {
  count: number;
  /** Parent-facing Chinese. */
  reason: string;
}

export interface ReplaceMathItemResult extends MathWorksheet {
  templateFallback?: MathTemplateFallback;
}

export interface MathMark {
  itemId: string;
  outcome: MathMarkOutcome;
  /** What the child wrote; only meaningful for 'wrong'. */
  givenAnswer?: string;
}
