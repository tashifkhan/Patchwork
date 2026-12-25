import type MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type { SFSymbol } from 'expo-symbols';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

/**
 * The one glyph that marks AI across the app: the AI button, Ask AI rows,
 * assistant headers and AI actions in editors. A single four-point spark,
 * `icon` for Android and the web, `sf` for iOS.
 */
export const AI_ICON: { icon: IconName; sf: SFSymbol } = { icon: 'star-four-points', sf: 'sparkle' };
