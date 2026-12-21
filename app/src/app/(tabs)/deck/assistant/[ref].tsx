import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useKeepAwake } from 'expo-keep-awake';
import { requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Linking, Platform, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  ZoomIn,
  ReduceMotion,
  cancelAnimation,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { ApiError } from '@/api/error';
import { useTheme } from '@/components/theme/context';
import { EmptyState } from '@/components/ui/empty-state';
import { KeyboardScrollView, useKeyboardLift, type KeyboardAwareScrollViewRef } from '@/components/ui/keyboard';
import { LoadingSpinner, LoadingState } from '@/components/ui/loading';
import { AssistantChangeSheet } from '@/components/boards/assistant-change-sheet';
import { MenuView } from '@/components/ui/menu';
import { NativeAlert } from '@/components/ui/native-alert';
import { dictationBlocker, imageBlocker } from '@/features/ai/generate-tasks';
import {
  actionKeys,
  boardAssistantContext,
  describeAction,
  type AssistantTurn,
  type BoardAssistantContext,
} from '@/features/boards/assistant/plan';
import { askBoardAssistant, runStagedAction, type StagedAction } from '@/features/boards/assistant/run';
import { parseBoardRef, parseJiraBoardId } from '@/features/boards/model';
import { useBoardDetail } from '@/features/boards/use-board-detail';
import { OFFLINE_DICTATION_MESSAGE, SLOW_DICTATION_MESSAGE, checkConnection, isNetworkError } from '@/features/sync/connectivity';
import { haptics } from '@/lib/haptics';
import { useFloatingTabBar, useHideFloatingTabBar } from '@/lib/tab-bar';
import { mixHex, withAlpha } from '@/lib/theme';
import { MAX_SECONDS, RECORDING, RECORDING_MIME_TYPE, SPEECH_DB, meterToLevel, prepareWithTimeout } from '@/lib/voice-recording';
import { handleJiraError } from '@/stores/jira-session-store';
import { useSettingsStore } from '@/stores/settings-store';
import { Text, TextInput, View } from '@/tw';
import { AI_ICON as aiIcon } from '@/lib/ai-icon';

type Phase = 'idle' | 'starting' | 'recording' | 'thinking' | 'applying';

type Picked = { uri: string; mimeType: string; name: string; width: number; height: number };

interface Turn {
  id: string;
  request: string;
  voice: boolean;
  /** A photo sent with the request. */
  image?: Picked;
  reply: string;
  /** Things the AI proposed that couldn't run here. */
  dropped: string[];
}

/**
 * Prompt starters, shown as chips above the composer. The chip says it
 * short; tapping sends the full request.
 */
const SUGGESTIONS: { label: string; prompt: string; icon: IconName }[] = [
  { label: 'My sprint work', prompt: 'What is assigned to me in this sprint?', icon: 'account-search-outline' },
  { label: 'Open my in-progress', prompt: 'Open everything I have in progress', icon: 'layers-outline' },
  { label: 'Log a bug', prompt: 'Create a high priority bug: login crashes on Android, assign it to me', icon: 'bug-outline' },
  { label: 'Close finished sub-tasks', prompt: 'Move my finished sub-tasks to Done', icon: 'check-all' },
  { label: 'Split the biggest story', prompt: 'Break the biggest open story into sub-tasks', icon: 'file-tree-outline' },
  { label: "What's overdue?", prompt: "What's overdue or blocked on this board?", icon: 'alert-circle-outline' },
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
  // What was just sent, shown straight away while the AI works.
  const [sent, setSent] = useState<{ text: string; voice: boolean; image?: Picked } | null>(null);
  // The photo waiting in the composer, and the last one sent: issues the
  // plan creates get that one attached.
  const [image, setImage] = useState<Picked | null>(null);
  const [planImage, setPlanImage] = useState<Picked | null>(null);
  const [error, setError] = useState<{ message: string; kind: 'retry' | 'permission' | 'ai-setup' } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // The plan row opened in the details sheet.
  const [detailId, setDetailId] = useState<string | null>(null);
  const instructions = useSettingsStore((state) => state.assistantInstructions);
  const scroll = useRef<KeyboardAwareScrollViewRef>(null);

  // A chat owns the bottom edge: the floating navbar steps aside and the
  // composer docks there, riding up with the keyboard.
  useHideFloatingTabBar();
  const insets = useSafeAreaInsets();
  const floating = useFloatingTabBar();
  const dockBottom = floating || Platform.OS === 'ios' ? insets.bottom : 0;
  const lift = useKeyboardLift(dockBottom, 0);
  const [composerHeight, setComposerHeight] = useState(88);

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

  async function ask(request: { text: string; image?: Picked } | { audioUri: string; mimeType: string }) {
    if (!context || !credentials) return;
    setPhase('thinking');
    setSent(
      'text' in request ? { text: request.text, voice: false, image: request.image } : { text: 'Voice message', voice: true }
    );
    requestAnimationFrame(() => scroll.current?.scrollToEnd({ animated: true }));
    const history: AssistantTurn[] = turns.map((turn) => ({ request: turn.request, reply: turn.reply }));
    try {
      const answer = await askBoardAssistant({
        credentials,
        context,
        request:
          'text' in request
            ? { text: request.text || 'Use the attached image.', image: request.image }
            : request,
        history,
        current: pending.map((entry) => entry.action),
        instructions,
      });
      const sentImage = 'text' in request ? request.image : undefined;
      if (!answer.transcript && !sentImage) {
        haptics.error();
        setError({ kind: 'retry', message: "The AI didn't catch a request in that. Try again, starting with what you want done." });
        return;
      }
      haptics.success();
      setTurns((current) => [
        ...current,
        {
          id: `turn-${Date.now()}`,
          request: 'text' in request ? request.text : answer.transcript,
          voice: 'audioUri' in request,
          image: sentImage,
          reply: answer.reply || (answer.actions.length ? 'Here is the plan.' : 'Nothing on the board to change for that.'),
          dropped: answer.dropped,
        },
      ]);
      if (sentImage) setPlanImage(sentImage);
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
      // Give the typed words and photo back, so a retry is one tap.
      if ('text' in request) {
        setDraft((current) => current || request.text);
        if (request.image) setImage((current) => current ?? request.image ?? null);
      }
      handleJiraError(cause, credentials.id);
      const network = isNetworkError(cause) && !(cause instanceof ApiError && cause.status === 0);
      setError({
        kind: 'retry',
        message: network ? SLOW_DICTATION_MESSAGE : cause instanceof Error ? cause.message : 'Could not reach the AI.',
      });
    } finally {
      setSent(null);
      setPhase('idle');
    }
  }

  function send(text = draft) {
    const request = text.trim();
    if ((!request && !image) || phase !== 'idle') return;
    Keyboard.dismiss();
    setDraft('');
    const photo = image ?? undefined;
    setImage(null);
    void ask({ text: request, image: photo });
  }

  async function pickImage(source: 'library' | 'camera') {
    Keyboard.dismiss();
    const blocker = imageBlocker();
    if (blocker) {
      haptics.error();
      setError({ kind: 'ai-setup', message: blocker });
      return;
    }
    const permission =
      source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setError({
        kind: permission.canAskAgain ? 'retry' : 'permission',
        message: source === 'camera' ? 'Allow camera access to take a photo.' : 'Allow photo access to add an image.',
      });
      return;
    }
    const result =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync({ quality: 0.6 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6 });
    const asset = result.canceled ? null : result.assets[0];
    if (!asset) return;
    haptics.tap();
    const mimeType = asset.mimeType ?? 'image/jpeg';
    setImage({
      uri: asset.uri,
      mimeType,
      name: asset.fileName ?? `photo.${mimeType.split('/')[1] ?? 'jpg'}`,
      width: asset.width,
      height: asset.height,
    });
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
        const outcome = await runStagedAction(credentials, jira.board, jira.detail, entry, planImage ?? undefined);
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
  const boardTitle = detail.summary?.title ?? context?.boardName ?? 'this board';
  const firstName = credentials?.account.displayName.split(' ')[0];
  const busy = phase === 'thinking' || phase === 'applying';

  function openInstructions() {
    haptics.tap();
    Keyboard.dismiss();
    router.push('/assistant-instructions');
  }

  function startOver() {
    if (busy) return;
    haptics.tap();
    setTurns([]);
    setStaged([]);
    setApplied(false);
    setDraft('');
    setImage(null);
    setPlanImage(null);
  }

  if (detail.isLoading) {
    return (
      <>
        <Stack.Screen options={{ title: 'Assistant' }} />
        <LoadingState message="Loading the board…" />
      </>
    );
  }
  if (!context || !credentials || !jira) {
    return (
      <>
        <Stack.Screen options={{ title: 'Assistant' }} />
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
      <Stack.Screen
        options={{
          title: 'Assistant',
          headerLargeTitle: false,
          headerTitle: () => <HeaderTitle title="Assistant" subtitle={boardTitle} />,
          headerRight: () => (
            <View className="flex-row items-center">
              <Pressable
                onPress={openInstructions}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel={instructions ? 'Custom instructions, on' : 'Custom instructions'}
                android_ripple={{ color: colors.separator, borderless: true, radius: 22 }}
                style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                <MaterialCommunityIcons name="tune-variant" size={22} color={colors.text} />
                {instructions ? (
                  <View
                    style={{
                      position: 'absolute',
                      top: 10,
                      right: 9,
                      width: 8,
                      height: 8,
                      borderRadius: 4,
                      backgroundColor: colors.accent,
                    }}
                  />
                ) : null}
              </Pressable>
              {turns.length ? (
                <Pressable
                  onPress={startOver}
                  disabled={busy}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel="New conversation"
                  android_ripple={{ color: colors.separator, borderless: true, radius: 22 }}
                  style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.4 : 1 }}>
                  <MaterialCommunityIcons name="square-edit-outline" size={22} color={colors.text} />
                </Pressable>
              ) : null}
            </View>
          ),
        }}
      />
      {phase === 'recording' ? <KeepAwake /> : null}
      <View className="bg-sf-bg flex-1">
        <KeyboardScrollView
          ref={scroll}
          className="flex-1"
          keyboardShouldPersistTaps="handled"
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{
            flexGrow: 1,
            paddingHorizontal: 20,
            paddingTop: 12,
            paddingBottom: composerHeight + 16,
            gap: 20,
          }}>
          {turns.length === 0 && !sent ? (
            <Welcome
              instructions={instructions}
              onInstructions={openInstructions}
              name={firstName}
              board={boardTitle}
              issueCount={context.issues.length}
              working={phase === 'thinking'}
              disabled={phase !== 'idle'}
              onPick={(prompt) => send(prompt)}
            />
          ) : null}

          {turns.map((turn, index) => {
            const last = index === turns.length - 1;
            return (
              <View key={turn.id} style={{ gap: 14 }}>
                <Animated.View entering={FadeInDown.duration(220)}>
                  <UserMessage text={turn.request} voice={turn.voice} image={turn.image} />
                </Animated.View>
                <Animated.View entering={FadeIn.delay(80).duration(240)}>
                  <AssistantMessage text={turn.reply} />
                </Animated.View>
                {last && staged.length ? (
                  <Animated.View entering={FadeInDown.delay(140).springify().damping(20).stiffness(220)}>
                    <PlanCard
                      staged={staged}
                      context={context}
                      applied={applied}
                      phase={phase}
                      enabledCount={enabledCount}
                      failedCount={failedCount}
                      touched={touched}
                      onToggle={(id) =>
                        setStaged((current) =>
                          current.map((item) => (item.id === id ? { ...item, enabled: !item.enabled } : item))
                        )
                      }
                      onDetails={(id) => {
                        haptics.tap();
                        setDetailId(id);
                      }}
                      onApply={() => (hasDelete ? setConfirmDelete(true) : void apply())}
                      onDiscard={() => setStaged([])}
                      onOpen={openReview}
                    />
                  </Animated.View>
                ) : null}
                {last && turn.dropped.length ? (
                  <View className="flex-row" style={{ gap: 8, paddingLeft: 30 }}>
                    <MaterialCommunityIcons name="information-outline" size={16} color={colors.text3} style={{ marginTop: 2 }} />
                    <Text style={{ flex: 1, fontSize: 13, lineHeight: 18, color: colors.text3 }}>
                      {`Left out: ${turn.dropped.join(' ')}`}
                    </Text>
                  </View>
                ) : null}
              </View>
            );
          })}

          {sent ? (
            <View style={{ gap: 14 }}>
              <Animated.View entering={FadeInDown.duration(220)}>
                <UserMessage text={sent.text} voice={sent.voice} image={sent.image} />
              </Animated.View>
              <Thinking />
            </View>
          ) : null}
        </KeyboardScrollView>

        {lift.marker}
        <Animated.View
          onLayout={(event) => setComposerHeight(event.nativeEvent.layout.height)}
          style={[
            {
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              paddingHorizontal: 12,
              paddingTop: 8,
              paddingBottom: dockBottom + 10,
              backgroundColor: colors.bg,
            },
            lift.style,
          ]}>
          <Composer
            phase={phase}
            draft={draft}
            onDraft={setDraft}
            followUp={staged.length > 0 && !applied}
            scope={`${boardTitle} · ${context.issues.length} issues`}
            image={image}
            onPickImage={(source) => void pickImage(source)}
            onRemoveImage={() => setImage(null)}
            onInstructions={openInstructions}
            level={phase === 'recording' ? meterToLevel(recording.metering) : 0}
            seconds={seconds}
            onSend={() => send()}
            onMic={() => void startListening()}
            onCancelMic={() => void cancelListening()}
            onFinishMic={() => void finishListening()}
          />
        </Animated.View>
      </View>

      {detailId ? (
        <AssistantChangeSheet
          entry={staged.find((entry) => entry.id === detailId) ?? null}
          context={context}
          index={Math.max(0, staged.findIndex((entry) => entry.id === detailId))}
          total={staged.length}
          locked={applied || phase !== 'idle'}
          onToggle={() =>
            setStaged((current) =>
              current.map((item) => (item.id === detailId ? { ...item, enabled: !item.enabled } : item))
            )
          }
          onOpen={openReview}
          onClose={() => setDetailId(null)}
        />
      ) : null}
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

function HeaderTitle({ title, subtitle }: { title: string; subtitle: string }) {
  const { colors } = useTheme();
  return (
    <View>
      <Text numberOfLines={1} style={{ fontSize: 18, lineHeight: 22, fontWeight: '600', color: colors.text }}>
        {title}
      </Text>
      <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 17, color: colors.text2 }}>
        {subtitle}
      </Text>
    </View>
  );
}

