import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Children, isValidElement, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView } from 'react-native';
import Animated, { FadeIn, SlideInDown } from 'react-native-reanimated';

import { useTheme } from '@/components/theme/context';
import { sheetOverlayStyle, useSheetPanel } from '@/components/ui/sheet-panel';
import {
  describeAction,
  type AssigneeRef,
  type BoardAssistantContext,
  type ContextIssue,
} from '@/features/boards/assistant/plan';
import type { StagedAction } from '@/features/boards/assistant/run';
import { haptics } from '@/lib/haptics';
import { DURATION, EASING } from '@/lib/motion';
import { mixHex, withAlpha } from '@/lib/theme';
import { Text, View } from '@/tw';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

/** A board issue, or a sub-task found under one, by key. */
function findIssue(context: BoardAssistantContext, key: string) {
  const top = context.issues.find((issue) => issue.key === key);
  if (top) return { key, summary: top.summary, issue: top as ContextIssue | undefined };
  for (const parent of context.issues) {
    const sub = parent.subtasks.find((candidate) => candidate.key === key);
    if (sub) return { key, summary: sub.summary, issue: undefined, parent: parent.key, done: sub.done };
  }
  return { key, summary: undefined, issue: undefined };
}

function sprintName(context: BoardAssistantContext, sprint?: string) {
  if (!sprint) return undefined;
  if (sprint === 'backlog') return 'Backlog';
  if (sprint === 'active') return context.sprints.find((entry) => entry.state === 'active')?.name ?? 'Active sprint';
  return context.sprints.find((entry) => String(entry.id) === sprint)?.name ?? `Sprint ${sprint}`;
}

function personName(ref: AssigneeRef | undefined, resolved?: string) {
  if (resolved) return resolved === 'you' ? 'You' : resolved === 'nobody' ? 'Unassigned' : resolved;
  if (!ref) return undefined;
  if (ref === 'me') return 'You';
  if (ref === 'none') return 'Unassigned';
  return ref;
}

