// Shared, platform-agnostic credential types. The runtime implementations live
// in credentials.native.ts / credentials.web.ts / credentials.ts (Metro picks
// one per platform); types are erased at build time so they belong in one place.

/** CalDAV server flavor — affects URL hints and the DAV path we build. */
export type ServerType =
  | 'nextcloud'
  | 'owncloud'
  | 'tasksorg'
  | 'opentasks'
  | 'fastmail'
  | 'posteo'
  | 'radicale'
  | 'baikal'
  | 'sabredav'
  | 'mailbox'
  | 'openxchange'
  | 'synology'
  | 'other'
  | 'unknown';

export interface CalDavAccount {
  id: string;
  displayName: string;
  /** Server root, e.g. https://cloud.example.com (no trailing slash). */
  baseUrl: string;
  username: string;
  appPassword: string;
  serverType: ServerType;
  /**
   * Where the server keeps this user's calendars, found by CalDAV discovery
   * (RFC 6764) when the URL isn't a Nextcloud-style path. iCloud answers on
   * caldav.icloud.com but keeps calendars on a per-user host, so requests go
   * to this URL's origin instead of `baseUrl`'s.
   */
  calendarHome?: string;
}

/** Back-compat alias for the single-account shape some callers still import. */
export type NextcloudCredentials = Pick<CalDavAccount, 'baseUrl' | 'username' | 'appPassword'>;

/** GitHub authentication credentials stored in secure storage. */
export type GitHubCredentials =
  import('@/features/github/types').GitHubCredentialsV2;

/** The Jira Cloud user a token belongs to. */
export interface JiraAccount {
  accountId: string;
  displayName: string;
  emailAddress?: string;
  avatarUrl?: string;
}

/**
 * Jira Cloud credentials: the site plus an Atlassian API token, sent as HTTP
 * Basic auth (email:token). Stored only in secure storage on this device.
 */
export interface JiraCredentials {
  schemaVersion: 1;
  /** Storage id (site + account id); set whenever credentials are read back. */
  id: string;
  /** Site root, e.g. https://acme.atlassian.net (no trailing slash). */
  site: string;
  email: string;
  apiToken: string;
  account: JiraAccount;
  validatedAt: string;
}

/**
 * A Slack user token (xoxp-) from the person's own Slack app, plus the
 * workspace it belongs to. One workspace at a time. Stored only in secure
 * storage on this device.
 */
export interface SlackCredentials {
  schemaVersion: 1;
  token: string;
  teamId: string;
  teamName: string;
  /** Workspace root, e.g. https://acme.slack.com/ */
  teamUrl: string;
  userId: string;
  userName: string;
  validatedAt: string;
}
