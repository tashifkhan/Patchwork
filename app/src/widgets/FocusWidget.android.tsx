import { Box, Button, Column, getMaterialColors, Image, LinearProgressIndicator, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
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

import type { FocusProps } from './shared/types';

// Android Focus widget, on the tertiary container so it stands apart from the task widgets.
//   idle     the work block length in display type and a round play button; today's
//            focus time and streak underneath
//   running  "Focusing" / "Break" / "Stopwatch" with the end time (a widget can't tick
//            every second, so it shows when the block ends) and the to-do being timed
//   wide     adds the last seven days as bars, today in primary
// Everything opens the focus timer. See TodayWidget.android.tsx for why helpers live inside.
const FocusWidgetView = (props: FocusProps | undefined, env: WidgetEnvironment) => {
  'widget';
  const c = getMaterialColors();
  const box = env as unknown as { widthDp?: number; heightDp?: number };
  const W = box.widthDp ?? 160;
  const H = box.heightDp ?? 160;
  const phase = props?.phase ?? 'idle';
  const now = Date.now();
  const endsAt = props?.endsAt ?? null;
  // A countdown that already ended reads as idle until the app pushes the next state.
  const running = phase !== 'idle' && !(endsAt != null && endsAt <= now);
  const paused = !!props?.paused;
  const minutes = props?.todayMinutes ?? 0;
  const week = props?.week ?? [];
  const wide = W >= 250;
  const open = 'open:patchwork:///pomodoro';

  const time = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const duration = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60 ? `${m % 60}m` : ''}`.trim() : `${m}m`);

  const label = !running
    ? 'Focus'
    : phase === 'break'
      ? 'Break'
      : phase === 'stopwatch'
        ? 'Stopwatch'
        : 'Focusing';
  const status = !running
    ? `${props?.workMinutes ?? 25}`
    : paused
      ? 'Paused'
      : endsAt
        ? `until ${time(endsAt)}`
        : props?.startedAt
          ? `since ${time(props.startedAt)}`
          : '';
  const progress =
    running && endsAt && props?.phaseMinutes
      ? Math.min(1, Math.max(0, 1 - (endsAt - now) / (props.phaseMinutes * 60000)))
      : null;

  const bars = () => {
    const peak = Math.max(30, ...week.map((d) => d.minutes));
    const barHeight = Math.max(28, H - 80);
    const barWidth = Math.max(8, Math.floor((W / 2 - 24) / 7) - 6);
    return (
      <Column horizontalAlignment="center">
        <Row verticalAlignment="bottom" modifiers={[height(barHeight)]}>
          {week.map((day, i) => {
            const h = Math.max(4, Math.round((day.minutes / peak) * barHeight));
            const today = i === week.length - 1;
            return (
              <Row key={day.key} verticalAlignment="bottom">
                {i > 0 ? <Spacer modifiers={[width(6)]} /> : null}
                <Box
                  modifiers={[
                    size(barWidth, h),
                    cornerRadius(barWidth / 2),
                    background(today ? c.tertiary : c.onTertiaryContainer),
                  ]}
                />
              </Row>
            );
          })}
        </Row>
        <Spacer modifiers={[height(4)]} />
        <Row>
          {week.map((day, i) => (
            <Row key={day.key}>
              {i > 0 ? <Spacer modifiers={[width(6)]} /> : null}
              <Box contentAlignment="center" modifiers={[width(barWidth)]}>
                <Text color={c.onTertiaryContainer} style={{ fontSize: 10, fontWeight: i === week.length - 1 ? '700' : '400' }}>
                  {day.weekday}
                </Text>
              </Box>
            </Row>
          ))}
        </Row>
      </Column>
    );
  };

  const main = (
    <Column modifiers={[wide ? width(W / 2 - 12) : fillMaxWidth()]}>
      <Row verticalAlignment="center">
        <Image source={{ uri: 'wg_timer' }} tint={c.onTertiaryContainer} modifiers={[size(16, 16)]} />
        <Spacer modifiers={[width(6)]} />
        <Text color={c.onTertiaryContainer} style={{ fontSize: 14, fontWeight: '700' }} maxLines={1}>
          {label}
        </Text>
      </Row>
      <Spacer modifiers={[height(H < 140 ? 2 : 8)]} />
      {running ? (
        <Column modifiers={[fillMaxWidth()]}>
          <Text color={c.onTertiaryContainer} style={{ fontSize: H < 140 ? 18 : 22, fontWeight: '700' }} maxLines={1}>
            {status}
          </Text>
          {props?.taskTitle ? (
            <Text color={c.onTertiaryContainer} style={{ fontSize: 12 }} maxLines={1}>
              {props.taskTitle}
            </Text>
          ) : null}
          {progress != null ? (
            <Column modifiers={[fillMaxWidth()]}>
              <Spacer modifiers={[height(8)]} />
              <LinearProgressIndicator
                progress={progress}
                color={c.tertiary}
                trackColor={c.surfaceContainerHighest}
                modifiers={[fillMaxWidth(), height(6)]}
              />
            </Column>
          ) : null}
        </Column>
      ) : (
        <Row verticalAlignment="center" modifiers={[fillMaxWidth()]}>
          <Column>
            <Text color={c.onTertiaryContainer} style={{ fontSize: H < 140 ? 34 : 44, fontWeight: '800' }}>
              {status}
            </Text>
            <Text color={c.onTertiaryContainer} style={{ fontSize: 11 }}>
              min block
            </Text>
          </Column>
          <Spacer modifiers={[width(12)]} />
          <Box contentAlignment="center" modifiers={[size(44, 44), cornerRadius(22), background(c.tertiary)]}>
            <Image source={{ uri: 'wg_play' }} tint={c.onTertiary} modifiers={[size(24, 24)]} />
          </Box>
        </Row>
      )}
      {H >= 140 ? (
        <Column modifiers={[fillMaxWidth()]}>
          <Spacer modifiers={[height(8)]} />
          <Row verticalAlignment="center">
            <Text color={c.onTertiaryContainer} style={{ fontSize: 12, fontWeight: '600' }}>
              {`${duration(minutes)} today`}
            </Text>
            {props?.streak ? (
              <Row verticalAlignment="center">
                <Spacer modifiers={[width(8)]} />
                <Image source={{ uri: 'wg_fire' }} tint={c.tertiary} modifiers={[size(13, 13)]} />
                <Text color={c.onTertiaryContainer} style={{ fontSize: 12, fontWeight: '600' }}>
                  {String(props.streak)}
                </Text>
              </Row>
            ) : null}
          </Row>
        </Column>
      ) : null}
    </Column>
  );

  return (
    <Button target={open} modifiers={[fillMaxSize()]}>
      <Row
        verticalAlignment="center"
        modifiers={[fillMaxSize(), background(c.tertiaryContainer), cornerRadius(28), padding(16, 12, 16, 12)]}>
        {main}
        {wide && week.length ? (
          <Row>
            <Spacer modifiers={[width(12)]} />
            {bars()}
          </Row>
        ) : null}
      </Row>
    </Button>
  );
};

export default createWidget<FocusProps>('FocusWidget', FocusWidgetView, {
  generatedAt: 0,
  phase: 'idle',
  endsAt: null,
  startedAt: null,
  paused: false,
  phaseMinutes: 25,
  workMinutes: 25,
  taskTitle: null,
  todayMinutes: 0,
  todaySessions: 0,
  streak: 0,
  week: [],
});