function formatDay(value?: string | null) {
  if (!value) return undefined;
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * The full story of one proposed change, opened from its row in the plan:
 * every field a new issue gets, and each touched issue's value before and
 * after. The foot keeps it in or leaves it out of the plan, or, once
 * applied, opens what it touched.
 */
export function AssistantChangeSheet({
  entry,
  context,
  index,
  total,
  locked,
  onToggle,
  onOpen,
  onClose,
}: {
  entry: StagedAction | null;
  context: BoardAssistantContext;
  index: number;
  total: number;
  locked: boolean;
  onToggle: () => void;
  onOpen: (keys: string[]) => void;
  onClose: () => void;
}) {
  const { colors, scheme } = useTheme();
  const panel = useSheetPanel(12);
  if (!entry) return null;
  const dark = scheme === 'dark';
  const description = describeAction(entry.action, context);
  const reviewKeys = entry.status === 'done' ? (entry.touched ?? []) : [];
  const canToggle = !locked && entry.problem == null && entry.status === 'idle';
  const tone = description.danger
    ? { bg: mixHex(colors.surfaceContainerHigh, colors.danger, dark ? 0.3 : 0.16), fg: colors.danger }
    : { bg: colors.primaryContainer, fg: colors.onPrimaryContainer };
  const state =
    entry.status === 'done'
      ? { label: 'Applied', icon: 'check-circle' as IconName, color: colors.green }
      : entry.status === 'failed'
        ? { label: 'Failed', icon: 'alert-circle' as IconName, color: colors.danger }
        : entry.status === 'running'
          ? { label: 'Applying', icon: 'progress-clock' as IconName, color: colors.accent }
          : entry.problem
            ? { label: "Can't run", icon: 'block-helper' as IconName, color: colors.danger }
            : entry.enabled
              ? { label: 'In the plan', icon: 'checkbox-marked' as IconName, color: colors.accent }
              : { label: 'Left out', icon: 'checkbox-blank-outline' as IconName, color: colors.text2 };

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}>
      <Animated.View entering={FadeIn.duration(DURATION.short4)} style={sheetOverlayStyle()}>
        <Pressable
          onPress={onClose}
          accessibilityLabel="Close change details"
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.32)', justifyContent: 'flex-end' }}>
          <Animated.View
            entering={SlideInDown.duration(DURATION.medium4).easing(EASING.emphasizedDecelerate)}
            onStartShouldSetResponder={() => true}
            style={{ ...panel.style, maxHeight: '88%' }}>
            {panel.background}
            <View className="items-center" style={{ paddingTop: 16, paddingBottom: 12 }}>
              <View style={{ width: 32, height: 4, borderRadius: 2, backgroundColor: colors.gray }} />
            </View>

            <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 8, gap: 20 }}>
              {/* Header: what kind of change, its title in full, where it stands. */}
              <View style={{ gap: 14 }}>
                <View className="flex-row items-center" style={{ gap: 12 }}>
                  <View
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: 16,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: tone.bg,
                    }}>
                    <MaterialCommunityIcons name={description.icon as IconName} size={24} color={tone.fg} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontWeight: '500', color: colors.text2 }}>
                      {total > 1 ? `Change ${index + 1} of ${total}` : 'Proposed change'}
                    </Text>
                    <View className="flex-row items-center" style={{ gap: 6, marginTop: 2 }}>
                      <MaterialCommunityIcons name={state.icon} size={16} color={state.color} />
                      <Text style={{ fontSize: 13, fontWeight: '600', color: state.color }}>{state.label}</Text>
                    </View>
                  </View>
                </View>
                <Text
                  selectable
                  style={{
                    fontSize: 24,
                    lineHeight: 30,
                    fontWeight: '500',
                    color: description.danger ? colors.danger : colors.text,
                  }}>
                  {description.title}
                </Text>
              </View>

              {entry.problem ? <Banner tone="danger" icon="block-helper" text={entry.problem} /> : null}
              {entry.note && entry.status === 'idle' ? <Banner tone="warn" icon="information-outline" text={entry.note} /> : null}
              {entry.result ? (
                <Banner
                  tone={entry.status === 'failed' ? 'danger' : 'ok'}
                  icon={entry.status === 'failed' ? 'alert-circle-outline' : 'check-circle-outline'}
                  text={entry.result}
                />
              ) : null}

              <ChangeBody entry={entry} context={context} />
            </ScrollView>

            {/* Foot: keep it in or leave it out; once applied, go to its issues. */}
            <View className="flex-row items-center" style={{ gap: 12, paddingHorizontal: 20, paddingTop: 12 }}>
              <SheetButton label="Close" variant="text" onPress={onClose} />
              <View style={{ flex: 1 }} />
              {reviewKeys.length ? (
                <SheetButton
                  icon="eye-outline"
                  label={reviewKeys.length === 1 ? `Open ${reviewKeys[0]}` : `Review ${reviewKeys.length}`}
                  variant="filled"
                  onPress={() => {
                    onClose();
                    onOpen(reviewKeys);
                  }}
                />
              ) : canToggle ? (
                <SheetButton
                  icon={entry.enabled ? 'minus-circle-outline' : 'plus-circle-outline'}
                  label={entry.enabled ? 'Leave out' : 'Add to plan'}
                  variant={entry.enabled ? 'tonal' : 'filled'}
                  onPress={() => {
                    haptics.selection();
                    onToggle();
                  }}
                />
              ) : null}
            </View>
          </Animated.View>
        </Pressable>
      </Animated.View>
    </Modal>
  );
}

