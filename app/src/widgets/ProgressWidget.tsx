import { Gauge, HStack, Image, Link, Spacer, Text, VStack, ZStack } from '@expo/ui/swift-ui';
import {
  containerBackground,
  font,
  foregroundStyle,
  frame,
  gaugeStyle,
  lineLimit,
  monospacedDigit,
  scaleEffect,
  tint,
  widgetAccentedRenderingMode,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type { ProgressProps, WidgetTask } from './shared/types';

// iOS Progress widget: a ring of done against done plus left for today, Things style.
// See TodayWidget.tsx for why helpers live inside the layout and how Liquid Glass works.
const ProgressWidgetView = (props: ProgressProps | undefined, env: WidgetEnvironment) => {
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

  const done = props?.doneToday ?? 0;
  const left = (props?.leftToday ?? 0) + (props?.overdue ?? 0);
  const total = done + left;
  const fraction = total > 0 ? done / total : 0;
  const allDone = total > 0 && left === 0;
  const next: WidgetTask[] = props?.next ?? [];

  // The accessory capacity gauge draws a closed ring; scaled up it reads as a Things-style ring.
  // `frame` reserves the scaled size, since scaleEffect doesn't change layout.
  const ring = (size: number) => (
    <ZStack modifiers={[frame({ width: size, height: size })]}>
      <Gauge
        value={fraction}
        modifiers={[
          gaugeStyle('circularCapacity'),
          tint(allDone && !accented ? '#34C759' : blue),
          scaleEffect(size / 58),
          widgetAccentedRenderingMode('accented'),
        ]}
        currentValueLabel={
          allDone ? (
            <Image systemName="checkmark" size={16} modifiers={[font({ size: 16, weight: 'bold' })]} />
          ) : (
            <Text modifiers={[font({ size: 15, weight: 'semibold' }), monospacedDigit()]}>
              {`${Math.round(fraction * 100)}%`}
            </Text>
          )
        }
      />
    </ZStack>
  );

  const summary = total === 0 ? 'Nothing due today' : allDone ? 'All done' : `${done} of ${total} done`;

  const header = (
    <HStack spacing={6} alignment="center">
      <Image
        systemName="checkmark.circle.fill"
        size={14}
        modifiers={[foregroundStyle(blue), widgetAccentedRenderingMode('accented')]}
      />
      <Text modifiers={[font({ size: 15, weight: 'semibold' }), foregroundStyle(primary)]}>Progress</Text>
      <Spacer />
      {isSmall ? null : (
        <Link destination="patchwork:///new-task">
          <Image
            systemName="plus"
            size={15}
            modifiers={[font({ size: 15, weight: 'semibold' }), foregroundStyle(blue), widgetAccentedRenderingMode('accented')]}
          />
        </Link>
      )}
    </HStack>
  );

  const caption = (
    <VStack alignment={isSmall ? 'center' : 'leading'} spacing={1}>
      <Text modifiers={[font({ size: 13, weight: 'medium' }), monospacedDigit(), foregroundStyle(primary), lineLimit(1)]}>
        {summary}
      </Text>
      {(props?.overdue ?? 0) > 0 ? (
        <Text modifiers={[font({ size: 11, weight: 'medium' }), monospacedDigit(), foregroundStyle(red), lineLimit(1)]}>
          {`${props?.overdue} overdue`}
        </Text>
      ) : null}
    </VStack>
  );

  if (isSmall) {
    return (
      <VStack alignment="center" spacing={6} modifiers={[containerBackground(card, 'widget'), widgetURL('patchwork:///')]}>
        {header}
        <Spacer />
        {ring(66)}
        <Spacer />
        {caption}
      </VStack>
    );
  }

  const row = (task: WidgetTask) => (
    <Link key={task.id} destination={task.href ?? `patchwork:///task/${encodeURIComponent(task.uid)}`}>
      <HStack spacing={8} alignment="center">
        <Image systemName="square" size={15} modifiers={[foregroundStyle(tertiary)]} />
        <Text modifiers={[font({ size: 13 }), foregroundStyle(primary), lineLimit(1)]}>{task.title}</Text>
        <Spacer />
        {task.bucket === 'overdue' ? (
          <Image systemName="flag.fill" size={9} modifiers={[foregroundStyle(red)]} />
        ) : null}
      </HStack>
    </Link>
  );

  const shown = next.slice(0, 4);
  return (
    <VStack alignment="leading" spacing={8} modifiers={[containerBackground(card, 'widget'), widgetURL('patchwork:///')]}>
      {header}
      <HStack spacing={16} alignment="center">
        <VStack alignment="leading" spacing={6}>
          {ring(60)}
          {caption}
        </VStack>
        <VStack alignment="leading" spacing={6} modifiers={[frame({ maxWidth: Infinity, alignment: 'topLeading' })]}>
          {shown.length === 0 ? (
            <Text modifiers={[font({ size: 13 }), foregroundStyle(secondary)]}>
              {allDone ? 'Today is clear.' : 'No open to-dos for today.'}
            </Text>
          ) : (
            shown.map(row)
          )}
          {left > shown.length && shown.length > 0 ? (
            <Text modifiers={[font({ size: 12 }), foregroundStyle(tertiary)]}>{`+${left - shown.length} more`}</Text>
          ) : null}
        </VStack>
      </HStack>
      <Spacer />
    </VStack>
  );
};

export default createWidget<ProgressProps>('ProgressWidget', ProgressWidgetView);
