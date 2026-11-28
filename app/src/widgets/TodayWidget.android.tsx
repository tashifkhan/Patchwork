import { Box, Button, Column, getMaterialColors, Image, LazyColumn, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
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

import type { TodayProps, WidgetTask } from './shared/types';

// Android Today widget, Material 3 Expressive.
//
// Sizes (the launcher hands us the real size, see patches/expo-widgets):
//   small  (under ~180dp either way)  the count in display type, "due today", an overdue chip
//   larger                             date header, round add button, then the to-dos as
//                                      tonal rows that scroll; overdue rows in error tones
//
// expo-widgets serializes only this function's source and evaluates it in the widget
// runtime, where `@expo/ui/jetpack-compose` exports are globals. Anything declared
// outside the function is missing at runtime, so every helper lives inside it.
// Tapping uses `open:<deep link>` targets, which the patched runtime turns into an
// activity launch.
const TodayWidgetView = (props: TodayProps | undefined, env: WidgetEnvironment) => {
  'widget';
  const c = getMaterialColors();
  const box = env as unknown as { widthDp?: number; heightDp?: number };
  const W = box.widthDp ?? 250;
  const H = box.heightDp ?? 250;
  const tasks: WidgetTask[] = props?.tasks ?? [];
  const overdue = props?.totalOverdue ?? 0;
  const total = (props?.totalToday ?? 0) + overdue;
  const now = new Date();
  const weekday = now.toLocaleDateString(undefined, { weekday: 'long' });
  const date = now.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

  const dueLabel = (dueAt: string | null, isOverdue: boolean): string => {
    if (!dueAt) return '';
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dueAt);
    const d = dateOnly
      ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
      : new Date(dueAt);
    if (Number.isNaN(d.getTime())) return '';
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diff = Math.round((day - start) / 86400000);
    if (isOverdue && diff < 0) return diff === -1 ? 'Yesterday' : `${-diff}d late`;
    if (dateOnly || /T00:00:00/.test(dueAt)) return '';
    return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  };

  const open = (url: string) => `open:${url}`;

  // Small: one big number, like a stat tile.
  if (W < 180 || H < 150) {
    return (
      <Button target={open('patchwork:///')} modifiers={[fillMaxSize()]}>
        <Column
          modifiers={[fillMaxSize(), background(c.primaryContainer), cornerRadius(28), padding(16, 14, 16, 14)]}>
          <Row verticalAlignment="center">
            <Image source={{ uri: 'wg_star' }} tint={c.onPrimaryContainer} modifiers={[size(16, 16)]} />
            <Spacer modifiers={[width(6)]} />
            <Text color={c.onPrimaryContainer} style={{ fontSize: 14, fontWeight: '600' }}>
              Today
            </Text>
          </Row>
          <Spacer modifiers={[height(H < 120 ? 0 : 6)]} />
          <Text color={c.onPrimaryContainer} style={{ fontSize: H < 120 ? 34 : 48, fontWeight: '700' }}>
            {String(total)}
          </Text>
          <Text color={c.onPrimaryContainer} style={{ fontSize: 12 }} maxLines={1}>
            {total === 0 ? 'All clear' : overdue > 0 ? `${overdue} overdue` : total === 1 ? 'to-do left' : 'to-dos left'}
          </Text>
        </Column>
      </Button>
    );
  }

  const rowWidth = W - 24;
  const textWidth = rowWidth - 24 - 18 - 12 - 64;

  const row = (task: WidgetTask) => {
    const late = task.bucket === 'overdue';
    const due = dueLabel(task.due_at, late);
    return (
      <Column key={task.id} modifiers={[fillMaxWidth(), padding(0, 0, 0, 4)]}>
        <Button target={open(task.href ?? `patchwork:///task/${encodeURIComponent(task.uid)}`)} modifiers={[fillMaxWidth()]}>
          <Row
            verticalAlignment="center"
            modifiers={[
              fillMaxWidth(),
              background(late ? c.errorContainer : c.surfaceContainerHighest),
              cornerRadius(20),
              padding(12, 11, 12, 11),
            ]}>
            <Image
              source={{ uri: 'wg_circle' }}
              tint={late ? c.onErrorContainer : c.outline}
              modifiers={[size(18, 18)]}
            />
            <Spacer modifiers={[width(12)]} />
            <Column modifiers={[width(textWidth)]}>
              <Text color={late ? c.onErrorContainer : c.onSurface} style={{ fontSize: 14, fontWeight: '500' }} maxLines={1}>
                {task.title}
              </Text>
              {W >= 260 && task.list_name ? (
                <Text color={late ? c.onErrorContainer : c.onSurfaceVariant} style={{ fontSize: 11 }} maxLines={1}>
                  {task.list_name}
                </Text>
              ) : null}
            </Column>
            <Box contentAlignment="centerEnd" modifiers={[width(64)]}>
              <Text color={late ? c.onErrorContainer : c.primary} style={{ fontSize: 12, fontWeight: '600' }} maxLines={1}>
                {due}
              </Text>
            </Box>
          </Row>
        </Button>
      </Column>
    );
  };

  return (
    <Column modifiers={[fillMaxSize(), background(c.surfaceContainer), cornerRadius(28), padding(12, 12, 12, 8)]}>
      {/* Header: date on the left, a round add button on the right. */}
      <Row verticalAlignment="center" modifiers={[fillMaxWidth(), padding(6, 2, 0, 10)]}>
        <Button target={open('patchwork:///')} modifiers={[width(rowWidth - 6 - 44)]}>
          <Column modifiers={[fillMaxWidth()]}>
            <Text color={c.primary} style={{ fontSize: 22, fontWeight: '700' }} maxLines={1}>
              {weekday}
            </Text>
            <Text color={c.onSurfaceVariant} style={{ fontSize: 12, fontWeight: '500' }} maxLines={1}>
              {total === 0 ? date : `${date} · ${total} to do${overdue ? ` · ${overdue} late` : ''}`}
            </Text>
          </Column>
        </Button>
        <Button target={open('patchwork:///new-task')} modifiers={[size(44, 44)]}>
          <Box contentAlignment="center" modifiers={[size(44, 44), background(c.primary), cornerRadius(22)]}>
            <Image source={{ uri: 'wg_add' }} tint={c.onPrimary} modifiers={[size(22, 22)]} />
          </Box>
        </Button>
      </Row>
      {tasks.length === 0 ? (
        <Box contentAlignment="center" modifiers={[fillMaxSize(), background(c.surfaceContainerHigh), cornerRadius(20)]}>
          <Column horizontalAlignment="center">
            <Box contentAlignment="center" modifiers={[size(48, 48), background(c.tertiaryContainer), cornerRadius(24)]}>
              <Image source={{ uri: 'wg_check' }} tint={c.onTertiaryContainer} modifiers={[size(26, 26)]} />
            </Box>
            <Spacer modifiers={[height(8)]} />
            <Text color={c.onSurface} style={{ fontSize: 15, fontWeight: '600' }}>
              All clear
            </Text>
            <Text color={c.onSurfaceVariant} style={{ fontSize: 12 }}>
              Nothing due today
            </Text>
          </Column>
        </Box>
      ) : (
        <LazyColumn modifiers={[fillMaxWidth()]}>{tasks.map(row)}</LazyColumn>
      )}
    </Column>
  );
};

export default createWidget<TodayProps>('TodayWidget', TodayWidgetView, {
  generatedAt: 0,
  tasks: [],
  totalToday: 0,
  totalOverdue: 0,
});