/** The fields behind one change, laid out for its type. */
function ChangeBody({ entry, context }: { entry: StagedAction; context: BoardAssistantContext }) {
  const { action, resolved } = entry;
  switch (action.type) {
    case 'create_issue': {
      return (
        <>
          <Section title="New issue">
            <Field icon="shape-outline" label="Type" value={resolved.issueTypeName ?? action.issueType ?? 'Default type'} />
            <Field icon="flag-outline" label="Priority" value={resolved.priorityName ?? action.priority ?? 'Default'} />
            <Field icon="account-outline" label="Assignee" value={personName(action.assignee, resolved.assigneeName) ?? 'Unassigned'} />
            <Field icon="view-column-outline" label="Column" value={action.column ?? 'First column'} />
            {context.hasSprints ? (
              <Field
                icon="run-fast"
                label="Sprint"
                value={sprintName(context, action.sprint) ?? sprintName(context, 'active') ?? 'Current sprint'}
              />
            ) : null}
            {action.dueDate ? <Field icon="calendar-outline" label="Due" value={formatDay(action.dueDate)} /> : null}
          </Section>
          {action.labels?.length ? <Labels title="Labels" add={action.labels} /> : null}
          {action.description ? <Prose title="Description" text={action.description} /> : null}
          {action.subtasks?.length ? (
            <Section title={`Sub-tasks (${action.subtasks.length})`}>
              {action.subtasks.map((summary, index) => (
                <Field key={`${index}-${summary}`} icon="subdirectory-arrow-right" value={summary} />
              ))}
            </Section>
          ) : null}
        </>
      );
    }
    case 'create_subtask': {
      const parent = findIssue(context, action.parent);
      return (
        <>
          <Section title="Under">
            <IssueRow issueKey={parent.key} summary={parent.summary} />
          </Section>
          <Section title="New sub-task">
            <Field icon="account-outline" label="Assignee" value={personName(action.assignee, resolved.assigneeName) ?? 'Unassigned'} />
          </Section>
          {action.description ? <Prose title="Description" text={action.description} /> : null}
        </>
      );
    }
    case 'update_issue': {
      const found = findIssue(context, action.key);
      const issue = found.issue;
      return (
        <>
          <Section title="Issue">
            <IssueRow issueKey={found.key} summary={found.summary} />
          </Section>
          <Section title="Changes">
            {action.summary ? <Change icon="text-short" label="Summary" from={found.summary} to={action.summary} /> : null}
            {action.priority ? (
              <Change icon="flag-outline" label="Priority" from={issue?.priority} to={resolved.priorityName ?? action.priority} />
            ) : null}
            {action.dueDate !== undefined && action.dueDate !== null ? (
              <Change
                icon="calendar-outline"
                label="Due"
                from={formatDay(issue?.due) ?? 'None'}
                to={action.dueDate === 'none' ? 'None' : formatDay(action.dueDate)}
              />
            ) : null}
            {action.description ? <Field icon="text" label="Description" value="Replaced, see below" /> : null}
          </Section>
          {action.addLabels?.length || action.removeLabels?.length ? (
            <Labels title="Labels" add={action.addLabels} remove={action.removeLabels} />
          ) : null}
          {action.description ? <Prose title="New description" text={action.description} /> : null}
        </>
      );
    }
    case 'move_column':
      return (
        <IssueChanges
          title="Moves"
          keys={action.keys}
          context={context}
          from={(found) => found.issue?.column ?? found.issue?.status}
          to={() => action.column}
        />
      );
    case 'move_sprint':
      return (
        <IssueChanges
          title="Moves"
          keys={action.keys}
          context={context}
          from={(found) => found.issue?.sprint ?? (found.issue ? 'Backlog' : undefined)}
          to={() => sprintName(context, action.sprint)}
        />
      );
    case 'assign':
      return (
        <IssueChanges
          title="Reassigns"
          keys={action.keys}
          context={context}
          from={(found) => (found.issue ? (found.issue.assignee ?? 'Unassigned') : undefined)}
          to={() => personName(action.assignee, resolved.assigneeName)}
        />
      );
    case 'set_done':
      return (
        <IssueChanges
          title={action.done ? 'Marks done' : 'Reopens'}
          keys={action.keys}
          context={context}
          from={(found) => found.issue?.status ?? (found.done != null ? (found.done ? 'Done' : 'Open') : undefined)}
          to={() => (action.done ? 'Done' : 'To Do')}
        />
      );
    case 'make_subtask': {
      const child = findIssue(context, action.key);
      const parent = findIssue(context, action.parent);
      return (
        <>
          <Section title="Issue">
            <IssueRow issueKey={child.key} summary={child.summary} />
          </Section>
          <Section title="Becomes a sub-task of">
            <IssueRow issueKey={parent.key} summary={parent.summary} />
          </Section>
        </>
      );
    }
    case 'promote_subtask': {
      const found = findIssue(context, action.key);
      return (
        <>
          <Section title="Sub-task">
            <IssueRow issueKey={found.key} summary={found.summary} />
          </Section>
          <Banner tone="info" icon="arrow-up-bold-box-outline" text="It leaves its parent and becomes a standalone Task. Jira keeps its key." />
        </>
      );
    }
    case 'delete_issue': {
      const found = findIssue(context, action.key);
      return (
        <>
          <Section title="Deletes">
            <IssueRow issueKey={found.key} summary={found.summary} />
          </Section>
          <Banner tone="danger" icon="alert-outline" text="Deleted issues can't be brought back. You'll be asked again before it runs." />
        </>
      );
    }
    case 'open':
      return (
        <Section title={`Opens (${action.keys.length})`}>
          {action.keys.map((key) => {
            const found = findIssue(context, key);
            return <IssueRow key={key} issueKey={key} summary={found.summary} />;
          })}
        </Section>
      );
  }
}

