import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import * as ImagePicker from 'expo-image-picker';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Platform, Pressable } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';

import { draftTasks, ocrUploadImage } from '@/features/ai/generate-tasks';
import { ApiError } from '@/api/error';
import type { AiGeneratedTask } from '@/api/types';
import { useTheme } from '@/components/theme/context';
import { DateField } from '@/components/ui/date-field';
import { TimeBlockField } from '@/features/tasks/time-block-field';
import { TaskComposer } from '@/features/tasks/task-composer';
import { ListPicker } from '@/features/tasks/list-picker';
import { LiveMarkdownInput } from '@/components/ui/live-markdown-input';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadingSpinner, LoadingState } from '@/components/ui/loading';
import { ProgressOverlay } from '@/components/ui/progress-overlay';
import { DictationSheet } from '@/features/ai/dictation-sheet';
import { NativeAlert } from '@/components/ui/native-alert';
import { SegmentedChoice } from '@/components/ui/segmented-choice';
import { SheetSurface } from '@/components/ui/sheet-surface';
import { HeaderTextButton } from '@/components/settings/settings-list';
import { useDeviceCalendars } from '@/hooks/use-calendars';
import { useCreateGitHubIssue, useGitHubIssues } from '@/features/github/queries';
import { useTaskLists, useTasks } from '@/features/tasks/queries';
import { useCreateTaskList, useCreateTaskWithChecklist } from '@/features/tasks/mutations';
import { addTaskToCalendar } from '@/lib/calendar';
import { haptics } from '@/lib/haptics';
import { DURATION, SPRING } from '@/lib/motion';
import { collectAllTags, normalizeTags } from '@/features/tasks/tags';
import { useAiStagingStore } from '@/features/ai/ai-staging-store';
import { taskRef, type TaskRef } from '@/features/tasks/model';
import { clearCreateHandoff, getCreateHandoff } from '@/features/tasks/create-handoff';
import { githubAccountFor, useGitHubSessionStore } from '@/stores/github-session-store';
import { useSettingsStore } from '@/stores/settings-store';
import { Switch } from '@/components/ui/switch';
import { useTagPickerStore } from '@/features/tasks/tag-picker-store';
import { useUiStore } from '@/stores/ui-store';
import { KeyboardScrollView } from '@/components/ui/keyboard';
import { ScrollView, Text, TextInput, View } from '@/tw';
import { AI_ICON as aiIcon } from '@/lib/ai-icon';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];


const PRIORITIES: { label: string; value: number | null }[] = [
  { label: 'None', value: null },
  { label: 'Low', value: 9 },
  { label: 'Medium', value: 5 },
  { label: 'High', value: 1 },
];

/** Left edge shared by title, notes and tags (checkbox touch target minus its pull-in). */
const TEXT_INSET = 34;

const SPATIAL = LinearTransition.springify()
  .damping(SPRING.spatialSlow.damping)
  .stiffness(SPRING.spatialSlow.stiffness);

type AiBusy = 'text' | 'photo' | null;

/**
 * Add dialog, laid out like the Things detail page: a big title, live
 * Markdown notes, tags, checklist, and one soft surface of details. The AI
 * row turns what you typed (or a photo) into staged to-dos for review; it
 * replaces the old AI tab.
 */
const IOS = Platform.OS === 'ios';
/** Android creates on a full page (`TaskComposer`), not in a sheet. */
const ANDROID_PAGE = Platform.OS === 'android';

