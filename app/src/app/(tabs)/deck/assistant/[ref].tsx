import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Linking, Pressable } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';

import { ApiError } from '@/api/error';
import { Waveform } from '@/components/brain-dump/recorder-ui';
import { useTheme } from '@/components/theme/context';
import { EmptyState } from '@/components/ui/empty-state';
import { KeyboardScrollView, useKeyboardLift, type KeyboardAwareScrollViewRef } from '@/components/ui/keyboard';
import { LoadingState } from '@/components/ui/loading';
import { ElasticPressable } from '@/components/ui/motion';
import { NativeAlert } from '@/components/ui/native-alert';
import { dictationBlocker } from '@/features/ai/generate-tasks';
import { actionKeys, boardAssistantContext, describeAction, type AssistantTurn } from '@/features/boards/assistant/plan';
import { askBoardAssistant, runStagedAction, type StagedAction } from '@/features/boards/assistant/run';
import { parseBoardRef, parseJiraBoardId } from '@/features/boards/model';
import { useBoardDetail } from '@/features/boards/use-board-detail';
import { OFFLINE_DICTATION_MESSAGE, SLOW_DICTATION_MESSAGE, checkConnection, isNetworkError } from '@/features/sync/connectivity';
import { haptics } from '@/lib/haptics';
import { useTabBarFabOffset } from '@/lib/tab-bar';
import { withAlpha } from '@/lib/theme';
import { MAX_SECONDS, RECORDING, RECORDING_MIME_TYPE, SPEECH_DB, meterToLevel, prepareWithTimeout } from '@/lib/voice-recording';
import { handleJiraError } from '@/stores/jira-session-store';
import { Text, TextInput, View } from '@/tw';

type Phase = 'idle' | 'starting' | 'recording' | 'thinking' | 'applying';

interface Turn {
  id: string;
  request: string;
  voice: boolean;
  reply: string;
  /** Things the AI proposed that couldn't run here. */
  dropped: string[];
}

const SUGGESTIONS = [
  'What is assigned to me in this sprint?',
  'Open everything I have in progress',
  'Create a high priority bug: login crashes on Android, assign to me',
  'Move my done sub-tasks to Done',
  'Break the biggest open story into sub-tasks',
];

/**
 * Talk to a Jira board. Say or type what you want ("move the login bug to
 * In Review and assign it to Priya", "open my in-progress issues"); the AI
 * proposes a plan, each step on its own card. Nothing changes in Jira until
 * Apply. Afterwards, every issue it touched opens one after another for
 * review. Follow-ups edit the plan before it runs.
 */