function IssueChanges({
  title,
  keys,
  context,
  from,
  to,
}: {
  title: string;
  keys: string[];
  context: BoardAssistantContext;
  from: (found: ReturnType<typeof findIssue>) => string | undefined;
  to: () => string | undefined;
}) {
  return (
    <Section title={`${title} (${keys.length})`}>
      {keys.map((key) => {
        const found = findIssue(context, key);
        return <IssueRow key={key} issueKey={key} summary={found.summary} from={from(found)} to={to()} />;
      })}
    </Section>
  );
}

/**
 * An M3 segmented list: rows 2dp apart, the outer corners round and the inner
 * ones tight, so the group reads as one surface.
 */
function Section({ title, children }: { title: string; children: ReactNode }) {
  const { colors } = useTheme();
  const rows = Children.toArray(children).filter(isValidElement);
  if (!rows.length) return null;
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ fontSize: 14, fontWeight: '500', color: colors.accent, paddingHorizontal: 4 }}>{title}</Text>
      <View style={{ gap: 2 }}>
        {rows.map((row, index) => {
          const first = index === 0;
          const last = index === rows.length - 1;
          return (
            <View
              key={row.key ?? index}
              style={{
                borderTopLeftRadius: first ? 20 : 4,
                borderTopRightRadius: first ? 20 : 4,
                borderBottomLeftRadius: last ? 20 : 4,
                borderBottomRightRadius: last ? 20 : 4,
                backgroundColor: colors.surfaceContainer,
                paddingHorizontal: 16,
                paddingVertical: 14,
              }}>
              {row}
            </View>
          );
        })}
      </View>
    </View>
  );
}

/** A compact detail row: icon and label on the left, the value on the right. */
function Field({ icon, label, value }: { icon: IconName; label?: string; value?: string }) {
  const { colors } = useTheme();
  if (!label) {
    return (
      <View className="flex-row items-center" style={{ gap: 14 }}>
        <MaterialCommunityIcons name={icon} size={20} color={colors.text2} />
        <Text selectable style={{ flex: 1, fontSize: 16, lineHeight: 22, color: colors.text }}>
          {value ?? '—'}
        </Text>
      </View>
    );
  }
  return (
    <View className="flex-row items-center" style={{ gap: 14, minHeight: 24 }}>
      <MaterialCommunityIcons name={icon} size={20} color={colors.text2} />
      <Text style={{ fontSize: 15, color: colors.text2 }}>{label}</Text>
      <Text selectable style={{ flex: 1, textAlign: 'right', fontSize: 15, fontWeight: '500', color: colors.text }}>
        {value ?? '—'}
      </Text>
    </View>
  );
}

