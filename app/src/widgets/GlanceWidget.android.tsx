import { Box, Button, Column, getMaterialColors, Image, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
import {
  background,
  cornerRadius,
  fillMaxHeight,
  fillMaxSize,
  fillMaxWidth,
  height,
  padding,
  size,
  width,
} from '@expo/ui/jetpack-compose/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type { GlanceProps } from './shared/types';

// Android "Next up" widget, in the spirit of the big-type KWGT clock and date widgets:
//   the day of the month in display type on a primary block, the weekday and month
//   beside it, and the next to-do on a tonal card with its time.
//   narrow  the date block alone, with the next to-do's title under it
//   short   one row: date block, then the next to-do
// See TodayWidget.android.tsx for why helpers live inside.
const GlanceWidgetView = (props: GlanceProps | undefined, env: WidgetEnvironment) => {
  'widget';
  const c = getMaterialColors();
  const box = env as unknown as { widthDp?: number; heightDp?: number };
  const W = box.widthDp ?? 320;
  const H = box.heightDp ?? 160;
  const now = new Date();
  const weekday = now.toLocaleDateString(undefined, { weekday: 'long' });
  const month = now.toLocaleDateString(undefined, { month: 'long' });
  const next = props?.next ?? null;
  const today = props?.totalToday ?? 0;
  const overdue = props?.totalOverdue ?? 0;
  const open = (url: string) => `open:${url}`;
  const target = open(next?.href ?? 'patchwork:///');

  const counts =
    today === 0 && overdue === 0 ? 'Nothing due today' : `${today} today${overdue ? ` · ${overdue} overdue` : ''}`;

  // Narrow: a tall date tile.
  if (W < 200) {
    return (
      <Button target={target} modifiers={[fillMaxSize()]}>
        <Column modifiers={[fillMaxSize(), background(c.primaryContainer), cornerRadius(28), padding(16, 12, 16, 12)]}>
          <Text color={c.onPrimaryContainer} style={{ fontSize: 13, fontWeight: '600' }} maxLines={1}>
            {weekday}
          </Text>
          <Text color={c.onPrimaryContainer} style={{ fontSize: H < 130 ? 40 : 56, fontWeight: '800' }}>
            {String(now.getDate())}
          </Text>
          {H >= 130 ? (
            <Text color={c.onPrimaryContainer} style={{ fontSize: 12 }} maxLines={2}>
              {next ? next.title : counts}
            </Text>
          ) : null}
        </Column>
      </Button>
    );
  }

  const tile = Math.min(H - 24, 132);
  const cardWidth = W - 24 - tile - 10;

  return (
    <Row modifiers={[fillMaxSize(), background(c.surfaceContainerLow), cornerRadius(28), padding(12, 12, 12, 12)]}>
      {/* The date block. */}
      <Button target={open('patchwork:///calendar')} modifiers={[size(tile, H - 24)]}>
        <Column
          horizontalAlignment="center"
          verticalAlignment="center"
          modifiers={[fillMaxSize(), background(c.primary), cornerRadius(24)]}>
          <Text color={c.onPrimary} style={{ fontSize: 12, fontWeight: '600' }} maxLines={1}>
            {month.toUpperCase()}
          </Text>
          <Text color={c.onPrimary} style={{ fontSize: H < 140 ? 40 : 58, fontWeight: '800' }}>
            {String(now.getDate())}
          </Text>
          {H >= 140 ? (
            <Text color={c.onPrimary} style={{ fontSize: 12, fontWeight: '500' }} maxLines={1}>
              {weekday}
            </Text>
          ) : null}
        </Column>
      </Button>
      <Spacer modifiers={[width(10)]} />
      {/* The next to-do. */}
      <Button target={target} modifiers={[width(cardWidth), fillMaxHeight()]}>
        <Column modifiers={[fillMaxSize(), background(c.surfaceContainerHighest), cornerRadius(24), padding(16, 12, 16, 12)]}>
          <Row verticalAlignment="center">
            <Image source={{ uri: 'wg_clock' }} tint={c.primary} modifiers={[size(14, 14)]} />
            <Spacer modifiers={[width(6)]} />
            <Text color={c.primary} style={{ fontSize: 12, fontWeight: '700' }} maxLines={1}>
              {next ? `Next · ${props?.nextLabel ?? ''}` : 'Next up'}
            </Text>
          </Row>
          <Spacer modifiers={[height(6)]} />
          <Text color={c.onSurface} style={{ fontSize: H < 140 ? 16 : 20, fontWeight: '600' }} maxLines={H < 140 ? 1 : 3}>
            {next ? next.title : 'You are all caught up'}
          </Text>
          {H >= 140 ? (
            <Column modifiers={[fillMaxWidth()]}>
              <Spacer modifiers={[height(6)]} />
              <Row verticalAlignment="center">
                {overdue > 0 ? (
                  <Box modifiers={[size(6, 6), cornerRadius(3), background(c.error)]} />
                ) : (
                  <Box modifiers={[size(6, 6), cornerRadius(3), background(c.primary)]} />
                )}
                <Spacer modifiers={[width(6)]} />
                <Text color={c.onSurfaceVariant} style={{ fontSize: 12 }} maxLines={1}>
                  {counts}
                </Text>
              </Row>
            </Column>
          ) : null}
        </Column>
      </Button>
    </Row>
  );
};

export default createWidget<GlanceProps>('GlanceWidget', GlanceWidgetView, {
  generatedAt: 0,
  totalToday: 0,
  totalOverdue: 0,
  nextLabel: null,
});
