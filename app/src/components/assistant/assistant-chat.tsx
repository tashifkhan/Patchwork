import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useKeepAwake } from 'expo-keep-awake';
import { requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, type AudioRecorder } from 'expo-audio';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { Stack, router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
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

import { AssistantMark } from '@/components/assistant/assistant-mark';
import { AttachSheet } from '@/components/assistant/attach-sheet';
import { useTheme } from '@/components/theme/context';
import { KeyboardChatScrollView, useKeyboardLift, type KeyboardChatScrollViewRef } from '@/components/ui/keyboard';
import { LoadingSpinner } from '@/components/ui/loading';
import { MenuView } from '@/components/ui/menu';
import { NativeAlert } from '@/components/ui/native-alert';
import { dictationBlocker, imageBlocker } from '@/features/ai/generate-tasks';
import { describeLookup, type LookupRecord } from '@/features/assistant/engine';
import {
  applyPlan,
  ask,
  clearError,
  clearReturned,
  discardPlan,
  leaveChat,
  newChat,
  setViewing,
  snapshotOf,
  stop,
  toggleEntry,
  useAssistantStore,
} from '@/features/assistant/runs';
import type { ActionLook, AskInput, AssistantAdapter, AttachOption, ChangeRecord, ChatTurn, IconName, Picked, Snapshot, StagedBase } from '@/features/assistant/types';
import { OFFLINE_DICTATION_MESSAGE, SLOW_DICTATION_MESSAGE, checkConnection } from '@/features/sync/connectivity';
import { haptics } from '@/lib/haptics';
import { useFloatingTabBar, useHideFloatingTabBar } from '@/lib/tab-bar';
import { mixHex, withAlpha } from '@/lib/theme';
import { randomUuid } from '@/lib/uuid';
import { MAX_SECONDS, RECORDING, RECORDING_MIME_TYPE, SPEECH_DB, formatRecordingClock, meterToLevel, prepareWithTimeout, useRecorderStatus } from '@/lib/voice-recording';
import { useAssistantInstructions } from '@/stores/settings-store';
import { Text, TextInput, View } from '@/tw';

type Phase = 'idle' | 'starting' | 'recording' | 'thinking' | 'applying';

const NO_TURNS: ChatTurn[] = [];
const NO_LOOKUPS: LookupRecord[] = [];

/**
 * The assistant chat every Patchwork assistant shares. Say or type what you
 * want; the AI looks up what it needs and proposes a plan, one row per
 * change. Nothing changes until Apply. Follow-ups edit the plan before it
 * runs.
 *
 * The conversation itself lives in `features/assistant/runs`, so leaving
 * this screen doesn't stop it. Only the message being written is local.
 */
export function AssistantChat<S extends StagedBase, E>({
  chatKey,
  adapterFor,
  autoListen = false,
}: {
  chatKey: string;
  /** Builds the assistant around the data its conversation's plan was made against. */
  adapterFor: (snapshot: Snapshot<E>) => AssistantAdapter<S>;
  autoListen?: boolean;
}) {
  const { colors } = useTheme();
  const [blankId, setBlankId] = useState(randomUuid);
  const id = useAssistantStore((state) => state.active[chatKey]) ?? blankId;
  const conversation = useAssistantStore((state) => state.conversations[id]);
  const adapter = adapterFor(snapshotOf<E>(id));
  const turns = conversation?.turns ?? NO_TURNS;
  const staged = (conversation?.staged ?? []) as S[];
  const applied = conversation?.applied ?? false;
  const sent = conversation?.sent ?? null;
  const live = conversation?.live ?? NO_LOOKUPS;

  const [mic, setMic] = useState<'idle' | 'starting' | 'recording'>('idle');
  const phase: Phase = mic !== 'idle' ? mic : (conversation?.phase ?? 'idle');
  const [draft, setDraft] = useState('');
  const [image, setImage] = useState<Picked | null>(null);
  const [attached, setAttached] = useState<AttachOption[]>([]);
  const [attaching, setAttaching] = useState(false);
  const [blocked, setBlocked] = useState<{ message: string; kind: 'retry' | 'permission' | 'ai-setup' } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [instructions] = useAssistantInstructions(adapter.scope);
  const scroll = useRef<KeyboardChatScrollViewRef>(null);

  // A failed request comes back here, unless something new is being written.
  const returned = conversation?.returned ?? null;
  const [taken, setTaken] = useState<AskInput | null>(null);
  if (returned && returned !== taken) {
    setTaken(returned);
    if ('text' in returned.request) {
      const { text, image: photo } = returned.request;
      setDraft((current) => current || text);
      if (photo) setImage((current) => current ?? photo);
    }
    setAttached((current) => (current.length ? current : returned.attached));
  }
  const voiceRetry = returned && 'audioUri' in returned.request ? returned : null;
  const error = blocked ?? (conversation?.error ? { message: conversation.error, kind: voiceRetry ? ('resend' as const) : ('retry' as const) } : null);

  // While this chat has focus, the dock and notifications stay quiet about it.
  useFocusEffect(
    useCallback(() => {
      setViewing(id);
      return () => setViewing(null);
    }, [id])
  );
  useEffect(() => () => leaveChat(chatKey), [chatKey]);

  const welcome = turns.length === 0 && !sent;

  // Follow the conversation as it grows. Opening an old one starts at its end.
  const progress = `${id}:${turns.length}:${live.length}:${sent ? 1 : 0}`;
  useEffect(() => {
    const frame = requestAnimationFrame(() => scroll.current?.scrollToEnd({ animated: true }));
    return () => cancelAnimationFrame(frame);
  }, [progress]);

  // A chat owns the bottom edge: the floating navbar steps aside and the
  // composer docks there, riding up with the keyboard.
  useHideFloatingTabBar();
  const insets = useSafeAreaInsets();
  const floating = useFloatingTabBar();
  // iOS keeps its system tab bar, which floats over the screen's lower edge,
  // so the composer sits a safe-area inset up to clear it. Android hides its
  // floating bar and docks the composer at the bottom edge.
  const dockBottom = floating || Platform.OS === 'ios' ? insets.bottom : 0;
  // The iOS glass header floats over the chat, and a keyboard-aware scroll
  // view doesn't get the automatic inset, so pad by the header's height.
  const headerHeight = useHeaderHeight();
  const topPad = Platform.OS === 'ios' ? headerHeight + 12 : 12;
  const lift = useKeyboardLift(dockBottom, 0);
  // Room for the composer under the last message: its height when it first lays
  // out, plus whatever it grows by (more lines, a photo), which moves the
  // messages up with it.
  const [composerHeight, setComposerHeight] = useState<number | null>(null);
  const composerGrowth = useSharedValue(0);
  function measureComposer(height: number) {
    if (composerHeight == null) setComposerHeight(height);
    else composerGrowth.set(Math.max(0, height - composerHeight));
  }

  // ── Recording ──────────────────────────────────────────────────────
  const recorder = useAudioRecorder(RECORDING);
  // True once record() ran: the recorder can't be queried while it's still preparing.
  const started = useRef(false);
  const peakDb = useRef<number | null>(null);
  const cancelled = useRef(false);

  const release = useCallback(async () => {
    try {
      if (started.current && recorder.getStatus().isRecording) await recorder.stop();
      started.current = false;
    } catch {
      // Already stopped.
    }
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
  }, [recorder]);
  useEffect(() => () => void release(), [release]);
  const heard = useCallback((db: number) => {
    peakDb.current = Math.max(peakDb.current ?? -160, db);
  }, []);

  const startListening = useCallback(async () => {
    Keyboard.dismiss();
    const blocker = dictationBlocker();
    if (blocker) {
      haptics.error();
      setBlocked({ kind: 'ai-setup', message: blocker.message.replace('Dictation', 'Talking to the assistant') });
      return;
    }
    cancelled.current = false;
    peakDb.current = null;
    setMic('starting');
    try {
      const [permission, connection] = await Promise.all([requestRecordingPermissionsAsync(), checkConnection({ timeoutMs: 5000, slowMs: 2500 })]);
      if (cancelled.current) return;
      if (!permission.granted) {
        setMic('idle');
        setBlocked({ kind: permission.canAskAgain ? 'retry' : 'permission', message: 'Allow microphone access to talk to the assistant.' });
        return;
      }
      if (connection !== 'online') {
        setMic('idle');
        setBlocked({ kind: 'retry', message: connection === 'offline' ? OFFLINE_DICTATION_MESSAGE : SLOW_DICTATION_MESSAGE });
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await prepareWithTimeout(recorder.prepareToRecordAsync());
      if (cancelled.current) return;
      recorder.record();
      started.current = true;
      haptics.impact('medium');
      setMic('recording');
    } catch (cause) {
      setMic('idle');
      setBlocked({ kind: 'retry', message: cause instanceof Error ? cause.message : 'Could not start the microphone.' });
    }
  }, [recorder]);

  // Opened with the mic: start listening straight away.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (autoListen && !autoStarted.current) {
      autoStarted.current = true;
      // One already at work keeps going; this is a new request.
      const { active, conversations } = useAssistantStore.getState();
      const current = conversations[active[chatKey]];
      if (current && current.phase !== 'idle') newChat(chatKey);
      void startListening();
    }
  }, [autoListen, chatKey, startListening]);

  async function cancelListening() {
    cancelled.current = true;
    await release();
    setMic('idle');
  }

  async function finishListening() {
    if (mic !== 'recording') return;
    const seconds = recorder.getStatus().durationMillis / 1000;
    await release();
    const uri = recorder.uri;
    if (!uri || seconds < 0.8) {
      setMic('idle');
      setBlocked({ kind: 'retry', message: 'That was too short. Tap the mic and say what you want done.' });
      return;
    }
    if (peakDb.current != null && peakDb.current < SPEECH_DB) {
      haptics.error();
      setMic('idle');
      setBlocked({ kind: 'retry', message: "I couldn't hear anything. Check the microphone isn't muted and try again." });
      return;
    }
    haptics.tap();
    setMic('idle');
    submit({ audioUri: uri, mimeType: RECORDING_MIME_TYPE });
  }

  // ── Asking and applying ────────────────────────────────────────────
  function submit(request: AskInput['request']) {
    setAttached([]);
    clearReturned(id);
    void ask(adapter, id, { request, attached, instructions });
  }

  function send(text = draft) {
    const request = text.trim();
    if ((!request && !image && !attached.length) || phase !== 'idle') return;
    Keyboard.dismiss();
    setDraft('');
    setImage(null);
    submit({ text: request || (attached.length ? 'Look at what I attached.' : ''), image: image ?? undefined });
  }

  async function pickImage(source: 'library' | 'camera') {
    Keyboard.dismiss();
    const blocker = imageBlocker();
    if (blocker) {
      haptics.error();
      setBlocked({ kind: 'ai-setup', message: blocker });
      return;
    }
    const permission = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setBlocked({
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
    setImage({ uri: asset.uri, mimeType, name: asset.fileName ?? `photo.${mimeType.split('/')[1] ?? 'jpg'}`, width: asset.width, height: asset.height });
  }

  function apply() {
    setConfirmDelete(false);
    Keyboard.dismiss();
    void applyPlan(adapter, id);
  }

  const enabledCount = staged.filter((entry) => entry.enabled && entry.status !== 'done').length;
  const deletes = adapter.deletes(staged.filter((entry) => entry.enabled && entry.status !== 'done'));
  const failedCount = staged.filter((entry) => entry.status === 'failed').length;

  function closeError() {
    setBlocked(null);
    clearError(id);
    // Typed words are back in the composer by now.
    clearReturned(id);
  }

  function openInstructions() {
    haptics.tap();
    Keyboard.dismiss();
    router.push({ pathname: '/assistant-instructions', params: { scope: adapter.scope } });
  }

  function openAttach() {
    haptics.tap();
    Keyboard.dismiss();
    setAttaching(true);
  }

  /** A fresh page. If this one is still working, it carries on and shows in the dock. */
  function startOver() {
    haptics.tap();
    newChat(chatKey);
    setBlankId(randomUuid());
    setDraft('');
    setImage(null);
    setAttached([]);
  }

  function openHistory() {
    haptics.tap();
    Keyboard.dismiss();
    router.push({ pathname: '/assistant-history', params: { key: chatKey } });
  }

  const detailEntry = detailId ? staged.find((entry) => entry.id === detailId) : undefined;

  return (
    <>
      <Stack.Screen
        options={{
          title: adapter.title,
          headerLargeTitle: false,
          headerTitle: () => <HeaderTitle title={adapter.title} subtitle={adapter.subtitle} />,
          headerRight: () => (
            <View className="flex-row items-center">
              <HeaderButton icon="history" label="History" onPress={openHistory} />
              {/* The + menu has the instructions too, so a conversation gives this spot to New. */}
              {turns.length || sent ? (
                <HeaderButton icon="square-edit-outline" label="New conversation" onPress={startOver} />
              ) : (
                <HeaderButton icon="tune-variant" label={instructions ? 'Custom instructions, on' : 'Custom instructions'} dot={!!instructions} onPress={openInstructions} />
              )}
            </View>
          ),
        }}
      />
      {phase === 'recording' ? <KeepAwake /> : null}
      <View className="bg-sf-bg flex-1">
        {/* Rises with the composer, and stays put when the keyboard closes so a reply isn't scrolled away. */}
        <KeyboardChatScrollView
          ref={scroll}
          offset={lift.offset}
          keyboardLiftBehavior="persistent"
          extraContentPadding={composerGrowth}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          contentInsetAdjustmentBehavior="never"
          scrollIndicatorInsets={{ top: Platform.OS === 'ios' ? headerHeight : 0 }}
          // Only the welcome page fills the screen, to sit at its bottom. A short
          // conversation keeps its own height, or the space under it would count
          // as messages and the keyboard would push them off the top.
          contentContainerStyle={{ flexGrow: welcome ? 1 : 0, paddingHorizontal: 20, paddingTop: topPad, paddingBottom: (composerHeight ?? 88) + 16, gap: 20 }}>
          {/* Waits for the composer's height: a shift while its parts animate in leaves them stuck out of place. */}
          {welcome && composerHeight != null ? (
            <Welcome adapter={adapter} instructions={instructions} onInstructions={openInstructions} working={phase === 'thinking'} disabled={phase !== 'idle'} onPick={(prompt) => send(prompt)} />
          ) : null}

          {turns.map((turn, index) => {
            const last = index === turns.length - 1;
            return (
              <View key={turn.id} style={{ gap: 14 }}>
                <Animated.View entering={FadeInDown.duration(220)}>
                  <UserMessage text={turn.request} voice={turn.voice} image={turn.image} hadImage={turn.hadImage} attached={turn.attached} />
                </Animated.View>
                {turn.lookups.length ? <LookupList lookups={turn.lookups} /> : null}
                <Animated.View entering={FadeIn.delay(80).duration(240)}>
                  <AssistantMessage text={turn.reply} />
                </Animated.View>
                {last && staged.length ? (
                  <Animated.View entering={FadeInDown.delay(140).springify().damping(20).stiffness(220)}>
                    <PlanCard
                      adapter={adapter}
                      staged={staged}
                      looks={conversation?.looks ?? {}}
                      applied={applied}
                      phase={phase}
                      enabledCount={enabledCount}
                      failedCount={failedCount}
                      onToggle={(entryId) => toggleEntry(id, entryId)}
                      onDetails={
                        adapter.details
                          ? (entryId) => {
                              haptics.tap();
                              setDetailId(entryId);
                            }
                          : undefined
                      }
                      onApply={() => (deletes ? setConfirmDelete(true) : apply())}
                      onDiscard={() => discardPlan(id)}
                    />
                  </Animated.View>
                ) : turn.changes?.length ? (
                  <ChangeLog changes={turn.changes} />
                ) : null}
                {last && phase === 'idle' && !staged.length && (turn.unfinished || turn.changes?.some((change) => change.status === 'waiting')) && !turn.voice ? (
                  <View style={{ paddingLeft: 30, alignItems: 'flex-start' }}>
                    <CardButton icon="refresh" label="Ask again" tonal onPress={() => send(turn.request)} />
                  </View>
                ) : null}
                {last && turn.dropped.length ? (
                  <View className="flex-row" style={{ gap: 8, paddingLeft: 30 }}>
                    <MaterialCommunityIcons name="information-outline" size={16} color={colors.text3} style={{ marginTop: 2 }} />
                    <Text style={{ flex: 1, fontSize: 13, lineHeight: 18, color: colors.text3 }}>{`Left out: ${turn.dropped.join(' ')}`}</Text>
                  </View>
                ) : null}
              </View>
            );
          })}

          {sent ? (
            <View style={{ gap: 14 }}>
              <Animated.View entering={FadeInDown.duration(220)}>
                <UserMessage text={sent.text} voice={sent.voice} image={sent.image} attached={sent.attached} />
              </Animated.View>
              <Thinking label={live.length ? `${describeLookup(live[live.length - 1].call)}…` : adapter.thinking} />
              {live.length > 1 ? <LookupList lookups={live.slice(0, -1)} open /> : null}
            </View>
          ) : null}
        </KeyboardChatScrollView>

        {lift.marker}
        <Animated.View
          onLayout={(event) => measureComposer(event.nativeEvent.layout.height)}
          style={[{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 12, paddingTop: 8, paddingBottom: dockBottom + 10, backgroundColor: colors.bg }, lift.style]}>
          <Composer
            adapter={adapter}
            phase={phase}
            draft={draft}
            onDraft={setDraft}
            followUp={staged.length > 0 && !applied}
            image={image}
            attached={attached}
            onRemoveAttached={(id) => setAttached((current) => current.filter((item) => item.id !== id))}
            onAttach={openAttach}
            onPickImage={(source) => void pickImage(source)}
            onRemoveImage={() => setImage(null)}
            onInstructions={openInstructions}
            recorder={recorder}
            onHeard={heard}
            onStop={() => stop(id)}
            onSend={() => send()}
            onMic={() => void startListening()}
            onCancelMic={() => void cancelListening()}
            onFinishMic={() => void finishListening()}
          />
        </Animated.View>
      </View>

      {attaching ? (
        <AttachSheet
          options={adapter.attachOptions()}
          picked={attached.map((item) => item.id)}
          onToggle={(option) =>
            setAttached((current) => (current.some((item) => item.id === option.id) ? current.filter((item) => item.id !== option.id) : [...current, option].slice(0, 12)))
          }
          onClose={() => setAttaching(false)}
        />
      ) : null}
      {detailEntry && adapter.details
        ? adapter.details({
            entry: detailEntry,
            index: Math.max(0, staged.indexOf(detailEntry)),
            total: staged.length,
            locked: applied || phase !== 'idle',
            onToggle: () => toggleEntry(id, detailEntry.id),
            onClose: () => setDetailId(null),
          })
        : null}
      <NativeAlert
        visible={confirmDelete && !!deletes}
        title={deletes?.title ?? ''}
        message={deletes?.message ?? ''}
        confirmLabel="Apply and delete"
        dismissLabel="Cancel"
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={apply}
      />
      <NativeAlert
        visible={error != null}
        title={adapter.title}
        message={error?.message ?? ''}
        confirmLabel={error?.kind === 'permission' ? 'Open settings' : error?.kind === 'ai-setup' ? 'AI settings' : error?.kind === 'resend' ? 'Send again' : 'OK'}
        dismissLabel={error?.kind === 'retry' ? undefined : 'Cancel'}
        onDismiss={closeError}
        onConfirm={() => {
          const kind = error?.kind;
          closeError();
          if (kind === 'resend' && voiceRetry) submit(voiceRetry.request);
          else if (kind === 'permission') void Linking.openSettings();
          else if (kind === 'ai-setup') router.push('/settings/ai');
        }}
      />
    </>
  );
}

function KeepAwake() {
  useKeepAwake('assistant');
  return null;
}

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

function HeaderButton({ icon, label, dot, disabled, onPress }: { icon: IconName; label: string; dot?: boolean; disabled?: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      android_ripple={{ color: colors.separator, borderless: true, radius: 22 }}
      style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1 }}>
      <MaterialCommunityIcons name={icon} size={22} color={colors.text} />
      {dot ? <View style={{ position: 'absolute', top: 10, right: 9, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent }} /> : null}
    </Pressable>
  );
}