/** A field with its value now and after, the old one struck through. */
function Change({ icon, label, from, to }: { icon: IconName; label: string; from?: string; to?: string }) {
  const { colors } = useTheme();
  return (
    <View className="flex-row" style={{ gap: 14 }}>
      <MaterialCommunityIcons name={icon} size={20} color={colors.text2} style={{ marginTop: 2 }} />
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={{ fontSize: 12, fontWeight: '500', letterSpacing: 0.3, color: colors.text2 }}>{label}</Text>
        {from ? (
          <Text style={{ fontSize: 15, lineHeight: 20, color: colors.text3, textDecorationLine: 'line-through' }}>{from}</Text>
        ) : null}
        <Text selectable style={{ fontSize: 16, lineHeight: 22, fontWeight: '500', color: colors.text }}>
          {to ?? '—'}
        </Text>
      </View>
    </View>
  );
}

/** One issue: key, summary, and a from → to pill when something about it changes. */
function IssueRow({ issueKey, summary, from, to }: { issueKey: string; summary?: string; from?: string; to?: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 8 }}>
      <View style={{ gap: 2 }}>
        <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text2 }}>{issueKey}</Text>
        <Text selectable numberOfLines={3} style={{ fontSize: 16, lineHeight: 22, color: colors.text }}>
          {summary ?? 'Not loaded on this board'}
        </Text>
      </View>
      {to ? (
        <View className="flex-row items-center" style={{ gap: 8, flexWrap: 'wrap' }}>
          {from && from !== to ? (
            <>
              <Pill text={from} muted />
              <MaterialCommunityIcons name="arrow-right" size={16} color={colors.text2} />
            </>
          ) : null}
          <Pill text={to} />
          {from === to ? <Text style={{ fontSize: 12, color: colors.text3 }}>Already there</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

function Pill({ text, muted }: { text: string; muted?: boolean }) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        height: 28,
        justifyContent: 'center',
        paddingHorizontal: 10,
        borderRadius: 8,
        backgroundColor: muted ? colors.surfaceContainerHighest : colors.primaryContainer,
      }}>
      <Text
        numberOfLines={1}
        style={{ fontSize: 13, fontWeight: '500', color: muted ? colors.text2 : colors.onPrimaryContainer }}>
        {text}
      </Text>
    </View>
  );
}

function Labels({ title, add = [], remove = [] }: { title: string; add?: string[]; remove?: string[] }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ fontSize: 14, fontWeight: '500', color: colors.accent, paddingHorizontal: 4 }}>{title}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {add.map((label) => (
          <LabelChip key={`+${label}`} text={label} icon="plus" />
        ))}
        {remove.map((label) => (
          <LabelChip key={`-${label}`} text={label} icon="minus" removed />
        ))}
      </View>
    </View>
  );
}

function LabelChip({ text, icon, removed }: { text: string; icon: IconName; removed?: boolean }) {
  const { colors } = useTheme();
  return (
    <View
      className="flex-row items-center"
      style={{
        height: 32,
        gap: 6,
        paddingLeft: 8,
        paddingRight: 12,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: removed ? withAlpha(colors.danger, 0.5) : colors.separator,
      }}>
      <MaterialCommunityIcons name={icon} size={16} color={removed ? colors.danger : colors.accent} />
      <Text
        style={{
          fontSize: 14,
          fontWeight: '500',
          color: removed ? colors.danger : colors.text,
          textDecorationLine: removed ? 'line-through' : 'none',
        }}>
        {text}
      </Text>
    </View>
  );
}

