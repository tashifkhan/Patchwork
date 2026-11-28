import { useEffect, type ReactNode } from 'react';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  interpolate,
  ReduceMotion,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated';

import { useTheme } from '@/components/theme/context';
import { LoadingSpinner } from '@/components/ui/loading';
import { haptics } from '@/lib/haptics';
import { M3X, PAISA } from '@/lib/motion';
import { View } from '@/tw';

const SIZE = 44;
/** How far the indicator travels before a release refreshes. */
const THRESHOLD = 88;
/** Where it sits while refreshing. */
const REST = 72;
const REDUCE = { reduceMotion: ReduceMotion.System } as const;

/**
 * Material 3 Expressive pull-to-refresh for Android, after Compose's
 * `PullToRefreshDefaults.LoadingIndicator`: a tonal circle follows the finger down on a
 * rubber-band curve, its shape turning and swelling as it nears the threshold. Let go
 * past it and the circle springs to rest and runs the morphing M3 `LoadingIndicator`
 * until `refreshing` turns off, then springs away.
 *
 * React Native's `RefreshControl` gives no pull distance, so this reads the drag
 * itself: a pan that only takes over while the list is at the top and the finger
 * moves down. `scrollY` is the list's scroll offset.
 */
export function ExpressiveRefresh({
  refreshing,
  onRefresh,
  scrollY,
  topOffset = 0,
  children,
}: {
  refreshing: boolean;
  onRefresh: () => void;
  scrollY: SharedValue<number>;
  /** Space above the list's top edge the indicator should clear, e.g. the status bar. */
  topOffset?: number;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const pull = useSharedValue(0);
  const busy = useSharedValue(refreshing ? 1 : 0);
  const armed = useSharedValue(0);
  const startY = useSharedValue(0);

  useEffect(() => {
    busy.set(refreshing ? 1 : 0);
    if (refreshing) pull.set(withSpring(REST, { ...M3X.spatialDefault, ...REDUCE }));
    else pull.set(withSpring(0, { ...M3X.spatialFast, ...REDUCE }));
  }, [refreshing, busy, pull]);

  const tick = () => haptics.selection();
  const release = () => {
    haptics.impact('light');
    onRefresh();
  };

  const gesture = Gesture.Pan()
    .manualActivation(true)
    .onTouchesDown((event) => {
      startY.set(event.allTouches[0]?.absoluteY ?? 0);
    })
    .onTouchesMove((event, state) => {
      if (busy.value || scrollY.value > 1 || event.numberOfTouches > 1) {
        state.fail();
        return;
      }
      const dy = (event.allTouches[0]?.absoluteY ?? 0) - startY.value;
      // Take over before Android's ScrollView claims the drag at its ~8dp touch slop.
      if (dy > 5) state.activate();
      else if (dy < -6) state.fail();
    })
    .onUpdate((event) => {
      // Rubber band: easy at first, then it resists.
      const dy = Math.max(0, event.translationY);
      const next = 150 * (1 - Math.exp(-dy / 210));
      pull.set(next);
      const over = next >= THRESHOLD ? 1 : 0;
      if (over !== armed.value) {
        armed.set(over);
        if (over) runOnJS(tick)();
      }
    })
    .onEnd(() => {
      if (pull.value >= THRESHOLD) {
        busy.set(1);
        pull.set(withSpring(REST, { ...M3X.spatialDefault, ...REDUCE }));
        runOnJS(release)();
      } else {
        pull.set(withSpring(0, { ...M3X.spatialFast, ...REDUCE }));
      }
      armed.set(0);
    });

  const indicator = useAnimatedStyle(() => {
    const progress = Math.min(1, pull.value / THRESHOLD);
    return {
      opacity: interpolate(pull.value, [0, 16, 40], [0, 0.6, 1], Extrapolation.CLAMP),
      transform: [
        { translateY: pull.value - SIZE },
        { scale: interpolate(progress, [0, 1], [0.5, 1], Extrapolation.CLAMP) },
      ],
    };
  });
  // While pulling: a soft square that turns and rounds into a circle as it arms.
  const shape = useAnimatedStyle(() => {
    const progress = Math.min(1.2, pull.value / THRESHOLD);
    return {
      opacity: busy.value ? 0 : 1,
      borderRadius: interpolate(progress, [0, 1], [6, 11], Extrapolation.CLAMP),
      transform: [
        { rotate: `${pull.value * 2.4}deg` },
        { scale: withSpring(armed.value ? 1.15 : 0.85, { ...PAISA.arrow, ...REDUCE }) },
      ],
    };
  });

  return (
    <GestureDetector gesture={gesture}>
      <View style={{ flex: 1 }}>
        {children}
        <View pointerEvents="none" style={{ position: 'absolute', top: topOffset, left: 0, right: 0, alignItems: 'center' }}>
          <Animated.View
            style={[
              {
                width: SIZE,
                height: SIZE,
                borderRadius: SIZE / 2,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: colors.primaryContainer,
                boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
              },
              indicator,
            ]}>
            {refreshing ? (
              <LoadingSpinner size={30} />
            ) : (
              <Animated.View style={[{ width: 22, height: 22, backgroundColor: colors.accent }, shape]} />
            )}
          </Animated.View>
        </View>
      </View>
    </GestureDetector>
  );
}
