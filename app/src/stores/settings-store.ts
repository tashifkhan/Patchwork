import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { DEFAULT_AI_MODELS, type AiCustomProvider, type AiModelSelection, type AiProviderId } from '@/features/ai/ai-models';
import type { JiraIssueScope } from '@/api/jira';
import type { SlackListRef } from '@/api/slack';
import { normalizeReminderOffsets } from '@/lib/reminder-offsets';
import { assertSafeAiBaseUrl } from '@/lib/secure-url';
import { DEFAULT_FAB_SHAPE, DEFAULT_FAB_SIZE, type FabShapeId, type FabSizeId } from '@/components/ui/expressive-shape-types';
import type {
  GitHubIssueScope,
  GitHubIssueState,
  GitHubRepositorySelection,
} from '@/features/github/types';

export type ThemeMode = 'light' | 'dark' | 'system';

/** Preferences for the productivity, privacy and look extras. Set together with `setExtras`. */
export interface ExtraPreferences {
  /** Calendar grid and "next week" start on Monday instead of Sunday. */
  weekStartsMonday: boolean;
  pomodoroWorkMinutes: number;
  pomodoroBreakMinutes: number;
  /** Confetti when a list's last open to-do is done. */
  celebrations: boolean;
  /** Short sounds for completing, adding and deleting. */
  uiSounds: boolean;
  /** Ask for Face ID, fingerprint or the device passcode to open the app. */
  appLock: boolean;
  /** Seconds in the background before the lock comes back. 0 = immediately. */
  appLockDelaySeconds: number;
  /** A bundled or imported font id (see `@/lib/fonts`), or null for the system font. */
  fontFamily: string | null;
  /** Multiplies every text size. 0.85–1.3. */
  fontScale: number;
  /** Fonts imported from files (see `@/lib/fonts`). */
  customFonts: { id: string; name: string; uri: string }[];
  /** Daily nudges to empty your head into the brain dump. */
  brainDumpReminders: boolean;
  /** `HH:MM`, local time, one notification each. */
  brainDumpTimes: string[];
  /** Android floating navbar: a title under every tab, not only the selected one. */
  floatingTabLabels: boolean;
  /** Android floating navbar: blur what scrolls behind it (needs Android 12+). Off is a solid bar. */
  floatingTabFrosted: boolean;
  /** Show the Search tab. Off, Search opens from Settings. */
  searchTab: boolean;
  /** First-run intro finished or skipped. Installs from before it existed count as done. */
  onboarded: boolean;
  /** The Boards tab's "Bring in your Jira boards" card has been shown once; it doesn't come back. */
  jiraPromoSeen: boolean;
  /** Draw events from the phone's own calendars (Google, iCloud, Outlook...) in the Calendar view. */
  deviceEvents: boolean;
  /** Phone calendars the user hid from the Calendar view, by id. */
  hiddenEventCalendars: string[];
  /** iOS: show Apple Reminders lists as task lists, through EventKit. */
  appleReminders: boolean;
  /** Day calendar zoom: multiplies each platform's default hour height. Pinch the timeline to change it. */
  calendarZoom: number;
  /** Android: the outline of the floating AI button, an M3 Expressive shape picked in Appearance. */
  fabShape: FabShapeId;
  /** Android: M3 Expressive FAB size for the shaped buttons. */
  fabSize: FabSizeId;
  /** Standing instructions for the to-do assistant. The Jira assistant's are `assistantInstructions`. */
  todoAssistantInstructions: string;
  /** Standing instructions for the Deck board assistant. */
  deckAssistantInstructions: string;
}

export const DEFAULT_EXTRAS: ExtraPreferences = {
  weekStartsMonday: false,
  pomodoroWorkMinutes: 25,
  pomodoroBreakMinutes: 5,
  celebrations: true,
  uiSounds: false,
  appLock: false,
  appLockDelaySeconds: 30,
  fontFamily: null,
  fontScale: 1,
  customFonts: [],
  brainDumpReminders: false,
  brainDumpTimes: ['08:30', '21:30'],
  floatingTabLabels: false,
  floatingTabFrosted: true,
  searchTab: true,
  onboarded: false,
  jiraPromoSeen: false,
  deviceEvents: false,
  hiddenEventCalendars: [],
  appleReminders: false,
  calendarZoom: 1,
  fabShape: DEFAULT_FAB_SHAPE,
  fabSize: DEFAULT_FAB_SIZE,
  todoAssistantInstructions: '',
  deckAssistantInstructions: '',
};
export type { GitHubIssueScope, GitHubIssueState } from '@/features/github/types';

