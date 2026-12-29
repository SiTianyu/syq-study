import { create } from 'zustand';
import type { Student } from '@syq/shared';
import { api } from '../lib/api';

interface StudentState {
  student: Student | null;
  loading: boolean;
  error: string | null;
  load: () => Promise<void>;
}

export const useStudentStore = create<StudentState>((set) => ({
  student: null,
  loading: false,
  error: null,

  load: async () => {
    set({ loading: true, error: null });
    try {
      set({ student: await api.currentStudent(), loading: false });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err), loading: false });
    }
  },
}));
