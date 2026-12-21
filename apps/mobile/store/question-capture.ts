import { create } from 'zustand';
import type { ExtractedQuestion, Subject } from '@syq/shared';
import type { PickedImage } from '../components/ImagePicker';

interface QuestionCaptureState {
  /** The picked (compressed) image, uploaded once on confirm to avoid orphans. */
  image: PickedImage | null;
  /** Pre-filled (LLM) or blank (manual) questions, edited in the preview screen. */
  questions: ExtractedQuestion[];
  subject: Subject;
  setCapture: (image: PickedImage, questions: ExtractedQuestion[], subject: Subject) => void;
  clear: () => void;
}

export const useQuestionCaptureStore = create<QuestionCaptureState>((set) => ({
  image: null,
  questions: [],
  subject: 'chinese',
  setCapture: (image, questions, subject) => set({ image, questions, subject }),
  clear: () => set({ image: null, questions: [], subject: 'chinese' }),
}));
