import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { useState, type ReactNode } from 'react';
import { Pressable } from 'react-native';

import { useTheme } from '@/components/theme/context';
import { LoadingSpinner } from '@/components/ui/loading';
import { haptics } from '@/lib/haptics';
import { mixHex, withAlpha } from '@/lib/theme';
import { ScrollView, Text, View } from '@/tw';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

/** Chip height. M3 chips are 32; 36 keeps a 48 target with the row gap. */
const CHIP = 36;

/**
 * A row of property chips under an issue's title (Android): status first,
 * then priority, assignee, and so on. Wraps instead of scrolling, so every
 * value stays visible.
 */
export function PropertyChipRow({ children, inset = 0 }: { children: ReactNode; inset?: number }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14, marginLeft: inset }}>{children}</View>
  );
}

/**
 * One property as an M3 assist chip: icon or avatar, the value, and a caret
 * when it opens a picker. Empty values read as a dashed outline prompt
 * ("Add priority"), set values as a tonal fill.
 */
export function PropertyChip({
  icon,
  leading,
  label,
  empty,
  tone,
  loading,
  onPress,
  accessibilityLabel,
}: {
  icon?: IconName;
  /** Shown instead of the icon, e.g. an avatar or a Jira priority icon. */
  leading?: ReactNode;
  label: string;
  /** Nothing set yet: an outlined prompt chip. */
  empty?: boolean;
  /** Fill colour; defaults to the neutral container. */
  tone?: { bg: string; fg: string };
  loading?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const { colors } = useTheme();
  const fg = tone?.fg ?? (empty ? colors.text2 : colors.text);
  const bg = empty ? 'transparent' : (tone?.bg ?? colors.surfaceContainerHigh);
  return (
    <Pressable
      onPress={
        onPress
          ? () => {
              haptics.tap();
              onPress();
            }
          : undefined
      }
      disabled={!onPress || loading}
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityLabel={accessibilityLabel ?? label}
      android_ripple={{ color: withAlpha(fg, 0.12) }}
      style={({ pressed }) => ({
        height: CHIP,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingLeft: leading || icon || loading ? 8 : 14,
        paddingRight: 14,
        // M3 Expressive: chips are small-rounded; held, they tighten further.
        borderRadius: pressed ? 8 : 12,
        overflow: 'hidden',
        backgroundColor: bg,
        borderWidth: empty ? 1 : 0,
        borderStyle: empty ? 'dashed' : 'solid',
        borderColor: colors.gray2,
      })}>
      {loading ? (
        <LoadingSpinner size={20} />
      ) : (
        (leading ?? (icon ? <MaterialCommunityIcons name={icon} size={18} color={fg} /> : null))
      )}
      <Text numberOfLines={1} style={{ maxWidth: 200, fontSize: 14, fontWeight: '600', color: fg }}>
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * Single choice as an M3 Expressive connected button group with labels: 2dp
 * gaps, round outer ends, small inner corners, and the chosen one filled and
 * fully round. Scrolls sideways when the choices don't fit.
 */
export function ConnectedChoice<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
}: {
  options: { value: T; label: string; leading?: ReactNode }[];
  value: T | undefined;
  onChange: (value: T) => void;
  accessibilityLabel: string;
}) {
  const { colors } = useTheme();
  const HEIGHT = 40;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityLabel={accessibilityLabel}
      style={{ flexGrow: 0, marginTop: 16, marginHorizontal: -20 }}
      contentContainerStyle={{ paddingHorizontal: 20, gap: 2 }}>
      {options.map((option, index) => {
        const selected = option.value === value;
        const first = index === 0;
        const last = index === options.length - 1;
        const outer = HEIGHT / 2;
        const inner = selected ? outer : 8;
        return (
          <Pressable
            key={option.value}
            onPress={() => {
              if (selected) return;
              haptics.selection();
              onChange(option.value);
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={option.label}
            android_ripple={{ color: withAlpha(selected ? colors.onAccent : colors.text, 0.12) }}
            style={{
              height: HEIGHT,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              paddingHorizontal: 16,
              overflow: 'hidden',
              borderTopLeftRadius: first ? outer : inner,
              borderBottomLeftRadius: first ? outer : inner,
              borderTopRightRadius: last ? outer : inner,
              borderBottomRightRadius: last ? outer : inner,
              backgroundColor: selected ? colors.accent : colors.surfaceContainerHigh,
            }}>
            {selected ? <MaterialCommunityIcons name="check" size={18} color={colors.onAccent} /> : option.leading}
            <Text style={{ fontSize: 14, fontWeight: '600', color: selected ? colors.onAccent : colors.text }}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** A due date chip that opens the Material date dialog. `value` is "YYYY-MM-DD". */
export function DueDateChip({ value, onChange }: { value: string | null; onChange: (value: string | null) => void }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const label = value
    ? new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
    : 'Due date';
  return (
    <>
      <PropertyChip
        icon="flag-outline"
        label={label}
        empty={!value}
        accessibilityLabel={value ? `Due ${label}. Change due date` : 'Add a due date'}
        onPress={() => setOpen(true)}
      />
      {value ? (
        <Pressable
          onPress={() => {
            haptics.tap();
            onChange(null);
          }}
          accessibilityRole="button"
          accessibilityLabel="Clear due date"
          hitSlop={6}
          style={{ height: CHIP, width: 28, marginLeft: -6, alignItems: 'center', justifyContent: 'center' }}>
          <MaterialCommunityIcons name="close" size={16} color={colors.text3} />
        </Pressable>
      ) : null}
      {open ? (
        <DateTimePicker
          mode="date"
          presentation="dialog"
          accentColor={colors.accent}
          value={value ? new Date(`${value}T12:00:00`) : new Date()}
          onValueChange={(_event, selected) => {
            setOpen(false);
            const pad = (n: number) => String(n).padStart(2, '0');
            onChange(`${selected.getFullYear()}-${pad(selected.getMonth() + 1)}-${pad(selected.getDate())}`);
          }}
          onDismiss={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

/** Container and content colours for a Jira status category. */
export function useStatusTone(category: string | undefined): { bg: string; fg: string; icon: IconName } {
  const { colors, scheme } = useTheme();
  const dark = scheme === 'dark';
  if (category === 'done') {
    return {
      bg: mixHex(colors.surfaceContainerHigh, colors.green, dark ? 0.32 : 0.22),
      fg: dark ? mixHex(colors.green, '#FFFFFF', 0.45) : mixHex(colors.green, '#000000', 0.45),
      icon: 'check-circle',
    };
  }
  if (category === 'indeterminate') {
    return { bg: colors.primaryContainer, fg: colors.onPrimaryContainer, icon: 'progress-clock' };
  }
  return { bg: colors.surfaceContainerHighest, fg: colors.text, icon: 'circle-outline' };
}
