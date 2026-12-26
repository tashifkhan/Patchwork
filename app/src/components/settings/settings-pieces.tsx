import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { SymbolView } from 'expo-symbols';
import { Pressable } from 'react-native';

import { SETTINGS_IOS } from '@/components/settings/settings-list';
import { useTheme } from '@/components/theme/context';
import { haptics } from '@/lib/haptics';
import { Text, View } from '@/tw';

/** The small cross at the end of a connected account's row. */
export function RemoveButton({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
      {SETTINGS_IOS ? (
        <SymbolView name="xmark.circle.fill" size={20} tintColor={colors.text3} />
      ) : (
        <MaterialCommunityIcons name="close" size={20} color={colors.text2} />
      )}
    </Pressable>
  );
}

/** The numbered tile beside each step of a how-to. */
export function NumberTile({ n }: { n: number }) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        width: SETTINGS_IOS ? 30 : 40,
        height: SETTINGS_IOS ? 30 : 40,
        borderRadius: SETTINGS_IOS ? 7 : 20,
        borderCurve: 'continuous',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: SETTINGS_IOS ? colors.accent : colors.primaryContainer,
      }}>
      <Text
        style={{
          color: SETTINGS_IOS ? colors.onAccent : colors.onPrimaryContainer,
          fontSize: 15,
          fontWeight: '700',
        }}>
        {n}
      </Text>
    </View>
  );
}
