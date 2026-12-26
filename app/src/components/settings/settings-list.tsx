import { Children, Fragment, isValidElement, type ReactElement, type ReactNode } from 'react';

import { useTheme } from '@/components/theme/context';
import { RiseIn } from '@/components/ui/motion';
import { KeyboardScrollView } from '@/components/ui/keyboard';
import { useTabBarContentPadding, useTabBarMinimizeOnScroll } from '@/lib/tab-bar';
import { Text, View } from '@/tw';
import { ANDROID, ANDROID_INNER_RADIUS, ANDROID_OUTER_RADIUS, ANDROID_SEGMENT_GAP, IOS, IOS_GROUP_RADIUS, useSettingsColors } from '@/components/settings/settings-theme';
import { RowSeparator, SettingsDivider } from '@/components/settings/settings-rows';

export * from '@/components/settings/settings-theme';
export * from '@/components/settings/settings-icon';
export * from '@/components/settings/settings-rows';
export * from '@/components/settings/settings-fields';

/* ------------------------------------------------------------------------ */
/* Screen + groups                                                           */
/* ------------------------------------------------------------------------ */

/**
 * Scroll container shared by every settings screen. The focused field scrolls
 * above the keyboard as it rises, on both platforms (see `KeyboardScrollView`).
 */
export function SettingsScreen({ children }: { children: ReactNode }) {
  const { screen } = useSettingsColors();
  const paddingBottom = useTabBarContentPadding(48);
  const onTabBarScroll = useTabBarMinimizeOnScroll();
  return (
    <KeyboardScrollView
      className="flex-1"
      style={{ backgroundColor: screen }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardDismissMode="on-drag"
      scrollEventThrottle={16}
      onScroll={onTabBarScroll}
      contentContainerStyle={{
        paddingHorizontal: 16,
        paddingTop: IOS ? 8 : 12,
        paddingBottom,
        gap: IOS ? 28 : 24,
      }}>
      {children}
    </KeyboardScrollView>
  );
}

/** Section title above a group. Sentence case, styled per platform. */
export function SettingsSectionHeader({
  title,
  trailing,
}: {
  title: string;
  trailing?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View
      className="flex-row items-end justify-between gap-3"
      style={{ paddingHorizontal: 16, paddingBottom: IOS ? 0 : 2 }}>
      <Text
        accessibilityRole="header"
        style={
          IOS
            ? {
                flexShrink: 1,
                fontSize: 13,
                lineHeight: 18,
                letterSpacing: -0.08,
                color: colors.text2,
              }
            : {
                flexShrink: 1,
                fontSize: 14,
                lineHeight: 20,
                fontWeight: '500',
                letterSpacing: 0.1,
                color: colors.accent,
              }
        }>
        {title}
      </Text>
      {trailing}
    </View>
  );
}

/** Explanatory text under a group. */
export function SettingsFooter({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <Text
      style={{
        paddingHorizontal: 16,
        fontSize: IOS ? 13 : 14,
        lineHeight: IOS ? 18 : 20,
        color: colors.text2,
      }}>
      {children}
    </Text>
  );
}

function isDivider(node: ReactElement): boolean {
  return node.type === RowSeparator || node.type === SettingsDivider;
}

/** Unwrap fragments and drop dividers so Android can segment each row. */
function flattenRows(children: ReactNode): ReactElement[] {
  const rows: ReactElement[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    if (child.type === Fragment) {
      rows.push(...flattenRows((child.props as { children?: ReactNode }).children));
      return;
    }
    if (!isDivider(child)) rows.push(child);
  });
  return rows;
}

/**
 * The iOS inset-grouped card, shared by Settings and Boards. It stays an
 * opaque cell on purpose, as in iOS 26 Settings: Liquid Glass belongs to the
 * controls floating above content (bars, back buttons, tab bar, segmented
 * controls, buttons). Tried as a glass panel, it had nothing to refract over
 * the flat grouped background and rendered almost clear, so the rows lost
 * their grouping even with a strong tint.
 */
export function GroupedCard({ children, radius = IOS_GROUP_RADIUS }: { children: ReactNode; radius?: number }) {
  const { cell } = useSettingsColors();
  return (
    <View style={{ borderRadius: radius, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: cell }}>
      {children}
    </View>
  );
}

/**
 * A cluster of rows. iOS: one rounded inset-grouped card with hairline
 * dividers. Android: each row becomes its own segment, so dividers inside the
 * group are dropped there.
 */
export function SettingsGroup({
  title,
  titleTrailing,
  footer,
  children,
}: {
  title?: string;
  titleTrailing?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const { cell } = useSettingsColors();

  let body: ReactNode;
  if (ANDROID) {
    const rows = flattenRows(children);
    body = (
      <View style={{ gap: ANDROID_SEGMENT_GAP }}>
        {rows.map((row, index) => {
          const first = index === 0;
          const last = index === rows.length - 1;
          const top = first ? ANDROID_OUTER_RADIUS : ANDROID_INNER_RADIUS;
          const bottom = last ? ANDROID_OUTER_RADIUS : ANDROID_INNER_RADIUS;
          return (
            // Paisa's riseIn, staggered down the group, once per mount.
            <RiseIn key={row.key ?? index} index={index} fromScale={0.98} rise={8}>
              <View
                style={{
                  backgroundColor: cell,
                  overflow: 'hidden',
                  borderTopLeftRadius: top,
                  borderTopRightRadius: top,
                  borderBottomLeftRadius: bottom,
                  borderBottomRightRadius: bottom,
                }}>
                {row}
              </View>
            </RiseIn>
          );
        })}
      </View>
    );
  } else {
    body = (
      <RiseIn fromScale={0.99} rise={6}>
        <GroupedCard>{children}</GroupedCard>
      </RiseIn>
    );
  }

  return (
    <View style={{ gap: IOS ? 7 : 8 }}>
      {title ? <SettingsSectionHeader title={title} trailing={titleTrailing} /> : null}
      {body}
      {footer ? <SettingsFooter>{footer}</SettingsFooter> : null}
    </View>
  );
}
