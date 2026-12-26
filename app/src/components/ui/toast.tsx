import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useEffect } from 'react';
import { Platform, Pressable } from 'react-native';
import Animated, { ReduceMotion, withSpring } from 'react-native-reanimated';
import { create } from 'zustand';

import { useTheme } from '@/components/theme/context';
import { M3X, PAISA } from '@/lib/motion';
import { useTabBarFabOffset } from '@/lib/tab-bar';
import { Text, View } from '@/tw';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

export interface ToastOptions {
  message: string;
  icon?: IconName;
  /** How long it stays up, in ms. */
  duration?: number;
  /** Replaces a toast with the same id instead of stacking a second one. */
  id?: string;
}

interface ToastState {
  toast: (ToastOptions & { key: number }) | null;
  show: (options: ToastOptions) => void;
  hide: (id?: string) => void;
}

let counter = 0;

export const useToastStore = create<ToastState>()((set, get) => ({
  toast: null,
  show: (options) => set({ toast: { ...options, key: ++counter } }),
  hide: (id) => {
    const current = get().toast;
    if (!current || (id && current.id !== id)) return;
    set({ toast: null });
  },
}));

/** Show a short message over the tab bar, M3 snackbar style. Safe to call from anywhere. */
export function showToast(options: ToastOptions) {
  useToastStore.getState().show(options);
}

/** Take down the toast with this id, if it's the one showing. */
export function hideToast(id: string) {
  useToastStore.getState().hide(id);
}

const REDUCE = { reduceMotion: ReduceMotion.System } as const;

/** Rises in on an expressive spring, growing from 0.9; leaves by sinking and fading. */
function enter() {
  'worklet';
  return {
    initialValues: { opacity: 0, transform: [{ translateY: 32 }, { scale: 0.9 }] },
    animations: {
      opacity: withSpring(1, { ...M3X.effectsDefault, ...REDUCE }),
      transform: [
        { translateY: withSpring(0, { ...M3X.spatialDefault, ...REDUCE }) },
        { scale: withSpring(1, { ...PAISA.rise, ...REDUCE }) },
      ],
    },
  };
}

function exit() {
  'worklet';
  return {
    initialValues: { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] },
    animations: {
      opacity: withSpring(0, { ...M3X.effectsFast, ...REDUCE }),
      transform: [
        { translateY: withSpring(20, { ...M3X.spatialFast, ...REDUCE }) },
        { scale: withSpring(0.94, { ...M3X.effectsDefault, ...REDUCE }) },
      ],
    },
  };
}

/**
 * Where toasts appear. Mount once near the root. On Android it's an M3 snackbar on the
 * inverse surface; on iOS a floating capsule. Tapping it dismisses it.
 */
export function ToastHost() {
  const { colors } = useTheme();
  const toast = useToastStore((s) => s.toast);
  const hide = useToastStore((s) => s.hide);
  const bottom = useTabBarFabOffset(12);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => hide(toast.id), toast.duration ?? 4000);
    return () => clearTimeout(timer);
  }, [toast, hide]);

  const ios = Platform.OS === 'ios';
  // Inverse surface: light on a dark theme, dark on a light one.
  const fill = ios ? colors.bg3 : colors.text;
  const ink = ios ? colors.text : colors.bg;

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 16, right: 16, bottom, alignItems: 'center' }}>
      {toast ? (
        <Animated.View key={toast.key} entering={enter} exiting={exit} style={{ maxWidth: 560, width: '100%' }}>
          <Pressable
            onPress={() => hide()}
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              minHeight: 52,
              paddingHorizontal: 18,
              paddingVertical: 12,
              borderRadius: ios ? 26 : 20,
              borderCurve: 'continuous',
              backgroundColor: fill,
              boxShadow: '0 6px 20px rgba(0,0,0,0.22)',
            }}>
            {toast.icon ? <MaterialCommunityIcons name={toast.icon} size={20} color={ink} /> : null}
            <Text style={{ flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '500', color: ink }}>{toast.message}</Text>
          </Pressable>
        </Animated.View>
      ) : null}
    </View>
  );
}
