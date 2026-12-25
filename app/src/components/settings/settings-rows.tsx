import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { type ComponentProps, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';
import Animated from 'react-native-reanimated';

import { useTheme } from '@/components/theme/context';
import { PressGlow, useElasticPress } from '@/components/ui/elastic';
import { withAlpha } from '@/lib/theme';
import { haptics } from '@/lib/haptics';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Text, View } from '@/tw';
import { ANDROID, IOS, IOS_TITLE_INSET, type IconName, useSettingsColors } from '@/components/settings/settings-theme';
import { SettingsItemIcon } from '@/components/settings/settings-icon';

/* ------------------------------------------------------------------------ */
/* Rows                                                                      */
/* ------------------------------------------------------------------------ */

/** Row body shared by navigation, toggle and custom rows. */
function RowLayout({
  icon,
  sf,
  iconColor,
  iconContainerColor,
  leading,
  title,
  subtitle,
  value,
  trailing,
  showChevron,
  danger,
  selected,
}: {
  icon?: IconName;
  sf?: SFSymbol;
  iconColor?: string;
  iconContainerColor?: string;
  leading?: ReactNode;
  title: string;
  subtitle?: string;
  value?: string;
  trailing?: ReactNode;
  showChevron?: boolean;
  danger?: boolean;
  selected?: boolean;
}) {
  const { colors } = useTheme();
  const androidSelected = ANDROID && selected;
  const titleColor = danger
    ? colors.danger
    : androidSelected
      ? colors.onSelectionBg
      : colors.text;

  let leadingNode: ReactNode = leading ?? null;
  if (!leading && icon) {
    leadingNode = IOS ? (
      <SettingsItemIcon
        icon={icon}
        sf={sf}
        containerColor={danger ? colors.danger : iconContainerColor}
      />
    ) : (
      <SettingsItemIcon
        icon={icon}
        containerColor={
          danger
            ? `${colors.danger}22`
            : (iconContainerColor ?? (androidSelected ? colors.selectionBg : colors.primaryContainer))
        }
        contentColor={
          danger
            ? colors.danger
            : androidSelected
              ? colors.onSelectionBg
              : (iconColor ?? colors.onPrimaryContainer)
        }
      />
    );
  }

  return (
    <View
      className="flex-row items-center"
      style={
        IOS
          ? { minHeight: subtitle ? 60 : 52, paddingLeft: 16, paddingRight: 16, paddingVertical: 10, gap: 14 }
          : { minHeight: subtitle ? 72 : 56, paddingHorizontal: 16, paddingVertical: 12, gap: 16 }
      }>
      {leadingNode}
      <View className="flex-1" style={{ gap: IOS ? 1 : 2 }}>
        <Text
          numberOfLines={2}
          style={
            IOS
              ? { fontSize: 17, lineHeight: 22, letterSpacing: -0.43, color: titleColor }
              : { fontSize: 16, lineHeight: 24, letterSpacing: 0.15, color: titleColor }
          }>
          {title}
        </Text>
        {subtitle ? (
          <Text
            numberOfLines={3}
            style={
              IOS
                ? { fontSize: 13, lineHeight: 18, letterSpacing: -0.08, color: colors.text2 }
                : { fontSize: 14, lineHeight: 20, letterSpacing: 0.25, color: colors.text2 }
            }>
            {subtitle}
          </Text>
        ) : null}
        {/* Material puts the current value under the title, not at the end. */}
        {ANDROID && value ? (
          <Text style={{ fontSize: 14, lineHeight: 20, color: colors.text2 }} numberOfLines={1}>
            {value}
          </Text>
        ) : null}
      </View>
      {IOS && value ? (
        <Text
          numberOfLines={1}
          style={{ maxWidth: '45%', fontSize: 17, letterSpacing: -0.43, color: colors.text2 }}>
          {value}
        </Text>
      ) : null}
      {trailing}
      {selected && !trailing ? (
        IOS ? (
          <SymbolView name="checkmark" size={17} weight="semibold" tintColor={colors.accent} />
        ) : (
          <MaterialCommunityIcons name="check" size={22} color={colors.onSelectionBg} />
        )
      ) : null}
      {IOS && showChevron ? (
        <SymbolView
          name="chevron.right"
          size={14}
          weight="semibold"
          tintColor={colors.text3}
          style={{ width: 10, height: 16 }}
          resizeMode="scaleAspectFit"
        />
      ) : null}
    </View>
  );
}

