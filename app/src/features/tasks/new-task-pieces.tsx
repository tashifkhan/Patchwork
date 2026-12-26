import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Platform, Pressable } from 'react-native';

import { useTheme } from '@/components/theme/context';
import { useDeviceCalendars } from '@/hooks/use-calendars';
import { haptics } from '@/lib/haptics';
import { Text, View } from '@/tw';

export type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

/** Left edge shared by title, notes and tags (checkbox touch target minus its pull-in). */
export const TEXT_INSET = 34;

/**
 * Add dialog, laid out like the Things detail page: a big title, live
 * Markdown notes, tags, checklist, and one soft surface of details. The AI
 * row turns what you typed (or a photo) into staged to-dos for review; it
 * replaces the old AI tab.
 */
export const IOS = Platform.OS === 'ios';

/** The AI actions. iOS: capsules. Android: the M3 filled tonal button. */
export function AiChip({
  icon,
  label,
  emphasized,
  onPress,
}: {
  icon: IconName;
  label: string;
  emphasized?: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      android_ripple={{ color: colors.separator }}
      style={({ pressed }) => IOS ? ({
        // iOS: prominent capsule for the main action, gray bordered capsules for the rest.
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        height: 36,
        paddingLeft: 12,
        paddingRight: 14,
        borderRadius: 18,
        backgroundColor: emphasized ? colors.accent : colors.bg3,
        opacity: pressed ? 0.7 : 1,
      }) : ({
        // M3 Expressive filled tonal button: 40dp, round, squares up when pressed.
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        height: 40,
        paddingLeft: 16,
        paddingRight: 20,
        borderRadius: pressed ? 12 : 20,
        borderCurve: 'continuous',
        overflow: 'hidden',
        backgroundColor: emphasized ? colors.primaryContainer : colors.bg3,
      })}>
      <MaterialCommunityIcons
        name={icon}
        size={18}
        color={IOS ? (emphasized ? colors.onAccent : colors.accent) : emphasized ? colors.onPrimaryContainer : colors.accent}
      />
      <Text
        style={{
          fontSize: IOS ? 15 : 14,
          fontWeight: IOS ? '600' : '500',
          letterSpacing: IOS ? 0 : 0.1,
          color: IOS ? (emphasized ? colors.onAccent : colors.accent) : emphasized ? colors.onPrimaryContainer : colors.text,
        }}>
        {label}
      </Text>
    </Pressable>
  );
}

/** M3 Expressive standard icon button, tonal, for the Android AI inputs. */
export function AiIconButton({
  icon,
  label,
  onPress,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      android_ripple={{ color: colors.separator }}
      style={({ pressed }) => ({
        width: 40,
        height: 40,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: pressed ? 12 : 20,
        borderCurve: 'continuous',
        overflow: 'hidden',
        backgroundColor: colors.bg3,
      })}>
      <MaterialCommunityIcons name={icon} size={22} color={colors.accent} />
    </Pressable>
  );
}

export function Heading({ title }: { title: string }) {
  const { colors } = useTheme();
  if (IOS) {
    // iOS grouped-list section header: small, secondary.
    return (
      <Text style={{ marginTop: 28, paddingBottom: 8, paddingHorizontal: 4, fontSize: 13, color: colors.text2 }}>
        {title}
      </Text>
    );
  }
  return (
    <Text
      style={{
        marginTop: 28,
        paddingBottom: 6,
        fontSize: 17,
        fontWeight: '700',
        color: colors.accent,
      }}>
      {title}
    </Text>
  );
}

export function CalendarChoice({
  open,
  selectedId,
  onToggle,
  onPick,
}: {
  open: boolean;
  selectedId: string | null;
  onToggle: () => void;
  onPick: (calendarId: string | null) => void;
}) {
  const { colors } = useTheme();
  // Listing calendars asks for OS permission, so only query once expanded.
  const calendarsQuery = useDeviceCalendars(open || selectedId != null);
  const calendars = calendarsQuery.data ?? [];
  const selected = calendars.find((c) => c.id === selectedId);
  return (
    <View>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 }}>
        <MaterialCommunityIcons name="calendar-plus" size={20} color={colors.accent} />
        <Text className="text-sf-text flex-1 text-base">Add to calendar</Text>
        <Text style={{ color: colors.text2, fontSize: 16 }}>{selected?.title ?? 'Off'}</Text>
        <MaterialCommunityIcons
          name={open ? 'chevron-up' : 'chevron-down'}
          size={20}
          color={colors.text3}
        />
      </Pressable>
      {open ? (
        <View style={{ paddingLeft: 32, paddingBottom: 8 }}>
          <CalendarOption
            title="Off"
            color={null}
            selected={selectedId == null}
            onPress={() => onPick(null)}
          />
          {calendarsQuery.isLoading ? (
            <Text className="text-sf-text-2 py-2 text-sm">Loading calendars…</Text>
          ) : null}
          {calendars.map((calendar) => (
            <CalendarOption
              key={calendar.id}
              title={calendar.title}
              color={calendar.color ?? null}
              selected={calendar.id === selectedId}
              onPress={() => onPick(calendar.id)}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function CalendarOption({
  title,
  color,
  selected,
  onPress,
}: {
  title: string;
  color: string | null;
  selected: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
      <View
        style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: color ?? colors.gray }}
      />
      <Text className="text-sf-text flex-1 text-base">{title}</Text>
      {selected ? <MaterialCommunityIcons name="check" size={20} color={colors.accent} /> : null}
    </Pressable>
  );
}
