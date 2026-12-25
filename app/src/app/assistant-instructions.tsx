import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { useTheme } from '@/components/theme/context';
import { Button } from '@/components/ui/button';
import { KeyboardScrollView } from '@/components/ui/keyboard';
import { SheetSurface } from '@/components/ui/sheet-surface';
import { haptics } from '@/lib/haptics';
import { withAlpha } from '@/lib/theme';
import { useAssistantInstructions, type AssistantScope } from '@/stores/settings-store';
import { Text, TextInput, View } from '@/tw';

/** Long enough for a dozen rules, short enough to keep every prompt cheap. */
const MAX_LENGTH = 1500;

type Idea = { label: string; line: string; icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'] };

/** Each assistant's wording and one-tap starters. Each starter adds a line; a line already there greys out. */
const SCOPES: Record<AssistantScope, { subtitle: string; placeholder: string; promise: string; ideas: Idea[] }> = {
  todos: {
    subtitle: 'The to-do assistant follows these on every request',
    placeholder: 'e.g. New to-dos go in Inbox.\nI work 10:00 to 18:00 on weekdays.',
    promise: 'Instructions shape the plan the assistant drafts. You still review every change before it touches your to-dos.',
    ideas: [
      { label: 'Short titles', line: 'Keep to-do titles under six words; put details in the notes.', icon: 'format-title' },
      { label: 'Work hours', line: 'I work 10:00 to 18:00 on weekdays. Schedule work inside those hours.', icon: 'briefcase-clock-outline' },
      { label: 'No weekends', line: "Don't schedule anything on Saturday or Sunday.", icon: 'calendar-weekend-outline' },
      { label: 'Tag errands', line: 'Tag shopping and errands with #errand.', icon: 'tag-outline' },
      { label: 'Morning reminders', line: 'Set reminders for 09:00 on the due day.', icon: 'bell-outline' },
      { label: 'Break it down', line: 'Give anything bigger than an hour a checklist of steps.', icon: 'format-list-checks' },
    ],
  },
  jira: {
    subtitle: 'The Jira assistant follows these on every request, on every board',
    placeholder: 'e.g. Assign new bugs to me.\nKeep summaries under eight words.',
    promise: 'Instructions shape the plan the assistant drafts. You still review every change before it reaches Jira.',
    ideas: [
      { label: 'Bugs go to me', line: 'Assign new bugs to me.', icon: 'bug-outline' },
      { label: 'Crashes are High', line: 'Crashes and data loss are High priority.', icon: 'alert-octagon-outline' },
      { label: 'Active sprint', line: 'Put new issues in the active sprint.', icon: 'run-fast' },
      { label: 'Checklist descriptions', line: 'Write descriptions as a short checklist of acceptance criteria.', icon: 'format-list-checks' },
      { label: 'Split big work', line: 'Split anything bigger than a day into sub-tasks.', icon: 'file-tree-outline' },
      { label: 'Label the platform', line: 'Label issues with the platform: android, ios or web.', icon: 'tag-outline' },
    ],
  },
  deck: {
    subtitle: 'The Deck assistant follows these on every request, on every board',
    placeholder: 'e.g. New cards go in To do.\nWrite descriptions as a checklist.',
    promise: 'Instructions shape the plan the assistant drafts. You still review every change before it reaches Deck.',
    ideas: [
      { label: 'New cards on top', line: 'Put new cards at the top of their column.', icon: 'arrow-collapse-up' },
      { label: 'Checklist descriptions', line: 'Write card descriptions as a short checklist.', icon: 'format-list-checks' },
      { label: 'Due in a week', line: 'Give new cards a due date one week out unless I say otherwise.', icon: 'calendar-clock' },
      { label: 'Short titles', line: 'Keep card titles under six words.', icon: 'format-title' },
    ],
  },
};

/**
 * Custom instructions for one assistant (to-dos, Jira or Deck): standing
 * rules the AI reads before every request. Saved on this device.
 */
export default function AssistantInstructionsScreen() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ scope?: string }>();
  const scope: AssistantScope = params.scope === 'todos' || params.scope === 'deck' ? params.scope : 'jira';
  const copy = SCOPES[scope];
  const [saved, save] = useAssistantInstructions(scope);
  const [text, setText] = useState(saved);
  const [focused, setFocused] = useState(false);
  const dirty = text.trim() !== saved.trim();

  function addLine(line: string) {
    haptics.tap();
    setText((current) => {
      const base = current.trimEnd();
      const next = base ? `${base}\n${line}` : line;
      return next.slice(0, MAX_LENGTH);
    });
  }

  function commit() {
    save(text.trim());
    haptics.success();
    router.back();
  }

  return (
    <SheetSurface title="Custom instructions" subtitle={copy.subtitle}>
      <Stack.Screen options={{ title: 'Custom instructions' }} />
      <KeyboardScrollView
        className="flex-1"
        style={{ backgroundColor: 'transparent' }}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 32, gap: 24 }}>
        {/* An M3 filled text field: label inside, indicator line that thickens on focus. */}
        <View
          style={{
            borderTopLeftRadius: 16,
            borderTopRightRadius: 16,
            borderBottomLeftRadius: 4,
            borderBottomRightRadius: 4,
            backgroundColor: colors.surfaceContainerHighest,
            borderBottomWidth: focused ? 2 : 1,
            borderBottomColor: focused ? colors.accent : colors.text2,
            paddingHorizontal: 16,
            paddingTop: 10,
            paddingBottom: focused ? 9 : 10,
          }}>
          <Text style={{ fontSize: 12, fontWeight: '500', letterSpacing: 0.4, color: focused ? colors.accent : colors.text2 }}>
            Instructions
          </Text>
          <TextInput
            value={text}
            onChangeText={(value) => setText(value.slice(0, MAX_LENGTH))}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            multiline
            textAlignVertical="top"
            placeholder={copy.placeholder}
            placeholderTextColor={colors.text3}
            accessibilityLabel="Custom instructions"
            style={{ minHeight: 168, maxHeight: 320, fontSize: 16, lineHeight: 24, color: colors.text, paddingTop: 6, paddingHorizontal: 0 }}
          />
        </View>
        <View className="flex-row items-center" style={{ marginTop: -18, paddingHorizontal: 16 }}>
          <Text style={{ flex: 1, fontSize: 12, color: colors.text2 }}>One rule per line works best.</Text>
          <Text
            style={{
              fontSize: 12,
              fontVariant: ['tabular-nums'],
              color: text.length >= MAX_LENGTH ? colors.danger : colors.text2,
            }}>
            {`${text.length} / ${MAX_LENGTH}`}
          </Text>
        </View>

        <View style={{ gap: 12 }}>
          <Text style={{ fontSize: 14, fontWeight: '500', color: colors.text2, paddingHorizontal: 4 }}>Ideas</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {copy.ideas.map((idea) => {
              const used = text.includes(idea.line);
              return (
                <Pressable
                  key={idea.label}
                  onPress={() => addLine(idea.line)}
                  disabled={used}
                  accessibilityRole="button"
                  accessibilityLabel={`Add: ${idea.line}`}
                  accessibilityState={{ disabled: used }}
                  android_ripple={{ color: colors.separator }}
                  style={({ pressed }) => ({
                    height: 36,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                    paddingLeft: 10,
                    paddingRight: 14,
                    borderRadius: pressed ? 10 : 18,
                    overflow: 'hidden',
                    borderWidth: 1,
                    borderColor: used ? 'transparent' : colors.separator,
                    backgroundColor: used ? withAlpha(colors.text, 0.08) : 'transparent',
                  })}>
                  <MaterialCommunityIcons
                    name={used ? 'check' : idea.icon}
                    size={18}
                    color={used ? withAlpha(colors.text, 0.38) : colors.accent}
                  />
                  <Text style={{ fontSize: 14, fontWeight: '500', color: used ? withAlpha(colors.text, 0.38) : colors.text }}>
                    {idea.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View
          className="flex-row"
          style={{ gap: 12, padding: 16, borderRadius: 20, backgroundColor: colors.surfaceContainer }}>
          <MaterialCommunityIcons name="shield-check-outline" size={20} color={colors.text2} style={{ marginTop: 1 }} />
          <Text style={{ flex: 1, fontSize: 14, lineHeight: 20, color: colors.text2 }}>
            {copy.promise}
          </Text>
        </View>

        <View className="flex-row" style={{ gap: 12 }}>
          {saved || text ? (
            <Animated.View entering={FadeIn.duration(160)} style={{ flex: 1 }}>
              <Button
                label="Clear"
                variant="outlined"
                onPress={() => {
                  haptics.tap();
                  setText('');
                }}
                disabled={!text}
              />
            </Animated.View>
          ) : null}
          <View style={{ flex: 2 }}>
            <Button label="Save" icon="check" onPress={commit} disabled={!dirty} />
          </View>
        </View>
      </KeyboardScrollView>
    </SheetSurface>
  );
}
