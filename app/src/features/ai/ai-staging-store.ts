import { create } from 'zustand';

import type { AiGeneratedTask } from '@/api/types';

// Holds AI-parsed tasks pending user review. Nothing here is ever saved to
// Nextcloud automatically — the user edits this list then explicitly commits.
interface AiStagingState {
  staged: AiGeneratedTask[];
  /** The brain dump day these came from. What isn't created stays on its page. */
  dumpDay: string | null;
  setStaged: (tasks: AiGeneratedTask[], dumpDay?: string | null) => void;
  updateTask: (index: number, patch: Partial<AiGeneratedTask>) => void;
  removeTask: (index: number) => void;
  clear: () => void;
}

export const useAiStagingStore = create<AiStagingState>((set) => ({
  staged: [],
  dumpDay: null,
  setStaged: (staged, dumpDay = null) => set({ staged, dumpDay }),
  updateTask: (index, patch) =>
    set((state) => ({
      staged: state.staged.map((task, i) => (i === index ? { ...task, ...patch } : task)),
    })),
  removeTask: (index) =>
    set((state) => ({ staged: state.staged.filter((_, i) => i !== index) })),
  clear: () => set({ staged: [], dumpDay: null }),
}));
