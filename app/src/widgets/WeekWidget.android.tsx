import { Box, Button, Column, getMaterialColors, LazyColumn, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
import {
  background,
  cornerRadius,
  fillMaxSize,
  fillMaxWidth,
  height,
  padding,
  size,
  width,
} from '@expo/ui/jetpack-compose/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type { WeekProps, WidgetDay, WidgetScheduleItem, WidgetTask } from './shared/types';

// Android Week widget, Material 3 Expressive.
//   strip     seven days from today; today is a filled primary circle, days with
//             to-dos get one to three dots under the date
//   schedule  when there's height for it: today's timed to-dos with the time in a
//             primary column, then "Anytime" to-dos as tonal chips
// Columns are sized from the real widget width (see patches/expo-widgets), since
// Glance has no weight modifier. See TodayWidget.android.tsx for why helpers live inside.
const WeekWidgetView = (props: WeekProps | undefined, env: WidgetEnvironment) => {
  'widget';
  const c = getMaterialColors();
  const box = env as unknown as { widthDp?: number; heightDp?: number };
  const W = box.widthDp ?? 320;
  const H = box.heightDp ?? 250;
  const days: WidgetDay[] = props?.days ?? [];
  const schedule: WidgetScheduleItem[] = props?.schedule ?? [];
  const anytime: WidgetTask[] = props?.anytime ?? [];
  const open = (url: string) => `open:${url}`;

  const inner = W - 24;
  const col = Math.floor(inner / 7);
  const circle = Math.min(36, col - 4);
  const month = new Date().toLocaleDateString(undefined, { month: 'long' });

  const dayCell = (day: WidgetDay, index: number) => {
    const today = index === 0;
    const dots = Math.min(3, day.count);
    return (
      <Column key={day.key} horizontalAlignment="center" modifiers={[width(col)]}>
        <Text color={today ? c.primary : c.onSurfaceVariant} style={{ fontSize: 11, fontWeight: today ? '700' : '500' }}>
          {day.weekday}
        </Text>
        <Spacer modifiers={[height(4)]} />
        <Box
          contentAlignment="center"
          modifiers={[size(circle, circle), cornerRadius(circle / 2), background(today ? c.primary : c.surfaceContainer)]}>
          <Text color={today ? c.onPrimary : c.onSurface} style={{ fontSize: 15, fontWeight: today ? '700' : '500' }}>
            {String(day.day)}
          </Text>
        </Box>
        <Spacer modifiers={[height(4)]} />
        <Row modifiers={[height(5)]}>
          {Array.from({ length: dots }, (_, i) => (
            <Row key={i}>
              {i > 0 ? <Spacer modifiers={[width(3)]} /> : null}
              <Box modifiers={[size(5, 5), cornerRadius(3), background(today ? c.primary : c.outline)]} />
            </Row>
          ))}
        </Row>
      </Column>
    );
  };

  const strip = (
    <Row verticalAlignment="top" modifiers={[fillMaxWidth()]}>
      {days.map(dayCell)}
    </Row>
  );

  // Short: just the strip.
  if (H < 170) {
    return (
      <Button target={open('patchwork:///calendar')} modifiers={[fillMaxSize()]}>
        <Column modifiers={[fillMaxSize(), background(c.surfaceContainerLow), cornerRadius(28), padding(12, 12, 12, 8)]}>
          {strip}
        </Column>
      </Button>
    );
  }

  const timeWidth = 64;
  const textWidth = inner - 16 - timeWidth - 12 - 8;

  const scheduleRow = (item: WidgetScheduleItem) => (
    <Column key={item.id} modifiers={[fillMaxWidth(), padding(0, 0, 0, 4)]}>
      <Button target={open(item.href)} modifiers={[fillMaxWidth()]}>
        <Row
          verticalAlignment="center"
          modifiers={[fillMaxWidth(), background(c.surfaceContainerHighest), cornerRadius(18), padding(12, 10, 12, 10)]}>
          <Column modifiers={[width(timeWidth)]}>
            <Text color={item.overdue ? c.onSurfaceVariant : c.primary} style={{ fontSize: 13, fontWeight: '700' }} maxLines={1}>
              {item.start}
            </Text>
            {item.end ? (
              <Text color={c.onSurfaceVariant} style={{ fontSize: 11 }} maxLines={1}>
                {item.end}
              </Text>
            ) : null}
          </Column>
          <Box modifiers={[size(3, 28), cornerRadius(2), background(item.overdue ? c.outlineVariant : c.primary)]} />
          <Spacer modifiers={[width(12)]} />
          <Column modifiers={[width(textWidth)]}>
            <Text color={c.onSurface} style={{ fontSize: 14, fontWeight: '500' }} maxLines={1}>
              {item.title}
            </Text>
            <Text color={c.onSurfaceVariant} style={{ fontSize: 11 }} maxLines={1}>
              {item.list_name}
            </Text>
          </Column>
        </Row>
      </Button>
    </Column>
  );

  const anytimeRow = (task: WidgetTask) => (
    <Column key={task.id} modifiers={[fillMaxWidth(), padding(0, 0, 0, 4)]}>
      <Button target={open(task.href ?? 'patchwork:///calendar')} modifiers={[fillMaxWidth()]}>
        <Row
          verticalAlignment="center"
          modifiers={[
            fillMaxWidth(),
            background(task.bucket === 'overdue' ? c.errorContainer : c.secondaryContainer),
            cornerRadius(18),
            padding(14, 9, 14, 9),
          ]}>
          <Text
            color={task.bucket === 'overdue' ? c.onErrorContainer : c.onSecondaryContainer}
            style={{ fontSize: 13, fontWeight: '500' }}
            maxLines={1}>
            {task.title}
          </Text>
        </Row>
      </Button>
    </Column>
  );

  const empty = schedule.length === 0 && anytime.length === 0;

  return (
    <Column modifiers={[fillMaxSize(), background(c.surfaceContainerLow), cornerRadius(28), padding(12, 12, 12, 8)]}>
      <Button target={open('patchwork:///calendar')} modifiers={[fillMaxWidth()]}>
        <Column modifiers={[fillMaxWidth()]}>
          <Text color={c.onSurface} style={{ fontSize: 16, fontWeight: '700' }} modifiers={[padding(6, 0, 0, 8)]}>
            {month}
          </Text>
          {strip}
        </Column>
      </Button>
      <Spacer modifiers={[height(8)]} />
      {empty ? (
        <Box contentAlignment="center" modifiers={[fillMaxSize(), background(c.surfaceContainer), cornerRadius(20)]}>
          <Text color={c.onSurfaceVariant} style={{ fontSize: 13 }}>
            Nothing planned today
          </Text>
        </Box>
      ) : (
        <LazyColumn modifiers={[fillMaxWidth()]}>
          {schedule.map(scheduleRow)}
          {anytime.length ? (
            <Text color={c.onSurfaceVariant} style={{ fontSize: 12, fontWeight: '600' }} modifiers={[padding(6, 4, 0, 6)]}>
              Anytime
            </Text>
          ) : null}
          {anytime.map(anytimeRow)}
        </LazyColumn>
      )}
    </Column>
  );
};

export default createWidget<WeekProps>('WeekWidget', WeekWidgetView, {
  generatedAt: 0,
  days: [],
  schedule: [],
  anytime: [],
});
