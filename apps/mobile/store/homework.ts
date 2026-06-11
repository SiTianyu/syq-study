import { create } from 'zustand';

interface HomeworkState {
  /** Local URI for overlay (not stored on server in V1). */
  imageUri: string | null;
  setImageUri: (uri: string | null) => void;
  clear: () => void;
}

export const useHomeworkStore = create<HomeworkState>((set) => ({
  imageUri: null,
  setImageUri: (uri) => set({ imageUri: uri }),
  clear: () => set({ imageUri: null }),
}));
