import { AccessoryWidgetBackground, HStack, Image, Spacer, Text, VStack, ZStack } from '@expo/ui/swift-ui';
import { font, foregroundStyle, lineLimit, monospacedDigit, widgetURL } from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type { LockProps } from './shared/types';

const LockWidgetView = (props: LockProps, env: WidgetEnvironment) => {
  'widget';
  // Defined inside the layout: expo-widgets serializes only this function's body.
  const formatDue = (dueAt: string | null): string => {
    if (!dueAt) return '';
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dueAt);
    const d = dateOnly
      ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
      : new Date(dueAt);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfDue = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const dayDiff = Math.round((startOfDue - startOfToday) / 86400000);
    const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    const hasTime = !dateOnly && !/T00:00:00/.test(dueAt);
    if (dayDiff === 0) return hasTime ? time : 'Today';
    if (dayDiff === 1) return hasTime ? `Tom ${time}` : 'Tomorrow';
    if (dayDiff === -1) return 'Yesterday';
    if (dayDiff < 0) return `${-dayDiff}d ago`;
    if (dayDiff < 7) return d.toLocaleDateString(undefined, { weekday: 'short' });
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };
  const secondary = { type: 'hierarchical', style: 'secondary' } as const;
  const total = props.totalToday + props.totalOverdue;
  if (env.widgetFamily === 'accessoryCircular') {
    return (
      <ZStack modifiers={[widgetURL('patchwork:///')]}>
        <AccessoryWidgetBackground />
        <VStack spacing={0}>
          <Image systemName="star.fill" size={10} />
          <Text modifiers={[font({ weight: 'bold', size: 20 }), monospacedDigit()]}>{String(total)}</Text>
        </VStack>
      </ZStack>
    );
  }
  if (env.widgetFamily === 'accessoryRectangular') {
    return (
      <VStack alignment="leading" spacing={1} modifiers={[widgetURL('patchwork:///')]}>
        <HStack spacing={4}>
          <Image systemName="star.fill" size={11} />
          <Text modifiers={[font({ weight: 'semibold', size: 13 }), monospacedDigit()]}>
            {props.totalOverdue > 0 ? `Today ${props.totalToday} · ${props.totalOverdue} late` : `Today ${props.totalToday}`}
          </Text>
          <Spacer />
        </HStack>
        <Text modifiers={[font({ size: 13 }), lineLimit(1)]}>{props.nextTitle ?? 'Nothing coming up'}</Text>
        {props.nextDueAt ? (
          <Text modifiers={[font({ size: 12 }), foregroundStyle(secondary), lineLimit(1)]}>
            {formatDue(props.nextDueAt)}
          </Text>
        ) : null}
      </VStack>
    );
  }
  // accessoryInline: one line, the system draws the symbol before the text.
  return (
    <HStack>
      <Image systemName="star.fill" />
      <Text>
        {props.totalOverdue > 0 ? `${props.totalToday} today · ${props.totalOverdue} overdue` : `${props.totalToday} today`}
      </Text>
    </HStack>
  );
};

export default createWidget('LockWidget', LockWidgetView);