/**
 * The assistant's mark: a bare sparkle in the accent colour, no badge. While
 * the AI works it turns and breathes.
 */
function AssistantMark({ size, working = false }: { size: number; working?: boolean }) {
  const { colors } = useTheme();
  const turn = useSharedValue(0);
  const scale = useSharedValue(1);
  useEffect(() => {
    if (working) {
      turn.set(
        withRepeat(withTiming(360, { duration: 2200, easing: Easing.inOut(Easing.cubic), reduceMotion: ReduceMotion.System }), -1)
      );
      scale.set(withRepeat(withTiming(0.82, { duration: 550, reduceMotion: ReduceMotion.System }), -1, true));
    } else {
      cancelAnimation(turn);
      cancelAnimation(scale);
      turn.set(withTiming(0, { duration: 300 }));
      scale.set(withTiming(1, { duration: 200 }));
    }
  }, [working, turn, scale]);
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get()}deg` }, { scale: scale.get() }] }));
  return (
    <Animated.View style={[{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }, spin]}>
      <MaterialCommunityIcons name={aiIcon.icon} size={size} color={colors.accent} />
    </Animated.View>
  );
}

/**
 * First screen: a greeting near the composer, the way Gemini and ChatGPT
 * open, with short starter chips. It sits low so the eye lands where you type.
 */
function Welcome({
  instructions,
  onInstructions,
  name,
  board,
  issueCount,
  working,
  disabled,
  onPick,
}: {
  instructions: string;
  onInstructions: () => void;
  name?: string;
  board: string;
  issueCount: number;
  working: boolean;
  disabled: boolean;
  onPick: (prompt: string) => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, justifyContent: 'flex-end', gap: 28, paddingBottom: 4 }}>
      <Animated.View entering={FadeInDown.springify().damping(20).stiffness(200)}>
        <View style={{ gap: 6 }}>
          {name ? (
            <View className="flex-row items-center" style={{ gap: 8 }}>
              <AssistantMark size={22} working={working} />
              <Text style={{ fontSize: 22, lineHeight: 28, fontWeight: '500', color: colors.accent }}>{`Hi ${name}`}</Text>
            </View>
          ) : null}
          <Text style={{ fontSize: 30, lineHeight: 38, fontWeight: '500', letterSpacing: -0.4, color: colors.text }}>
            {`What should happen on ${board}?`}
          </Text>
          <Text style={{ fontSize: 15, lineHeight: 21, color: colors.text2, marginTop: 4 }}>
            {`It reads the ${issueCount} issues loaded here and drafts the changes. Nothing reaches Jira until you approve.`}
          </Text>
        </View>
      </Animated.View>
      <Pressable
        onPress={onInstructions}
        accessibilityRole="button"
        accessibilityLabel={instructions ? 'Edit custom instructions' : 'Add custom instructions'}
        android_ripple={{ color: colors.separator }}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          paddingVertical: 12,
          paddingLeft: 14,
          paddingRight: 12,
          marginTop: -12,
          borderRadius: pressed ? 12 : 20,
          overflow: 'hidden',
          backgroundColor: instructions ? colors.primaryContainer : colors.surfaceContainerLow,
        })}>
        <MaterialCommunityIcons
          name="tune-variant"
          size={20}
          color={instructions ? colors.onPrimaryContainer : colors.text2}
        />
        <View style={{ flex: 1 }}>
          <Text
            style={{ fontSize: 14, fontWeight: '600', color: instructions ? colors.onPrimaryContainer : colors.text }}>
            {instructions ? 'Custom instructions on' : 'Add custom instructions'}
          </Text>
          <Text
            numberOfLines={1}
            style={{ fontSize: 13, color: instructions ? withAlpha(colors.onPrimaryContainer, 0.8) : colors.text2 }}>
            {instructions ? instructions.split('\n')[0] : 'Rules it follows on every request'}
          </Text>
        </View>
        <MaterialCommunityIcons
          name="chevron-right"
          size={20}
          color={instructions ? colors.onPrimaryContainer : colors.text3}
        />
      </Pressable>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {SUGGESTIONS.map((suggestion, index) => (
          <Animated.View
            key={suggestion.label}
            entering={FadeInDown.delay(80 + index * 35)
              .springify()
              .damping(20)
              .stiffness(260)}>
            <StarterChip {...suggestion} disabled={disabled} onPress={() => onPick(suggestion.prompt)} />
          </Animated.View>
        ))}
      </View>
    </View>
  );
}

function StarterChip({
  label,
  prompt,
  icon,
  disabled,
  onPress,
}: {
  label: string;
  prompt: string;
  icon: IconName;
  disabled: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`Ask: ${prompt}`}
      android_ripple={{ color: colors.separator }}
      style={({ pressed }) => ({
        height: 44,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingLeft: 14,
        paddingRight: 16,
        borderRadius: pressed ? 12 : 22,
        overflow: 'hidden',
        backgroundColor: colors.surfaceContainerLow,
        borderWidth: 1,
        borderColor: colors.separator,
        opacity: disabled ? 0.5 : 1,
      })}>
      <MaterialCommunityIcons name={icon} size={18} color={colors.accent} />
      <Text style={{ fontSize: 14, fontWeight: '500', color: colors.text }}>{label}</Text>
    </Pressable>
  );
}

function UserMessage({ text, voice, image }: { text: string; voice: boolean; image?: Picked }) {
  const { colors } = useTheme();
  // Fit the photo in a 220 box, keeping its shape.
  const scale = image ? Math.min(220 / image.width, 220 / image.height, 1) : 1;
  return (
    <View style={{ alignSelf: 'flex-end', maxWidth: '84%', alignItems: 'flex-end', gap: 4 }}>
      {voice ? (
        <View className="flex-row items-center" style={{ gap: 4, paddingRight: 4 }}>
          <MaterialCommunityIcons name="microphone" size={13} color={colors.text3} />
          <Text style={{ fontSize: 12, fontWeight: '500', color: colors.text3 }}>Voice</Text>
        </View>
      ) : null}
      {image ? (
        <Image
          source={{ uri: image.uri }}
          contentFit="cover"
          accessibilityLabel="Attached photo"
          style={{
            width: Math.max(120, Math.round(image.width * scale)),
            height: Math.max(120, Math.round(image.height * scale)),
            borderRadius: 20,
            borderBottomRightRadius: text ? 20 : 6,
            backgroundColor: colors.surfaceContainerHigh,
          }}
        />
      ) : null}
      {text ? (
        <View
          style={{
            paddingHorizontal: 16,
            paddingVertical: 11,
            borderRadius: 22,
            borderBottomRightRadius: 6,
            backgroundColor: colors.surfaceContainerHigh,
          }}>
          <Text selectable style={{ fontSize: 16, lineHeight: 23, color: colors.text }}>
            {text}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function AssistantMessage({ text }: { text: string }) {
  const { colors } = useTheme();
  return (
    <View className="flex-row" style={{ gap: 10 }}>
      <View style={{ paddingTop: 2 }}>
        <AssistantMark size={20} />
      </View>
      <Text selectable style={{ flex: 1, fontSize: 16, lineHeight: 24, color: colors.text }}>
        {text}
      </Text>
    </View>
  );
}

/** The AI is working: the mark turns and the line breathes. */
function Thinking() {
  const { colors } = useTheme();
  const pulse = useSharedValue(0.45);
  useEffect(() => {
    pulse.set(withRepeat(withTiming(1, { duration: 900, reduceMotion: ReduceMotion.System }), -1, true));
    return () => cancelAnimation(pulse);
  }, [pulse]);
  const breathe = useAnimatedStyle(() => ({ opacity: pulse.get() }));
  return (
    <Animated.View entering={FadeIn.duration(160)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <AssistantMark size={20} working />
      <Animated.Text style={[{ fontSize: 16, color: colors.text2 }, breathe]}>Reading the board…</Animated.Text>
    </Animated.View>
  );
}

/**
 * The proposed changes as one approval card inside the conversation, like a
 * tool call waiting for permission: a header, one row per change with a
 * checkbox, and Discard / Apply at the foot. After applying, each row shows
 * what happened and opens its issues, and the foot offers the review.
 */
function PlanCard({
  staged,
  context,
  applied,
  phase,
  enabledCount,
  failedCount,
  touched,
  onToggle,
  onDetails,
  onApply,
  onDiscard,
  onOpen,
}: {
  staged: StagedAction[];
  context: BoardAssistantContext;
  applied: boolean;
  phase: Phase;
  enabledCount: number;
  failedCount: number;
  touched: string[];
  onToggle: (id: string) => void;
  onDetails: (id: string) => void;
  onApply: () => void;
  onDiscard: () => void;
  onOpen: (keys: string[]) => void;
}) {
  const { colors } = useTheme();
  const applying = phase === 'applying';
  const locked = applied || phase !== 'idle';
  const title = applied
    ? failedCount
      ? `${staged.length - failedCount} applied, ${failedCount} failed`
      : `${staged.length} change${staged.length === 1 ? '' : 's'} applied`
    : applying
      ? 'Applying in Jira…'
      : `${staged.length} change${staged.length === 1 ? '' : 's'} to review`;
  return (
    <View
      style={{
        marginLeft: 40,
        borderRadius: 24,
        borderCurve: 'continuous',
        overflow: 'hidden',
        backgroundColor: colors.surfaceContainerLow,
        borderWidth: 1,
        borderColor: colors.separator,
      }}>
      <View className="flex-row items-center" style={{ gap: 10, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 }}>
        <MaterialCommunityIcons
          name={applied ? (failedCount ? 'alert-circle-outline' : 'check-decagram') : 'clipboard-check-outline'}
          size={20}
          color={applied && !failedCount ? colors.green : applied ? colors.danger : colors.accent}
        />
        <Text style={{ flex: 1, fontSize: 15, fontWeight: '600', color: colors.text }}>{title}</Text>
        {!applied && staged.length > 1 ? (
          <Text style={{ fontSize: 13, color: colors.text2 }}>{`${enabledCount} selected`}</Text>
        ) : null}
      </View>

      {staged.map((entry, index) => (
        <PlanRow
          key={entry.id}
          entry={entry}
          description={describeAction(entry.action, context)}
          divider={index > 0}
          locked={locked}
          onToggle={() => onToggle(entry.id)}
          onDetails={() => onDetails(entry.id)}
          onOpen={onOpen}
        />
      ))}

      <View
        className="flex-row items-center"
        style={{ gap: 8, padding: 12, paddingLeft: 16, borderTopWidth: 1, borderTopColor: colors.separator }}>
        {applied ? (
          <>
            <Text style={{ flex: 1, fontSize: 13, lineHeight: 18, color: colors.text2 }}>
              {touched.length ? 'Check the issues it touched.' : 'Nothing left to review.'}
            </Text>
            {touched.length ? (
              <CardButton
                icon="eye-outline"
                label={touched.length === 1 ? `Review ${touched[0]}` : `Review ${touched.length}`}
                tonal
                onPress={() => onOpen(touched)}
              />
            ) : null}
          </>
        ) : (
          <>
            <CardButton label="Discard" quiet disabled={locked} onPress={onDiscard} />
            <View style={{ flex: 1 }} />
            <CardButton
              icon={applying ? undefined : 'check'}
              label={applying ? 'Applying…' : enabledCount ? `Apply ${enabledCount}` : 'Apply'}
              busy={applying}
              disabled={!enabledCount || locked}
              onPress={onApply}
            />
          </>
        )}
      </View>
    </View>
  );
}

function PlanRow({
  entry,
  description,
  divider,
  locked,
  onToggle,
  onDetails,
  onOpen,
}: {
  entry: StagedAction;
  description: ReturnType<typeof describeAction>;
  divider: boolean;
  locked: boolean;
  onToggle: () => void;
  onDetails: () => void;
  onOpen: (keys: string[]) => void;
}) {
  const { colors, scheme } = useTheme();
  const dark = scheme === 'dark';
  const off = !entry.enabled && entry.status === 'idle';
  const reviewKeys = entry.status === 'done' ? (entry.touched ?? []) : [];
  const canToggle = !locked && entry.problem == null;
  const badge = off
    ? { bg: colors.surfaceContainerHighest, fg: colors.text3 }
    : description.danger
      ? { bg: mixHex(colors.surfaceContainerHigh, colors.danger, dark ? 0.3 : 0.16), fg: colors.danger }
      : { bg: colors.primaryContainer, fg: colors.onPrimaryContainer };
  const who =
    entry.action.type === 'assign'
      ? undefined
      : entry.resolved.assigneeName
        ? `Assignee: ${entry.resolved.assigneeName}`
        : undefined;
  // The row opens the details; the checkbox (or chevron, once applied) acts.
  return (
    <Pressable
      onPress={onDetails}
      accessibilityRole="button"
      accessibilityHint="Shows the full change"
      accessibilityLabel={`${description.title}${description.detail ? `. ${description.detail}` : ''}`}
      android_ripple={{ color: colors.separator }}
      style={{ flexDirection: 'row', gap: 14, paddingHorizontal: 16, paddingVertical: 12 }}>
      {divider ? (
        <View
          pointerEvents="none"
          style={{ position: 'absolute', top: 0, left: 66, right: 16, height: 1, backgroundColor: colors.separator }}
        />
      ) : null}
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: 18,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: badge.bg,
          marginTop: 1,
        }}>
        <MaterialCommunityIcons name={description.icon as IconName} size={18} color={badge.fg} />
      </View>
      <View style={{ flex: 1, gap: 2, opacity: off ? 0.55 : 1 }}>
        <Text
          numberOfLines={2}
          style={{ fontSize: 15, lineHeight: 20, fontWeight: '600', color: description.danger ? colors.danger : colors.text }}>
          {description.title}
        </Text>
        {description.detail ? (
          <Text numberOfLines={2} style={{ fontSize: 13, lineHeight: 18, color: colors.text2 }}>
            {description.detail}
          </Text>
        ) : null}
        {who ? <Text style={{ fontSize: 13, lineHeight: 18, color: colors.text2 }}>{who}</Text> : null}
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
      </View>
      <View style={{ width: 28, alignItems: 'center', paddingTop: 6 }}>
        {entry.status === 'running' ? (
          <LoadingSpinner size={22} />
        ) : entry.status === 'done' ? (
          reviewKeys.length ? (
            <Pressable
              onPress={() => {
                haptics.selection();
                onOpen(reviewKeys);
              }}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel={`Open ${reviewKeys.join(', ')}`}>
              <MaterialCommunityIcons name="chevron-right" size={22} color={colors.text3} />
            </Pressable>
          ) : (
            <MaterialCommunityIcons name="check" size={22} color={colors.green} />
          )
        ) : entry.status === 'failed' ? (
          <MaterialCommunityIcons name="alert-circle-outline" size={22} color={colors.danger} />
        ) : (
          <Pressable
            onPress={() => {
              haptics.selection();
              onToggle();
            }}
            disabled={!canToggle}
            hitSlop={14}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: entry.enabled, disabled: !canToggle }}
            accessibilityLabel={entry.enabled ? 'In the plan' : 'Left out'}>
            <Checkbox checked={entry.enabled} disabled={!canToggle} />
          </Pressable>
        )}
      </View>
    </Pressable>
  );
}

/** M3 checkbox: 18dp, 2dp corners, filled primary with a check when on. */
function Checkbox({ checked, disabled }: { checked: boolean; disabled?: boolean }) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        width: 20,
        height: 20,
        borderRadius: 4,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: checked ? colors.accent : 'transparent',
        borderWidth: checked ? 0 : 2,
        borderColor: colors.text2,
        opacity: disabled ? 0.38 : 1,
      }}>
      {checked ? <MaterialCommunityIcons name="check-bold" size={14} color={colors.onAccent} /> : null}
    </View>
  );
}

function CardButton({
  icon,
  label,
  busy,
  disabled,
  tonal,
  quiet,
  onPress,
}: {
  icon?: IconName;
  label: string;
  busy?: boolean;
  disabled?: boolean;
  tonal?: boolean;
  /** A text button (Discard). */
  quiet?: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const off = disabled && !busy;
  const bg = quiet ? 'transparent' : off ? withAlpha(colors.text, 0.12) : tonal ? colors.selectionBg : colors.accent;
  const fg = off ? withAlpha(colors.text, 0.38) : quiet ? colors.accent : tonal ? colors.onSelectionBg : colors.onAccent;
  return (
    <Pressable
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      android_ripple={{ color: withAlpha(fg, 0.16) }}
      style={({ pressed }) => ({
        height: 40,
        paddingHorizontal: quiet ? 12 : 18,
        borderRadius: pressed ? 12 : 20,
        overflow: 'hidden',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: bg,
      })}>
      {busy ? <LoadingSpinner size={18} /> : icon ? <MaterialCommunityIcons name={icon} size={18} color={fg} /> : null}
      <Text style={{ fontSize: 14, fontWeight: '600', color: fg }}>{label}</Text>
    </Pressable>
  );
}

/**
 * The composer: one card docked at the bottom, text on top and a row of
 * controls under it, the way Gemini and ChatGPT lay theirs out. "+" adds a
 * photo; the trailing button is the mic until there is something to send.
 * Listening keeps the same card and swaps its insides for live voice bars.
 */
function Composer({
  phase,
  draft,
  onDraft,
  followUp,
  scope,
  image,
  level,
  seconds,
  onSend,
  onPickImage,
  onRemoveImage,
  onInstructions,
  onMic,
  onCancelMic,
  onFinishMic,
}: {
  phase: Phase;
  draft: string;
  onDraft: (value: string) => void;
  /** A plan is waiting, so new requests change it. */
  followUp: boolean;
  /** Board name and loaded issue count, shown as a context chip. */
  scope: string;
  image: Picked | null;
  level: number;
  seconds: number;
  onSend: () => void;
  onPickImage: (source: 'library' | 'camera') => void;
  onRemoveImage: () => void;
  onInstructions: () => void;
  onMic: () => void;
  onCancelMic: () => void;
  onFinishMic: () => void;
}) {
  const { colors } = useTheme();
  const listening = phase === 'recording' || phase === 'starting';
  const busy = phase === 'thinking' || phase === 'applying';
  const canSend = draft.trim().length > 0 || image != null;

  const card = {
    borderRadius: 28,
    paddingTop: 4,
    paddingBottom: 8,
    paddingHorizontal: 8,
    backgroundColor: listening ? colors.primaryContainer : colors.surfaceContainerHigh,
    borderWidth: 1,
    borderColor: withAlpha(colors.text, 0.06),
  } as const;

  if (listening) {
    return (
      <Animated.View entering={FadeIn.duration(180)} style={card}>
        <View className="flex-row items-center" style={{ height: 40, paddingHorizontal: 12, gap: 8 }}>
          <Text style={{ flex: 1, fontSize: 15, fontWeight: '500', color: colors.onPrimaryContainer }}>
            {phase === 'starting' ? 'Getting the mic ready…' : 'Listening'}
          </Text>
          <Text
            style={{
              fontSize: 15,
              fontWeight: '600',
              color: colors.onPrimaryContainer,
              fontVariant: ['tabular-nums'],
              opacity: phase === 'recording' ? 1 : 0.4,
            }}>
            {`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`}
          </Text>
        </View>
        <View className="flex-row items-center" style={{ gap: 8, paddingTop: 4 }}>
          <RoundButton
            icon="close"
            label="Cancel"
            background={withAlpha(colors.onPrimaryContainer, 0.12)}
            color={colors.onPrimaryContainer}
            onPress={onCancelMic}
          />
          <View style={{ flex: 1, alignItems: 'center' }}>
            <VoiceBars level={level} live={phase === 'recording'} />
          </View>
          <RoundButton
            icon="arrow-up"
            label="Send voice request"
            background={colors.accent}
            color={colors.onAccent}
            disabled={phase !== 'recording'}
            onPress={onFinishMic}
          />
        </View>
      </Animated.View>
    );
  }

  return (
    <View style={card}>
      {image ? (
        <Animated.View entering={ZoomIn.springify().damping(18).stiffness(260)} style={{ padding: 8, paddingBottom: 0 }}>
          <View style={{ width: 72, height: 72 }}>
            <Image
              source={{ uri: image.uri }}
              contentFit="cover"
              accessibilityLabel="Photo to send"
              style={{ width: 72, height: 72, borderRadius: 16, backgroundColor: colors.surfaceContainerHighest }}
            />
            <Pressable
              onPress={onRemoveImage}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Remove photo"
              style={{
                position: 'absolute',
                top: -6,
                right: -6,
                width: 24,
                height: 24,
                borderRadius: 12,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: colors.text,
              }}>
              <MaterialCommunityIcons name="close" size={15} color={colors.bg} />
            </Pressable>
          </View>
        </Animated.View>
      ) : null}
      <TextInput
        value={draft}
        onChangeText={onDraft}
        onSubmitEditing={onSend}
        submitBehavior="blurAndSubmit"
        returnKeyType="send"
        editable={!busy}
        placeholder={
          busy
            ? phase === 'thinking'
              ? 'Thinking…'
              : 'Applying…'
            : image
              ? 'Say what to do with it'
              : followUp
                ? 'Change the plan or ask more'
                : 'Ask the board'
        }
        placeholderTextColor={colors.text3}
        accessibilityLabel="Request for the board assistant"
        multiline
        style={{
          fontSize: 16,
          lineHeight: 22,
          color: colors.text,
          paddingHorizontal: 12,
          paddingTop: 12,
          paddingBottom: 8,
          minHeight: 46,
          maxHeight: 140,
        }}
      />
      <View className="flex-row items-center" style={{ gap: 6 }}>
        <MenuView
          actions={[
            { id: 'library', title: 'Photos', image: require('../../../../../assets/symbols/image.xml') },
            { id: 'camera', title: 'Camera', image: require('../../../../../assets/symbols/photo_camera.xml') },
            { id: 'instructions', title: 'Custom instructions', image: require('../../../../../assets/symbols/tune.xml') },
          ]}
          onPressAction={({ nativeEvent }) => {
            if (nativeEvent.event === 'instructions') onInstructions();
            else onPickImage(nativeEvent.event === 'camera' ? 'camera' : 'library');
          }}>
          <View
            accessible
            accessibilityRole="button"
            accessibilityLabel="Add a photo"
            style={{
              width: 40,
              height: 40,
              borderRadius: 20,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: busy ? 0.38 : 1,
            }}>
            <MaterialCommunityIcons name="plus" size={24} color={colors.text2} />
          </View>
        </MenuView>
        <View
          className="flex-row items-center"
          style={{
            height: 32,
            flexShrink: 1,
            gap: 6,
            paddingLeft: 10,
            paddingRight: 12,
            borderRadius: 16,
            backgroundColor: colors.surfaceContainerHighest,
          }}>
          <MaterialCommunityIcons name="view-column-outline" size={16} color={colors.text2} />
          <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 13, fontWeight: '500', color: colors.text2 }}>
            {scope}
          </Text>
        </View>
        <View style={{ flex: 1 }} />
        {busy ? (
          <View
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: colors.surfaceContainerHighest,
            }}>
            <LoadingSpinner size={24} />
          </View>
        ) : (
          <Animated.View key={canSend ? 'send' : 'mic'} entering={ZoomIn.springify().damping(16).stiffness(320)}>
            <RoundButton
              icon={canSend ? 'arrow-up' : 'microphone'}
              label={canSend ? 'Send' : 'Talk to the board'}
              background={canSend ? colors.accent : colors.primaryContainer}
              color={canSend ? colors.onAccent : colors.onPrimaryContainer}
              onPress={canSend ? onSend : onMic}
            />
          </Animated.View>
        )}
      </View>
    </View>
  );
}

/** A 44dp round button that squares off a little under the finger. */
function RoundButton({
  icon,
  label,
  background,
  color,
  disabled = false,
  onPress,
}: {
  icon: IconName;
  label: string;
  background: string;
  color: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        borderRadius: pressed ? 14 : 22,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: background,
        opacity: disabled ? 0.38 : 1,
      })}>
      <MaterialCommunityIcons name={icon} size={22} color={color} />
    </Pressable>
  );
}

const VOICE_BARS = [0.5, 0.78, 1, 0.78, 0.5];
const VOICE_MIN = 10;
const VOICE_MAX = 40;

/**
 * Five round bars that spring to the mic level, Google Assistant style. The
 * level rides a spring on the UI thread and a slow wave keeps them alive in
 * silence, so nothing jumps between recorder updates.
 */
function VoiceBars({ level, live }: { level: number; live: boolean }) {
  const amp = useSharedValue(0);
  const wave = useSharedValue(0);
  useEffect(() => {
    amp.set(withSpring(live ? level : 0, { damping: 14, stiffness: 170, mass: 0.6 }));
  }, [amp, level, live]);
  useEffect(() => {
    wave.set(withRepeat(withTiming(1, { duration: 1400, easing: Easing.linear, reduceMotion: ReduceMotion.System }), -1));
    return () => cancelAnimation(wave);
  }, [wave]);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ height: VOICE_MAX, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      {VOICE_BARS.map((weight, index) => (
        <VoiceBar key={index} index={index} weight={weight} amp={amp} wave={wave} />
      ))}
    </View>
  );
}

function VoiceBar({
  index,
  weight,
  amp,
  wave,
}: {
  index: number;
  weight: number;
  amp: SharedValue<number>;
  wave: SharedValue<number>;
}) {
  const { colors } = useTheme();
  const style = useAnimatedStyle(() => {
    const phase = (wave.get() + index * 0.18) * Math.PI * 2;
    const idle = 0.12 + 0.08 * Math.sin(phase);
    const loud = amp.get() * weight * (0.85 + 0.15 * Math.sin(phase * 1.7));
    const t = Math.min(1, Math.max(idle, loud));
    return { height: VOICE_MIN + (VOICE_MAX - VOICE_MIN) * t };
  });
  return (
    <Animated.View
      style={[
        {
          width: 10,
          borderRadius: 5,
          backgroundColor: index === 2 ? colors.accent : mixHex(colors.accent, colors.primaryContainer, 0.3),
        },
        style,
      ]}
    />
  );
}