export default function BoardAssistantScreen() {
  const { ref = '', voice } = useLocalSearchParams<{ ref: string; voice?: string }>();
  const { colors } = useTheme();
  const client = useQueryClient();
  const detail = useBoardDetail(ref);
  const credentials = detail.jiraCredentials;
  const jira = detail.jira;
  const boardId = parseJiraBoardId(parseBoardRef(ref)?.id ?? '')?.boardId;
  const context = useMemo(
    () =>
      jira && credentials
        ? boardAssistantContext(jira.board, jira.detail, {
            accountId: credentials.account.accountId,
            displayName: credentials.account.displayName,
          })
        : null,
    [jira, credentials]
  );

  const [turns, setTurns] = useState<Turn[]>([]);
  const [staged, setStaged] = useState<StagedAction[]>([]);
  const [applied, setApplied] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<{ message: string; kind: 'retry' | 'permission' | 'ai-setup' } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const scroll = useRef<KeyboardAwareScrollViewRef>(null);

  const barBottom = useTabBarFabOffset();
  const lift = useKeyboardLift(barBottom);

  // ── Recording ──────────────────────────────────────────────────────
  const recorder = useAudioRecorder(RECORDING);
  const recording = useAudioRecorderState(recorder, 80);
  const peakDb = useRef<number | null>(null);
  const cancelled = useRef(false);

  const release = useCallback(async () => {
    try {
      if (recorder.getStatus().isRecording) await recorder.stop();
    } catch {
      // Already stopped.
    }
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
  }, [recorder]);
  useEffect(() => () => void release(), [release]);
  useEffect(() => {
    if (recording.isRecording && typeof recording.metering === 'number') {
      peakDb.current = Math.max(peakDb.current ?? -160, recording.metering);
    }
  }, [recording.isRecording, recording.metering]);

  const startListening = useCallback(async () => {
    Keyboard.dismiss();
    const blocker = dictationBlocker();
    if (blocker) {
      haptics.error();
      setError({ kind: 'ai-setup', message: blocker.message.replace('Dictation', 'Talking to the board') });
      return;
    }
    cancelled.current = false;
    peakDb.current = null;
    setPhase('starting');
    try {
      const [permission, connection] = await Promise.all([
        requestRecordingPermissionsAsync(),
        checkConnection({ timeoutMs: 5000, slowMs: 2500 }),
      ]);
      if (cancelled.current) return;
      if (!permission.granted) {
        setPhase('idle');
        setError({ kind: permission.canAskAgain ? 'retry' : 'permission', message: 'Allow microphone access to talk to the board.' });
        return;
      }
      if (connection !== 'online') {
        setPhase('idle');
        setError({ kind: 'retry', message: connection === 'offline' ? OFFLINE_DICTATION_MESSAGE : SLOW_DICTATION_MESSAGE });
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await prepareWithTimeout(recorder.prepareToRecordAsync());
      if (cancelled.current) return;
      recorder.record();
      haptics.impact('medium');
      setPhase('recording');
    } catch (cause) {
      setPhase('idle');
      setError({ kind: 'retry', message: cause instanceof Error ? cause.message : 'Could not start the microphone.' });
    }
  }, [recorder]);

  // Opened with the mic ("Talk to board"): start listening straight away.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (voice === '1' && context && !autoStarted.current) {
      autoStarted.current = true;
      void startListening();
    }
  }, [voice, context, startListening]);

  async function cancelListening() {
    cancelled.current = true;
    await release();
    setPhase('idle');
  }

  async function finishListening() {
    if (phase !== 'recording') return;
    const seconds = recorder.getStatus().durationMillis / 1000;
    await release();
    const uri = recorder.uri;
    if (!uri || seconds < 0.8) {
      setPhase('idle');
      setError({ kind: 'retry', message: 'That was too short. Tap the mic and say what you want done on the board.' });
      return;
    }
    if (peakDb.current != null && peakDb.current < SPEECH_DB) {
      haptics.error();
      setPhase('idle');
      setError({ kind: 'retry', message: "I couldn't hear anything. Check the microphone isn't muted and try again." });
      return;
    }
    haptics.tap();
    void ask({ audioUri: uri, mimeType: RECORDING_MIME_TYPE });
  }

  const seconds = Math.floor(recording.durationMillis / 1000);
  const finishRef = useRef(finishListening);
  useEffect(() => {
    finishRef.current = finishListening;
  });
  useEffect(() => {
    if (phase === 'recording' && seconds >= MAX_SECONDS) void finishRef.current();
  }, [phase, seconds]);

  // ── Asking and applying ────────────────────────────────────────────
  const pending = applied ? [] : staged;

  async function ask(request: { text: string } | { audioUri: string; mimeType: string }) {
    if (!context || !credentials) return;
    setPhase('thinking');
    const history: AssistantTurn[] = turns.map((turn) => ({ request: turn.request, reply: turn.reply }));
    try {
      const answer = await askBoardAssistant({
        credentials,
        context,
        request,
        history,
        current: pending.map((entry) => entry.action),
      });
      if (!answer.transcript) {
        haptics.error();
        setError({ kind: 'retry', message: "The AI didn't catch a request in that. Try again, starting with what you want done." });
        return;
      }
      haptics.success();
      setTurns((current) => [
        ...current,
        {
          id: `turn-${Date.now()}`,
          request: answer.transcript,
          voice: 'audioUri' in request,
          reply: answer.reply || (answer.actions.length ? 'Here is the plan.' : 'Nothing on the board to change for that.'),
          dropped: answer.dropped,
        },
      ]);
      // A follow-up returns the whole plan, so it replaces the one waiting.
      setApplied(false);
      setStaged(answer.actions);
      // Only "open these": nothing to approve, so go straight to them.
      if (answer.actions.length > 0 && answer.actions.every((entry) => entry.action.type === 'open')) {
        const keys = [...new Set(answer.actions.flatMap((entry) => actionKeys(entry.action)))];
        setStaged(answer.actions.map((entry) => ({ ...entry, status: 'done', result: 'Opened for review', touched: actionKeys(entry.action) })));
        setApplied(true);
        openReview(keys);
      }
      requestAnimationFrame(() => scroll.current?.scrollToEnd({ animated: true }));
    } catch (cause) {
      haptics.error();
      handleJiraError(cause, credentials.id);
      const network = isNetworkError(cause) && !(cause instanceof ApiError && cause.status === 0);
      setError({
        kind: 'retry',
        message: network ? SLOW_DICTATION_MESSAGE : cause instanceof Error ? cause.message : 'Could not reach the AI.',
      });
    } finally {
      setPhase('idle');
    }
  }

  function send(text = draft) {
    const request = text.trim();
    if (!request || phase !== 'idle') return;
    Keyboard.dismiss();
    setDraft('');
    void ask({ text: request });
  }

  async function apply() {
    if (!jira || !credentials) return;
    setConfirmDelete(false);
    setPhase('applying');
    Keyboard.dismiss();
    const queue = staged.filter((entry) => entry.enabled && entry.status !== 'done');
    for (const entry of queue) {
      setStaged((current) => current.map((item) => (item.id === entry.id ? { ...item, status: 'running' } : item)));
      try {
        const outcome = await runStagedAction(credentials, jira.board, jira.detail, entry);
        setStaged((current) =>
          current.map((item) =>
            item.id === entry.id ? { ...item, status: 'done', result: outcome.result, touched: outcome.touched } : item
          )
        );
      } catch (cause) {
        handleJiraError(cause, credentials.id);
        setStaged((current) =>
          current.map((item) =>
            item.id === entry.id
              ? { ...item, status: 'failed', result: cause instanceof Error ? cause.message : 'Jira did not accept that.' }
              : item
          )
        );
      }
    }
    void client.invalidateQueries({ queryKey: ['jira', 'board'] });
    void client.invalidateQueries({ queryKey: ['jira', 'issue'] });
    void client.invalidateQueries({ queryKey: ['jira', 'issue-sprint'] });
    setApplied(true);
    setPhase('idle');
    haptics.success();
  }

  function openReview(keys: string[]) {
    if (!keys.length || !credentials) return;
    haptics.tap();
    router.push({
      pathname: '/deck/issue/[key]',
      params: {
        key: keys[0],
        account: credentials.id,
        ...(boardId ? { board: String(boardId) } : {}),
        ...(keys.length > 1 ? { queue: keys.join(',') } : {}),
      },
    });
  }

  const enabledCount = staged.filter((entry) => entry.enabled && entry.status !== 'done').length;
  const hasDelete = staged.some((entry) => entry.enabled && entry.action.type === 'delete_issue' && entry.status !== 'done');
  const touched = [...new Set(staged.flatMap((entry) => (entry.status === 'done' ? (entry.touched ?? []) : [])))];
  const failedCount = staged.filter((entry) => entry.status === 'failed').length;

  // ── Render ─────────────────────────────────────────────────────────
  const title = detail.summary?.title ? `Ask ${detail.summary.title}` : 'Board assistant';
  if (detail.isLoading) {
    return (
      <>
        <Stack.Screen options={{ title: 'Board assistant' }} />
        <LoadingState message="Loading the board…" />
      </>
    );
  }
  if (!context || !credentials || !jira) {
    return (
      <>
        <Stack.Screen options={{ title: 'Board assistant' }} />
        <View className="bg-sf-bg flex-1 justify-center">
          <EmptyState
            icon="robot-confused-outline"
            title="The assistant needs a Jira board"
            subtitle={
              detail.error instanceof Error
                ? detail.error.message
                : 'Open a Jira board from Boards, then ask from its menu.'
            }
            actions={[{ label: 'Back', onPress: () => router.back(), variant: 'filled' }]}
          />
        </View>
      </>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title, headerLargeTitle: false }} />
      {phase === 'recording' ? <KeepAwake /> : null}
      <KeyboardScrollView
        ref={scroll}
        className="bg-sf-bg flex-1"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: barBottom + 120, gap: 14 }}>
        {turns.length === 0 ? (
          <Animated.View entering={FadeIn.duration(200)} style={{ gap: 14, paddingTop: 8 }}>
            <View style={{ gap: 6, paddingHorizontal: 4 }}>
              <Text style={{ fontSize: 22, fontWeight: '700', color: colors.text }}>What should happen on this board?</Text>
              <Text style={{ fontSize: 15, lineHeight: 21, color: colors.text2 }}>
                {`Talk or type. The assistant sees the ${context.issues.length} issues loaded on ${context.boardName}, and can create, edit, move, assign, add sub-tasks, re-parent and open issues. You approve every change first.`}
              </Text>
            </View>
            <View style={{ gap: 8 }}>
              {SUGGESTIONS.map((suggestion) => (
                <Suggestion key={suggestion} label={suggestion} disabled={phase !== 'idle'} onPress={() => send(suggestion)} />
              ))}
            </View>
          </Animated.View>
        ) : null}

        {turns.map((turn, index) => (
          <Animated.View key={turn.id} entering={FadeIn.duration(220)} style={{ gap: 10 }}>
            <UserBubble text={turn.request} voice={turn.voice} />
            <AssistantReply text={turn.reply} />
            {turn.dropped.length && index === turns.length - 1 ? (
              <Text style={{ fontSize: 13, lineHeight: 18, color: colors.text3, paddingHorizontal: 4 }}>
                {`Left out: ${turn.dropped.join(' ')}`}
              </Text>
            ) : null}
          </Animated.View>
        ))}

        {staged.length ? (
          <Animated.View layout={LinearTransition.duration(200)} style={{ gap: 8 }}>
            <Text style={{ fontSize: 14, fontWeight: '600', color: colors.accent, paddingHorizontal: 4, marginTop: 4 }}>
              {applied
                ? failedCount
                  ? `Applied, ${failedCount} failed`
                  : 'Applied'
                : `Plan · ${staged.length} step${staged.length === 1 ? '' : 's'}`}
            </Text>
            {staged.map((entry) => (
              <ActionCard
                key={entry.id}
                entry={entry}
                description={describeAction(entry.action, context)}
                locked={applied || phase === 'applying'}
                onToggle={() =>
                  setStaged((current) =>
                    current.map((item) => (item.id === entry.id ? { ...item, enabled: !item.enabled } : item))
                  )
                }
                onOpen={(keys) => openReview(keys)}
              />
            ))}
          </Animated.View>
        ) : null}

        {applied && touched.length ? (
          <Animated.View entering={FadeIn.duration(200)}>
            <PrimaryButton
              icon="eye-outline"
              label={touched.length === 1 ? `Review ${touched[0]}` : `Review ${touched.length} issues, one by one`}
              onPress={() => openReview(touched)}
            />
          </Animated.View>
        ) : null}
        {!applied && staged.length ? (
          <PrimaryButton
            icon="check-all"
            label={
              phase === 'applying'
                ? 'Applying…'
                : enabledCount
                  ? `Apply ${enabledCount} change${enabledCount === 1 ? '' : 's'}`
                  : 'Nothing switched on'
            }
            busy={phase === 'applying'}
            disabled={!enabledCount || phase !== 'idle'}
            onPress={() => (hasDelete ? setConfirmDelete(true) : void apply())}
          />
        ) : null}
      </KeyboardScrollView>

      {lift.marker}
      <Animated.View
        style={[
          { position: 'absolute', left: 12, right: 12, bottom: barBottom },
          lift.style,
        ]}>
        <Composer
          phase={phase}
          draft={draft}
          onDraft={setDraft}
          followUp={staged.length > 0}
          level={phase === 'recording' ? meterToLevel(recording.metering) : 0}
          tick={recording.durationMillis}
          seconds={seconds}
          onSend={() => send()}
          onMic={() => void startListening()}
          onCancelMic={() => void cancelListening()}
          onFinishMic={() => void finishListening()}
        />
      </Animated.View>

      <NativeAlert
        visible={confirmDelete}
        title="Delete from Jira?"
        message={`This plan deletes ${staged
          .filter((entry) => entry.enabled && entry.action.type === 'delete_issue')
          .map((entry) => ('key' in entry.action ? entry.action.key : ''))
          .join(', ')}. Deleted issues can't be brought back.`}
        confirmLabel="Apply and delete"
        dismissLabel="Cancel"
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={() => void apply()}
      />
      <NativeAlert
        visible={error != null}
        title="Board assistant"
        message={error?.message ?? ''}
        confirmLabel={error?.kind === 'permission' ? 'Open settings' : error?.kind === 'ai-setup' ? 'AI settings' : 'OK'}
        dismissLabel={error?.kind === 'retry' ? undefined : 'Cancel'}
        onDismiss={() => setError(null)}
        onConfirm={() => {
          const kind = error?.kind;
          setError(null);
          if (kind === 'permission') void Linking.openSettings();
          else if (kind === 'ai-setup') router.push('/settings/ai');
        }}
      />
    </>
  );
}

