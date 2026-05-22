import { create } from 'zustand';
import type { Student } from '@syq/shared';
import { api } from '../lib/api';
import { clearStudent, getStudentId, setStudentId } from '../lib/storage';

interface StudentState {
  student: Student | null;
  loading: boolean;
  error: string | null;
  load: () => Promise<void>;
  set: (s: Student) => Promise<void>;
  clear: () => Promise<void>;
}

export const useStudentStore = create<StudentState>((set) => ({
  student: null,
  loading: false,
  error: null,

  load: async () => {
    set({ loading: true, error: null });
    try {
      const id = await getStudentId();
      if (!id) {
        set({ student: null, loading: false });
        return;
      }
      const student = await api.getStudent(id);
      set({ student, loading: false });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err), loading: false });
    }
  },

  set: async (s) => {
    await setStudentId(s.id);
    set({ student: s, error: null });
  },

  clear: async () => {
    await clearStudent();
    set({ student: null });
  },
}));
