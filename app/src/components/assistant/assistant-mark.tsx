import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useEffect } from 'react';
import Animated, { Easing, ReduceMotion, cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { useTheme } from '@/components/theme/context';
import { AI_ICON } from '@/lib/ai-icon';

/** The assistant's mark: the AI spark in the accent colour. While the AI works it turns and breathes. */
export function AssistantMark({ size, working = false, color }: { size: number; working?: boolean; color?: string }) {
  const { colors } = useTheme();
  const turn = useSharedValue(0);
  const scale = useSharedValue(1);
  useEffect(() => {
    if (working) {
      turn.set(withRepeat(withTiming(360, { duration: 2200, easing: Easing.inOut(Easing.cubic), reduceMotion: ReduceMotion.System }), -1));
      scale.set(withRepeat(withTiming(0.82, { duration: 550, reduceMotion: ReduceMotion.System }), -1, true));
    } else {
      cancelAnimation(turn);
      cancelAnimation(scale);
      turn.set(withTiming(0, { duration: 300 }));
      scale.set(withTiming(1, { duration: 200 }));
    }
  }, [working, turn, scale]);
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get()}deg` }, { scale: scale.get() }] }));
  return (
    <Animated.View style={[{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }, spin]}>
      <MaterialCommunityIcons name={AI_ICON.icon} size={size} color={color ?? colors.accent} />
    </Animated.View>
  );
}
