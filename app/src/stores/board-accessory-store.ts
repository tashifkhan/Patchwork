import { Platform } from 'react-native';
import { create } from 'zustand';

/** The Jira board on screen, for the iOS tab bar's "Ask about this board" accessory. */
export interface BoardAccessoryTarget {
  ref: string;
  title: string;
}

interface BoardAccessoryState {
  target: BoardAccessoryTarget | null;
  setTarget: (target: BoardAccessoryTarget | null) => void;
}

export const useBoardAccessoryStore = create<BoardAccessoryState>((set) => ({
  target: null,
  setTarget: (target) => set({ target }),
}));

/** The tab bar bottom accessory exists from iOS 26. */
export const BOTTOM_ACCESSORY = Platform.OS === 'ios' && Number.parseInt(String(Platform.Version), 10) >= 26;
