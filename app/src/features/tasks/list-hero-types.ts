import type { TaskList } from '@/api/types';
import type { GitHubRepositorySelection } from '@/features/github/types';

/** `slack` is the list Slack imports go into; it shows the Slack logo. */
export type ListHeroKind = 'all' | 'list' | 'repo' | 'slack';

export interface ListHeroMenu {
  lists: TaskList[];
  repos: GitHubRepositorySelection[];
  selectedListId: string | null;
  onSelect: (listId: string | null) => void;
  onCreate: () => void;
  /** Only offered when a list (not All Tasks or a repo) is selected. */
  onEdit: (() => void) | null;
  /** Opens the Slack import screen. Hidden when absent. */
  onImportSlack?: () => void;
}

export interface ListHeroProps {
  title: string;
  subtitle: string;
  kind?: ListHeroKind;
  /** Opens My lists, the full switcher with counts. */
  onPress: () => void;
  /** iOS: the lists for the native pull-down menu. Without it, a tap opens My lists. */
  menu?: ListHeroMenu;
  /** Shows the Offline chip after the subtitle; tapping it calls this. */
  onOfflinePress?: () => void;
  /** Shows the Syncing chip: the list is the last sync and a fresh one is loading. */
  syncing?: boolean;
}
