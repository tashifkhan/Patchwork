import { HStack, Image, Link, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  minimumScaleFactor,
  monospacedDigit,
  padding,
  widgetAccentedRenderingMode,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type { GlanceProps } from './shared/types';

// iOS "Next up" widget: the date in big type, Calendar style, and the next to-do with its time.
// See TodayWidget.tsx for why helpers live inside the layout and how Liquid Glass works.
const GlanceWidgetView = (props: GlanceProps | undefined, env: WidgetEnvironment) => {
  'widget';
  const family = env.widgetFamily ?? 'systemSmall';
  const accented = env.widgetRenderingMode === 'accented';
  const dark = env.colorScheme === 'dark';
  const isSmall = family === 'systemSmall';

  const card = dark ? '#1C1C1E' : '#FFFFFF';
  const primary = { type: 'hierarchical', style: 'primary' } as const;
  const secondary = { type: 'hierarchical', style: 'secondary' } as const;
  const tertiary = { type: 'hierarchical', style: 'tertiary' } as const;
  const red = accented ? primary : '#FF3B30';
  const blue = accented ? primary : '#1A7CF5';
  const yellow = accented ? primary : '#FFC107';

  // The timeline entry's date, so the date block turns over even when the app hasn't pushed.
  const today = env.date ? new Date(env.date) : new Date();
  const weekday = today.toLocaleDateString(undefined, { weekday: 'long' });
  const month = today.toLocaleDateString(undefined, { month: 'long' });
  const next = props?.next ?? null;
  const nextUrl = next ? next.href ?? `patchwork:///task/${encodeURIComponent(next.uid)}` : 'patchwork:///';
  const totalToday = props?.totalToday ?? 0;
  const totalOverdue = props?.totalOverdue ?? 0;

  const dateBlock = (daySize: number) => (
    <VStack alignment="leading" spacing={0}>
      <Text modifiers={[font({ size: 13, weight: 'semibold' }), foregroundStyle(red), lineLimit(1)]}>
        {weekday.toUpperCase()}
      </Text>
      <Text
        modifiers={[
          font({ size: daySize, weight: 'light' }),
          monospacedDigit(),
          foregroundStyle(primary),
          lineLimit(1),
          minimumScaleFactor(0.6),
        ]}>
        {String(today.getDate())}
      </Text>
      {isSmall ? null : (
        <Text modifiers={[font({ size: 13 }), foregroundStyle(secondary), lineLimit(1)]}>{month}</Text>
      )}
    </VStack>
  );

  const nextBlock = (lines: number) =>
    next ? (
      <VStack alignment="leading" spacing={2}>
        <HStack spacing={6} alignment="center">
          <Image systemName="square" size={13} modifiers={[foregroundStyle(tertiary)]} />
          <Text modifiers={[font({ size: 14, weight: 'medium' }), foregroundStyle(primary), lineLimit(lines)]}>
            {next.title}
          </Text>
        </HStack>
        {props?.nextLabel ? (
          <Text
            modifiers={[
              font({ size: 12 }),
              monospacedDigit(),
              foregroundStyle(next.bucket === 'overdue' ? red : secondary),
              lineLimit(1),
              padding({ leading: 19 }),
            ]}>
            {props.nextLabel}
          </Text>
        ) : null}
      </VStack>
    ) : (
      <Text modifiers={[font({ size: 13 }), foregroundStyle(secondary)]}>Nothing coming up.</Text>
    );

  if (isSmall) {
    return (
      <VStack alignment="leading" spacing={4} modifiers={[containerBackground(card, 'widget'), widgetURL(nextUrl)]}>
        {dateBlock(46)}
        <Spacer />
        {nextBlock(2)}
      </VStack>
    );
  }

  const count = (symbol: 'star.fill' | 'flag.fill', color: typeof primary | string, value: number, label: string) => (
    <HStack spacing={4} alignment="center">
      <Image systemName={symbol} size={11} modifiers={[foregroundStyle(color), widgetAccentedRenderingMode('accented')]} />
      <Text modifiers={[font({ size: 12, weight: 'medium' }), monospacedDigit(), foregroundStyle(secondary)]}>
        {`${value} ${label}`}
      </Text>
    </HStack>
  );

  return (
    <HStack spacing={16} alignment="top" modifiers={[containerBackground(card, 'widget'), widgetURL('patchwork:///')]}>
      <VStack alignment="leading" spacing={0} modifiers={[frame({ minWidth: 104, maxWidth: 104, maxHeight: Infinity, alignment: 'topLeading' })]}>
        {dateBlock(52)}
        <Spacer />
      </VStack>
      <VStack alignment="leading" spacing={6} modifiers={[frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'topLeading' })]}>
        <HStack spacing={6} alignment="center">
          <Text modifiers={[font({ size: 12, weight: 'semibold' }), foregroundStyle(secondary)]}>Next Up</Text>
          <Spacer />
          <Link destination="patchwork:///new-task">
            <Image
              systemName="plus"
              size={15}
              modifiers={[font({ size: 15, weight: 'semibold' }), foregroundStyle(blue), widgetAccentedRenderingMode('accented')]}
            />
          </Link>
        </HStack>
        {next ? <Link destination={nextUrl}>{nextBlock(2)}</Link> : nextBlock(2)}
        <Spacer />
        <HStack spacing={12} alignment="center">
          {count('star.fill', yellow, totalToday, 'today')}
          {totalOverdue > 0 ? count('flag.fill', red, totalOverdue, 'overdue') : null}
        </HStack>
      </VStack>
    </HStack>
  );
};

export default createWidget<GlanceProps>('GlanceWidget', GlanceWidgetView);
