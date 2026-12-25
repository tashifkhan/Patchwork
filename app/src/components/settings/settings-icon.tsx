import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { PlatformColor } from 'react-native';

import { useTheme } from '@/components/theme/context';
import { View } from '@/tw';
import { IOS, type IconName } from '@/components/settings/settings-theme';

/* ------------------------------------------------------------------------ */
/* Icons                                                                     */
/* ------------------------------------------------------------------------ */

/** Material Community icon → SF Symbol for the iOS rows. */
const SF_ICONS: Partial<Record<IconName, SFSymbol>> = {
  brain: 'cpu',
  'cloud-check-outline': 'checkmark.icloud.fill',
  'cloud-alert-outline': 'exclamationmark.icloud.fill',
  plus: 'plus',
  'palette-outline': 'paintbrush.fill',
  'palette-swatch': 'swatchpalette.fill',
  'bell-outline': 'bell.badge.fill',
  'clock-outline': 'clock.fill',
  github: 'chevron.left.forwardslash.chevron.right',
  jira: 'square.grid.2x2.fill',
  'account-multiple-outline': 'person.2.fill',
  'view-column-outline': 'rectangle.split.3x1.fill',
  'star-four-points-outline': 'sparkles',
  refresh: 'arrow.clockwise',
  'source-repository': 'book.closed.fill',
  'source-repository-multiple': 'books.vertical.fill',
  'account-check-outline': 'person.crop.circle.badge.checkmark',
  'pencil-outline': 'pencil',
  at: 'at',
  'format-list-bulleted': 'list.bullet',
  'format-list-checks': 'checklist',
  logout: 'rectangle.portrait.and.arrow.right',
  'open-in-new': 'arrow.up.right.square',
  'circle-opacity': 'moon.fill',
  'contrast-circle': 'circle.lefthalf.filled',
  vibrate: 'iphone.radiowaves.left.and.right',
  'dock-bottom': 'dock.rectangle',
  'trash-can-outline': 'trash.fill',
  'content-save-outline': 'square.and.arrow.down.fill',
  'lan-connect': 'network',
  web: 'globe',
  'lock-outline': 'lock.fill',
  'account-outline': 'person.fill',
  'account-circle-outline': 'person.crop.circle.fill',
  'check-circle-outline': 'checkmark.circle.fill',
  'close-circle-outline': 'xmark.circle.fill',
  'key-outline': 'key.fill',
  'tray-arrow-down': 'tray.and.arrow.down.fill',
  'bell-ring-outline': 'bell.fill',
  'email-outline': 'envelope.fill',
  'flag-outline': 'flag.fill',
  'key-variant': 'key.fill',
  'label-outline': 'tag.fill',
  'tag-outline': 'tag.fill',
  'moon-waning-crescent': 'moon.fill',
  'white-balance-sunny': 'sun.max.fill',
  'theme-light-dark': 'circle.lefthalf.filled',
  server: 'server.rack',
  'cube-outline': 'cube.fill',
  'shape-outline': 'square.on.circle.fill',
  'router-network': 'point.3.connected.trianglepath.dotted',
  download: 'arrow.down.circle.fill',
  'timer-outline': 'timer',
  'head-lightbulb-outline': 'brain.head.profile.fill',
  'calendar-month-outline': 'calendar',
  'party-popper': 'party.popper.fill',
  'volume-high': 'speaker.wave.2.fill',
  'code-json': 'curlybraces',
  'language-markdown-outline': 'doc.plaintext.fill',
  'file-import-outline': 'doc.badge.plus',
  'qrcode-scan': 'qrcode.viewfinder',
  'clipboard-arrow-down-outline': 'doc.on.clipboard.fill',
  'cloud-sync-outline': 'arrow.triangle.2.circlepath.icloud.fill',
  cellphone: 'iphone',
  'arrow-down': 'arrow.down',
  'arrow-up': 'arrow.up',
  close: 'xmark',
  restore: 'arrow.uturn.backward',
};

/**
 * iOS Settings gives each row its own system-colored tile (Notifications red,
 * Display blue, General gray). Rows not listed here use the app accent.
 */
const IOS_TILE_COLORS: Partial<Record<IconName, Parameters<typeof PlatformColor>[0]>> = {
  'bell-outline': 'systemRed',
  'bell-ring-outline': 'systemRed',
  'palette-outline': 'systemBlue',
  'palette-swatch': 'systemIndigo',
  'circle-opacity': 'systemIndigo',
  'contrast-circle': 'systemGray',
  'theme-light-dark': 'systemBlue',
  vibrate: 'systemPink',
  'dock-bottom': 'systemGray',
  github: 'systemGray',
  jira: 'systemBlue',
  'star-four-points-outline': 'systemPurple',
  brain: 'systemPurple',
  'router-network': 'systemTeal',
  download: 'systemBlue',
  'cloud-check-outline': 'systemBlue',
  'cloud-alert-outline': 'systemOrange',
  refresh: 'systemGreen',
  'lan-connect': 'systemTeal',
  web: 'systemBlue',
  'lock-outline': 'systemGray',
  'key-outline': 'systemGray',
  'key-variant': 'systemGray',
  'email-outline': 'systemBlue',
  'clock-outline': 'systemOrange',
  'trash-can-outline': 'systemRed',
  logout: 'systemRed',
  'view-column-outline': 'systemTeal',
  'source-repository': 'systemGray',
  'source-repository-multiple': 'systemGray',
  'check-circle-outline': 'systemGreen',
  'format-list-checks': 'systemOrange',
  'format-list-bulleted': 'systemOrange',
  server: 'systemBlue',
};

/**
 * Leading icon. iOS: SF Symbol on a 30pt rounded tile in the accent color.
 * Android: Material icon on a 40dp tonal circle.
 */
export function SettingsItemIcon({
  icon,
  sf,
  containerColor,
  contentColor,
}: {
  icon: IconName;
  /** Override the SF Symbol picked from the icon map. */
  sf?: SFSymbol;
  containerColor?: string;
  contentColor?: string;
}) {
  const { colors } = useTheme();

  if (IOS) {
    const mapped = SF_ICONS[icon];
    // A caller-provided container color (e.g. danger) wins over the system tile.
    const tile = containerColor ? undefined : IOS_TILE_COLORS[icon];
    return (
      <View
        className="items-center justify-center"
        style={{
          width: 30,
          height: 30,
          borderRadius: 7,
          borderCurve: 'continuous',
          backgroundColor: containerColor ?? (tile ? PlatformColor(tile) : colors.accent),
        }}>
        <SymbolView
          name={sf ?? mapped ?? 'gearshape.fill'}
          size={17}
          tintColor={contentColor ?? (tile ? '#FFFFFF' : colors.onAccent)}
          weight="medium"
          resizeMode="scaleAspectFit"
          style={{ width: 20, height: 20 }}
        />
      </View>
    );
  }

  return (
    <View
      className="items-center justify-center rounded-full"
      style={{ width: 40, height: 40, backgroundColor: containerColor ?? colors.primaryContainer }}>
      <MaterialCommunityIcons
        name={icon}
        size={22}
        color={contentColor ?? colors.onPrimaryContainer}
      />
    </View>
  );
}
