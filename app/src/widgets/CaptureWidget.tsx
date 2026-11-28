import { HStack, Image, Link, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  background,
  clipShape,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  padding,
  widgetAccentedRenderingMode,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

// iOS "Quick add" widget. Small is one tap target for a new to-do (small widgets only take
// `widgetURL`, so it can't hold separate links). Medium is a 2 by 2 grid of shortcuts.
// See TodayWidget.tsx for why helpers live inside the layout and how Liquid Glass works.
const CaptureWidgetView = (_props: object | undefined, env: WidgetEnvironment) => {
  'widget';
  const family = env.widgetFamily ?? 'systemSmall';
  const accented = env.widgetRenderingMode === 'accented';
  const dark = env.colorScheme === 'dark';

  const card = dark ? '#1C1C1E' : '#FFFFFF';
  const primary = { type: 'hierarchical', style: 'primary' } as const;
  const secondary = { type: 'hierarchical', style: 'secondary' } as const;
  const tileFill = { type: 'hierarchical', style: 'quinary' } as const;
  const color = (hex: string) => (accented ? primary : hex);

  if (family === 'systemSmall') {
    return (
      <VStack
        alignment="leading"
        spacing={2}
        modifiers={[containerBackground(card, 'widget'), widgetURL('patchwork:///new-task')]}>
        <Image
          systemName="plus.circle.fill"
          size={44}
          modifiers={[font({ size: 44 }), foregroundStyle(color('#1A7CF5')), widgetAccentedRenderingMode('accented')]}
        />
        <Spacer />
        <Text modifiers={[font({ size: 17, weight: 'semibold' }), foregroundStyle(primary), lineLimit(1)]}>New To-Do</Text>
        <Text modifiers={[font({ size: 12 }), foregroundStyle(secondary), lineLimit(1)]}>Patchwork</Text>
      </VStack>
    );
  }

  const actions = [
    { label: 'New To-Do', symbol: 'plus.circle.fill', hex: '#1A7CF5', url: 'patchwork:///new-task' },
    { label: 'Brain Dump', symbol: 'sparkles', hex: '#AF52DE', url: 'patchwork:///brain-dump' },
    { label: 'Focus', symbol: 'timer', hex: '#FF9500', url: 'patchwork:///pomodoro' },
    { label: 'Search', symbol: 'magnifyingglass', hex: '#8E8E93', url: 'patchwork:///search' },
  ] as const;

  const tile = (action: (typeof actions)[number]) => (
    <Link key={action.url} destination={action.url}>
      <HStack
        spacing={8}
        alignment="center"
        modifiers={[
          padding({ horizontal: 12 }),
          frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'leading' }),
          background(tileFill),
          clipShape('roundedRectangle', 14),
        ]}>
        <Image
          systemName={action.symbol}
          size={18}
          modifiers={[font({ size: 18, weight: 'semibold' }), foregroundStyle(color(action.hex)), widgetAccentedRenderingMode('accented')]}
        />
        <Text modifiers={[font({ size: 14, weight: 'semibold' }), foregroundStyle(primary), lineLimit(1)]}>{action.label}</Text>
        <Spacer />
      </HStack>
    </Link>
  );

  return (
    <VStack spacing={8} modifiers={[containerBackground(card, 'widget'), widgetURL('patchwork:///new-task')]}>
      <HStack spacing={8}>{actions.slice(0, 2).map(tile)}</HStack>
      <HStack spacing={8}>{actions.slice(2, 4).map(tile)}</HStack>
    </VStack>
  );
};

export default createWidget('CaptureWidget', CaptureWidgetView);
