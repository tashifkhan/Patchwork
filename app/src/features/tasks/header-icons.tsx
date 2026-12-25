import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Platform } from 'react-native';

import { useTheme } from '@/components/theme/context';
import { ConnectedButtonGroup } from '@/components/ui/button-group';
import { ElasticPressable } from '@/components/ui/motion';
import { haptics } from '@/lib/haptics';
import { usePomodoroStore } from '@/stores/pomodoro-store';
import { View } from '@/tw';

const HEADER_SF = {
  '/brain-dump': 'brain.head.profile',
  '/pomodoro': 'timer',
} as const;

/**
 * Shortcuts in the title row. Android: M3 standard icon buttons that morph
 * their shape while pressed, tonal when the timer runs. iOS 26: one Liquid
 * Glass capsule holding SF Symbols, like a system toolbar group.
 */
export function HeaderIcons({ items }: { items: { icon: React.ComponentProps<typeof MaterialCommunityIcons>['name']; label: string; href: keyof typeof HEADER_SF }[] }) {
  const { colors, scheme } = useTheme();
  const running = usePomodoroStore((s) => s.phase !== 'idle');
  if (Platform.OS === 'android') {
    // M3 Expressive connected button group; the timer button is "selected" while it runs.
    return (
      <ConnectedButtonGroup
        items={items.map((item) => ({
          icon: item.icon,
          label: item.label,
          selected: item.href === '/pomodoro' && running,
          onPress: () => router.push(item.href),
        }))}
      />
    );
  }
  const buttons = items.map((item) => {
    const active = item.href === '/pomodoro' && running;
    return (
      <ElasticPressable
        variant="button"
        key={item.href}
        onPress={() => {
          haptics.tap();
          router.push(item.href);
        }}
        accessibilityRole="button"
        accessibilityLabel={active ? `${item.label}, running` : item.label}
        android_ripple={{ color: colors.separator, borderless: true, radius: 22 }}
        style={({ pressed }) => ({
          width: 44,
          height: 44,
          borderRadius: pressed ? 12 : 22,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: active && Platform.OS !== 'ios' ? colors.selectionBg : 'transparent',
          opacity: pressed && Platform.OS === 'ios' ? 0.5 : 1,
        })}>
        {Platform.OS === 'ios' ? (
          <SymbolView name={HEADER_SF[item.href]} size={20} weight="medium" tintColor={active ? colors.accent : colors.text} />
        ) : (
          <MaterialCommunityIcons name={item.icon} size={24} color={active ? colors.onSelectionBg : colors.text2} />
        )}
      </ElasticPressable>
    );
  });
  if (Platform.OS === 'ios' && isLiquidGlassAvailable()) {
    return (
      <GlassView glassEffectStyle="regular" isInteractive colorScheme={scheme} style={{ flexDirection: 'row', borderRadius: 22, paddingHorizontal: 2 }}>
        {buttons}
      </GlassView>
    );
  }
  return <View className="flex-row">{buttons}</View>;
}
