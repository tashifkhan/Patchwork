import {
  Box,
  Button,
  Column,
  getMaterialColors,
  Image,
  LazyColumn,
  Row,
  Spacer,
  Text,
} from '@expo/ui/jetpack-compose';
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

import type { ProgressProps, WidgetTask } from './shared/types';

// Android Progress widget: today as a ring, Material 3 Expressive style (thick, round caps).
//   square  the ring fills the tile; done / total in the middle
//   wide    the ring on the left, the next to-dos on the right
// "Done today" is to-dos completed and last changed today (there's no completion time).
// See TodayWidget.android.tsx for why helpers live inside.
const ProgressWidgetView = (props: ProgressProps | undefined, env: WidgetEnvironment) => {
  'widget';
  const c = getMaterialColors();
  const box = env as unknown as { widthDp?: number; heightDp?: number };
  const W = box.widthDp ?? 160;
  const H = box.heightDp ?? 160;
  const done = props?.doneToday ?? 0;
  const left = (props?.leftToday ?? 0) + (props?.overdue ?? 0);
  const total = done + left;
  const fraction = total === 0 ? 1 : done / total;
  // The ring comes in 24ths; anything started shows at least one step.
  const step = fraction <= 0 ? 0 : Math.max(1, Math.round(fraction * 24));
  const next: WidgetTask[] = props?.next ?? [];
  const open = (url: string) => `open:${url}`;
  const wide = W >= 250;

  const ringSize = Math.max(64, Math.min(wide ? H - 24 : Math.min(W, H) - 28, 150));
  const big = ringSize >= 110;

  const ring = (
    <Box contentAlignment="center" modifiers={[size(ringSize, ringSize)]}>
      {/* Drawn rings (plugins/widget-android): Glance's own circular indicator has a fixed size. */}
      <Image
        source={{ uri: 'wg_ring_track' }}
        tint={left === 0 ? c.tertiaryContainer : c.primaryContainer}
        modifiers={[size(ringSize, ringSize)]}
      />
      {step > 0 ? (
        <Image
          source={{ uri: `wg_ring_${step}` }}
          tint={left === 0 ? c.tertiary : c.primary}
          modifiers={[size(ringSize, ringSize)]}
        />
      ) : null}
      <Column horizontalAlignment="center">
        {total === 0 || left === 0 ? (
          <Image source={{ uri: 'wg_check' }} tint={c.tertiary} modifiers={[size(big ? 34 : 24, big ? 34 : 24)]} />
        ) : (
          <Text color={c.onSurface} style={{ fontSize: big ? 30 : 20, fontWeight: '800' }}>
            {`${done}/${total}`}
          </Text>
        )}
        <Text color={c.onSurfaceVariant} style={{ fontSize: big ? 12 : 10, fontWeight: '500' }}>
          {total === 0 ? 'Free day' : left === 0 ? 'All done' : `${left} left`}
        </Text>
      </Column>
    </Box>
  );

  if (!wide) {
    return (
      <Button target={open('patchwork:///')} modifiers={[fillMaxSize()]}>
        <Box contentAlignment="center" modifiers={[fillMaxSize(), background(c.surfaceContainerLow), cornerRadius(28)]}>
          {ring}
        </Box>
      </Button>
    );
  }

  const listWidth = W - 24 - ringSize - 16;
  return (
    <Row
      verticalAlignment="center"
      modifiers={[fillMaxSize(), background(c.surfaceContainerLow), cornerRadius(28), padding(12, 12, 12, 12)]}>
      <Button target={open('patchwork:///')} modifiers={[size(ringSize, ringSize)]}>
        {ring}
      </Button>
      <Spacer modifiers={[width(16)]} />
      <Column modifiers={[width(listWidth), fillMaxHeight()]}>
        <Text color={c.onSurface} style={{ fontSize: 16, fontWeight: '700' }} maxLines={1}>
          {left === 0 ? 'Nothing left today' : 'Still to do'}
        </Text>
        <Text color={c.onSurfaceVariant} style={{ fontSize: 12 }} maxLines={1}>
          {`${done} done today${props?.overdue ? ` · ${props.overdue} overdue` : ''}`}
        </Text>
        <Spacer modifiers={[height(8)]} />
        <LazyColumn modifiers={[fillMaxWidth()]}>
          {next.map((task) => (
            <Column key={task.id} modifiers={[fillMaxWidth(), padding(0, 0, 0, 4)]}>
              <Button target={open(task.href ?? 'patchwork:///')} modifiers={[fillMaxWidth()]}>
                <Row
                  verticalAlignment="center"
                  modifiers={[
                    fillMaxWidth(),
                    background(task.bucket === 'overdue' ? c.errorContainer : c.surfaceContainerHighest),
                    cornerRadius(16),
                    padding(10, 8, 10, 8),
                  ]}>
                  <Image
                    source={{ uri: 'wg_circle' }}
                    tint={task.bucket === 'overdue' ? c.onErrorContainer : c.outline}
                    modifiers={[size(14, 14)]}
                  />
                  <Spacer modifiers={[width(8)]} />
                  <Text
                    color={task.bucket === 'overdue' ? c.onErrorContainer : c.onSurface}
                    style={{ fontSize: 13, fontWeight: '500' }}
                    maxLines={1}>
                    {task.title}
                  </Text>
                </Row>
              </Button>
            </Column>
          ))}
        </LazyColumn>
      </Column>
    </Row>
  );
};

export default createWidget<ProgressProps>('ProgressWidget', ProgressWidgetView, {
  generatedAt: 0,
  doneToday: 0,
  leftToday: 0,
  overdue: 0,
  open: 0,
  next: [],
});
