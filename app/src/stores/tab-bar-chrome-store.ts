import { create } from 'zustand';

/**
 * Chrome state for the Android floating navbar:
 * scroll-driven minimize + search field text when Search is active.
 */
interface TabBarChromeState {
  minimized: boolean;
  /** Content has moved under the header. */
  scrolled: boolean;
  floatingSearchQuery: string;
  /** Screens that want the bar out of the way (full-screen chat). */
  hideRequests: number;
  requestHide: () => () => void;
  setMinimized: (minimized: boolean) => void;
  expand: () => void;
  /** Feed vertical scroll offsets from tab root screens. */
  reportScroll: (y: number) => void;
  setFloatingSearchQuery: (query: string) => void;
}

// Kept outside the store: it moves on every scroll frame and nothing draws it.
let lastScrollY = 0;

export const useTabBarChromeStore = create<TabBarChromeState>((set, get) => ({
  minimized: false,
  scrolled: false,
  floatingSearchQuery: '',
  hideRequests: 0,
  requestHide: () => {
    set((state) => ({ hideRequests: state.hideRequests + 1 }));
    let released = false;
    return () => {
      if (released) return;
      released = true;
      set((state) => ({ hideRequests: Math.max(0, state.hideRequests - 1) }));
    };
  },
  setMinimized: (minimized) => set({ minimized }),
  expand: () => set({ minimized: false }),
  reportScroll: (y) => {
    const { minimized } = get();
    const dy = y - lastScrollY;
    lastScrollY = y;
    if (y > 8 !== get().scrolled) set({ scrolled: y > 8 });

    // Near top always expand.
    if (y < 20) {
      if (minimized) set({ minimized: false });
      return;
    }

    // Threshold avoids jitter from small bounces.
    if (dy > 8 && !minimized) set({ minimized: true });
    else if (dy < -8 && minimized) set({ minimized: false });
  },
  setFloatingSearchQuery: (floatingSearchQuery) => set({ floatingSearchQuery }),
}));
