import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { type ComponentProps } from 'react';
import { Platform } from 'react-native';

import { useTheme } from '@/components/theme/context';
import type { SchemeName, ThemeColors } from '@/lib/theme';

export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

export const IOS = Platform.OS === 'ios';

export const ANDROID = Platform.OS === 'android';

/** True on iOS, where settings pages use the inset-grouped Apple layout. */
export const SETTINGS_IOS = IOS;

/*
 * Two native looks behind one API, following the split in t3code's mobile app
 * (apps/mobile/src/components/ui/ListSection, ListRowLayout):
 *
 * iOS 26: inset grouped list. Opaque cells with 26pt continuous corners on the
 * grouped background, SF Symbols in accent-colored tiles, hairline separators inset
 * to the title, trailing value + chevron. Liquid Glass belongs to the chrome
 * (nav bar, tab bar, switches, segmented controls), not to the cells. That is
 * how Apple's own Settings app draws it.
 *
 * Android: Material 3 Expressive segmented list, as in Android 16 Settings.
 * Every row is its own surfaceContainer card, 2dp apart, with 24dp outer and
 * 4dp inner corners. Tonal icon circles, supporting text below the title, no
 * dividers or chevrons, ripple feedback, Compose switches and sliders.
 */

/** iOS 26 inset-grouped corner radius. */
export const IOS_GROUP_RADIUS = 26;

/** Android 16 settings segment corners. */
export const ANDROID_OUTER_RADIUS = 24;

export const ANDROID_INNER_RADIUS = 4;

export const ANDROID_SEGMENT_GAP = 2;

/** Leading edge of row titles on iOS: 16 padding + 30 tile + 14 gap. */
export const IOS_TITLE_INSET = 60;

/* ------------------------------------------------------------------------ */
/* Colors                                                                    */
/* ------------------------------------------------------------------------ */

export interface SettingsColors {
  /** Screen and header background. */
  screen: string;
  /** Group / segment fill. */
  cell: string;
  /** Pressed-row highlight on iOS. */
  pressed: string;
  /** Text field / inset well fill that reads against `cell`. */
  field: string;
}

export function settingsColors(colors: ThemeColors, scheme: SchemeName): SettingsColors {
  if (IOS) {
    // systemGroupedBackground / secondarySystemGroupedBackground. Light mode
    // puts white cells on gray; dark mode puts gray cells on black.
    const dark = scheme === 'dark';
    if (!dark && lightness(colors.bg) < lightness(colors.bg2)) {
      // Palettes like Paper tint the page and lift surfaces above it (cream
      // page, near-white cards), the reverse of Apple's white-on-gray.
      return { screen: colors.bg, cell: colors.bg3, pressed: colors.gray3, field: colors.bg2 };
    }
    return {
      screen: dark ? colors.bg : colors.bg2,
      cell: dark ? colors.bg2 : colors.bg,
      pressed: colors.gray3,
      field: dark ? colors.bg3 : colors.bg2,
    };
  }
  return { screen: colors.bg, cell: colors.bg2, pressed: colors.bg3, field: colors.bg3 };
}

/** Rough lightness of a #RRGGBB color, 0..255. */
function lightness(hex: string): number {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex);
  if (!m) return 255;
  return 0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16);
}

export function useSettingsColors(): SettingsColors {
  const { colors, scheme } = useTheme();
  return settingsColors(colors, scheme);
}
