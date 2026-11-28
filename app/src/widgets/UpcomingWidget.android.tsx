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

import type { UpcomingProps, WidgetTask } from './shared/types';

// Android Upcoming widget, Material 3 Expressive.
//   short   four count tiles: overdue, today, tomorrow, later
//   taller  a header, then each group as a tonal label chip over its to-dos
// See TodayWidget.android.tsx for why helpers live inside.
const UpcomingWidgetView = (props: UpcomingProps | undefined, env: WidgetEnvironment) => {
  'widget';
  const c = getMaterialColors();
  const box = env as unknown as { widthDp?: number; heightDp?: number };
  const W = box.widthDp ?? 320;
  const H = box.heightDp ?? 250;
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
    if (dayDiff === 0 || dayDiff === 1) return hasTime ? time : '';
    if (dayDiff === -1) return 'Yesterday';
    if (dayDiff < 0) return `${-dayDiff}d late`;
    if (dayDiff < 7) return d.toLocaleDateString(undefined, { weekday: 'short' });
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };

  const groups = [
    { label: 'Overdue', bg: c.errorContainer, fg: c.onErrorContainer, tasks: props?.overdue ?? [] },
    { label: 'Today', bg: c.primaryContainer, fg: c.onPrimaryContainer, tasks: props?.today ?? [] },
    { label: 'Tomorrow', bg: c.secondaryContainer, fg: c.onSecondaryContainer, tasks: props?.tomorrow ?? [] },
    { label: 'Later', bg: c.tertiaryContainer, fg: c.onTertiaryContainer, tasks: props?.upcoming ?? [] },
  ];
  const total = groups.reduce((sum, group) => sum + group.tasks.length, 0);

  // Short: count tiles.
  if (H < 170) {
    const gap = 6;
    const tileW = Math.floor((W - 16 - gap * 3) / 4);
    return (
      <Button target={open('patchwork:///')} modifiers={[fillMaxSize()]}>
        <Row modifiers={[fillMaxSize(), background(c.surfaceContainerLow), cornerRadius(28), padding(8, 8, 8, 8)]}>
          {groups.map((group, i) => (
            <Row key={group.label}>
              {i > 0 ? <Spacer modifiers={[width(gap)]} /> : null}
              <Column modifiers={[size(tileW, H - 16), background(group.bg), cornerRadius(20), padding(10, 8, 10, 8)]}>
                <Text color={group.fg} style={{ fontSize: H < 120 ? 24 : 32, fontWeight: '800' }}>
                  {String(group.tasks.length)}
                </Text>
                <Text color={group.fg} style={{ fontSize: 11, fontWeight: '600' }} maxLines={1}>
                  {group.label}
                </Text>
              </Column>
            </Row>
          ))}
        </Row>
      </Button>
    );
  }

  const shown = groups.filter((group) => group.tasks.length > 0);
  const rows: React.JSX.Element[] = [];
  for (const group of shown) {
    rows.push(
      <Row key={`h-${group.label}`} modifiers={[fillMaxWidth(), padding(2, rows.length === 0 ? 0 : 6, 0, 6)]}>
        <Box modifiers={[background(group.bg), cornerRadius(10), padding(10, 3, 10, 3)]}>
          <Text color={group.fg} style={{ fontSize: 11, fontWeight: '700' }}>
            {`${group.label} · ${group.tasks.length}`}
          </Text>
        </Box>
      </Row>
    );
    for (const task of group.tasks as WidgetTask[]) {
      const due = formatDue(task.due_at);
      const meta = [due, W >= 260 ? task.list_name : ''].filter(Boolean).join(' · ');
      const late = group.label === 'Overdue';
      rows.push(
        <Column key={`${group.label}-${task.id}`} modifiers={[fillMaxWidth(), padding(0, 0, 0, 4)]}>
          <Button target={open(task.href ?? 'patchwork:///')} modifiers={[fillMaxWidth()]}>
            <Row
              verticalAlignment="center"
              modifiers={[fillMaxWidth(), background(c.surfaceContainerHighest), cornerRadius(18), padding(12, 9, 12, 9)]}>
              <Image source={{ uri: 'wg_circle' }} tint={late ? c.error : c.outline} modifiers={[size(16, 16)]} />
              <Spacer modifiers={[width(10)]} />
              <Column>
                <Text color={c.onSurface} style={{ fontSize: 14, fontWeight: '500' }} maxLines={1}>
                  {task.title}
                </Text>
                {meta ? (
                  <Text color={late ? c.error : c.onSurfaceVariant} style={{ fontSize: 11 }} maxLines={1}>
                    {meta}
                  </Text>
                ) : null}
              </Column>
            </Row>
          </Button>
        </Column>
      );
    }
  }

  return (
    <Column modifiers={[fillMaxSize(), background(c.surfaceContainerLow), cornerRadius(28), padding(12, 12, 12, 8)]}>
      <Row verticalAlignment="center" modifiers={[fillMaxWidth(), padding(6, 2, 0, 10)]}>
        <Button target={open('patchwork:///')} modifiers={[width(W - 24 - 6 - 40)]}>
          <Row verticalAlignment="center">
            <Image source={{ uri: 'wg_calendar' }} tint={c.primary} modifiers={[size(18, 18)]} />
            <Spacer modifiers={[width(8)]} />
            <Text color={c.onSurface} style={{ fontSize: 18, fontWeight: '700' }}>
              Upcoming
            </Text>
            <Text color={c.onSurfaceVariant} style={{ fontSize: 14, fontWeight: '500' }}>
              {total ? `  ${total}` : ''}
            </Text>
          </Row>
        </Button>
        <Button target={open('patchwork:///new-task')} modifiers={[size(40, 40)]}>
          <Box contentAlignment="center" modifiers={[size(40, 40), background(c.primary), cornerRadius(20)]}>
            <Image source={{ uri: 'wg_add' }} tint={c.onPrimary} modifiers={[size(20, 20)]} />
          </Box>
        </Button>
      </Row>
      {rows.length === 0 ? (
        <Box contentAlignment="center" modifiers={[fillMaxSize(), background(c.surfaceContainer), cornerRadius(20)]}>
          <Column horizontalAlignment="center">
            <Text color={c.onSurface} style={{ fontSize: 15, fontWeight: '600' }}>
              All caught up
            </Text>
            <Spacer modifiers={[height(2)]} />
            <Text color={c.onSurfaceVariant} style={{ fontSize: 12 }}>
              New due dates show up here
            </Text>
          </Column>
        </Box>
      ) : (
        <LazyColumn modifiers={[fillMaxWidth()]}>{rows}</LazyColumn>
      )}
    </Column>
  );
};

export default createWidget<UpcomingProps>('UpcomingWidget', UpcomingWidgetView, {
  generatedAt: 0,
  overdue: [],
  today: [],
  tomorrow: [],
  upcoming: [],
});
