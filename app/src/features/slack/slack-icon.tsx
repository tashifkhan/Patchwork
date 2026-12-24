import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Platform } from 'react-native';

import { useTheme } from '@/components/theme/context';
import { View } from '@/tw';

/** Slack's aubergine, used behind the logo on iOS like the other brand tiles. */
export const SLACK_BRAND_COLOR = '#4A154B';

/**
 * The Slack logo on a tile. iOS: a rounded aubergine square like the GitHub
 * and Jira tiles in Settings. Android: a tonal Material circle.
 */
export function SlackTile({ size = Platform.OS === 'ios' ? 30 : 40 }: { size?: number }) {
  const { colors } = useTheme();
  const ios = Platform.OS === 'ios';
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: ios ? Math.round(size * 0.23) : size / 2,
        borderCurve: 'continuous',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: ios ? SLACK_BRAND_COLOR : colors.primaryContainer,
      }}>
      <MaterialCommunityIcons
        name="slack"
        size={Math.round(size * (ios ? 0.66 : 0.55))}
        color={ios ? '#FFFFFF' : colors.onPrimaryContainer}
      />
    </View>
  );
}
