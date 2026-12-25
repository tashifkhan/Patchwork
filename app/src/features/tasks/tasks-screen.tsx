import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Stack, router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
} from 'react-native';

import { forgetListMemory } from '@/api/caldav/list-memory';
import { ApiError } from '@/api/error';
import type { GitHubIssue, Task } from '@/api/types';
import { registerBackHandler } from '@/components/predictive-back';
import { useTheme } from '@/components/theme/context';
import { CreateTaskListForm } from '@/features/tasks/create-task-list-form';
import { DraggableColumn } from '@/features/tasks/draggable-column';
import { ListPicker } from '@/features/tasks/list-picker';
import { GitHubSection } from '@/features/github/github-section';
import { Section } from '@/features/tasks/task-section';
import { SelectionBar, TaskActionBar } from '@/features/tasks/task-action-bar';
import {
  TaskCard,
  type TaskCardHandle,
  type TaskCardResult,
} from '@/features/tasks/task-card';
import { TagFilterTabs } from '@/features/tasks/tag-chip-list';
import { matchesTask, taskKey, taskRef, type TaskRef } from '@/features/tasks/model';
import { TaskDetailView, TaskPaneContext, type TaskPane } from '@/features/tasks/task-detail';
import { TaskItem } from '@/features/tasks/task-item';
import { ListHero } from '@/features/tasks/list-hero';
import { useIsOffline, useOfflineBannerStore } from '@/hooks/use-offline';
import { TaskListSkeleton } from '@/features/tasks/task-skeleton';
import { ExpressiveRefresh } from '@/components/ui/expressive-refresh';
import { SmartTiles } from '@/features/tasks/smart-tiles';
import {
  ACTION_BAR_CLEARANCE,
  FIELD_CLEARANCE,
  isKeyboardVisible,
  KeyboardScrollView,
  type KeyboardAwareScrollViewRef,
} from '@/components/ui/keyboard';
import { fabSize } from '@/components/ui/expressive-shape-types';
import { FabMenu } from '@/components/ui/fab-menu';
import { Frost } from '@/components/ui/frost';
import { DictationSheet } from '@/features/ai/dictation-sheet';
import { SyncBanner } from '@/features/sync/sync-banner';
import { StatusBanner } from '@/components/ui/status-banner';
import { LoadingBar, LoadingState } from '@/components/ui/loading';
import { NativeAlert } from '@/components/ui/native-alert';
import { READABLE_MAX_WIDTH, useAdaptiveLayout } from '@/hooks/use-adaptive-layout';
import { celebrate, playSound } from '@/lib/feedback';
import { haptics } from '@/lib/haptics';
import { matchesSmart, smartCounts, type SmartKey } from '@/lib/smart-lists';
import { completionPercent, togglePatch } from '@/lib/task-actions';
import {
  useTabBarContentPadding,
  useTabBarFabOffset,
  useTabBarMinimizeOnScroll,
} from '@/lib/tab-bar';
import { cancelTaskReminder } from '@/lib/notifications';
import { setCreateHandoff } from '@/features/tasks/create-handoff';
import { useTasks, useTasksFromCache, useTaskLists, useTaskWarnings } from '@/features/tasks/queries';
import { useSharedValue } from 'react-native-reanimated';
import { useCreateTask, useCreateTaskWithChecklist, useDeleteTask, useReorderTasks, useCreateTaskList, useUpdateTask, type ReorderEntry } from '@/features/tasks/mutations';
import { useGitHubIssues, useToggleGitHubIssue } from '@/features/github/queries';
import { BUCKET_LABELS, BUCKET_ORDER, findTaskRow, liftOpenSubtasks } from '@/features/tasks/task-buckets';
import { HeaderIcons } from '@/features/tasks/header-icons';
import { isMissingCalDavAccountError, StartupTaskSkeleton, TasksEmptyState } from '@/features/tasks/tasks-placeholders';
import {
  accountsWithLists,
  collectTags,
  countOpenByList,
  countOpenByRepo,
  groupTasks,
  labelsInRepo,
  shareRows,
} from '@/features/tasks/tasks-view';
import { useBulkSelection } from '@/features/tasks/use-bulk-selection';
import { useRowBudget } from '@/features/tasks/use-row-budget';
import { useTaskLinks } from '@/features/tasks/use-task-links';
import { useSettingsStore } from '@/stores/settings-store';
import { useGitHubSessionStore } from '@/stores/github-session-store';
import { useUiStore } from '@/stores/ui-store';
import { Text, View } from '@/tw';
import { AI_ICON as aiIcon } from '@/lib/ai-icon';

/** Completed to-dos drawn at once. Older ones wait behind "Show more". */
const COMPLETED_PAGE = 50;

