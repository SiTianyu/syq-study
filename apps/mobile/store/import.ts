import { create } from 'zustand';
import type { ImportPreview } from '@syq/shared';

interface ImportState {
  preview: ImportPreview | null;
  setPreview: (p: ImportPreview) => void;
  clear: () => void;
}

export const useImportStore = create<ImportState>((set) => ({
  preview: null,
  setPreview: (p) => set({ preview: p }),
  clear: () => set({ preview: null }),
}));