export default function NewTaskScreen() {
  const { colors } = useTheme();
  const listsQuery = useTaskLists();
  const tasksQuery = useTasks();
  const { mutateAsync: createWithChecklist } = useCreateTaskWithChecklist();
  const { mutateAsync: createList } = useCreateTaskList();
  const selectedListId = useUiStore((state) => state.selectedListId);
  const selectedTag = useUiStore((state) => state.selectedTag);
  const openTagPicker = useTagPickerStore((s) => s.open);
  const setStaged = useAiStagingStore((s) => s.setStaged);
  // `title` and `notes` prefill the form from a deep link (Siri, home-screen shortcuts).
  const { draftId, title: titleParam, notes: notesParam } = useLocalSearchParams<{
    draftId?: string;
    title?: string;
    notes?: string;
  }>();
  const [handoff] = useState(() => getCreateHandoff(draftId));
  useEffect(() => {
    clearCreateHandoff(draftId);
  }, [draftId]);

  const lists = useMemo(
    () => (listsQuery.data ?? []).filter((list) => !list.is_deck),
    [listsQuery.data],
  );
  const availableTags = useMemo(() => collectAllTags(tasksQuery.data ?? []), [tasksQuery.data]);
  const contextualListId =
    handoff?.task?.list_id && lists.some((list) => list.id === handoff.task?.list_id)
      ? handoff.task.list_id
      : selectedListId && lists.some((list) => list.id === selectedListId)
        ? selectedListId
        : lists[0]?.id;

  const [title, setTitle] = useState(handoff?.title ?? (typeof titleParam === 'string' ? titleParam : ''));
  const [notes, setNotes] = useState(handoff?.body ?? (typeof notesParam === 'string' ? notesParam : ''));
  const [listIdState, setListIdState] = useState<string | undefined>(undefined);
  // A GitHub repository is just another destination. When set, the same form
  // creates an issue instead of a CalDAV to-do; nothing navigates or remounts.
  const params = useLocalSearchParams<{ repo?: string }>();
  const githubConnection = useGitHubSessionStore((s) => s.state);
  const githubRepositories = useSettingsStore((s) => s.githubRepositories);
  const writableRepos = useMemo(
    () =>
      githubConnection.status === 'connected'
        ? githubRepositories.filter((r) => r.canWriteIssues !== false)
        : [],
    [githubConnection.status, githubRepositories],
  );
  const [repoName, setRepoName] = useState<string | null>(
    typeof params.repo === 'string' && params.repo ? params.repo : null,
  );
  const repo = writableRepos.find((r) => r.fullName === repoName) ?? null;
  const isIssue = repo != null;
  const [assignMe, setAssignMe] = useState(true);
  const createIssue = useCreateGitHubIssue();
  const issuesQuery = useGitHubIssues();
  // "Assign to me" means the account that owns the chosen repository.
  const viewerLogin = githubAccountFor(githubConnection, repo?.accountId)?.account.login ?? null;
  const repoLabels = useMemo(() => {
    if (!repo) return [];
    const set = new Set<string>();
    for (const issue of issuesQuery.data?.issues ?? []) {
      if (issue.repo.toLowerCase() === repo.fullName.toLowerCase()) {
        issue.labels.forEach((label) => set.add(label.name));
      }
    }
    return [...set];
  }, [issuesQuery.data?.issues, repo]);
  function setListId(id: string) {
    setRepoName(null);
    setListIdState(id);
  }
  const listId = listIdState ?? contextualListId ?? '';
  const [tags, setTags] = useState<string[]>(
    normalizeTags(handoff?.task?.tags ?? (selectedTag ? [selectedTag] : [])),
  );
  const [dueAt, setDueAt] = useState<string | null>(handoff?.task?.due_at ?? null);
  const [startAt, setStartAt] = useState<string | null>(handoff?.task?.start_at ?? null);
  const [reminderAt, setReminderAt] = useState<string | null>(handoff?.task?.reminder_at ?? null);
  const [priority, setPriority] = useState<number | null>(handoff?.task?.priority ?? null);
  const [calendarId, setCalendarId] = useState<string | null>(handoff?.task?.calendar_id ?? null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [checklist, setChecklist] = useState<string[]>(handoff?.task?.subtasks ?? []);
  const [checklistDraft, setChecklistDraft] = useState(handoff?.task?.subtaskDraft ?? '');
  const [listPickerOpen, setListPickerOpen] = useState(false);

  const [aiBusy, setAiBusy] = useState<AiBusy>(null);
  /** Set briefly after the AI succeeds, so the indicator can resolve into a check. */
  const [aiDone, setAiDone] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [dictating, setDictating] = useState(false);
  const [createdWithWarnings, setCreatedWithWarnings] = useState(false);
  const [warningTask, setWarningTask] = useState<TaskRef | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const listName = repo
    ? repo.fullName
    : (lists.find((l) => l.id === listId)?.name ?? 'Choose a list');
  const hasSchedule = Boolean(dueAt || reminderAt);
  const canSubmit =
    title.trim().length > 0 && (isIssue || listId.length > 0) && !isSubmitting && !aiBusy;

  function pickTags() {
    haptics.tap();
    const known = isIssue ? repoLabels : availableTags;
    const pool = normalizeTags([...known, ...tags]).sort((a, b) => a.localeCompare(b));
    openTagPicker(pool, tags, (next) => setTags(normalizeTags(next)));
    router.push('/tags');
  }

  function addChecklistItem() {
    const value = checklistDraft.trim();
    if (!value) return;
    haptics.tap();
    setChecklist((items) => [...items, value]);
    setChecklistDraft('');
  }

  // ── AI: natural language and photos ────────────────────────────────────

  /** Hand AI results to the review screen, closing this dialog first. */
  function review(tasks: AiGeneratedTask[]) {
    if (tasks.length === 0) {
      setAiError('The AI did not find any to-dos in that. Try rephrasing or a clearer photo.');
      return;
    }
    haptics.success();
    setStaged(
      tasks.map((task) => ({ ...task, list_id: task.list_id ?? listId, tags: task.tags ?? [] })),
    );
    // Let the progress indicator land on its check before moving on.
    setAiDone(`${tasks.length} to-do${tasks.length === 1 ? '' : 's'} ready`);
    setTimeout(() => {
      router.back();
      router.push('/ai-review');
    }, 750);
  }

  async function generateFromText() {
    const instruction = [title, notes]
      .map((part) => part.trim())
      .filter(Boolean)
      .join('\n');
    if (!instruction) {
      setAiError(
        'Type what you need in the title or notes, like "Call the dentist Friday and buy milk tomorrow", then tap Write with AI.',
      );
      return;
    }
    Keyboard.dismiss();
    setAiBusy('text');
    try {
      const response = await draftTasks({
        instruction,
        available_lists: lists,
        available_tags: availableTags,
      });
      review(response.tasks);
    } catch (error) {
      setAiError(error instanceof ApiError ? error.message : 'Could not reach the AI.');
    } finally {
      setAiBusy(null);
    }
  }

  async function generateFromPhoto(source: 'camera' | 'library') {
    Keyboard.dismiss();
    const permission =
      source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setAiError(
        source === 'camera'
          ? 'Allow camera access to capture a photo of your notes.'
          : 'Allow photo library access to import tasks from an image.',
      );
      return;
    }
    const result =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync({ quality: 0.5 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.5 });
    const asset = result.canceled ? null : result.assets[0];
    if (!asset) return;
    setAiBusy('photo');
    try {
      const response = await ocrUploadImage({
        uri: asset.uri,
        mimeType: asset.mimeType ?? 'image/jpeg',
        fileName: asset.fileName ?? undefined,
        availableLists: lists,
        availableTags,
      });
      review(response.tasks);
    } catch (error) {
      setAiError(error instanceof ApiError ? error.message : 'Could not read that image.');
    } finally {
      setAiBusy(null);
    }
  }

  // ── Create ─────────────────────────────────────────────────────────────

  async function handleSubmit() {
    // Mutation state updates on the next render; a ref closes the double-tap window.
    if (!canSubmit || submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);

    // A checklist item typed but not committed with return still counts.
    const pending = checklistDraft.trim();
    const items = pending ? [...checklist, pending] : checklist;

    try {
      if (repo) {
        // The checklist becomes a GitHub task list at the end of the body.
        const taskList = items.map((item) => `- [ ] ${item}`).join('\n');
        const body = [notes.trim(), taskList].filter(Boolean).join('\n\n');
        await createIssue.mutateAsync({
          repository: repo,
          issue: {
            title: title.trim(),
            body,
            labels: normalizeTags(tags),
            assignees: assignMe && viewerLogin ? [viewerLogin] : [],
          },
        });
        haptics.success();
        router.back();
        return;
      }
      const { progress, failed } = await createWithChecklist({
        task: {
          list_id: listId,
          title: title.trim(),
          markdown: notes.trim(),
          tags: normalizeTags(tags),
          due_at: dueAt,
          start_at: startAt,
          reminder_at: reminderAt,
          priority,
        },
        checklist: items.map((title) => ({ title })),
      });
      const created = progress.parent;

      let calendarFailed = false;
      if (calendarId && hasSchedule) {
        try {
          await addTaskToCalendar({
            calendarId,
            title: created.title,
            notes: created.markdown,
            startAt: created.start_at,
            dueAt: created.due_at,
            reminderAt: created.reminder_at,
          });
        } catch {
          calendarFailed = true;
        }
      }

      const problems: string[] = [];
      if (calendarFailed) problems.push('it could not be added to your calendar');
      if (failed.length > 0) {
        problems.push(`checklist items not created: ${failed.map((item) => `"${item.title}"`).join(', ')}`);
      }
      if (problems.length > 0) {
        setCreatedWithWarnings(true);
        setWarningTask(taskRef(created));
        setErrorMessage(`The to-do was created, but ${problems.join(' and ')}.`);
        return;
      }
      haptics.success();
      router.back();
    } catch (error) {
      // GitHub failures are GitHubErrors with readable messages (permissions,
      // missing labels), so show those rather than a generic line.
      const message =
        error instanceof Error && error.message
          ? error.message
          : repo
            ? 'Could not create the issue.'
            : 'Could not create the to-do.';
      setErrorMessage(cleanErrorMessage(message));
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  // ── Empty / loading states ─────────────────────────────────────────────

  if (listsQuery.isLoading && lists.length === 0) {
    if (ANDROID_PAGE) {
      return (
        <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.bg }}>
          <LoadingState message="Loading lists…" fullScreen={false} />
        </View>
      );
    }
    return (
      <SheetSurface title="New To-Do" skipPartiallyExpanded={false}>
        <View style={{ flex: 1 }}>
          <View style={{ flex: 1, justifyContent: 'center' }}>
            <LoadingState message="Loading lists…" fullScreen={false} />
          </View>
        </View>
      </SheetSurface>
    );
  }

  if (lists.length === 0 && !isIssue) {
    return (
      <SheetSurface title="New To-Do" subtitle="Connect an account first">
        <View style={{ flex: 1 }}>
          <ScrollView
            style={{ backgroundColor: 'transparent' }}
            contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingBottom: 24 }}>
            <EmptyState
              icon={listsQuery.isError ? 'cloud-off-outline' : 'cloud-outline'}
              title={listsQuery.isError ? 'Could not load lists' : 'No task lists yet'}
              subtitle={
                listsQuery.isError
                  ? 'Check your connection or account settings, then try again.'
                  : 'Connect a CalDAV account to create your first to-do.'
              }
              actions={[
                ...(listsQuery.isError
                  ? [
                      {
                        label: 'Retry',
                        onPress: () => listsQuery.refetch(),
                        variant: 'filled' as const,
                      },
                    ]
                  : []),
                {
                  label: 'Connect account',
                  onPress: () => router.push('/settings/account'),
                  variant: listsQuery.isError ? ('tonal' as const) : ('filled' as const),
                },
              ]}
            />
          </ScrollView>
        </View>
      </SheetSurface>
    );
  }

  const aiInputs: { icon: IconName; label: string; onPress: () => void }[] = [
    {
      icon: 'microphone-outline',
      label: 'Dictate',
      onPress: () => {
        Keyboard.dismiss();
        setDictating(true);
      },
    },
    { icon: 'camera-outline', label: 'Camera', onPress: () => generateFromPhoto('camera') },
    { icon: 'image-outline', label: 'Photo', onPress: () => generateFromPhoto('library') },
  ];
  // Dialogs and pickers shared by both layouts.
  const overlays = (
    <>
      <ListPicker
        visible={listPickerOpen}
        lists={lists}
        selectedId={listId}
        title="Add to"
        onSelect={(list) => {
          setListId(list.id);
          setListPickerOpen(false);
        }}
        repos={writableRepos}
        selectedRepo={repo?.fullName ?? null}
        onSelectRepo={(fullName) => {
          setRepoName(fullName);
          setListPickerOpen(false);
        }}
        onClose={() => setListPickerOpen(false)}
      />
      <NativeAlert
        visible={aiError != null}
        title="AI"
        message={aiError ?? ''}
        confirmLabel={aiError?.includes('Settings') ? 'Open Settings' : 'OK'}
        dismissLabel={aiError?.includes('Settings') ? 'Not now' : undefined}
        onDismiss={() => setAiError(null)}
        onConfirm={() => {
          const goSettings = aiError?.includes('Settings');
          setAiError(null);
          if (goSettings) {
            router.back();
            router.push('/settings/ai');
          }
        }}
      />
      <NativeAlert
        visible={errorMessage != null}
        title={createdWithWarnings ? 'To-do created' : 'Could not add'}
        message={errorMessage ?? ''}
        onDismiss={() => {
          setErrorMessage(null);
          if (createdWithWarnings) {
            const task = warningTask;
            setCreatedWithWarnings(false);
            setWarningTask(null);
            router.back();
            if (task) router.push({ pathname: '/task/[uid]', params: { ...task } });
          }
        }}
      />
      <DictationSheet
        visible={dictating}
        lists={lists}
        availableTags={availableTags}
        defaultListId={listId}
        onClose={() => setDictating(false)}
        // Close this dialog under the preview, like the other AI actions.
        beforeReview={() => router.back()}
      />
      <ProgressOverlay
        visible={aiBusy != null || aiDone != null}
        state={aiDone ? 'done' : 'working'}
        label={aiDone ?? (aiBusy === 'photo' ? 'Reading your photo…' : 'Turning that into to-dos…')}
      />
    </>
  );

  const calendarChoice = hasSchedule ? (
    <CalendarChoice
      open={calendarOpen}
      selectedId={calendarId}
      onToggle={() => setCalendarOpen((v) => !v)}
      onPick={(id) => {
        setCalendarId(id);
        setCalendarOpen(false);
      }}
    />
  ) : null;

  // Android: the full-page composer. A GitHub issue keeps the form below.
  if (ANDROID_PAGE && !isIssue) {
    return (
      <>
        <TaskComposer
          title={title}
          onTitle={setTitle}
          notes={notes}
          onNotes={setNotes}
          lists={lists}
          listId={listId}
          onList={setListId}
          onMoreDestinations={() => {
            haptics.tap();
            setListPickerOpen(true);
          }}
          onCreateList={async (name) => {
            // The new list lives with the one picked now, or on the first account.
            const accountId = (lists.find((l) => l.id === listId) ?? lists[0])?.account_id;
            try {
              const list = await createList({ name, account_id: accountId });
              haptics.success();
              setListId(list.id);
              return true;
            } catch (error) {
              setErrorMessage(error instanceof Error && error.message ? error.message : 'Could not create the category.');
              return false;
            }
          }}
          tags={tags}
          onPickTags={pickTags}
          dueAt={dueAt}
          startAt={startAt}
          onSchedule={(next) => {
            setDueAt(next.due_at);
            setStartAt(next.start_at);
          }}
          reminderAt={reminderAt}
          onReminder={setReminderAt}
          priority={priority}
          priorities={PRIORITIES}
          onPriority={setPriority}
          checklist={checklist}
          onRemoveChecklist={(index) => setChecklist((items) => items.filter((_, i) => i !== index))}
          checklistDraft={checklistDraft}
          onChecklistDraft={setChecklistDraft}
          onAddChecklist={addChecklistItem}
          ai={{
            write: generateFromText,
            dictate: aiInputs[0].onPress,
            camera: aiInputs[1].onPress,
            photo: aiInputs[2].onPress,
          }}
          canSubmit={canSubmit}
          submitting={isSubmitting}
          onSubmit={handleSubmit}
          calendarChoice={calendarChoice}
        />
        {overlays}
      </>
    );
  }

  return (
    <SheetSurface title={isIssue ? 'New Issue' : 'New To-Do'}>
      {Platform.OS === 'ios' ? (
        // iOS: the Reminders / Things pattern. Cancel on the left, the
        // primary action on the right of the sheet's own navigation bar.
        <Stack.Screen
          options={{
            headerLeft: () => <HeaderTextButton label="Cancel" bold={false} onPress={() => router.back()} />,
            headerRight: () => (
              <HeaderTextButton
                label={isIssue ? 'Create' : 'Add'}
                onPress={handleSubmit}
                disabled={!canSubmit}
                loading={isSubmitting}
              />
            ),
          }}
        />
      ) : null}
      <KeyboardScrollView
        className="flex-1"
        style={{ backgroundColor: 'transparent' }}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 8,
          paddingBottom: IOS ? 32 : 24,
        }}>
        {/* Title */}
        <View className="flex-row items-start">
          <View style={{ marginLeft: -10, marginTop: 0 }}>
            {/* Decorative: shows this will be a to-do; there is nothing to complete yet. */}
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <View
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 6.5,
                  borderWidth: 1.75,
                  borderColor: colors.gray2,
                }}
              />
            </View>
          </View>
          <TextInput
            value={title}
            onChangeText={setTitle}
            autoFocus
            multiline
            submitBehavior="blurAndSubmit"
            placeholder={IOS ? 'New To-Do' : 'Title'}
            placeholderTextColor={colors.text3}
            accessibilityLabel="Title"
            className="text-sf-text flex-1"
            style={{
              fontSize: 24,
              lineHeight: 30,
              fontWeight: '700',
              letterSpacing: -0.3,
              paddingVertical: 6,
              paddingHorizontal: 0,
            }}
          />
        </View>

        {/* Notes, rendered as you type */}
        <View style={{ marginLeft: TEXT_INSET }}>
          <LiveMarkdownInput
            value={notes}
            onChangeText={setNotes}
            placeholder="Notes"
            placeholderTextColor={colors.text3}
            accessibilityLabel="Notes"
            style={{ minHeight: 40 }}
          />
        </View>

        {isIssue ? null : (
          <>
            {/* AI: plain language or a photo becomes reviewable to-dos */}
            {IOS ? (
              <View style={{ marginLeft: TEXT_INSET, marginRight: -20, marginTop: 14 }}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={{ gap: 8, paddingRight: 20 }}>
                  <AiChip
                    icon={aiIcon.icon}
                    label="Write with AI"
                    emphasized
                    onPress={generateFromText}
                  />
                  {aiInputs.map((input) => (
                    <AiChip key={input.label} {...input} />
                  ))}
                </ScrollView>
              </View>
            ) : (
              // Android: one row that fits without scrolling. The main action is
              // a filled tonal button; the inputs are M3 icon buttons.
              <View
                style={{
                  marginLeft: TEXT_INSET,
                  marginTop: 16,
                  flexDirection: 'row',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 8,
                }}>
                <AiChip
                  icon={aiIcon.icon}
                  label="Write with AI"
                  emphasized
                  onPress={generateFromText}
                />
                {aiInputs.map((input) => (
                  <AiIconButton key={input.label} {...input} />
                ))}
              </View>
            )}
          </>
        )}

        {/* Tags */}
        <Animated.View
          layout={SPATIAL}
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 8,
            marginLeft: TEXT_INSET,
            marginTop: 14,
          }}>
          {tags.map((tag) => (
            <Pressable key={tag} onPress={pickTags} accessibilityLabel={`Tag ${tag}, edit tags`}>
              <View
                style={{
                  backgroundColor: IOS ? colors.selectionBg : colors.primaryContainer,
                  paddingHorizontal: IOS ? 14 : 12,
                  height: 32,
                  justifyContent: 'center',
                  borderRadius: IOS ? 16 : 8,
                }}>
                <Text
                  style={{
                    color: IOS ? colors.onSelectionBg : colors.onPrimaryContainer,
                    fontSize: 14,
                    fontWeight: IOS ? '600' : '500',
                  }}>
                  {tag}
                </Text>
              </View>
            </Pressable>
          ))}
          <Pressable
            onPress={pickTags}
            accessibilityRole="button"
            accessibilityLabel={tags.length ? 'Edit tags' : 'Add tags'}
            style={({ pressed }) =>
              IOS
                ? {
                    // iOS bordered button: gray capsule, no outline.
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    height: 32,
                    paddingHorizontal: 12,
                    borderRadius: 16,
                    backgroundColor: colors.bg3,
                    opacity: pressed ? 0.6 : 1,
                  }
                : {
                    // M3 assist chip: 32dp, 8dp corners, outline, 18dp leading icon.
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                    height: 32,
                    paddingLeft: 8,
                    paddingRight: 16,
                    borderRadius: pressed ? 16 : 8,
                    borderCurve: 'continuous',
                    borderWidth: 1,
                    borderColor: colors.gray2,
                  }
            }>
            <MaterialCommunityIcons
              name="tag-plus-outline"
              size={IOS ? 16 : 18}
              color={IOS ? colors.text2 : colors.accent}
            />
            <Text
              style={
                IOS
                  ? { color: colors.text2, fontSize: 14 }
                  : { color: colors.text, fontSize: 14, fontWeight: '500', letterSpacing: 0.1 }
              }>
              {tags.length ? 'Edit' : isIssue ? 'Add labels' : 'Add tags'}
            </Text>
          </Pressable>
        </Animated.View>

        {/* Checklist */}
        <Heading title="Checklist" />
        {checklist.map((item, index) => (
          <Animated.View
            key={`${item}-${index}`}
            entering={FadeIn.duration(DURATION.medium1)}
            layout={SPATIAL}
            className="flex-row items-center"
            style={{ minHeight: 48 }}>
            <MaterialCommunityIcons
              name="checkbox-blank-circle-outline"
              size={20}
              color={colors.gray2}
              style={{ width: 33 }}
            />
            <Text className="text-sf-text flex-1" style={{ fontSize: 17 }}>
              {item}
            </Text>
            <Pressable
              onPress={() => setChecklist((items) => items.filter((_, i) => i !== index))}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${item}`}
              hitSlop={10}
              style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
              <MaterialCommunityIcons name="close" size={18} color={colors.text3} />
            </Pressable>
          </Animated.View>
        ))}
        <View className="flex-row items-center" style={{ minHeight: 48 }}>
          <MaterialCommunityIcons
            name="plus"
            size={22}
            color={colors.accent}
            style={{ width: 33 }}
          />
          <TextInput
            value={checklistDraft}
            onChangeText={setChecklistDraft}
            onSubmitEditing={addChecklistItem}
            submitBehavior="submit"
            placeholder="Add checklist item"
            placeholderTextColor={colors.text3}
            returnKeyType="next"
            accessibilityLabel="Add checklist item"
            className="text-sf-text flex-1"
            style={{ fontSize: 17, paddingVertical: 10 }}
          />
        </View>

        {/* Details */}
        <Heading title="Details" />
        <View
          style={{
            marginTop: 6,
            paddingHorizontal: 16,
            paddingVertical: 4,
            borderRadius: 24,
            borderCurve: 'continuous',
            backgroundColor: colors.bg3,
          }}>
          {/* Destination: a CalDAV list or, when GitHub is connected, a repository. */}
          <Pressable
            onPress={() => {
              haptics.tap();
              setListPickerOpen(true);
            }}
            accessibilityRole="button"
            accessibilityLabel={`${isIssue ? 'Repository' : 'List'}, ${listName}`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 }}>
            <MaterialCommunityIcons
              name={isIssue ? 'github' : 'format-list-bulleted'}
              size={20}
              color={colors.accent}
            />
            <Text className="text-sf-text text-base">{isIssue ? 'Repository' : 'List'}</Text>
            <Text
              numberOfLines={1}
              style={{ flex: 1, textAlign: 'right', color: colors.text2, fontSize: 16 }}>
              {listName}
            </Text>
            <MaterialCommunityIcons name="chevron-right" size={20} color={colors.text3} />
          </Pressable>
          {isIssue ? (
            <View className="flex-row items-center" style={{ gap: 12, minHeight: 56 }}>
              <MaterialCommunityIcons
                name="account-check-outline"
                size={20}
                color={colors.accent}
              />
              <View className="flex-1">
                <Text className="text-sf-text text-base">Assign to me</Text>
                {viewerLogin ? (
                  <Text style={{ fontSize: 13, color: colors.text2 }}>@{viewerLogin}</Text>
                ) : null}
              </View>
              <Switch value={assignMe} onValueChange={setAssignMe} />
            </View>
          ) : (
            <>
              <View style={{ paddingVertical: 12 }}>
                <DateField
                  label="Deadline"
                  iconName="flag-outline"
                  value={dueAt}
                  onChange={(next) => {
                    // The block moves with its end and keeps its length.
                    const length = startAt && dueAt ? new Date(dueAt).getTime() - new Date(startAt).getTime() : 0;
                    setDueAt(next);
                    setStartAt(next && length > 0 ? new Date(new Date(next).getTime() - length).toISOString() : null);
                  }}
                />
              </View>
              <View style={{ paddingVertical: 12 }}>
                <TimeBlockField
                  value={{ start_at: startAt, due_at: dueAt }}
                  onChange={(block) => {
                    setStartAt(block.start_at);
                    setDueAt(block.due_at);
                  }}
                />
              </View>
              <View style={{ paddingVertical: 12 }}>
                <DateField
                  label="Reminder"
                  iconName="bell-outline"
                  value={reminderAt}
                  onChange={setReminderAt}
                />
              </View>
              <View className="gap-3" style={{ paddingVertical: 12 }}>
                <View className="flex-row items-center gap-3">
                  <MaterialCommunityIcons
                    name="signal-cellular-2"
                    size={20}
                    color={colors.accent}
                  />
                  <Text className="text-sf-text text-base">Priority</Text>
                </View>
                <SegmentedChoice options={PRIORITIES} value={priority} onChange={setPriority} />
              </View>
              {calendarChoice}
            </>
          )}
        </View>
      </KeyboardScrollView>
      {/* Create, pinned under the form so it never scrolls off. iOS uses the
          Add button in the sheet's navigation bar instead. */}
      {Platform.OS !== 'ios' ? (
        <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
            <Pressable
              onPress={handleSubmit}
              disabled={!canSubmit}
              accessibilityRole="button"
              accessibilityLabel={isIssue ? 'Create issue' : 'Add to-do'}
              android_ripple={{ color: colors.separator }}
              style={({ pressed }) => ({
                height: 56,
                borderRadius: pressed ? 16 : 28,
                borderCurve: 'continuous',
                overflow: 'hidden',
                alignItems: 'center',
                justifyContent: 'center',
                flexDirection: 'row',
                gap: 8,
                backgroundColor: colors.accent,
                opacity: canSubmit ? 1 : 0.4,
              })}>
              {isSubmitting ? (
                <LoadingSpinner size={24} />
              ) : (
                <MaterialCommunityIcons
                  name={isIssue ? 'github' : 'plus'}
                  size={22}
                  color={colors.onAccent}
                />
              )}
              <Text style={{ color: colors.onAccent, fontSize: 17, fontWeight: '600' }}>
                {isSubmitting
                  ? isIssue
                    ? 'Creating issue…'
                    : 'Adding…'
                  : isIssue
                    ? 'Create issue'
                    : 'Add to-do'}
              </Text>
            </Pressable>
        </View>
      ) : null}

      {overlays}
    </SheetSurface>
  );
}

/** The AI actions. iOS: capsules. Android: the M3 filled tonal button. */
function AiChip({
  icon,
  label,
  emphasized,
  onPress,
}: {
  icon: IconName;
  label: string;
  emphasized?: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      android_ripple={{ color: colors.separator }}
      style={({ pressed }) => IOS ? ({
        // iOS: prominent capsule for the main action, gray bordered capsules for the rest.
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        height: 36,
        paddingLeft: 12,
        paddingRight: 14,
        borderRadius: 18,
        backgroundColor: emphasized ? colors.accent : colors.bg3,
        opacity: pressed ? 0.7 : 1,
      }) : ({
        // M3 Expressive filled tonal button: 40dp, round, squares up when pressed.
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        height: 40,
        paddingLeft: 16,
        paddingRight: 20,
        borderRadius: pressed ? 12 : 20,
        borderCurve: 'continuous',
        overflow: 'hidden',
        backgroundColor: emphasized ? colors.primaryContainer : colors.bg3,
      })}>
      <MaterialCommunityIcons
        name={icon}
        size={18}
        color={IOS ? (emphasized ? colors.onAccent : colors.accent) : emphasized ? colors.onPrimaryContainer : colors.accent}
      />
      <Text
        style={{
          fontSize: IOS ? 15 : 14,
          fontWeight: IOS ? '600' : '500',
          letterSpacing: IOS ? 0 : 0.1,
          color: IOS ? (emphasized ? colors.onAccent : colors.accent) : emphasized ? colors.onPrimaryContainer : colors.text,
        }}>
        {label}
      </Text>
    </Pressable>
  );
}

/** M3 Expressive standard icon button, tonal, for the Android AI inputs. */
function AiIconButton({
  icon,
  label,
  onPress,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      android_ripple={{ color: colors.separator }}
      style={({ pressed }) => ({
        width: 40,
        height: 40,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: pressed ? 12 : 20,
        borderCurve: 'continuous',
        overflow: 'hidden',
        backgroundColor: colors.bg3,
      })}>
      <MaterialCommunityIcons name={icon} size={22} color={colors.accent} />
    </Pressable>
  );
}

function Heading({ title }: { title: string }) {
  const { colors } = useTheme();
  if (IOS) {
    // iOS grouped-list section header: small, secondary.
    return (
      <Text style={{ marginTop: 28, paddingBottom: 8, paddingHorizontal: 4, fontSize: 13, color: colors.text2 }}>
        {title}
      </Text>
    );
  }
  return (
    <Text
      style={{
        marginTop: 28,
        paddingBottom: 6,
        fontSize: 17,
        fontWeight: '700',
        color: colors.accent,
      }}>
      {title}
    </Text>
  );
}

function CalendarChoice({
  open,
  selectedId,
  onToggle,
  onPick,
}: {
  open: boolean;
  selectedId: string | null;
  onToggle: () => void;
  onPick: (calendarId: string | null) => void;
}) {
  const { colors } = useTheme();
  // Listing calendars asks for OS permission, so only query once expanded.
  const calendarsQuery = useDeviceCalendars(open || selectedId != null);
  const calendars = calendarsQuery.data ?? [];
  const selected = calendars.find((c) => c.id === selectedId);
  return (
    <View>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 }}>
        <MaterialCommunityIcons name="calendar-plus" size={20} color={colors.accent} />
        <Text className="text-sf-text flex-1 text-base">Add to calendar</Text>
        <Text style={{ color: colors.text2, fontSize: 16 }}>{selected?.title ?? 'Off'}</Text>
        <MaterialCommunityIcons
          name={open ? 'chevron-up' : 'chevron-down'}
          size={20}
          color={colors.text3}
        />
      </Pressable>
      {open ? (
        <View style={{ paddingLeft: 32, paddingBottom: 8 }}>
          <CalendarOption
            title="Off"
            color={null}
            selected={selectedId == null}
            onPress={() => onPick(null)}
          />
          {calendarsQuery.isLoading ? (
            <Text className="text-sf-text-2 py-2 text-sm">Loading calendars…</Text>
          ) : null}
          {calendars.map((calendar) => (
            <CalendarOption
              key={calendar.id}
              title={calendar.title}
              color={calendar.color ?? null}
              selected={calendar.id === selectedId}
              onPress={() => onPick(calendar.id)}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function CalendarOption({
  title,
  color,
  selected,
  onPress,
}: {
  title: string;
  color: string | null;
  selected: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
      <View
        style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: color ?? colors.gray }}
      />
      <Text className="text-sf-text flex-1 text-base">{title}</Text>
      {selected ? <MaterialCommunityIcons name="check" size={20} color={colors.accent} /> : null}
    </Pressable>
  );
}

function cleanErrorMessage(message: string) {
  const xmlMessage = message.match(/<[^>]*message[^>]*>([\s\S]*?)<\/[^>]*message>/i)?.[1];
  return xmlMessage ? decodeXml(xmlMessage.trim()) : message;
}

function decodeXml(value: string) {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}