function KeepAwake() {
  useKeepAwake('board-assistant');
  return null;
}

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

function Suggestion({ label, disabled, onPress }: { label: string; disabled: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <ElasticPressable
      variant="card"
      radius={16}
      disabled={disabled}
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={`Ask: ${label}`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        minHeight: 52,
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: 16,
        backgroundColor: colors.bg2,
        overflow: 'hidden',
        opacity: disabled ? 0.5 : 1,
      }}>
      <MaterialCommunityIcons name="creation-outline" size={18} color={colors.accent} />
      <Text style={{ flex: 1, fontSize: 15, color: colors.text }}>{label}</Text>
    </ElasticPressable>
  );
}

function UserBubble({ text, voice }: { text: string; voice: boolean }) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        alignSelf: 'flex-end',
        maxWidth: '88%',
        flexDirection: 'row',
        gap: 8,
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: 20,
        borderBottomRightRadius: 6,
        backgroundColor: colors.primaryContainer,
      }}>
      {voice ? <MaterialCommunityIcons name="microphone" size={16} color={colors.onPrimaryContainer} style={{ marginTop: 2 }} /> : null}
      <Text selectable style={{ flexShrink: 1, fontSize: 15, lineHeight: 21, color: colors.onPrimaryContainer }}>
        {text}
      </Text>
    </View>
  );
}

