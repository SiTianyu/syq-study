import { create } from 'zustand';
import type { ExtractedQuestion } from '@syq/shared';
import type { PickedImage } from '../components/ImagePicker';

interface QuestionCaptureState {
  /** The picked (compressed) image, uploaded once on confirm to avoid orphans. */
  image: PickedImage | null;
  /** Pre-filled (LLM) or blank (manual) questions, edited in the preview screen. */
  questions: ExtractedQuestion[];
  setCapture: (image: PickedImage, questions: ExtractedQuestion[]) => void;
  clear: () => void;
}

export const useQuestionCaptureStore = create<QuestionCaptureState>((set) => ({
  image: null,
  questions: [],
  setCapture: (image, questions) => set({ image, questions }),
  clear: () => set({ image: null, questions: [] }),
}));