/** Pressable wrapper with the platform's feedback: ripple or iOS cell highlight. */
function RowPressable({
  onPress,
  disabled,
  selected,
  accessibilityRole = 'button',
  accessibilityState,
  accessibilityLabel,
  children,
}: {
  onPress?: () => void;
  disabled?: boolean;
  selected?: boolean;
  accessibilityRole?: ComponentProps<typeof Pressable>['accessibilityRole'];
  accessibilityState?: ComponentProps<typeof Pressable>['accessibilityState'];
  accessibilityLabel?: string;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const { pressed: pressedColor } = useSettingsColors();
  const interactive = Boolean(onPress) && !disabled;
  // Paisa's elasticCard on Android: the row dips under the finger and springs
  // back. iOS keeps the Settings-style cell highlight.
  const press = useElasticPress({ maxStretch: 0.012, maxTranslate: 1, pressedScale: 0.98, releaseOnDrag: true });
  const elastic = ANDROID && interactive;
  return (
    <Animated.View {...(elastic ? press.handlers : null)} style={elastic ? press.style : undefined}>
    {elastic ? <PressGlow press={press} color={withAlpha(colors.accent, 0.1)} radius={20} size={60} /> : null}
    <Pressable
      onPressOut={press.release}
      onPress={onPress}
      disabled={!interactive}
      // A row with nothing to do must not swallow its children's focus, or
      // trailing buttons (refresh, menus) disappear from VoiceOver.
      accessible={interactive}
      accessibilityRole={interactive ? accessibilityRole : undefined}
      accessibilityState={{ disabled: Boolean(disabled), ...accessibilityState }}
      accessibilityLabel={accessibilityLabel}
      android_ripple={interactive ? { color: colors.separator } : undefined}
      unstable_pressDelay={ANDROID ? 40 : undefined}
      style={{
        opacity: disabled ? 0.45 : 1,
        backgroundColor: ANDROID && selected ? colors.selectionBg : 'transparent',
      }}>
      {({ pressed }) => (
        <>
          {IOS && pressed && interactive ? (
            <View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { backgroundColor: pressedColor, opacity: 0.55 }]}
            />
          ) : null}
          {children}
        </>
      )}
    </Pressable>
    </Animated.View>
  );
}

export interface SettingsRowProps {
  /** Material Community icon. On iOS it maps to an SF Symbol tile. */
  icon?: IconName;
  /** Explicit SF Symbol for iOS when the map has no good match. */
  sf?: SFSymbol;
  iconColor?: string;
  iconContainerColor?: string;
  /** Custom leading element, used instead of `icon` (e.g. a provider avatar). */
  leading?: ReactNode;
  title: string;
  subtitle?: string;
  /** Current value. Trailing on iOS, under the title on Android. */
  value?: string;
  onPress?: () => void;
  trailing?: ReactNode;
  /** iOS disclosure chevron. Material lists don't draw one. */
  showChevron?: boolean;
  danger?: boolean;
  selected?: boolean;
  disabled?: boolean;
}

/** Navigation / action row. */
export function SettingsRow({ onPress, disabled, selected, ...layout }: SettingsRowProps) {
  return (
    <RowPressable
      onPress={onPress}
      disabled={disabled}
      selected={selected}
      accessibilityState={selected !== undefined ? { selected } : undefined}
      accessibilityLabel={[layout.title, layout.subtitle, layout.value].filter(Boolean).join(', ')}>
      <RowLayout {...layout} selected={selected} />
    </RowPressable>
  );
}

/**
 * Row with a trailing native switch: UISwitch on iOS, Compose Material 3
 * switch on Android. On Android the whole row toggles (Material behavior), so
 * the switch itself ignores touches to avoid a double toggle. On iOS only the
 * switch toggles, as in the Settings app.
 */
export function SettingsToggleRow({
  value,
  onValueChange: setValue,
  disabled,
  ...layout
}: Omit<SettingsRowProps, 'onPress' | 'trailing' | 'showChevron' | 'selected' | 'value'> & {
  value: boolean;
  onValueChange: (value: boolean) => void;
}) {
  // Paisa's haptics.toggle: on and off feel different.
  const onValueChange = (next: boolean) => {
    haptics.toggle(next);
    setValue(next);
  };
  const control = ANDROID ? (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
      <Switch value={value} onValueChange={onValueChange} disabled={disabled} />
    </View>
  ) : (
    <Switch value={value} onValueChange={onValueChange} disabled={disabled} />
  );

  if (ANDROID) {
    return (
      <RowPressable
        onPress={() => onValueChange(!value)}
        disabled={disabled}
        accessibilityRole="switch"
        accessibilityState={{ checked: value }}
        accessibilityLabel={[layout.title, layout.subtitle].filter(Boolean).join(', ')}>
        <RowLayout {...layout} trailing={control} />
      </RowPressable>
    );
  }

  return (
    <View style={{ opacity: disabled ? 0.45 : 1 }}>
      <RowLayout {...layout} trailing={control} />
    </View>
  );
}