/** Markdown-ish text: checklists and bullets get real marks, the rest stays prose. */
function Prose({ title, text }: { title: string; text: string }) {
  const { colors } = useTheme();
  const lines = text.replace(/\r/g, '').split('\n');
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ fontSize: 14, fontWeight: '500', color: colors.accent, paddingHorizontal: 4 }}>{title}</Text>
      <View style={{ borderRadius: 20, backgroundColor: colors.surfaceContainer, padding: 16, gap: 6 }}>
        {lines.map((raw, index) => {
          const line = raw.trimEnd();
          if (!line.trim()) return <View key={index} style={{ height: 6 }} />;
          const check = /^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/.exec(line);
          if (check) {
            const done = check[1] !== ' ';
            return (
              <View key={index} className="flex-row" style={{ gap: 10 }}>
                <MaterialCommunityIcons
                  name={done ? 'checkbox-marked' : 'checkbox-blank-outline'}
                  size={20}
                  color={done ? colors.accent : colors.text2}
                  style={{ marginTop: 1 }}
                />
                <Text selectable style={{ flex: 1, fontSize: 15, lineHeight: 22, color: colors.text }}>
                  {check[2]}
                </Text>
              </View>
            );
          }
          const bullet = /^\s*(?:[-*]|\d+\.)\s+(.*)$/.exec(line);
          if (bullet) {
            return (
              <View key={index} className="flex-row" style={{ gap: 10, paddingLeft: 4 }}>
                <View style={{ width: 6, height: 6, borderRadius: 3, marginTop: 8, backgroundColor: colors.text2 }} />
                <Text selectable style={{ flex: 1, fontSize: 15, lineHeight: 22, color: colors.text }}>
                  {bullet[1]}
                </Text>
              </View>
            );
          }
          const heading = /^#{1,6}\s+(.*)$/.exec(line);
          return (
            <Text
              key={index}
              selectable
              style={{ fontSize: 15, lineHeight: 22, fontWeight: heading ? '600' : '400', color: colors.text }}>
              {(heading ? heading[1] : line).replace(/\*\*(.+?)\*\*/g, '$1')}
            </Text>
          );
        })}
      </View>
    </View>
  );
}

function Banner({ tone, icon, text }: { tone: 'danger' | 'warn' | 'ok' | 'info'; icon: IconName; text: string }) {
  const { colors } = useTheme();
  const color =
    tone === 'danger' ? colors.danger : tone === 'warn' ? colors.orange : tone === 'ok' ? colors.green : colors.accent;
  return (
    <View className="flex-row" style={{ gap: 12, padding: 14, borderRadius: 16, backgroundColor: withAlpha(color, 0.12) }}>
      <MaterialCommunityIcons name={icon} size={20} color={color} style={{ marginTop: 1 }} />
      <Text style={{ flex: 1, fontSize: 14, lineHeight: 20, color: colors.text }}>{text}</Text>
    </View>
  );
}

function SheetButton({
  label,
  icon,
  variant,
  onPress,
}: {
  label: string;
  icon?: IconName;
  variant: 'filled' | 'tonal' | 'text';
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const bg = variant === 'filled' ? colors.accent : variant === 'tonal' ? colors.primaryContainer : 'transparent';
  const fg = variant === 'filled' ? colors.onAccent : variant === 'tonal' ? colors.onPrimaryContainer : colors.accent;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({
        height: 48,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: variant === 'text' ? 12 : 22,
        borderRadius: pressed ? 14 : 24,
        backgroundColor: bg,
      })}>
      {icon ? <MaterialCommunityIcons name={icon} size={20} color={fg} /> : null}
      <Text style={{ fontSize: 15, fontWeight: '600', color: fg }}>{label}</Text>
    </Pressable>
  );
}