export default function TasksScreen() {
  const { colors } = useTheme();
  const onTabBarScroll = useTabBarMinimizeOnScroll();
  const contentBottom = useTabBarContentPadding(96);
  const tasksQuery = useTasks();
  const listsQuery = useTaskLists();
  const { mutateAsync: updateTask } = useUpdateTask();
  const createList = useCreateTaskList();
  const { mutate: reorderTasks } = useReorderTasks();
  const { mutateAsync: createTask } = useCreateTask();
  const { mutateAsync: createWithChecklist } = useCreateTaskWithChecklist();
  const { mutateAsync: deleteTask } = useDeleteTask();
  const fabBottom = useTabBarFabOffset();
  const fabHeight = fabSize(useSettingsStore((s) => s.fabSize)).size;
  const taskWarnings = useTaskWarnings();
  const fromCache = useTasksFromCache();
  // A failed sync while the last one is on screen reads as offline, not as an empty list.
  const offline = useIsOffline() || (tasksQuery.isError && fromCache);
  const setOfflineDismissed = useOfflineBannerStore((s) => s.setDismissed);

  const selectedListId = useUiStore((s) => s.selectedListId);
  const selectedTag = useUiStore((s) => s.selectedTag);
  const setSelectedListId = useUiStore((s) => s.setSelectedListId);
  const setSelectedTag = useUiStore((s) => s.setSelectedTag);

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({ overdue: false, completed: true, github_open: false, github_closed: true });
  const [completedPages, setCompletedPages] = useState(1);
  const [alert, setAlert] = useState<{ title: string; message: string } | null>(null);
  const [createListOpen, setCreateListOpen] = useState(false);
  /** Task id open in place as a card, `'new'` for the inline new to-do, or null. */
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [movePickerOpen, setMovePickerOpen] = useState(false);
  const [moveListId, setMoveListId] = useState<string | null>(null);
  /** The smart tile filtering the to-dos (Today, Scheduled, All, Overdue), if any. */
  const [smart, setSmart] = useState<SmartKey | null>(null);
  const [pulling, setPulling] = useState(false);
  /** iOS: rows have scrolled up under the status bar, so it frosts over. */
  const [underStatusBar, setUnderStatusBar] = useState(false);
  const insets = useSafeAreaInsets();
  const [deleteTarget, setDeleteTarget] = useState<Task | null>(null);
  const [bulkMoveOpen, setBulkMoveOpen] = useState(false);
  const [confirmBulk, setConfirmBulk] = useState<'delete' | 'merge' | 'clear' | null>(null);
  // Split view (iPad, unfolded foldables, tablets): the to-do open in the
  // detail pane. Phones open to-dos in place and push the full editor.
  const { twoPane, listPaneWidth, hingeGap } = useAdaptiveLayout();
  const [paneTask, setPaneTask] = useState<TaskRef | null>(null);
  const pane: TaskPane = { open: setPaneTask, close: () => setPaneTask(null) };
  // Folding the device (or narrowing the iPad window) with a to-do open
  // keeps it open: it moves from the pane to a pushed screen.
  const handedOff = useRef<string | null>(null);
  useEffect(() => {
    if (twoPane) {
      handedOff.current = null;
    } else if (paneTask && handedOff.current !== taskKey(paneTask)) {
      handedOff.current = taskKey(paneTask);
      router.push({ pathname: '/task/[uid]', params: { ...paneTask } });
    }
  }, [twoPane, paneTask]);
  const cardRef = useRef<TaskCardHandle>(null);
  const scrollRef = useRef<KeyboardAwareScrollViewRef>(null);
  const scrollY = useRef(0);
  /** The same offset on the UI thread, for the Android pull-to-refresh. */
  const scrollOffset = useSharedValue(0);

  const lists = (listsQuery.data ?? []).filter((list) => !list.is_deck);
  const allTasks = liftOpenSubtasks(tasksQuery.data ?? []);
  const selectedList = lists.find((l) => l.id === selectedListId) ?? null;
  const listCounts = countOpenByList(allTasks);
  const openTotal = allTasks.filter((t) => !t.completed).length;
  const visibleOpen = selectedListId ? (listCounts[selectedListId] ?? 0) : openTotal;
  const allTags = collectTags(allTasks);
  const { selection, setSelection, selectedTasks, runBulk, mergeSelected } = useBulkSelection(allTasks, setAlert);
  const [dictating, setDictating] = useState(false);
  useTaskLinks({
    onList: () => setSmart(null),
    onToday: () => setSmart('today'),
    onDictate: () => setDictating(true),
  });

  const githubQuery = useGitHubIssues();
  const { mutateAsync: toggleGitHubIssue } = useToggleGitHubIssue();
  const githubConnection = useGitHubSessionStore((state) => state.state);
  const githubRepositories = useSettingsStore((s) => s.githubRepositories);
  const slackTaskListId = useSettingsStore((s) => s.slackTaskListId);
  const githubEnabled = githubRepositories.length > 0;
  /** A followed GitHub repository acts as a list: its id is `gh:<owner/repo>`. */
  const repoFilter = selectedListId?.startsWith('gh:') ? selectedListId.slice(3) : null;
  const allIssues = githubQuery.data?.issues ?? [];
  const repoIssueCounts = countOpenByRepo(allIssues);
  const repoLabels = labelsInRepo(allIssues, repoFilter);

  /** To-dos in the chosen list and tag, before a smart tile narrows them. */
  const baseTasks = allTasks.filter((task) => {
    if (selectedListId?.startsWith('gh:')) return false;
    if (selectedListId && task.list_id !== selectedListId) return false;
    if (selectedTag && !task.tags.includes(selectedTag)) return false;
    return true;
  });
  const visibleTasks = smart ? baseTasks.filter((task) => matchesSmart(task, smart)) : baseTasks;
  const smartTileCounts = smartCounts(baseTasks);

  const { buckets, completed, pinned } = groupTasks(visibleTasks);

  // Read when a to-do is ticked, so the rows keep the same handler while the list changes.
  const inView = useRef(visibleTasks);
  useEffect(() => {
    inView.current = visibleTasks;
  }, [visibleTasks]);
  const handleToggle = async (task: Task) => {
    const { patch, repeated } = togglePatch(task);
    if (!task.completed) {
      // Celebrate when the last open to-do in view just got done.
      const othersOpen = inView.current.some((t) => !t.completed && t.id !== task.id);
      if (!repeated && !othersOpen && inView.current.length > 1) celebrate();
      else playSound('complete');
    }
    try {
      await updateTask({
        taskId: task.id,
        accountId: task.account_id,
        patch,
      });
    } catch (error) {
      if (error instanceof ApiError && error.isNotImplemented) {
        setAlert({ title: 'Not available yet', message: 'The server does not support editing tasks yet.' });
      } else if (error instanceof ApiError) {
        setAlert({ title: 'Could not update task', message: error.message });
      }
    }
  };

  const handleGitHubToggle = async (issue: GitHubIssue) => {
    if (issue.readOnly) return;
    try {
      await toggleGitHubIssue(issue);
    } catch (error) {
      setAlert({ title: 'Could not update issue', message: error instanceof Error ? error.message : 'Please try again.' });
    }
  };

  /** Save and fold the open card, if any. Returns true when one was open. */
  const closeCard = () => {
    if (expandedId == null) return false;
    Keyboard.dismiss();
    if (cardRef.current) cardRef.current.commit();
    else setExpandedId(null);
    return true;
  };

  // Things behavior: tapping a to-do opens it in place. Tapping another row
  // while one is open just closes the open one first.
  const handleOpen = (task: Task) => {
    if (selection) {
      setSelection((ids) =>
        ids == null ? ids : ids.includes(task.id) ? ids.filter((id) => id !== task.id) : [...ids, task.id]
      );
      return;
    }
    if (closeCard()) return;
    if (twoPane) {
      setPaneTask(taskRef(task));
      return;
    }
    setExpandedId(task.id);
  };

  const startSelecting = (task: Task) => {
    closeCard();
    setSelection((ids) => (ids == null ? [task.id] : ids.includes(task.id) ? ids : [...ids, task.id]));
  };

  const openNewCard = () => {
    if (expandedId === 'new') return;
    if (repoFilter) {
      // An issue needs a repository and has no CalDAV fields, so it gets the
      // full add dialog, already pointed at this repo.
      haptics.impact('medium');
      router.push({ pathname: '/new-task', params: { repo: repoFilter } });
      return;
    }
    closeCard();
    haptics.impact('medium');
    scrollRef.current?.scrollTo({ y: 0, animated: true });
    // Let the previous card's close commit land before mounting the new one.
    requestAnimationFrame(() => setExpandedId('new'));
  };

  const handleAddChild = (parent: Task, title: string) => {
    createTask({ list_id: parent.list_id, title, parent_uid: parent.uid })
      .catch((error) =>
        setAlert({
          title: 'Could not add checklist item',
          message: error instanceof ApiError ? error.message : 'Please try again.',
        })
      );
  };

  const listAccounts = accountsWithLists(lists);
  const selectedListAccountId = lists.find((list) => list.id === selectedListId)?.account_id;

  const handleCreateList = async (name: string, accountId?: string) => {
    const account_id = accountId ?? selectedListAccountId ?? listAccounts[0]?.id;
    try {
      const list = await createList.mutateAsync({ name, account_id });
      setSelectedListId(list.id);
      setCreateListOpen(false);
    } catch (error) {
      setAlert({
        title: 'Could not create list',
        message: error instanceof Error && error.message ? error.message : 'Please try again.',
      });
    }
  };

  const handleCardClose = async (result: TaskCardResult) => {
    setExpandedId(null);
    setMovePickerOpen(false);
    if (result.kind === 'update') {
      updateTask({
          taskId: result.task.id,
          accountId: result.task.account_id,
          patch: result.patch,
        })
        .catch((error) =>
          setAlert({
            title: 'Could not save to-do',
            message: error instanceof ApiError ? error.message : 'Please try again.',
          })
        );
    } else if (result.kind === 'create-list') {
      await handleCreateList(result.name);
    } else if (result.kind === 'create') {
      try {
        const { failed } = await createWithChecklist({
          task: result.payload,
          checklist: result.checklist.map((title) => ({ title })),
        });
        if (failed.length > 0) {
          setAlert({
            title: 'To-do created with a partial checklist',
            message: failed.map((item) => item.title).join(', '),
          });
        } else {
          haptics.success();
        }
      } catch (error) {
        setAlert({
          title: 'Could not create to-do',
          message: error instanceof ApiError ? error.message : 'Please try again.',
        });
      }
    }
  };

  /** Scroll just enough that an opened card clears the header and the action bar. */
  const revealCard = (top: number, bottom: number) => {
    // While typing, the keyboard-aware list already keeps the focused field
    // above the keyboard and the action bar. A second scroll here would fight it.
    if (isKeyboardVisible()) return;
    // Measure the list itself: the tab bar sits below it, and the action bar
    // floats `fabBottom` above the list's bottom edge.
    scrollRef.current?.measureInWindow((_x, listTop, _w, listHeight) => {
      const visibleTop = listTop + 8;
      const visibleBottom = listTop + listHeight - fabBottom - fabHeight - 4 - 16;
      let delta = 0;
      if (bottom > visibleBottom) delta = bottom - visibleBottom;
      // Never push the top of the card off-screen to show its bottom.
      if (top - delta < visibleTop) delta = top - visibleTop;
      if (Math.abs(delta) < 4) return;
      scrollRef.current?.scrollTo({ y: Math.max(0, scrollY.current + delta), animated: true });
    });
  };

  // My lists hands over "New list": open the form here, where the accounts are.
  const createListRequested = useUiStore((s) => s.createListRequested);
  const requestCreateList = useUiStore((s) => s.requestCreateList);
  useEffect(() => {
    if (!createListRequested) return;
    // Wait for the back transition so the form doesn't open under it.
    const timer = setTimeout(() => {
      requestCreateList(false);
      setCreateListOpen(true);
    }, 250);
    return () => clearTimeout(timer);
  }, [createListRequested, requestCreateList]);

  // Search hands over a task to open in place (Things Quick Find behavior).
  const openTask = useUiStore((s) => s.openTask);
  const requestOpenTask = useUiStore((s) => s.requestOpenTask);
  useEffect(() => {
    if (!openTask || allTasks.length === 0) return;
    // A frame's delay lets the tab switch settle before the card springs open.
    const frame = requestAnimationFrame(() => {
      requestOpenTask(null);
      const target = findTaskRow(allTasks, openTask);
      if (!target) return;
      if (
        (selectedListId && target.list_id !== selectedListId) ||
        (selectedTag && !target.tags.includes(selectedTag))
      ) {
        setSelectedListId(null);
        setSelectedTag(null);
      }
      if (target.completed) setCollapsed((prev) => ({ ...prev, completed: false }));
      setExpandedId(target.id);
    });
    return () => cancelAnimationFrame(frame);
  }, [
    allTasks,
    openTask,
    requestOpenTask,
    selectedListId,
    selectedTag,
    setSelectedListId,
    setSelectedTag,
  ]);

  /** Move the inline new to-do into the full add dialog, keeping what was typed. */
  const openFullEditor = () => {
    const draft = cardRef.current?.draft();
    cardRef.current?.discard();
    const draftId = draft
      ? setCreateHandoff({
        title: draft.title,
        body: draft.notes,
        task: {
          list_id: draft.listId,
          tags: draft.tags,
          due_at: draft.due,
          reminder_at: null,
          priority: null,
          calendar_id: null,
          subtasks: draft.checklist,
          subtaskDraft: '',
        },
      })
      : undefined;
    router.push({ pathname: '/new-task', params: { draftId } });
  };

  // Android back leaves select mode first.
  useFocusEffect(() => {
    if (selection == null) return;
    return registerBackHandler(() => {
      setSelection(null);
      return true;
    });
  });

  // Android back folds the open card instead of leaving the screen.
  useFocusEffect(() => {
    if (expandedId == null) return;
    return registerBackHandler(closeCard);
  });

  const handleReorder = (next: Task[]) => {
    const entries: ReorderEntry[] = [];
    next.forEach((task, index) => {
      const order = (index + 1) * 10;
      if (task.sort_order !== order) {
        entries.push({
          taskId: task.id,
          accountId: task.account_id,
          sort_order: order,
          etag: task.etag,
        });
      }
    });
    if (entries.length > 0) reorderTasks(entries);
  };

  const toggleSection = (key: string) => {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Issues follow the same list and tag filters as to-dos: a CalDAV list hides
  // them, a repo list shows only its own, and a tag matches label names.
  const githubIssues = selectedList
    ? []
    : allIssues.filter((issue) => {
        if (repoFilter && issue.repo.toLowerCase() !== repoFilter.toLowerCase()) return false;
        if (selectedTag && !issue.labels.some((l) => l.name === selectedTag)) return false;
        return true;
      });
  const isLoading = tasksQuery.isLoading;
  const nativeStartup = process.env.EXPO_OS !== 'web' && isLoading;
  const refresh = () => {
    setPulling(true);
    // Someone pulling to refresh wants to be sure, so download every list, changed or not.
    forgetListMemory();
    Promise.allSettled([
      tasksQuery.refetch(),
      githubEnabled ? githubQuery.refetch() : Promise.resolve(),
    ]).finally(() => setPulling(false));
  };
  const isFetching = tasksQuery.isFetching || (githubEnabled && githubQuery.isFetching);
  const isEmpty = baseTasks.length === 0 && (!githubEnabled || githubIssues.length === 0);
  /** A smart tile is on and nothing matches it, while the list itself has to-dos. */
  const smartEmpty = smart != null && visibleTasks.length === 0 && baseTasks.length > 0;
  const showCenteredState = isEmpty && !githubEnabled && !isLoading;
  const needsCalDavAccount = isMissingCalDavAccountError(tasksQuery.error);

  const repoOpen = repoFilter ? (repoIssueCounts[repoFilter.toLowerCase()] ?? 0) : 0;
  const heroTitle = repoFilter
    ? (repoFilter.split('/')[1] ?? repoFilter)
    : (selectedList?.name ?? 'All Tasks');
  const percent = selectedList ? completionPercent(visibleTasks) : null;
  const heroSubtitle = repoFilter
    ? `${repoOpen} open issue${repoOpen === 1 ? '' : 's'} · ${repoFilter.split('/')[0]}`
    : selection
      ? `${selection.length} selected · long-press more or tap to add`
      : nativeStartup
        ? 'Syncing tasks…'
        : `${visibleOpen} open${percent != null && percent > 0 ? ` · ${percent}% done` : ''}${selectedList?.account_name ? ` · ${selectedList.account_name}` : ''}`;

  // Search can open a finished to-do from further down, so draw at least that far.
  const completedShown = Math.max(
    completedPages * COMPLETED_PAGE,
    completed.findIndex((task) => task.id === expandedId) + 1,
  );
  const sections = [
    { key: 'pinned', rows: pinned.length, collapsed: !!collapsed.pinned },
    ...BUCKET_ORDER.map((key) => ({ key, rows: buckets[key].length, collapsed: !!collapsed[key] })),
    { key: 'completed', rows: Math.min(completed.length, completedShown), collapsed: !!collapsed.completed },
  ];
  const openRows = sections.reduce((sum, section) => sum + (section.collapsed ? 0 : section.rows), 0);
  const rowLimits = shareRows(sections, useRowBudget(openRows));

  const renderRow = (task: Task) =>
    task.id === expandedId ? (
      <TaskCard
        key={task.id}
        ref={cardRef}
        task={task}
        lists={lists}
        defaultListId={task.list_id}
        availableTags={allTags}
        onClose={handleCardClose}
        onToggleComplete={handleToggle}
        onToggleChild={handleToggle}
        onAddChild={handleAddChild}
        onPlaced={revealCard}
      />
    ) : (
      <TaskItem
        key={task.id}
        task={task}
        onToggle={handleToggle}
        onOpen={handleOpen}
        onLongPress={startSelecting}
        selecting={selection != null}
        checked={selection?.includes(task.id) ?? false}
        showList={!selectedListId}
        dimmed={expandedId != null}
        selected={twoPane && paneTask != null && matchesTask(task, paneTask)}
      />
    );

  const listView = (
    <>
      {/* Things-style: the list name is the page title, so no nav header. */}
      <Stack.Screen options={{ headerShown: false }} />
      <ExpressiveRefresh
        refreshing={pulling}
        onRefresh={refresh}
        scrollY={scrollOffset}
        topOffset={insets.top + 8}>
      <KeyboardScrollView
        ref={scrollRef}
        // With a card open the action bar rides on the keyboard, so the field
        // being typed in has to clear the bar as well.
        bottomOffset={expandedId ? ACTION_BAR_CLEARANCE : FIELD_CLEARANCE}
        className="flex-1"
        style={{ backgroundColor: colors.bg }}
        contentInsetAdjustmentBehavior="automatic"
        scrollEventThrottle={16}
        onScroll={(event) => {
          scrollY.current = event.nativeEvent.contentOffset.y;
          scrollOffset.set(event.nativeEvent.contentOffset.y);
          onTabBarScroll(event);
          if (Platform.OS === 'ios') {
            const under = event.nativeEvent.contentOffset.y + event.nativeEvent.contentInset.top > 8;
            if (under !== underStatusBar) setUnderStatusBar(under);
          }
        }}
        contentContainerStyle={{
          flexGrow: 1,
          paddingHorizontal: 16,
          // Medium windows that stay single-pane (an iPad in Split View, a
          // landscape phone) keep rows at a readable width.
          width: '100%',
          maxWidth: READABLE_MAX_WIDTH,
          alignSelf: 'center',
          // Room for the floating action bar so the last card can scroll clear of it.
          paddingBottom: contentBottom + (expandedId ? 140 : 0),
        }}
        // Android draws the M3 Expressive pull indicator (ExpressiveRefresh) instead.
        refreshControl={
          Platform.OS === 'ios' ? (
            <RefreshControl
              // Only a pull shows the spinner; background syncs use the quiet bar.
              refreshing={pulling}
              onRefresh={() => {
                haptics.impact('light');
                refresh();
              }}
            />
          ) : undefined
        }>
        {/* Tapping empty space around an open card saves and closes it. */}
        <Pressable
          onPress={closeCard}
          disabled={expandedId == null}
          accessible={false}
          style={{ flexGrow: 1 }}>
        <View
          pointerEvents={expandedId ? 'none' : 'auto'}
          style={{
            paddingTop: Platform.OS === 'android' ? insets.top + 16 : 8,
            paddingBottom: 4,
            gap: 12,
            opacity: expandedId ? 0.38 : 1,
          }}>
          <View className="flex-row items-start justify-between gap-2">
            <View style={{ flexShrink: 1 }}>
              <ListHero
                title={heroTitle}
                subtitle={heroSubtitle}
                kind={repoFilter ? 'repo' : selectedList ? (selectedList.id === slackTaskListId ? 'slack' : 'list') : 'all'}
                onOfflinePress={offline ? () => setOfflineDismissed(false) : undefined}
                syncing={fromCache && isFetching}
                // One list switcher everywhere: My lists, the same screen the tiles open.
                onPress={() => {
                  if (closeCard()) return;
                  router.push('/lists');
                }}
                menu={{
                  lists,
                  repos: githubConnection.status === 'connected' ? githubRepositories : [],
                  selectedListId,
                  onSelect: setSelectedListId,
                  onCreate: () => setCreateListOpen(true),
                  onImportSlack: process.env.EXPO_OS !== 'web' ? () => router.push('/slack-import') : undefined,
                  onEdit: selectedList
                    ? () =>
                        router.push({
                          pathname: '/edit-list',
                          params: { listId: selectedList.id, name: selectedList.name },
                        })
                    : null,
                }}
              />
            </View>
            {process.env.EXPO_OS !== 'web' ? (
              <View style={{ marginTop: Platform.OS === 'ios' ? 4 : 2 }}>
                <HeaderIcons
                  items={[
                    { icon: 'timer-outline', label: 'Focus timer', href: '/pomodoro' },
                  ]}
                />
              </View>
            ) : null}
          </View>
          {/* Background refresh: under the title, clear of the status bar and cutout. */}
          {isFetching && !isLoading && !pulling && !fromCache ? <LoadingBar style={{ marginTop: -4 }} /> : null}
          {!repoFilter && selection == null && !isLoading && !showCenteredState ? (
            <SmartTiles
              counts={smartTileCounts}
              selected={smart}
              onSelect={setSmart}
              listCount={lists.length}
              onOpenLists={() => {
                if (closeCard()) return;
                router.push('/lists');
              }}
            />
          ) : null}
          <TagFilterTabs
            tags={repoFilter ? repoLabels : allTags}
            selectedTag={selectedTag}
            onSelect={setSelectedTag}
          />
        </View>
        {expandedId === 'new' ? (
          <TaskCard
            ref={cardRef}
            task={null}
            lists={lists}
            defaultListId={selectedListId ?? lists[0]?.id ?? ''}
            defaultTags={selectedTag ? [selectedTag] : []}
            availableTags={allTags}
            onClose={handleCardClose}
            onOpenAi={openFullEditor}
          />
        ) : null}


        {needsCalDavAccount && !showCenteredState ? (
          <StatusBanner
            tone="info"
            icon="cloud-plus-outline"
            sf="person.crop.circle.badge.plus"
            title="Connect a CalDAV account"
            body="GitHub issues work already. Connect CalDAV to sync your to-dos too."
            primary={{ label: 'Connect', onPress: () => router.push('/settings/account') }}
          />
        ) : (
          // Offline, failed loads, partial sync and the outbox, as one banner.
          <SyncBanner
            warnings={tasksQuery.isError ? [] : taskWarnings ?? []}
            error={tasksQuery.isError && !showCenteredState ? tasksQuery.error : undefined}
            onRetry={() => tasksQuery.refetch()}
          />
        )}

        {nativeStartup ? (
          <StartupTaskSkeleton />
        ) : isLoading ? (
          allTasks.length === 0 ? (
            <View className="flex-1 justify-center">
              <LoadingState
                message="Loading tasks…"
                subtitle="Syncing CalDAV and your lists"
                fullScreen={false}
              />
            </View>
          ) : (
            <TaskListSkeleton />
          )
        ) : showCenteredState ? (
          <View className="flex-1 justify-center">
            <TasksEmptyState
              error={tasksQuery.error}
              onRetry={() => tasksQuery.refetch()}
              onConnect={() => router.push('/settings/account')}
              onAdd={() => router.push('/new-task')}
            />
          </View>
        ) : (
          <>
            {smartEmpty ? (
              <View style={{ alignItems: 'center', paddingVertical: 40, gap: 6 }}>
                <MaterialCommunityIcons name="check-circle-outline" size={36} color={colors.text3} />
                <Text style={{ color: colors.text2, fontSize: 15 }}>Nothing here. Enjoy the gap.</Text>
              </View>
            ) : null}
            {pinned.length > 0 ? (
              <Section
                title="Pinned"
                icon="pin-outline"
                count={pinned.length}
                collapsed={!!collapsed.pinned}
                onToggle={() => (closeCard() ? undefined : toggleSection('pinned'))}>
                <DraggableColumn
                  data={pinned}
                  limit={rowLimits.pinned}
                  keyExtractor={(task) => task.id}
                  onReorder={handleReorder}
                  indicatorColor={colors.accent}
                  dragEnabled={expandedId == null && selection == null}
                  onHold={startSelecting}
                  renderItem={renderRow}
                />
              </Section>
            ) : null}
            {BUCKET_ORDER.filter((key) => buckets[key].length > 0).map((key) => (
              <Section
                key={key}
                title={BUCKET_LABELS[key]}
                count={buckets[key].length}
                collapsed={!!collapsed[key]}
                onToggle={() => (closeCard() ? undefined : toggleSection(key))}>
                <DraggableColumn
                  data={buckets[key]}
                  limit={rowLimits[key]}
                  keyExtractor={(task) => task.id}
                  onReorder={handleReorder}
                  indicatorColor={colors.accent}
                  dragEnabled={expandedId == null && selection == null}
                  onHold={startSelecting}
                  renderItem={renderRow}
                />
              </Section>
            ))}

            {completed.length > 0 ? (
              <Section
                title="Completed"
                count={completed.length}
                collapsed={!!collapsed.completed}
                onToggle={() => (closeCard() ? undefined : toggleSection('completed'))}>
                {completed.slice(0, Math.min(completedShown, rowLimits.completed)).map(renderRow)}
                {completed.length > completedShown ? (
                  <Pressable
                    onPress={() => {
                      haptics.tap();
                      setCompletedPages(Math.ceil(completedShown / COMPLETED_PAGE) + 1);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Show more completed to-dos, ${completed.length - completedShown} hidden`}
                    style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, minHeight: 44, justifyContent: 'center', paddingLeft: 4 })}>
                    <View className="flex-row items-center gap-2">
                      <MaterialCommunityIcons name="chevron-down" size={18} color={colors.accent} />
                      <Text style={{ color: colors.accent, fontSize: 15, fontWeight: '600' }}>
                        Show {Math.min(COMPLETED_PAGE, completed.length - completedShown)} more
                      </Text>
                    </View>
                  </Pressable>
                ) : null}
                {selection == null ? (
                  <Pressable
                    onPress={() => {
                      if (closeCard()) return;
                      haptics.tap();
                      setConfirmBulk('clear');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Clear ${completed.length} completed to-dos`}
                    style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, minHeight: 44, justifyContent: 'center', paddingLeft: 4 })}>
                    <View className="flex-row items-center gap-2">
                      <MaterialCommunityIcons name="broom" size={18} color={colors.accent} />
                      <Text style={{ color: colors.accent, fontSize: 15, fontWeight: '600' }}>
                        Clear completed
                      </Text>
                    </View>
                  </Pressable>
                ) : null}
              </Section>
            ) : null}

            {githubEnabled && !selectedList && !smart ? (
              <GitHubSection
                issues={githubIssues}
                repoMode={repoFilter != null}
                loading={githubQuery.isLoading}
                error={githubQuery.isError ? githubQuery.error : null}
                warnings={githubQuery.data?.warnings ?? []}
                connection={githubConnection}
                collapsed={collapsed}
                dimmed={expandedId != null}
                onToggleSection={(key) => (closeCard() ? undefined : toggleSection(key))}
                onToggleIssue={handleGitHubToggle}
                onRetry={() => githubQuery.refetch()}
              />
            ) : null}
          </>
        )}
        </Pressable>
      </KeyboardScrollView>
      </ExpressiveRefresh>
      {Platform.OS === 'ios' ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: insets.top,
            overflow: 'hidden',
            opacity: underStatusBar ? 1 : 0,
          }}>
          <Frost strength={0.2} intensity={80} />
        </View>
      ) : null}
      {process.env.EXPO_OS !== 'web' && expandedId == null && selection == null ? (
        <>
          {/* One + for everything that adds to the list. New to-do sits
              next to the button; long-press skips the menu and starts dictating. */}
          <FabMenu
            shape="setting"
            accessibilityLabel="Add or ask about to-dos"
            onLongPress={() => setDictating(true)}
            items={[
              { key: 'assistant', label: 'Ask AI', icon: aiIcon.icon, sf: aiIcon.sf, onPress: () => router.push('/assistant') },
              { key: 'brain-dump', label: 'Brain dump', icon: 'head-lightbulb-outline', sf: 'brain.head.profile', onPress: () => router.push('/brain-dump') },
              { key: 'dictate', label: 'Dictate', icon: 'microphone', sf: 'mic', onPress: () => setDictating(true) },
              { key: 'new', label: 'New to-do', icon: 'plus', sf: 'plus', onPress: openNewCard },
            ]}
          />
        </>
      ) : null}
      {selection != null ? (
        <SelectionBar
          bottom={fabBottom}
          count={selectedTasks.length}
          onCancel={() => setSelection(null)}
          onComplete={() => runBulk({ kind: 'update', tasks: selectedTasks, patch: (task) => togglePatch({ ...task, completed: false }).patch })}
          onMove={() => setBulkMoveOpen(true)}
          onPin={() => {
            const pin = !selectedTasks.every((task) => task.pinned);
            runBulk({ kind: 'update', tasks: selectedTasks, patch: () => ({ pinned: pin }) });
          }}
          onMerge={() => setConfirmBulk('merge')}
          onDelete={() => setConfirmBulk('delete')}
        />
      ) : null}
      <ListPicker
        visible={bulkMoveOpen}
        lists={lists}
        selectedId={null}
        title={`Move ${selectedTasks.length} to`}
        onSelect={(list) => {
          setBulkMoveOpen(false);
          runBulk({
            kind: 'update',
            tasks: selectedTasks.filter((task) => task.list_id !== list.id),
            patch: () => ({ list_id: list.id }),
          });
        }}
        onClose={() => setBulkMoveOpen(false)}
      />
      <NativeAlert
        visible={confirmBulk != null}
        title={
          confirmBulk === 'merge'
            ? `Merge ${selectedTasks.length} to-dos?`
            : confirmBulk === 'clear'
              ? `Clear ${completed.length} completed?`
              : `Delete ${selectedTasks.length} to-do${selectedTasks.length === 1 ? '' : 's'}?`
        }
        message={
          confirmBulk === 'merge'
            ? `"${selectedTasks[0]?.title ?? ''}" keeps its title. The others become a list in its notes and move to the recycle bin.`
            : 'They move to the recycle bin in Settings, where you can restore them for 30 days.'
        }
        confirmLabel={confirmBulk === 'merge' ? 'Merge' : confirmBulk === 'clear' ? 'Clear' : 'Delete'}
        dismissLabel="Cancel"
        onDismiss={() => setConfirmBulk(null)}
        onConfirm={() => {
          const action = confirmBulk;
          setConfirmBulk(null);
          if (action === 'clear') {
            playSound('delete');
            runBulk({ kind: 'delete', tasks: completed });
          } else if (action === 'delete') {
            playSound('delete');
            runBulk({ kind: 'delete', tasks: selectedTasks });
          } else if (action === 'merge') {
            void mergeSelected();
          }
        }}
      />
      <DictationSheet
        visible={dictating}
        lists={lists}
        availableTags={allTags}
        defaultListId={selectedListId && !selectedListId.startsWith('gh:') ? selectedListId : lists[0]?.id}
        onClose={() => setDictating(false)}
      />
      {expandedId != null ? (
        <TaskActionBar
          bottom={fabBottom}
          deleteLabel={expandedId === 'new' ? 'Discard' : 'Delete'}
          onMove={() => {
            setMoveListId(cardRef.current?.listId() ?? null);
            setMovePickerOpen(true);
          }}
          onDelete={() => {
            if (expandedId === 'new') {
              cardRef.current?.discard();
              return;
            }
            const task = visibleTasks.find((t) => t.id === expandedId);
            if (task) setDeleteTarget(task);
          }}
          onDetails={() => {
            if (expandedId === 'new') {
              openFullEditor();
              return;
            }
            const task = visibleTasks.find((t) => t.id === expandedId);
            cardRef.current?.commit();
            if (!task) return;
            if (twoPane) {
              setExpandedId(null);
              setPaneTask(taskRef(task));
            } else {
              router.push({ pathname: '/task/[uid]', params: { ...taskRef(task) } });
            }
          }}
        />
      ) : null}
      <ListPicker
        visible={movePickerOpen}
        lists={lists}
        selectedId={moveListId}
        onSelect={(list) => {
          cardRef.current?.setListId(list.id);
          setMovePickerOpen(false);
        }}
        onClose={() => setMovePickerOpen(false)}
      />
      <NativeAlert
        visible={deleteTarget != null}
        title="Delete to-do"
        message={deleteTarget ? `Delete "${deleteTarget.title}"?` : ''}
        confirmLabel="Delete"
        dismissLabel="Cancel"
        onDismiss={() => setDeleteTarget(null)}
        onConfirm={() => {
          const task = deleteTarget;
          setDeleteTarget(null);
          if (!task) return;
          cardRef.current?.discard();
          haptics.warning();
          playSound('delete');
          deleteTask({ taskId: task.id, accountId: task.account_id, etag: task.etag })
            .then(() => cancelTaskReminder(taskRef(task)))
            .catch(() =>
              setAlert({ title: 'Delete failed', message: 'Could not delete the to-do.' })
            );
        }}
      />
      <NativeAlert
        visible={alert != null}
        title={alert?.title ?? ''}
        message={alert?.message ?? ''}
        onDismiss={() => setAlert(null)}
      />
      <Modal
        visible={createListOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setCreateListOpen(false)}>
        <Pressable
          onPress={() => setCreateListOpen(false)}
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', paddingHorizontal: 24 }}>
          <Pressable onPress={() => {}}>
            <CreateTaskListForm
              busy={createList.isPending}
              onCreate={handleCreateList}
              accounts={listAccounts}
              defaultAccountId={selectedListAccountId}
              defaultOpen
              onCancel={() => setCreateListOpen(false)}
            />
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );

  if (!twoPane) return listView;

  // List + detail. The list pane has its own FABs and action bar, so they
  // stay over the list; on a foldable the panes meet at the hinge.
  return (
    <View style={{ flex: 1, flexDirection: 'row', backgroundColor: colors.bg }}>
      <View style={{ width: listPaneWidth }}>{listView}</View>
      <View
        style={{
          width: hingeGap || StyleSheet.hairlineWidth,
          backgroundColor: hingeGap ? colors.bg : colors.separator,
        }}
      />
      <View style={{ flex: 1 }}>
        {paneTask ? (
          <TaskPaneContext value={pane}>
            <TaskDetailView key={taskKey(paneTask)} {...paneTask} />
          </TaskPaneContext>
        ) : (
          <View className="flex-1 items-center justify-center gap-3 px-10">
            <MaterialCommunityIcons name="checkbox-marked-circle-outline" size={48} color={colors.text3} />
            <Text className="text-sf-text-2 text-center text-base">
              Select a to-do to see its notes, checklist and dates.
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}
