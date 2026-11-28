import { Box, Button, Column, getMaterialColors, Image, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
import {
  background,
  cornerRadius,
  fillMaxSize,
  height,
  padding,
  size,
  width,
} from '@expo/ui/jetpack-compose/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

// Android Quick add widget: shortcuts, no data.
//   one row (1 cell high)  a wide "New to-do" pill, then round tonal buttons for the
//                          brain dump, a focus block and search
//   taller                 a 2x2 grid of shaped tiles, each in its own container colour
//   tiny                   just the add button
// See TodayWidget.android.tsx for why helpers live inside.
const CaptureWidgetView = (_props: Record<string, never> | undefined, env: WidgetEnvironment) => {
  'widget';
  const c = getMaterialColors();
  const box = env as unknown as { widthDp?: number; heightDp?: number };
  const W = box.widthDp ?? 320;
  const H = box.heightDp ?? 70;

  const actions = [
    { key: 'new', label: 'New to-do', icon: 'wg_add', url: 'patchwork:///new-task', bg: c.primary, fg: c.onPrimary },
    { key: 'dump', label: 'Brain dump', icon: 'wg_idea', url: 'patchwork:///brain-dump', bg: c.secondaryContainer, fg: c.onSecondaryContainer },
    { key: 'focus', label: 'Focus', icon: 'wg_timer', url: 'patchwork:///pomodoro', bg: c.tertiaryContainer, fg: c.onTertiaryContainer },
    { key: 'search', label: 'Search', icon: 'wg_search', url: 'patchwork:///search', bg: c.surfaceContainerHighest, fg: c.onSurface },
  ];

  // Tiny: one big add button.
  if (W < 150) {
    const side = Math.min(W, H) - 8;
    return (
      <Box contentAlignment="center" modifiers={[fillMaxSize()]}>
        <Button target="open:patchwork:///new-task" modifiers={[size(side, side)]}>
          <Box contentAlignment="center" modifiers={[size(side, side), background(c.primary), cornerRadius(side / 3)]}>
            <Image source={{ uri: 'wg_add' }} tint={c.onPrimary} modifiers={[size(side / 2, side / 2)]} />
          </Box>
        </Button>
      </Box>
    );
  }

  // One row: a pill and round buttons.
  if (H < 110) {
    const side = Math.min(56, H - 12);
    const pill = W - 12 - 3 * (side + 8);
    return (
      <Row verticalAlignment="center" modifiers={[fillMaxSize(), background(c.surfaceContainerLow), cornerRadius(side / 2 + 6), padding(6, 6, 6, 6)]}>
        <Button target="open:patchwork:///new-task" modifiers={[size(pill, side)]}>
          <Row
            verticalAlignment="center"
            modifiers={[size(pill, side), background(c.primary), cornerRadius(side / 2), padding(18, 0, 18, 0)]}>
            <Image source={{ uri: 'wg_add' }} tint={c.onPrimary} modifiers={[size(22, 22)]} />
            <Spacer modifiers={[width(10)]} />
            <Text color={c.onPrimary} style={{ fontSize: 15, fontWeight: '700' }} maxLines={1}>
              {pill > 150 ? 'New to-do' : 'New'}
            </Text>
          </Row>
        </Button>
        {actions.slice(1).map((action) => (
          <Row key={action.key}>
            <Spacer modifiers={[width(8)]} />
            <Button target={`open:${action.url}`} modifiers={[size(side, side)]}>
              <Box contentAlignment="center" modifiers={[size(side, side), background(action.bg), cornerRadius(side / 2)]}>
                <Image source={{ uri: action.icon }} tint={action.fg} modifiers={[size(22, 22)]} />
              </Box>
            </Button>
          </Row>
        ))}
      </Row>
    );
  }

  // Grid: four shaped tiles.
  const gap = 8;
  const tileW = Math.floor((W - 16 - gap) / 2);
  const tileH = Math.floor((H - 16 - gap) / 2);
  const tile = (action: (typeof actions)[number]) => (
    <Button key={action.key} target={`open:${action.url}`} modifiers={[size(tileW, tileH)]}>
      <Column
        modifiers={[size(tileW, tileH), background(action.bg), cornerRadius(Math.min(28, tileH / 2)), padding(14, 12, 14, 12)]}>
        <Image source={{ uri: action.icon }} tint={action.fg} modifiers={[size(24, 24)]} />
        <Spacer modifiers={[height(Math.max(4, tileH - 24 - 24 - 20))]} />
        <Text color={action.fg} style={{ fontSize: 14, fontWeight: '700' }} maxLines={1}>
          {action.label}
        </Text>
      </Column>
    </Button>
  );
  return (
    <Column modifiers={[fillMaxSize(), background(c.surfaceContainerLow), cornerRadius(28), padding(8, 8, 8, 8)]}>
      <Row>
        {tile(actions[0])}
        <Spacer modifiers={[width(gap)]} />
        {tile(actions[1])}
      </Row>
      <Spacer modifiers={[height(gap)]} />
      <Row>
        {tile(actions[2])}
        <Spacer modifiers={[width(gap)]} />
        {tile(actions[3])}
      </Row>
    </Column>
  );
};

export default createWidget<Record<string, never>>('CaptureWidget', CaptureWidgetView, {});