function AssistantReply({ text }: { text: string }) {
  const { colors } = useTheme();
  return (
    <View className="flex-row" style={{ gap: 10, paddingRight: 24 }}>
      <View
        style={{
          width: 28,
          height: 28,
          borderRadius: 14,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: withAlpha(colors.accent, 0.14),
        }}>
        <MaterialCommunityIcons name="creation" size={16} color={colors.accent} />
      </View>
      <Text selectable style={{ flex: 1, fontSize: 15, lineHeight: 21, color: colors.text, paddingTop: 3 }}>
        {text}
      </Text>
    </View>
  );
}

function ActionCard({
  entry,
  description,
  locked,
  onToggle,
  onOpen,
}: {
  entry: StagedAction;
  description: ReturnType<typeof describeAction>;
  locked: boolean;
  onToggle: () => void;
  onOpen: (keys: string[]) => void;
}) {
  const { colors } = useTheme();
  const off = !entry.enabled;
  const tone = description.danger ? colors.danger : colors.accent;
  const who =
    entry.resolved.assigneeName && entry.action.type !== 'assign'
      ? `Assignee: ${entry.resolved.assigneeName}`
      : entry.action.type === 'assign' && entry.resolved.assigneeName && entry.resolved.assigneeName !== 'you' && entry.resolved.assigneeName !== 'nobody'
        ? `Matched to ${entry.resolved.assigneeName}`
        : undefined;
  const reviewKeys = entry.status === 'done' ? (entry.touched ?? []) : [];
  return (
    <Animated.View
      entering={FadeIn.duration(180)}
      exiting={FadeOut.duration(120)}
      layout={LinearTransition.duration(200)}
      style={{
        flexDirection: 'row',
        gap: 12,
        padding: 14,
        borderRadius: 20,
        borderCurve: 'continuous',
        backgroundColor: colors.bg2,
        opacity: off && entry.status === 'idle' ? 0.55 : 1,
        borderWidth: entry.status === 'failed' ? 1 : 0,
        borderColor: colors.danger,
      }}>
      <Pressable
        onPress={() => {
          if (locked || entry.problem) return;
          haptics.selection();
          onToggle();
        }}
        disabled={locked || entry.problem != null}
        hitSlop={8}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: entry.enabled, disabled: locked || entry.problem != null }}
        accessibilityLabel={`${description.title}. ${entry.enabled ? 'Included' : 'Left out'}`}
        style={{ width: 28, alignItems: 'center', paddingTop: 1 }}>
        {entry.status === 'running' ? (
          <ActivityIndicator size="small" color={colors.accent} />
        ) : entry.status === 'done' ? (
          <MaterialCommunityIcons name="check-circle" size={24} color={colors.green} />
        ) : entry.status === 'failed' ? (
          <MaterialCommunityIcons name="alert-circle" size={24} color={colors.danger} />
        ) : (
          <MaterialCommunityIcons
            name={entry.enabled ? 'checkbox-marked-circle' : 'checkbox-blank-circle-outline'}
            size={24}
            color={entry.enabled ? tone : colors.text3}
          />
        )}
      </Pressable>
      <View style={{ flex: 1, gap: 4 }}>
        <View className="flex-row items-center" style={{ gap: 6 }}>
          <MaterialCommunityIcons name={description.icon as IconName} size={16} color={tone} />
          <Text style={{ flex: 1, fontSize: 15, fontWeight: '600', color: description.danger ? colors.danger : colors.text }}>
            {description.title}
          </Text>
        </View>
        {description.detail ? (
          <Text numberOfLines={4} style={{ fontSize: 14, lineHeight: 19, color: colors.text2 }}>
            {description.detail}
          </Text>
        ) : null}
        {who ? <Text style={{ fontSize: 13, color: colors.text2 }}>{who}</Text> : null}
        {entry.problem ? (
          <Text style={{ fontSize: 13, lineHeight: 18, color: colors.danger }}>{entry.problem}</Text>
        ) : entry.note && entry.status === 'idle' ? (
          <Text style={{ fontSize: 13, lineHeight: 18, color: colors.orange }}>{entry.note}</Text>
        ) : null}
        {entry.result ? (
          <Text style={{ fontSize: 13, lineHeight: 18, color: entry.status === 'failed' ? colors.danger : colors.green }}>
            {entry.result}
          </Text>
        ) : null}
        {reviewKeys.length ? (
          <Pressable
            onPress={() => onOpen(reviewKeys)}
            accessibilityRole="button"
            accessibilityLabel={`Open ${reviewKeys.join(', ')}`}
            hitSlop={6}
            style={({ pressed }) => ({ alignSelf: 'flex-start', marginTop: 2, opacity: pressed ? 0.6 : 1 })}>
            <Text style={{ fontSize: 14, fontWeight: '600', color: colors.accent }}>
              {reviewKeys.length === 1 ? `Open ${reviewKeys[0]}` : `Open ${reviewKeys.length}`}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </Animated.View>
  );
}

