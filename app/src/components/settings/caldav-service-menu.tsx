import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { SymbolView } from 'expo-symbols';
import { Platform, Text, View } from 'react-native';

import { useTheme } from '@/components/theme/context';
import { MenuView } from '@/components/ui/menu';
import type { ServerType } from '@/lib/credentials';

export type CalDavService = Exclude<ServerType, 'unknown'> | 'icloud';

type CalDavPreset = {
  id: CalDavService;
  title: string;
  url?: string;
  placeholder?: string;
  accountUrl?: string;
};

const CALDAV_SERVICES: readonly CalDavPreset[] = [
  { id: 'nextcloud', title: 'Nextcloud' },
  { id: 'icloud', title: 'iCloud', url: 'https://caldav.icloud.com', accountUrl: 'https://account.apple.com' },
  { id: 'tasksorg', title: 'Tasks.org Cloud', url: 'https://caldav.tasks.org', accountUrl: 'https://tasks.org/account' },
  { id: 'opentasks', title: 'OpenTasks via DAVx⁵' },
  { id: 'fastmail', title: 'Fastmail', url: 'https://caldav.fastmail.com', accountUrl: 'https://app.fastmail.com/settings/security/integrations' },
  { id: 'mailbox', title: 'mailbox.org', url: 'https://dav.mailbox.org' },
  { id: 'posteo', title: 'Posteo', url: 'https://posteo.de:8443' },
  { id: 'owncloud', title: 'ownCloud' },
  { id: 'radicale', title: 'Radicale', placeholder: 'https://radicale.example.com' },
  { id: 'baikal', title: 'Baïkal', placeholder: 'https://dav.example.com/dav.php' },
  { id: 'synology', title: 'Synology Calendar', placeholder: 'https://nas.example.com:5001/caldav' },
  { id: 'openxchange', title: 'Open-Xchange', placeholder: 'https://ox.example.com/caldav' },
  { id: 'sabredav', title: 'SabreDAV', placeholder: 'https://dav.example.com' },
  { id: 'other', title: 'Other CalDAV', placeholder: 'https://dav.example.com' },
];

export function calDavPreset(id: CalDavService): Pick<CalDavPreset, 'url' | 'placeholder' | 'accountUrl'> {
  return CALDAV_SERVICES.find((preset) => preset.id === id) ?? {};
}

export function CalDavServiceMenu({ value, onChange }: {
  value: CalDavService;
  onChange: (value: CalDavService) => void;
}) {
  const { colors } = useTheme();
  const ios = Platform.OS === 'ios';
  const selected = CALDAV_SERVICES.find((service) => service.id === value);

  return (
    <MenuView
      actions={CALDAV_SERVICES.map(({ id, title }) => ({
        id,
        title,
        state: id === value ? 'on' : 'off',
      }))}
      onPressAction={({ nativeEvent }) => {
        const next = CALDAV_SERVICES.find((service) => service.id === nativeEvent.event);
        if (next) onChange(next.id);
      }}>
      <View
        accessible
        accessibilityRole="button"
        accessibilityLabel={`Service, ${selected?.title}`}
        style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 5 }}>
        <Text style={{ fontSize: ios ? 17 : 16, color: ios ? colors.text2 : colors.text }}>
          {selected?.title}
        </Text>
        {ios ? (
          <SymbolView name="chevron.up.chevron.down" size={13} weight="semibold" tintColor={colors.text2} />
        ) : (
          <MaterialCommunityIcons name="menu-down" size={22} color={colors.text2} />
        )}
      </View>
    </MenuView>
  );
}
