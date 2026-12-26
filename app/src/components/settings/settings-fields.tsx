import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { SymbolView } from 'expo-symbols';
import { type ReactNode } from 'react';
import { ActivityIndicator, Pressable, type TextInputProps } from 'react-native';

import { useTheme } from '@/components/theme/context';
import { Text, TextInput, View } from '@/tw';
import { IOS, type IconName, useSettingsColors } from '@/components/settings/settings-theme';

/* ------------------------------------------------------------------------ */
/* Forms and actions                                                         */
/* ------------------------------------------------------------------------ */

export type SettingsTextFieldProps = Omit<TextInputProps, 'style' | 'className'> & {
  label?: string;
  /** Leading icon, Android only (iOS forms use a text label instead). */
  icon?: IconName;
  trailing?: ReactNode;
  /** Monospaced input, for tokens and ids. */
  mono?: boolean;
  /** Width of the iOS label column. */
  labelWidth?: number;
};

/**
 * One text field as a row of a group.
 * iOS: "Label   value" on a single line, like Settings > Mail > Accounts.
 * Android: icon, small label, then the input (Material filled-list field).
 */
export function SettingsTextField({
  label,
  icon,
  trailing,
  mono,
  labelWidth = 110,
  ...input
}: SettingsTextFieldProps) {
  const { colors } = useTheme();
  const font = mono ? (IOS ? 'Menlo' : 'monospace') : undefined;

  const field = (
    <TextInput
      placeholderTextColor={colors.text3}
      autoCorrect={false}
      underlineColorAndroid="transparent"
      accessibilityLabel={label}
      {...input}
      style={{
        flex: 1,
        paddingVertical: IOS ? 0 : 2,
        fontSize: IOS ? (mono ? 15 : 17) : 16,
        letterSpacing: IOS && !mono ? -0.43 : 0,
        fontFamily: font,
        color: colors.text,
      }}
    />
  );

  if (IOS) {
    return (
      <View className="flex-row items-center" style={{ minHeight: 52, paddingHorizontal: 16, gap: 12 }}>
        {label ? (
          <Text
            numberOfLines={1}
            style={{ width: labelWidth, fontSize: 17, letterSpacing: -0.43, color: colors.text }}>
            {label}
          </Text>
        ) : null}
        {field}
        {trailing}
      </View>
    );
  }

  return (
    <View className="flex-row items-center gap-4 px-4" style={{ minHeight: 64, paddingVertical: 8 }}>
      {icon ? <MaterialCommunityIcons name={icon} size={22} color={colors.accent} /> : null}
      <View className="flex-1" style={{ gap: 2 }}>
        {label ? (
          <Text style={{ fontSize: 12, lineHeight: 16, color: colors.text2 }}>{label}</Text>
        ) : null}
        {field}
      </View>
      {trailing}
    </View>
  );
}

/**
 * Search field that sits on the screen background above a list.
 * iOS: the system search capsule (tertiary fill, magnifying glass).
 * Android: Material search bar (full pill on surfaceContainerHigh).
 */
export function SettingsSearchField({
  value,
  onChangeText,
  placeholder,
}: {
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
}) {
  const { colors, scheme } = useTheme();
  const { cell } = useSettingsColors();
  const fill = IOS
    ? scheme === 'dark'
      ? 'rgba(118,118,128,0.24)'
      : 'rgba(118,118,128,0.12)'
    : cell;
  return (
    <View
      className="flex-row items-center"
      style={{
        height: IOS ? 40 : 56,
        borderRadius: IOS ? 20 : 28,
        borderCurve: 'continuous',
        paddingHorizontal: IOS ? 12 : 16,
        gap: IOS ? 6 : 12,
        backgroundColor: fill,
      }}>
      {IOS ? (
        <SymbolView name="magnifyingglass" size={16} tintColor={colors.text2} weight="medium" />
      ) : (
        <MaterialCommunityIcons name="magnify" size={22} color={colors.text2} />
      )}
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.text2}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        clearButtonMode="while-editing"
        style={{ flex: 1, fontSize: IOS ? 17 : 16, paddingVertical: 0, color: colors.text }}
      />
      {!IOS && value ? (
        <Pressable onPress={() => onChangeText('')} hitSlop={10} accessibilityLabel="Clear search">
          <MaterialCommunityIcons name="close" size={20} color={colors.text2} />
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * Text button for the navigation bar (Save, Add). On iOS 26 the bar wraps it
 * in a Liquid Glass capsule.
 */
export function HeaderTextButton({
  label,
  onPress,
  disabled,
  loading,
  bold = true,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  bold?: boolean;
}) {
  const { colors } = useTheme();
  if (loading) return <ActivityIndicator size="small" style={{ paddingHorizontal: 8 }} />;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      style={({ pressed }) => ({ paddingHorizontal: 8, opacity: pressed ? 0.5 : 1 })}>
      <Text
        style={{
          fontSize: 17,
          fontWeight: bold ? '600' : '400',
          color: disabled ? colors.text3 : colors.accent,
        }}>
        {label}
      </Text>
    </Pressable>
  );
}
