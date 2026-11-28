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

import type { ListProps, WidgetTask } from './shared/types';

// Android List widget: the last opened list, Material 3 Expressive.
//   small   the list's name and how many are open, on a secondary tile
//   larger  header with an add button, then the to-dos as tonal rows
// See TodayWidget.android.tsx for why helpers live inside.
const ListWidgetView = (props: ListProps | undefined, env: WidgetEnvironment) => {
  'widget';
  const c = getMaterialColors();
  const box = env as unknown as { widthDp?: number; heightDp?: number };
  const W = box.widthDp ?? 250;
  const H = box.heightDp ?? 250;
  const tasks: WidgetTask[] = props?.tasks ?? [];
  const listName = props?.listName || 'Patchwork';
  const open = (url: string) => `open:${url}`;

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
    const hasTime = !dateOnly && !/T00:00:00/.test(dueAt);
    const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    if (dayDiff === 0) return hasTime ? `Today, ${time}` : 'Today';
    if (dayDiff === 1) return hasTime ? `Tomorrow, ${time}` : 'Tomorrow';
    if (dayDiff === -1) return 'Yesterday';
    if (dayDiff < 0) return `${-dayDiff}d late`;
    if (dayDiff < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };

  if (W < 180 || H < 150) {
    return (
      <Button target={open('patchwork:///')} modifiers={[fillMaxSize()]}>
        <Column modifiers={[fillMaxSize(), background(c.secondaryContainer), cornerRadius(28), padding(16, 14, 16, 14)]}>
          <Image source={{ uri: 'wg_list' }} tint={c.onSecondaryContainer} modifiers={[size(18, 18)]} />
          <Spacer modifiers={[height(4)]} />
          <Text color={c.onSecondaryContainer} style={{ fontSize: H < 120 ? 28 : 40, fontWeight: '800' }}>
            {String(tasks.length)}
          </Text>
          <Text color={c.onSecondaryContainer} style={{ fontSize: 12, fontWeight: '600' }} maxLines={1}>
            {listName}
          </Text>
        </Column>
      </Button>
    );
  }

  const row = (task: WidgetTask) => {
    const late = task.bucket === 'overdue';
    const due = formatDue(task.due_at);
    return (
      <Column key={task.id} modifiers={[fillMaxWidth(), padding(0, 0, 0, 4)]}>
        <Button target={open(task.href ?? 'patchwork:///')} modifiers={[fillMaxWidth()]}>
          <Row
            verticalAlignment="center"
            modifiers={[fillMaxWidth(), background(c.surfaceContainerHighest), cornerRadius(18), padding(12, 10, 12, 10)]}>
            <Image source={{ uri: 'wg_circle' }} tint={late ? c.error : c.outline} modifiers={[size(18, 18)]} />
            <Spacer modifiers={[width(12)]} />
            <Column>
              <Text color={c.onSurface} style={{ fontSize: 14, fontWeight: '500' }} maxLines={1}>
                {task.title}
              </Text>
              {due ? (
                <Text color={late ? c.error : c.onSurfaceVariant} style={{ fontSize: 11, fontWeight: late ? '600' : '400' }}>
                  {due}
                </Text>
              ) : null}
            </Column>
          </Row>
        </Button>
      </Column>
    );
  };

  return (
    <Column modifiers={[fillMaxSize(), background(c.surfaceContainerLow), cornerRadius(28), padding(12, 12, 12, 8)]}>
      <Row verticalAlignment="center" modifiers={[fillMaxWidth(), padding(6, 2, 0, 10)]}>
        <Button target={open('patchwork:///')} modifiers={[width(W - 24 - 6 - 40)]}>
          <Row verticalAlignment="center">
            <Box contentAlignment="center" modifiers={[size(28, 28), background(c.secondaryContainer), cornerRadius(14)]}>
              <Image source={{ uri: 'wg_list' }} tint={c.onSecondaryContainer} modifiers={[size(16, 16)]} />
            </Box>
            <Spacer modifiers={[width(10)]} />
            <Text color={c.onSurface} style={{ fontSize: 18, fontWeight: '700' }} maxLines={1}>
              {listName}
            </Text>
            <Text color={c.onSurfaceVariant} style={{ fontSize: 14, fontWeight: '500' }}>
              {tasks.length ? `  ${tasks.length}` : ''}
            </Text>
          </Row>
        </Button>
        <Button target={open('patchwork:///new-task')} modifiers={[size(40, 40)]}>
          <Box contentAlignment="center" modifiers={[size(40, 40), background(c.primary), cornerRadius(20)]}>
            <Image source={{ uri: 'wg_add' }} tint={c.onPrimary} modifiers={[size(20, 20)]} />
          </Box>
        </Button>
      </Row>
      {tasks.length === 0 ? (
        <Box contentAlignment="center" modifiers={[fillMaxSize(), background(c.surfaceContainer), cornerRadius(20)]}>
          <Column horizontalAlignment="center">
            <Text color={c.onSurface} style={{ fontSize: 15, fontWeight: '600' }}>
              {props?.listId ? 'All done' : 'No list yet'}
            </Text>
            <Spacer modifiers={[height(2)]} />
            <Text color={c.onSurfaceVariant} style={{ fontSize: 12 }}>
              {props?.listId ? 'Every to-do here is complete' : 'Open a list in Patchwork to pin it'}
            </Text>
          </Column>
        </Box>
      ) : (
        <LazyColumn modifiers={[fillMaxWidth()]}>{tasks.map(row)}</LazyColumn>
      )}
    </Column>
  );
};

export default createWidget<ListProps>('ListWidget', ListWidgetView, {
  generatedAt: 0,
  listId: null,
  listName: '',
  tasks: [],
});