function Welcome<S extends StagedBase>({
  adapter,
  instructions,
  onInstructions,
  working,
  disabled,
  onPick,
}: {
  adapter: AssistantAdapter<S>;
  instructions: string;
  onInstructions: () => void;
  working: boolean;
  disabled: boolean;
  onPick: (prompt: string) => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, justifyContent: 'flex-end', gap: 28, paddingBottom: 4 }}>
      <Animated.View entering={FadeInDown.springify().damping(20).stiffness(200)}>
        <View style={{ gap: 6 }}>
          <View className="flex-row items-center" style={{ gap: 8 }}>
            <AssistantMark size={22} working={working} />
            <Text style={{ fontSize: 22, lineHeight: 28, fontWeight: '500', color: colors.accent }}>{adapter.greeting}</Text>
          </View>
          <Text style={{ fontSize: 30, lineHeight: 38, fontWeight: '500', letterSpacing: -0.4, color: colors.text }}>{adapter.heading}</Text>
          <Text style={{ fontSize: 15, lineHeight: 21, color: colors.text2, marginTop: 4 }}>{adapter.intro}</Text>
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
        <MaterialCommunityIcons name="tune-variant" size={20} color={instructions ? colors.onPrimaryContainer : colors.text2} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 14, fontWeight: '600', color: instructions ? colors.onPrimaryContainer : colors.text }}>
            {instructions ? 'Custom instructions on' : 'Add custom instructions'}
          </Text>
          <Text numberOfLines={1} style={{ fontSize: 13, color: instructions ? withAlpha(colors.onPrimaryContainer, 0.8) : colors.text2 }}>
            {instructions ? instructions.split('\n')[0] : 'Rules this assistant follows on every request'}
          </Text>
        </View>
        <MaterialCommunityIcons name="chevron-right" size={20} color={instructions ? colors.onPrimaryContainer : colors.text3} />
      </Pressable>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {adapter.suggestions.map((suggestion, index) => (
          <Animated.View key={suggestion.label} entering={FadeInDown.delay(80 + index * 35).springify().damping(20).stiffness(260)}>
            <StarterChip {...suggestion} disabled={disabled} onPress={() => onPick(suggestion.prompt)} />
          </Animated.View>
        ))}
      </View>
    </View>
  );
}