interface SettingsState extends ExtraPreferences {
  setExtras: (partial: Partial<ExtraPreferences>) => void;

  themeMode: ThemeMode;
  /** Android only: derive the palette from the device wallpaper (Material You). */
  dynamicColor: boolean;
  /** Custom accent color. On iOS overrides the system blue; on Android seeds the palette when dynamicColor is off. */
  accentColor: string | null;
  /** Fixed curated palette id (Paisa-style). Null = default/system accent. */
  colorPalette: string | null;
  /** Pure-black (AMOLED) surfaces in dark mode. */
  pureBlack: boolean;
  /** Stronger text and outline contrast. */
  highContrast: boolean;
  /**
   * Android only: use the floating pill navbar instead of the
   * edge-to-edge Material 3 bottom navigation.
   */
  floatingTabBar: boolean;
  /**
   * Android only, Material bottom navigation: label every destination
   * instead of only the selected one.
   */
  tabBarLabels: boolean;
  /** Show the Boards tab (Deck and Jira). Off hides it for people who only use Tasks. */
  boardsTab: boolean;
  /** Master switch for all touch feedback (see `@/lib/haptics`). */
  hapticsEnabled: boolean;
  notificationsEnabled: boolean;
  /**
   * Minutes before the due time to remind, one notification each (0 = at
   * the due time). Used for tasks that set no reminder of their own.
   */
  defaultReminderOffsets: number[];
  aiDefaultListId: string | null;
  aiModelSelections: AiModelSelection[];
  aiBaseUrlOverrides: Partial<Record<AiProviderId, string>>;
  aiCustomProviders: AiCustomProvider[];
  hydrated: boolean;
  githubRepositories: GitHubRepositorySelection[];
  /** Private-mode issue filter (assigned / created / mentioned / all). */
  githubIssueScope: GitHubIssueScope;
  /** Open / closed / all issues. */
  githubIssueState: GitHubIssueState;
  /** Starred boards (refs like `deck:12`, `jira:3`), shown first. */
  favoriteBoards: string[];
  /** Which Jira issues boards show: assigned to me, reported by me, or either. */
  jiraIssueScope: JiraIssueScope;
  /** Per Jira board ref: the sprint or backlog last shown (see `jiraViewKey`). */
  jiraBoardViews: Record<string, string>;
  setJiraBoardView: (ref: string, viewKey: string) => void;
  setJiraIssueScope: (scope: JiraIssueScope) => void;
  /** Standing instructions sent with every Jira assistant request. */
  assistantInstructions: string;
  setAssistantInstructions: (value: string) => void;
  /** Slack Lists followed for import, added by pasting their links. */
  slackLists: SlackListRef[];
  /** The Patchwork task list Slack imports go into. It shows the Slack logo. */
  slackTaskListId: string | null;
  /** Keys of Slack items already imported (see `SlackImportItem.key`), newest last. */
  slackImported: string[];
  addSlackList: (list: SlackListRef) => void;
  removeSlackList: (listId: string) => void;
  setSlackTaskListId: (listId: string | null) => void;
  markSlackImported: (keys: string[]) => void;
  /** Most recently opened boards, newest first. */
  recentBoards: string[];
  toggleFavoriteBoard: (ref: string) => void;
  markBoardViewed: (ref: string) => void;

  setThemeMode: (mode: ThemeMode) => void;
  setDynamicColor: (enabled: boolean) => void;
  setAccentColor: (color: string | null) => void;
  setColorPalette: (paletteId: string | null) => void;
  setPureBlack: (enabled: boolean) => void;
  setHighContrast: (enabled: boolean) => void;
  setFloatingTabBar: (enabled: boolean) => void;
  setTabBarLabels: (enabled: boolean) => void;
  setBoardsTab: (enabled: boolean) => void;
  setHapticsEnabled: (enabled: boolean) => void;
  setNotificationsEnabled: (enabled: boolean) => void;
  setDefaultReminderOffsets: (offsets: number[]) => void;
  setAiDefaultListId: (listId: string | null) => void;
  setAiModelSelections: (selections: AiModelSelection[]) => void;
  setAiBaseUrlOverride: (providerId: AiProviderId, baseUrl: string) => void;
  upsertAiCustomProvider: (provider: AiCustomProvider) => void;
  removeAiCustomProvider: (providerId: string) => void;
  setGitHubRepositories: (repositories: GitHubRepositorySelection[]) => void;
  setGitHubIssueScope: (scope: GitHubIssueScope) => void;
  setGitHubIssueState: (state: GitHubIssueState) => void;
}