/**
 * Free-form content inside a group (sliders, segmented controls, notes) with
 * the same padding as a row.
 */
export function SettingsCell({ children, gap = 10 }: { children: ReactNode; gap?: number }) {
  return (
    <View style={{ paddingHorizontal: 16, paddingVertical: IOS ? 12 : 16, gap }}>{children}</View>
  );
}

/** Divider between icon rows, inset to the title on iOS. Android draws none. */
export function RowSeparator() {
  return <SettingsDivider inset={IOS_TITLE_INSET} />;
}

/** Divider between rows. `inset` is the leading gap (iOS only). */
export function SettingsDivider({ inset = 16 }: { inset?: number }) {
  const { colors } = useTheme();
  if (ANDROID) return null;
  return (
    <View
      style={{ marginLeft: inset, height: StyleSheet.hairlineWidth, backgroundColor: colors.separator }}
    />
  );
}

/** A label + custom control row, for pickers and menus inside a form group. */
export function SettingsValueRow({
  label,
  icon,
  children,
}: {
  label: string;
  icon?: IconName;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  if (IOS) {
    return (
      <View
        className="flex-row items-center justify-between"
        style={{ minHeight: 52, paddingHorizontal: 16, gap: 12 }}>
        <Text style={{ fontSize: 17, letterSpacing: -0.43, color: colors.text }}>{label}</Text>
        {children}
      </View>
    );
  }
  return (
    <View className="flex-row items-center gap-4 px-4" style={{ minHeight: 64, paddingVertical: 8 }}>
      {icon ? <MaterialCommunityIcons name={icon} size={22} color={colors.accent} /> : null}
      <View className="flex-1" style={{ gap: 2 }}>
        <Text style={{ fontSize: 12, lineHeight: 16, color: colors.text2 }}>{label}</Text>
        {children}
      </View>
    </View>
  );
}

/**
 * A command inside a group.
 * iOS: a tappable row with the title in the tint color (red when destructive),
 * the way Settings draws "Sign Out" or "Add Account".
 * Android: a Material button inside the segment.
 */
export function SettingsActionRow({
  title,
  onPress,
  destructive,
  disabled,
  loading,
  variant = 'tonal',
  androidIcon,
}: {
  title: string;
  onPress: () => void;
  destructive?: boolean;
  disabled?: boolean;
  loading?: boolean;
  /** Android button style. */
  variant?: 'filled' | 'tonal' | 'text';
  androidIcon?: IconName;
}) {
  const { colors } = useTheme();

  if (!IOS) {
    return (
      <SettingsCell>
        <Button
          label={title}
          onPress={onPress}
          disabled={disabled}
          loading={loading}
          icon={androidIcon}
          variant={destructive ? 'danger' : variant}
        />
      </SettingsCell>
    );
  }

  const inactive = disabled || loading;
  const color = inactive ? colors.text3 : destructive ? colors.danger : colors.accent;
  return (
    <RowPressable onPress={onPress} disabled={inactive} accessibilityLabel={title}>
      <View
        className="flex-row items-center justify-between"
        style={{ minHeight: 52, paddingHorizontal: 16, gap: 12 }}>
        <Text style={{ fontSize: 17, letterSpacing: -0.43, color }}>{title}</Text>
        {loading ? <ActivityIndicator size="small" /> : null}
      </View>
    </RowPressable>
  );
}

/**
 * A row that opens a web page. iOS: tinted title with the arrow-up-right
 * glyph, as in Settings' "Learn more" rows. Android: a list row with the
 * open-in-new icon.
 */
export function SettingsLinkRow({ title, onPress }: { title: string; onPress: () => void }) {
  const { colors } = useTheme();
  if (!IOS) {
    return <SettingsRow icon="open-in-new" title={title} onPress={onPress} />;
  }
  return (
    <RowPressable onPress={onPress} accessibilityLabel={title}>
      <View
        className="flex-row items-center justify-between"
        style={{ minHeight: 52, paddingHorizontal: 16, gap: 12 }}>
        <Text style={{ flex: 1, fontSize: 17, letterSpacing: -0.43, color: colors.accent }}>{title}</Text>
        <SymbolView name="arrow.up.right" size={13} weight="semibold" tintColor={colors.text3} />
      </View>
    </RowPressable>
  );
}