function StarterChip({ label, prompt, icon, disabled, onPress }: { label: string; prompt: string; icon: IconName; disabled: boolean; onPress: () => void }) {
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

function AttachedChips({ items, onRemove }: { items: AttachOption[]; onRemove?: (id: string) => void }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {items.map((item) => (
        <View
          key={item.id}
          className="flex-row items-center"
          style={{ height: 30, maxWidth: 220, gap: 6, paddingLeft: 10, paddingRight: onRemove ? 4 : 10, borderRadius: 15, backgroundColor: colors.surfaceContainerHighest }}>
          <MaterialCommunityIcons name={item.icon} size={15} color={colors.text2} />
          <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 13, fontWeight: '500', color: colors.text }}>
            {item.title}
          </Text>
          {onRemove ? (
            <Pressable onPress={() => onRemove(item.id)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove ${item.title}`} style={{ width: 22, height: 22, alignItems: 'center', justifyContent: 'center' }}>
              <MaterialCommunityIcons name="close" size={15} color={colors.text2} />
            </Pressable>
          ) : null}
        </View>
      ))}
    </View>
  );
}

function UserMessage({ text, voice, image, hadImage, attached }: { text: string; voice: boolean; image?: Picked; hadImage?: boolean; attached: AttachOption[] }) {
  const { colors } = useTheme();
  const scale = image ? Math.min(220 / image.width, 220 / image.height, 1) : 1;
  return (
    <View style={{ alignSelf: 'flex-end', maxWidth: '84%', alignItems: 'flex-end', gap: 4 }}>
      {voice ? (
        <View className="flex-row items-center" style={{ gap: 4, paddingRight: 4 }}>
          <MaterialCommunityIcons name="microphone" size={13} color={colors.text3} />
          <Text style={{ fontSize: 12, fontWeight: '500', color: colors.text3 }}>Voice</Text>
        </View>
      ) : null}
      {hadImage && !image ? (
        <View className="flex-row items-center" style={{ gap: 4, paddingRight: 4 }}>
          <MaterialCommunityIcons name="image-outline" size={13} color={colors.text3} />
          <Text style={{ fontSize: 12, fontWeight: '500', color: colors.text3 }}>Photo</Text>
        </View>
      ) : null}
      {attached.length ? <AttachedChips items={attached} /> : null}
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
        <View style={{ paddingHorizontal: 16, paddingVertical: 11, borderRadius: 22, borderBottomRightRadius: 6, backgroundColor: colors.surfaceContainerHigh }}>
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

/** What the AI looked up for a reply: one tap shows the list. */
function LookupList({ lookups, open: startOpen = false }: { lookups: LookupRecord[]; open?: boolean }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(startOpen);
  return (
    <View style={{ paddingLeft: 30, gap: 4 }}>
      <Pressable
        onPress={() => {
          haptics.selection();
          setOpen((value) => !value);
        }}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`Looked at ${lookups.length} thing${lookups.length === 1 ? '' : 's'}`}
        style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6 }}>
        <MaterialCommunityIcons name="magnify" size={15} color={colors.text3} />
        <Text style={{ fontSize: 13, color: colors.text3 }}>{`Looked at ${lookups.length} thing${lookups.length === 1 ? '' : 's'}`}</Text>
        <MaterialCommunityIcons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.text3} />
      </Pressable>
      {open
        ? lookups.map((record, index) => (
            <Text key={index} numberOfLines={1} style={{ fontSize: 13, lineHeight: 18, color: colors.text3, paddingLeft: 21 }}>
              {describeLookup(record.call)}
            </Text>
          ))
        : null}
    </View>
  );
}

/** The AI is working: the mark turns and the line breathes. */
function Thinking({ label }: { label: string }) {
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
      <Animated.Text numberOfLines={1} style={[{ flex: 1, fontSize: 16, color: colors.text2 }, breathe]}>
        {label}
      </Animated.Text>
    </Animated.View>
  );
}

/**
 * The proposed changes as one approval card inside the conversation: a
 * header, one row per change with a checkbox, and Discard / Apply at the
 * foot. After applying, each row shows what happened and the foot opens
 * what changed.
 */
function PlanCard<S extends StagedBase>({
  adapter,
  staged,
  looks,
  applied,
  phase,
  enabledCount,
  failedCount,
  onToggle,
  onDetails,
  onApply,
  onDiscard,
}: {
  adapter: AssistantAdapter<S>;
  staged: S[];
  looks: Record<string, ActionLook>;
  applied: boolean;
  phase: Phase;
  enabledCount: number;
  failedCount: number;
  onToggle: (id: string) => void;
  onDetails?: (id: string) => void;
  onApply: () => void;
  onDiscard: () => void;
}) {
  const { colors } = useTheme();
  const applying = phase === 'applying';
  const locked = applied || phase !== 'idle';
  const openable = staged.filter((entry) => entry.status === 'done' && adapter.canOpen(entry));
  const title = applied
    ? failedCount
      ? `${staged.length - failedCount} applied, ${failedCount} failed`
      : `${staged.length} change${staged.length === 1 ? '' : 's'} applied`
    : applying
      ? `Applying in ${adapter.target}…`
      : `${staged.length} change${staged.length === 1 ? '' : 's'} to review`;
  return (
    <View style={{ marginLeft: 30, borderRadius: 24, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: colors.surfaceContainerLow, borderWidth: 1, borderColor: colors.separator }}>
      <View className="flex-row items-center" style={{ gap: 10, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 }}>
        <MaterialCommunityIcons
          name={applied ? (failedCount ? 'alert-circle-outline' : 'check-decagram') : 'clipboard-check-outline'}
          size={20}
          color={applied && !failedCount ? colors.green : applied ? colors.danger : colors.accent}
        />
        <Text style={{ flex: 1, fontSize: 15, fontWeight: '600', color: colors.text }}>{title}</Text>
        {!applied && staged.length > 1 ? <Text style={{ fontSize: 13, color: colors.text2 }}>{`${enabledCount} selected`}</Text> : null}
      </View>

      {staged.map((entry, index) => (
        <PlanRow
          key={entry.id}
          entry={entry}
          look={looks[entry.id] ?? adapter.describe(entry)}
          extra={adapter.detailLine?.(entry)}
          divider={index > 0}
          locked={locked}
          canOpen={entry.status === 'done' && adapter.canOpen(entry)}
          onToggle={() => onToggle(entry.id)}
          onDetails={onDetails ? () => onDetails(entry.id) : undefined}
          onOpen={() => adapter.open([entry])}
        />
      ))}

      <View className="flex-row items-center" style={{ gap: 8, padding: 12, paddingLeft: 16, borderTopWidth: 1, borderTopColor: colors.separator }}>
        {applied ? (
          <>
            <Text style={{ flex: 1, fontSize: 13, lineHeight: 18, color: colors.text2 }}>{openable.length ? 'Open what changed to check it.' : 'All done.'}</Text>
            {openable.length ? <CardButton icon="eye-outline" label={adapter.reviewLabel(openable)} tonal onPress={() => adapter.open(openable)} /> : null}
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
  look,
  extra,
  divider,
  locked,
  canOpen,
  onToggle,
  onDetails,
  onOpen,
}: {
  entry: StagedBase;
  look: ActionLook;
  extra?: string;
  divider: boolean;
  locked: boolean;
  canOpen: boolean;
  onToggle: () => void;
  onDetails?: () => void;
  onOpen: () => void;
}) {
  const { colors, scheme } = useTheme();
  const dark = scheme === 'dark';
  const off = !entry.enabled && entry.status === 'idle';
  const canToggle = !locked && entry.problem == null;
  const badge = off
    ? { bg: colors.surfaceContainerHighest, fg: colors.text3 }
    : look.danger
      ? { bg: mixHex(colors.surfaceContainerHigh, colors.danger, dark ? 0.3 : 0.16), fg: colors.danger }
      : { bg: colors.primaryContainer, fg: colors.onPrimaryContainer };
  return (
    <Pressable
      onPress={() => {
        if (onDetails) onDetails();
        else if (canOpen) onOpen();
        else if (canToggle) {
          haptics.selection();
          onToggle();
        }
      }}
      accessibilityRole="button"
      accessibilityLabel={`${look.title}${look.detail ? `. ${look.detail}` : ''}`}
      android_ripple={{ color: colors.separator }}
      style={{ flexDirection: 'row', gap: 14, paddingHorizontal: 16, paddingVertical: 12 }}>
      {divider ? <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 66, right: 16, height: 1, backgroundColor: colors.separator }} /> : null}
      <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: badge.bg, marginTop: 1 }}>
        <MaterialCommunityIcons name={look.icon as IconName} size={18} color={badge.fg} />
      </View>
      <View style={{ flex: 1, gap: 2, opacity: off ? 0.55 : 1 }}>
        <Text numberOfLines={2} style={{ fontSize: 15, lineHeight: 20, fontWeight: '600', color: look.danger ? colors.danger : colors.text }}>
          {look.title}
        </Text>
        {look.detail ? (
          <Text numberOfLines={2} style={{ fontSize: 13, lineHeight: 18, color: colors.text2 }}>
            {look.detail}
          </Text>
        ) : null}
        {extra ? <Text style={{ fontSize: 13, lineHeight: 18, color: colors.text2 }}>{extra}</Text> : null}
        {entry.problem ? (
          <Text style={{ fontSize: 13, lineHeight: 18, color: colors.danger }}>{entry.problem}</Text>
        ) : entry.note && entry.status === 'idle' ? (
          <Text style={{ fontSize: 13, lineHeight: 18, color: colors.orange }}>{entry.note}</Text>
        ) : null}
        {entry.result ? <Text style={{ fontSize: 13, lineHeight: 18, color: entry.status === 'failed' ? colors.danger : colors.green }}>{entry.result}</Text> : null}
      </View>
      <View style={{ width: 28, alignItems: 'center', paddingTop: 6 }}>
        {entry.status === 'running' ? (
          <LoadingSpinner size={22} />
        ) : entry.status === 'done' ? (
          canOpen ? (
            <Pressable
              onPress={() => {
                haptics.selection();
                onOpen();
              }}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Open">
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

const OUTCOME: Record<ChangeRecord['status'], { icon: IconName; label: string }> = {
  done: { icon: 'check', label: 'Applied' },
  failed: { icon: 'alert-circle-outline', label: 'Failed' },
  skipped: { icon: 'minus', label: 'Left out' },
  waiting: { icon: 'minus', label: 'Not applied' },
};

/** A plan from earlier in the conversation: what it changed, for the record. */
function ChangeLog({ changes }: { changes: ChangeRecord[] }) {
  const { colors } = useTheme();
  return (
    <View style={{ marginLeft: 30, borderRadius: 24, borderCurve: 'continuous', paddingVertical: 6, backgroundColor: colors.surfaceContainerLow, borderWidth: 1, borderColor: colors.separator }}>
      {changes.map((change, index) => {
        const quiet = change.status === 'waiting' || change.status === 'skipped';
        const tone = change.status === 'done' ? colors.green : change.status === 'failed' ? colors.danger : colors.text3;
        return (
          <View key={index} accessible accessibilityLabel={`${OUTCOME[change.status].label}: ${change.title}`} style={{ flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 8 }}>
            <MaterialCommunityIcons name={change.icon as IconName} size={18} color={quiet ? colors.text3 : change.danger ? colors.danger : colors.accent} style={{ marginTop: 1 }} />
            <View style={{ flex: 1, gap: 1 }}>
              <Text numberOfLines={2} style={{ fontSize: 14, lineHeight: 19, fontWeight: '500', color: quiet ? colors.text2 : colors.text }}>
                {change.title}
              </Text>
              <Text style={{ fontSize: 13, lineHeight: 18, color: quiet ? colors.text3 : tone }}>{change.result ?? OUTCOME[change.status].label}</Text>
            </View>
            <MaterialCommunityIcons name={OUTCOME[change.status].icon} size={18} color={tone} style={{ marginTop: 1 }} />
          </View>
        );
      })}
    </View>
  );
}

/** M3 checkbox: filled primary with a check when on. */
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
 * controls under it. "+" adds a photo, attaches things or opens the
 * instructions; the trailing button is the mic until there is something to
 * send. Listening swaps the card's insides for live voice bars.
 */
function Composer<S extends StagedBase>({
  adapter,
  phase,
  draft,
  onDraft,
  followUp,
  image,
  attached,
  onRemoveAttached,
  onAttach,
  recorder,
  onHeard,
  onStop,
  onSend,
  onPickImage,
  onRemoveImage,
  onInstructions,
  onMic,
  onCancelMic,
  onFinishMic,
}: {
  adapter: AssistantAdapter<S>;
  phase: Phase;
  draft: string;
  onDraft: (value: string) => void;
  followUp: boolean;
  image: Picked | null;
  attached: AttachOption[];
  onRemoveAttached: (id: string) => void;
  onAttach: () => void;
  recorder: AudioRecorder;
  /** Each level reading, in dBFS. */
  onHeard: (db: number) => void;
  /** Stop the request the AI is working on. */
  onStop: () => void;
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
  const canSend = draft.trim().length > 0 || image != null || attached.length > 0;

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
        <Listening recorder={recorder} live={phase === 'recording'} onHeard={onHeard} onCancel={onCancelMic} onFinish={onFinishMic} />
      </Animated.View>
    );
  }

  return (
    <View style={card}>
      {attached.length ? (
        <View style={{ padding: 8, paddingBottom: 0 }}>
          <AttachedChips items={attached} onRemove={onRemoveAttached} />
        </View>
      ) : null}
      {image ? (
        <Animated.View entering={ZoomIn.springify().damping(18).stiffness(260)} style={{ padding: 8, paddingBottom: 0 }}>
          <View style={{ width: 72, height: 72 }}>
            <Image source={{ uri: image.uri }} contentFit="cover" accessibilityLabel="Photo to send" style={{ width: 72, height: 72, borderRadius: 16, backgroundColor: colors.surfaceContainerHighest }} />
            <Pressable
              onPress={onRemoveImage}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Remove photo"
              style={{ position: 'absolute', top: -6, right: -6, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.text }}>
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
        placeholder={busy ? (phase === 'thinking' ? 'Thinking…' : 'Applying…') : image ? 'Say what to do with it' : followUp ? 'Change the plan or ask more' : adapter.placeholder}
        placeholderTextColor={colors.text3}
        accessibilityLabel={`Request for the ${adapter.title.toLowerCase()}`}
        multiline
        style={{ fontSize: 16, lineHeight: 22, color: colors.text, paddingHorizontal: 12, paddingTop: 12, paddingBottom: 8, minHeight: 46, maxHeight: 140 }}
      />
      <View className="flex-row items-center" style={{ gap: 6 }}>
        <MenuView
          actions={[
            { id: 'attach', title: 'Attach…', image: require('../../../assets/symbols/attach_file.xml') },
            { id: 'library', title: 'Photos', image: require('../../../assets/symbols/image.xml') },
            { id: 'camera', title: 'Camera', image: require('../../../assets/symbols/photo_camera.xml') },
            { id: 'instructions', title: 'Custom instructions', image: require('../../../assets/symbols/tune.xml') },
          ]}
          onPressAction={({ nativeEvent }) => {
            if (nativeEvent.event === 'instructions') onInstructions();
            else if (nativeEvent.event === 'attach') onAttach();
            else onPickImage(nativeEvent.event === 'camera' ? 'camera' : 'library');
          }}>
          <View accessible accessibilityRole="button" accessibilityLabel="Attach or add a photo" style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.38 : 1 }}>
            <MaterialCommunityIcons name="plus" size={24} color={colors.text2} />
          </View>
        </MenuView>
        <Pressable
          onPress={onAttach}
          accessibilityRole="button"
          accessibilityLabel={`Attach from ${adapter.chip.label}`}
          style={{ flexDirection: 'row', alignItems: 'center', height: 32, flexShrink: 1, gap: 6, paddingLeft: 10, paddingRight: 12, borderRadius: 16, backgroundColor: colors.surfaceContainerHighest }}>
          <MaterialCommunityIcons name={adapter.chip.icon} size={16} color={colors.text2} />
          <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 13, fontWeight: '500', color: colors.text2 }}>
            {adapter.chip.label}
          </Text>
        </Pressable>
        <View style={{ flex: 1 }} />
        {busy ? (
          <Pressable
            onPress={() => {
              haptics.tap();
              onStop();
            }}
            disabled={phase !== 'thinking'}
            accessibilityRole="button"
            accessibilityLabel={phase === 'thinking' ? 'Stop' : 'Applying'}
            style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceContainerHighest }}>
            <LoadingSpinner size={phase === 'thinking' ? 36 : 24} />
            {phase === 'thinking' ? (
              <View style={{ position: 'absolute', width: 10, height: 10, borderRadius: 2.5, backgroundColor: colors.onAccent }} />
            ) : null}
          </Pressable>
        ) : (
          <Animated.View key={canSend ? 'send' : 'mic'} entering={ZoomIn.springify().damping(16).stiffness(320)}>
            <RoundButton
              icon={canSend ? 'arrow-up' : 'microphone'}
              label={canSend ? 'Send' : adapter.talkLabel}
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

/**
 * The composer while the mic is on. It reads the recorder itself: that is
 * twelve updates a second, which would otherwise redraw the whole chat.
 */
function Listening({
  recorder,
  live,
  onHeard,
  onCancel,
  onFinish,
}: {
  recorder: AudioRecorder;
  live: boolean;
  onHeard: (db: number) => void;
  onCancel: () => void;
  onFinish: () => void;
}) {
  const { colors } = useTheme();
  const status = useRecorderStatus(recorder, live);
  const seconds = Math.floor(status.durationMillis / 1000);
  useEffect(() => {
    if (status.isRecording && typeof status.metering === 'number') onHeard(status.metering);
  }, [status, onHeard]);
  const finish = useRef(onFinish);
  useEffect(() => {
    finish.current = onFinish;
  });
  useEffect(() => {
    if (live && seconds >= MAX_SECONDS) finish.current();
  }, [live, seconds]);
  return (
    <>
      <View className="flex-row items-center" style={{ height: 40, paddingHorizontal: 12, gap: 8 }}>
        <Text style={{ flex: 1, fontSize: 15, fontWeight: '500', color: colors.onPrimaryContainer }}>{live ? 'Listening' : 'Getting the mic ready…'}</Text>
        <Text style={{ fontSize: 15, fontWeight: '600', color: colors.onPrimaryContainer, fontVariant: ['tabular-nums'], opacity: live ? 1 : 0.4 }}>{formatRecordingClock(seconds)}</Text>
      </View>
      <View className="flex-row items-center" style={{ gap: 8, paddingTop: 4 }}>
        <RoundButton icon="close" label="Cancel" background={withAlpha(colors.onPrimaryContainer, 0.12)} color={colors.onPrimaryContainer} onPress={onCancel} />
        <View style={{ flex: 1, alignItems: 'center' }}>
          <VoiceBars level={live ? meterToLevel(status.metering) : 0} live={live} />
        </View>
        <RoundButton icon="arrow-up" label="Send voice request" background={colors.accent} color={colors.onAccent} disabled={!live} onPress={onFinish} />
      </View>
    </>
  );
}

function RoundButton({ icon, label, background, color, disabled = false, onPress }: { icon: IconName; label: string; background: string; color: string; disabled?: boolean; onPress: () => void }) {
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

/** Five round bars that spring to the mic level, with a slow wave in silence. */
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
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ height: VOICE_MAX, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      {VOICE_BARS.map((weight, index) => (
        <VoiceBar key={index} index={index} weight={weight} amp={amp} wave={wave} />
      ))}
    </View>
  );
}

function VoiceBar({ index, weight, amp, wave }: { index: number; weight: number; amp: SharedValue<number>; wave: SharedValue<number> }) {
  const { colors } = useTheme();
  const style = useAnimatedStyle(() => {
    const phase = (wave.get() + index * 0.18) * Math.PI * 2;
    const idle = 0.12 + 0.08 * Math.sin(phase);
    const loud = amp.get() * weight * (0.85 + 0.15 * Math.sin(phase * 1.7));
    const t = Math.min(1, Math.max(idle, loud));
    return { height: VOICE_MIN + (VOICE_MAX - VOICE_MIN) * t };
  });
  return <Animated.View style={[{ width: 10, borderRadius: 5, backgroundColor: index === 2 ? colors.accent : mixHex(colors.accent, colors.primaryContainer, 0.3) }, style]} />;
}
