import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Image } from 'expo-image';
import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';

import type { JiraSubtask } from '@/api/jira';
import { DetailsCard, EditorHeading } from '@/components/boards/item-editor';
import { useTheme } from '@/components/theme/context';
import { haptics } from '@/lib/haptics';
import { withAlpha } from '@/lib/theme';
import { Text, TextInput, View } from '@/tw';

const IOS = Platform.OS === 'ios';

/**
 * A Jira issue's sub-tasks on its page: a progress bar, one row per sub-task
 * (tick it to finish or reopen it, tap to open it, ⋯ for moving it), and a
 * field at the end that adds the next one without leaving the keyboard.
 */
export function SubtaskSection({
  subtasks,
  headers,
  canAdd,
  adding,
  pendingKeys,
  onAdd,
  onToggle,
  onOpen,
  onMenu,
}: {
  subtasks: JiraSubtask[];
  headers?: Record<string, string>;
  /** False when the project has sub-tasks switched off. */
  canAdd: boolean;
  adding: boolean;
  /** Sub-tasks with a change on its way, drawn with a spinner. */
  pendingKeys: string[];
  onAdd: (summary: string) => void;
  onToggle: (subtask: JiraSubtask) => void;
  onOpen: (subtask: JiraSubtask) => void;
  onMenu: (subtask: JiraSubtask) => void;
}) {
  const { colors } = useTheme();
  const [draft, setDraft] = useState('');
  const done = subtasks.filter((sub) => sub.category === 'done').length;
  const total = subtasks.length;

  function submit() {
    const summary = draft.trim();
    if (!summary || adding) return;
    haptics.tap();
    onAdd(summary);
    setDraft('');
  }

  if (!canAdd && total === 0) return null;
  return (
    <>
      <EditorHeading title={total ? `Sub-tasks · ${done} of ${total} done` : 'Sub-tasks'} />
      {/* Android: the progress sits above the segmented list, not in a segment of its own. */}
      {total && !IOS ? <Progress done={done} total={total} /> : null}
      <DetailsCard>
        {total && IOS ? (
          <View style={{ paddingTop: 12, paddingBottom: 4 }}>
            <Progress done={done} total={total} />
          </View>
        ) : null}
        {subtasks.map((sub, index) => {
          const finished = sub.category === 'done';
          const busy = pendingKeys.includes(sub.key);
          return (
            <Animated.View
              key={sub.key}
              entering={FadeIn.duration(180)}
              exiting={FadeOut.duration(120)}
              layout={LinearTransition.duration(200)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                minHeight: 56,
                gap: 4,
                borderTopWidth: index === 0 || !IOS ? 0 : 0.5,
                borderTopColor: colors.separator,
              }}>
              <Pressable
                onPress={() => {
                  haptics.selection();
                  onToggle(sub);
                }}
                disabled={busy}
                hitSlop={6}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: finished, busy }}
                accessibilityLabel={`${finished ? 'Reopen' : 'Finish'} ${sub.summary}`}
                style={{ width: 32, height: 44, alignItems: 'flex-start', justifyContent: 'center' }}>
                {busy ? (
                  <ActivityIndicator size="small" color={colors.accent} />
                ) : (
                  <MaterialCommunityIcons
                    name={finished ? 'checkbox-marked-circle' : 'checkbox-blank-circle-outline'}
                    size={22}
                    color={finished ? colors.accent : colors.text3}
                  />
                )}
              </Pressable>
              <Pressable
                onPress={() => {
                  haptics.tap();
                  onOpen(sub);
                }}
                onLongPress={() => {
                  haptics.impact('light');
                  onMenu(sub);
                }}
                accessibilityRole="button"
                accessibilityLabel={`${sub.key}, ${sub.summary}, ${sub.statusName}`}
                accessibilityHint="Opens the sub-task. Long press for more."
                style={({ pressed }) => ({ flex: 1, paddingVertical: 10, opacity: pressed && IOS ? 0.6 : 1 })}>
                <Text
                  numberOfLines={2}
                  style={{
                    fontSize: 16,
                    color: finished ? colors.text3 : colors.text,
                    textDecorationLine: finished ? 'line-through' : 'none',
                  }}>
                  {sub.summary}
                </Text>
                <View className="flex-row items-center" style={{ gap: 6, marginTop: 2 }}>
                  {sub.typeIconUrl ? (
                    <Image source={{ uri: sub.typeIconUrl, headers }} style={{ width: 12, height: 12 }} />
                  ) : null}
                  <Text style={{ fontSize: 13, color: colors.text3 }}>{sub.key}</Text>
                  {sub.statusName ? <StatusChip label={sub.statusName} category={sub.category} /> : null}
                </View>
              </Pressable>
              <Pressable
                onPress={() => {
                  haptics.tap();
                  onMenu(sub);
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`More for ${sub.key}`}
                style={{ width: 36, height: 44, alignItems: 'flex-end', justifyContent: 'center' }}>
                <MaterialCommunityIcons name="dots-horizontal" size={22} color={colors.text2} />
              </Pressable>
            </Animated.View>
          );
        })}
        {canAdd ? (
          <View
            className="flex-row items-center"
            style={{
              minHeight: 56,
              gap: 4,
              borderTopWidth: total && IOS ? 0.5 : 0,
              borderTopColor: colors.separator,
            }}>
            <View style={{ width: 32 }}>
              {adding ? (
                <ActivityIndicator size="small" color={colors.accent} />
              ) : (
                <MaterialCommunityIcons name="plus" size={22} color={colors.accent} />
              )}
            </View>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              onSubmitEditing={submit}
              submitBehavior="submit"
              returnKeyType="done"
              placeholder={total ? 'Add another sub-task' : 'Add a sub-task'}
              placeholderTextColor={colors.text3}
              accessibilityLabel="New sub-task summary"
              style={{ flex: 1, fontSize: 16, color: colors.text, paddingVertical: 12 }}
            />
            {draft.trim() ? (
              <Pressable
                onPress={submit}
                accessibilityRole="button"
                accessibilityLabel="Add sub-task"
                hitSlop={6}
                style={{ paddingHorizontal: 12, height: 32, borderRadius: 16, justifyContent: 'center', backgroundColor: colors.accent }}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.onAccent }}>Add</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </DetailsCard>
    </>
  );
}

function Progress({ done, total }: { done: number; total: number }) {
  const { colors } = useTheme();
  const height = IOS ? 4 : 6;
  return (
    <View style={{ height, borderRadius: height / 2, backgroundColor: IOS ? colors.bg3 : colors.surfaceContainerHighest, overflow: 'hidden', marginBottom: IOS ? 0 : 4 }}>
      <Animated.View
        layout={LinearTransition.duration(220)}
        style={{ width: `${(done / total) * 100}%`, height, borderRadius: height / 2, backgroundColor: colors.accent }}
      />
    </View>
  );
}

function StatusChip({ label, category }: { label: string; category: string }) {
  const { colors } = useTheme();
  const tone = category === 'done' ? colors.green : category === 'indeterminate' ? colors.accent : colors.text2;
  return (
    <View style={{ borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1, backgroundColor: withAlpha(tone, 0.14) }}>
      <Text numberOfLines={1} style={{ fontSize: 11, fontWeight: '600', color: tone }}>
        {label}
      </Text>
    </View>
  );
}