function pickExtras(state: Partial<ExtraPreferences>): ExtraPreferences {
  const picked = { ...DEFAULT_EXTRAS };
  for (const key of Object.keys(DEFAULT_EXTRAS) as (keyof ExtraPreferences)[]) {
    if (state[key] !== undefined) (picked as Record<string, unknown>)[key] = state[key];
  }
  return picked;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      ...DEFAULT_EXTRAS,
      setExtras: (partial) => set(partial),

      themeMode: 'system',
      dynamicColor: true,
      accentColor: null,
      colorPalette: null,
      pureBlack: false,
      highContrast: false,
      floatingTabBar: false,
      tabBarLabels: false,
      boardsTab: true,
      hapticsEnabled: true,
      notificationsEnabled: true,
      defaultReminderOffsets: [0],
      aiDefaultListId: null,
      aiModelSelections: DEFAULT_AI_MODELS,
      aiBaseUrlOverrides: {},
      aiCustomProviders: [],
      hydrated: false,
      githubRepositories: [],
      githubIssueScope: 'assigned',
      githubIssueState: 'all',
      favoriteBoards: [],
      recentBoards: [],
      jiraIssueScope: 'assigned',
      jiraBoardViews: {},
      assistantInstructions: '',
      setAssistantInstructions: (assistantInstructions) => set({ assistantInstructions }),
      slackLists: [],
      slackTaskListId: null,
      slackImported: [],
      addSlackList: (list) =>
        set((state) => ({ slackLists: [...state.slackLists.filter((entry) => entry.id !== list.id), list] })),
      removeSlackList: (listId) =>
        set((state) => ({ slackLists: state.slackLists.filter((entry) => entry.id !== listId) })),
      setSlackTaskListId: (slackTaskListId) => set({ slackTaskListId }),
      // Capped so the persisted settings stay small.
      markSlackImported: (keys) =>
        set((state) => ({
          slackImported: [...state.slackImported.filter((key) => !keys.includes(key)), ...keys].slice(-2000),
        })),
      setJiraBoardView: (ref, viewKey) =>
        set((state) => ({ jiraBoardViews: { ...state.jiraBoardViews, [ref]: viewKey } })),
      setJiraIssueScope: (jiraIssueScope) => set({ jiraIssueScope }),
      toggleFavoriteBoard: (ref) =>
        set((state) => ({
          favoriteBoards: state.favoriteBoards.includes(ref)
            ? state.favoriteBoards.filter((entry) => entry !== ref)
            : [...state.favoriteBoards, ref],
        })),
      markBoardViewed: (ref) =>
        set((state) => ({
          recentBoards: [ref, ...state.recentBoards.filter((entry) => entry !== ref)].slice(0, 5),
        })),
      setThemeMode: (themeMode) => set({ themeMode }),
      setDynamicColor: (dynamicColor) => set({ dynamicColor }),
      setAccentColor: (accentColor) => set({ accentColor, colorPalette: null }),
      setColorPalette: (colorPalette) =>
        set({
          colorPalette,
          // Picking a named palette turns off free-form accent and (on Android) dynamic wallpaper.
          accentColor: null,
          ...(colorPalette ? { dynamicColor: false } : {}),
        }),
      setPureBlack: (pureBlack) => set({ pureBlack }),
      setHighContrast: (highContrast) => set({ highContrast }),
      setFloatingTabBar: (floatingTabBar) => set({ floatingTabBar }),
      setTabBarLabels: (tabBarLabels) => set({ tabBarLabels }),
      setBoardsTab: (boardsTab) => set({ boardsTab }),
      setHapticsEnabled: (hapticsEnabled) => set({ hapticsEnabled }),
      setNotificationsEnabled: (notificationsEnabled) => set({ notificationsEnabled }),
      setDefaultReminderOffsets: (offsets) => set({ defaultReminderOffsets: normalizeReminderOffsets(offsets) }),
      setAiDefaultListId: (aiDefaultListId) => set({ aiDefaultListId }),
      setAiModelSelections: (aiModelSelections) => set({ aiModelSelections }),
      // Store raw while typing; ai.native.ts validates before sending API keys.
      setAiBaseUrlOverride: (providerId, baseUrl) =>
        set((state) => ({
          aiBaseUrlOverrides: { ...state.aiBaseUrlOverrides, [providerId]: baseUrl.trim() },
        })),
      upsertAiCustomProvider: (provider) =>
        set((state) => {
          const safeProvider = {
            ...provider,
            name: provider.name.trim(),
            baseUrl: assertSafeAiBaseUrl(provider.baseUrl),
          };
          const existing = state.aiCustomProviders.findIndex((entry) => entry.id === safeProvider.id);
          const next = [...state.aiCustomProviders];
          if (existing >= 0) next[existing] = safeProvider;
          else next.push(safeProvider);
          return { aiCustomProviders: next };
        }),
      removeAiCustomProvider: (providerId) =>
        set((state) => ({
          aiCustomProviders: state.aiCustomProviders.filter((entry) => entry.id !== providerId),
          aiModelSelections: state.aiModelSelections.filter((selection) => selection.providerId !== providerId),
        })),
      setGitHubRepositories: (githubRepositories) => set({ githubRepositories }),
      setGitHubIssueScope: (githubIssueScope) => set({ githubIssueScope }),
      setGitHubIssueState: (githubIssueState) => set({ githubIssueState }),
    }),
    {
      name: 'patchwork-settings',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({

        themeMode,
        dynamicColor,
        accentColor,
        colorPalette,
        pureBlack,
        highContrast,
        floatingTabBar,
        tabBarLabels,
        boardsTab,
        hapticsEnabled,
        notificationsEnabled,
        defaultReminderOffsets,
        aiDefaultListId,
        aiModelSelections,
        aiBaseUrlOverrides,
        aiCustomProviders,
        githubRepositories,
        githubIssueScope,
        githubIssueState,
        favoriteBoards,
        recentBoards,
        jiraIssueScope,
        jiraBoardViews,
        assistantInstructions,
        slackLists,
        slackTaskListId,
        slackImported,
        ...rest
      }) => ({
        ...pickExtras(rest),

        themeMode,
        dynamicColor,
        accentColor,
        colorPalette,
        pureBlack,
        highContrast,
        floatingTabBar,
        tabBarLabels,
        boardsTab,
        hapticsEnabled,
        notificationsEnabled,
        defaultReminderOffsets,
        aiDefaultListId,
        aiModelSelections,
        aiBaseUrlOverrides,
        aiCustomProviders,
        githubRepositories,
        githubIssueScope,
        githubIssueState,
        favoriteBoards,
        recentBoards,
        jiraIssueScope,
        jiraBoardViews,
        assistantInstructions,
        slackLists,
        slackTaskListId,
        slackImported,
      }),
      version: 4,
      migrate: (persistedState, version) => {
        const persisted = (persistedState ?? {}) as Record<string, unknown>;
        if (version < 2 && !Array.isArray(persisted.githubRepositories)) {
          const oldRepos = Array.isArray(persisted.githubRepos)
            ? persisted.githubRepos.filter((value): value is string => typeof value === 'string')
            : [];
          persisted.githubRepositories = oldRepos.map((fullName) => ({
            id: null,
            fullName,
          }));
        }
        // v3: one lead time became a list of reminders.
        if (version < 3 && !Array.isArray(persisted.defaultReminderOffsets)) {
          const minutes = typeof persisted.defaultReminderMinutes === 'number' ? persisted.defaultReminderMinutes : 0;
          persisted.defaultReminderOffsets = [Math.max(0, minutes)];
        }
        // Anyone with saved settings already knows the app; only fresh installs see the intro.
        if (version < 4 && persisted.onboarded === undefined) persisted.onboarded = true;
        delete persisted.defaultReminderMinutes;
        delete persisted.githubRepos;
        delete persisted.githubConnected;
        delete persisted.githubMode;
        return persisted as unknown as SettingsState;
      },
      onRehydrateStorage: () => () => {
        useSettingsStore.setState({ hydrated: true });
      },
    }
  )
);

/** Which assistant a set of custom instructions belongs to. */
export type AssistantScope = 'todos' | 'jira' | 'deck';

/** One assistant's custom instructions, and a setter. */
export function useAssistantInstructions(scope: AssistantScope): [string, (value: string) => void] {
  const value = useSettingsStore((state) =>
    scope === 'todos' ? state.todoAssistantInstructions : scope === 'deck' ? state.deckAssistantInstructions : state.assistantInstructions
  );
  const setExtras = useSettingsStore((state) => state.setExtras);
  const setJira = useSettingsStore((state) => state.setAssistantInstructions);
  const set = (next: string) => {
    if (scope === 'todos') setExtras({ todoAssistantInstructions: next });
    else if (scope === 'deck') setExtras({ deckAssistantInstructions: next });
    else setJira(next);
  };
  return [value, set];
}