function PrimaryButton({
  icon,
  label,
  busy,
  disabled,
  onPress,
}: {
  icon: IconName;
  label: string;
  busy?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <ElasticPressable
      variant="control"
      radius={28}
      disabled={disabled}
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({
        height: 56,
        borderRadius: pressed ? 16 : 28,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
        overflow: 'hidden',
        backgroundColor: colors.accent,
        opacity: disabled && !busy ? 0.4 : 1,
      })}>
      {busy ? <ActivityIndicator color={colors.onAccent} /> : <MaterialCommunityIcons name={icon} size={22} color={colors.onAccent} />}
      <Text style={{ fontSize: 16, fontWeight: '600', color: colors.onAccent }}>{label}</Text>
    </ElasticPressable>
  );
}

/**
 * The input at the bottom: type and send, or tap the mic. While listening it
 * becomes a waveform with Cancel and Send; while the AI works, a status line.
 */
function Composer({
  phase,
  draft,
  onDraft,
  followUp,
  level,
  tick,
  seconds,
  onSend,
  onMic,
  onCancelMic,
  onFinishMic,
}: {
  phase: Phase;
  draft: string;
  onDraft: (value: string) => void;
  /** A plan is waiting, so new requests change it. */
  followUp: boolean;
  level: number;
  tick: number;
  seconds: number;
  onSend: () => void;
  onMic: () => void;
  onCancelMic: () => void;
  onFinishMic: () => void;
}) {
  const { colors, scheme } = useTheme();
  const shell = {
    minHeight: 60,
    borderRadius: 30,
    paddingLeft: 18,
    paddingRight: 6,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
    backgroundColor: colors.bg2,
    borderWidth: 1,
    borderColor: colors.separator,
    boxShadow: `0 6px 24px ${scheme === 'dark' ? 'rgba(0,0,0,0.5)' : 'rgba(0,0,0,0.12)'}`,
  };
  const round = (icon: IconName, label: string, onPress: () => void, filled = false, disabled = false) => (
    <Pressable
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({
        width: 48,
        height: 48,
        borderRadius: pressed ? 14 : 24,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: filled ? colors.accent : colors.bg3,
        opacity: disabled ? 0.4 : 1,
      })}>
      <MaterialCommunityIcons name={icon} size={22} color={filled ? colors.onAccent : colors.text} />
    </Pressable>
  );

  if (phase === 'recording' || phase === 'starting') {
    return (
      <View style={shell}>
        {round('close', 'Cancel', onCancelMic)}
        <View style={{ flex: 1, height: 40, justifyContent: 'center' }}>
          {phase === 'starting' ? (
            <Text style={{ fontSize: 15, color: colors.text2 }}>Getting the mic ready…</Text>
          ) : (
            <Waveform level={level} tick={tick} active />
          )}
        </View>
        <Text style={{ fontSize: 13, color: colors.text2, fontVariant: ['tabular-nums'] }}>
          {`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`}
        </Text>
        {round('arrow-up', 'Send voice request', onFinishMic, true, phase !== 'recording')}
      </View>
    );
  }
  if (phase === 'thinking' || phase === 'applying') {
    return (
      <View style={shell}>
        <ActivityIndicator color={colors.accent} />
        <Text style={{ flex: 1, fontSize: 15, color: colors.text2, paddingVertical: 18 }}>
          {phase === 'thinking' ? 'Reading the board…' : 'Applying changes in Jira…'}
        </Text>
      </View>
    );
  }
  return (
    <View style={shell}>
      <TextInput
        value={draft}
        onChangeText={onDraft}
        onSubmitEditing={onSend}
        submitBehavior="blurAndSubmit"
        returnKeyType="send"
        placeholder={followUp ? 'Change the plan, or ask more' : 'Ask or tell the board…'}
        placeholderTextColor={colors.text3}
        accessibilityLabel="Request for the board assistant"
        multiline
        style={{ flex: 1, fontSize: 16, color: colors.text, paddingVertical: 14, maxHeight: 120 }}
      />
      {draft.trim() ? round('arrow-up', 'Send', onSend, true) : round('microphone', 'Talk to the board', onMic, true)}
    </View>
  );
}
