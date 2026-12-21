import { router } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { SymbolView } from 'expo-symbols';
import { Pressable } from 'react-native';

import { useTheme } from '@/components/theme/context';
import { haptics } from '@/lib/haptics';
import type { BoardAccessoryTarget } from '@/stores/board-accessory-store';
import { Text, View } from '@/tw';
import { AI_ICON as aiIcon } from '@/lib/ai-icon';

/**
 * iOS: the tab bar's bottom accessory while a Jira board is on screen, in the
 * slot Music uses for the mini player. Tap the field to ask about the board,
 * tap the mic to talk. When the tab bar minimizes on scroll it sits inline
 * between the tab and search buttons and shortens to "Ask AI".
 */
export function BoardAskAccessory({ target }: { target: BoardAccessoryTarget }) {
  const placement = NativeTabs.BottomAccessory.usePlacement();
  const { colors } = useTheme();
  const inline = placement === 'inline';

  function open(voice: boolean) {
    haptics.tap();
    router.push({ pathname: '/deck/assistant/[ref]', params: { ref: target.ref, ...(voice ? { voice: '1' } : {}) } });
  }

  return (
    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingRight: 6 }}>
      <Pressable
        onPress={() => open(false)}
        accessibilityRole="button"
        accessibilityLabel={`Ask AI about ${target.title}`}
        style={{ flex: 1, alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <SymbolView name={aiIcon.sf} size={17} weight="semibold" tintColor={colors.accent} />
        <Text numberOfLines={1} style={{ flex: 1, fontSize: 15, color: colors.text2 }}>
          {inline ? 'Ask AI' : `Ask about ${target.title}`}
        </Text>
      </Pressable>
      <Pressable
        onPress={() => open(true)}
        accessibilityRole="button"
        accessibilityLabel="Talk to board"
        hitSlop={6}
        style={({ pressed }) => ({
          width: 36,
          height: 36,
          borderRadius: 18,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: pressed ? 0.5 : 1,
        })}>
        <SymbolView name="mic.fill" size={17} tintColor={colors.text} />
      </Pressable>
    </View>
  );
}
