import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Stack, router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Fragment, useMemo, useState } from 'react';
import { Platform, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { SlackImportItem } from '@/api/slack';
import {
  RowSeparator,
  SettingsGroup,
  SettingsRow,
  SettingsScreen,
  SettingsToggleRow,
} from '@/components/settings/settings-list';
import { useTheme } from '@/components/theme/context';
import { LoadingState } from '@/components/ui/loading';
import { NativeAlert } from '@/components/ui/native-alert';
import { ProgressOverlay } from '@/components/ui/progress-overlay';
import { SlackTile } from '@/features/slack/slack-icon';
import {
  SLACK_TASK_LIST_NAME,
  useImportSlackItems,
  useSlackCredentials,
  useSlackItems,
} from '@/features/slack/slack-import';
import { LOCAL_ACCOUNT_ID, LOCAL_ACCOUNT_NAME } from '@/features/tasks/local-tasks';
import { useTaskLists } from '@/features/tasks/queries';
import { formatRelativeDue } from '@/lib/format';
import { haptics } from '@/lib/haptics';
import { themedStackScreenOptions } from '@/lib/screen-options';
import { useSettingsStore } from '@/stores/settings-store';
import { useUiStore } from '@/stores/ui-store';
import { Text, View } from '@/tw';

const IOS = Platform.OS === 'ios';

/**
 * Pick Slack List items (and reminders, where Slack still serves them) and
 * turn them into tasks in the Slack list. Open items that were never
 * imported start selected; nothing is written until Import is tapped.
 */
export default function SlackImportScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const credentials = useSlackCredentials();
  const connected = credentials.data != null;
  const slackLists = useSettingsStore((s) => s.slackLists);
  const imported = useSettingsStore((s) => s.slackImported);
  const slackTaskListId = useSettingsStore((s) => s.slackTaskListId);
  const setSelectedListId = useUiStore((s) => s.setSelectedListId);
  const itemsQuery = useSlackItems(connected);
  const listsQuery = useTaskLists();
  const importItems = useImportSlackItems();

  const [includeDone, setIncludeDone] = useState(false);
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [doneLabel, setDoneLabel] = useState<string | null>(null);
  const [alert, setAlert] = useState<{ title: string; message: string } | null>(null);

  const importedSet = useMemo(() => new Set(imported), [imported]);
  const items = useMemo(() => itemsQuery.data?.items ?? [], [itemsQuery.data]);
  const visible = useMemo(
    () => items.filter((item) => includeDone || !item.done || importedSet.has(item.key)),
    [importedSet, includeDone, items],
  );

  // Until the user changes it, every open item that hasn't been imported yet is picked.
  const defaultSelection = useMemo(
    () => new Set(items.filter((item) => !item.done && !importedSet.has(item.key)).map((item) => item.key)),
    [importedSet, items],
  );
  const chosen = selected ?? defaultSelection;

  const lists = useMemo(() => listsQuery.data ?? [], [listsQuery.data]);
  const existingList = lists.find((list) => list.id === slackTaskListId && !list.read_only) ?? null;
  // Where a new Slack list could live: each synced account, and this device.
  const accounts = useMemo(() => {
    const seen = new Map<string, string>();
    for (const list of lists) {
      if (list.account_id && !list.read_only && !seen.has(list.account_id)) {
        seen.set(list.account_id, list.account_name ?? list.account_id);
      }
    }
    if (!seen.has(LOCAL_ACCOUNT_ID)) seen.set(LOCAL_ACCOUNT_ID, LOCAL_ACCOUNT_NAME);
    return [...seen].map(([id, name]) => ({ id, name }));
  }, [lists]);
  const chosenAccount = accountId ?? accounts[0]?.id ?? LOCAL_ACCOUNT_ID;

  const picked = visible.filter((item) => chosen.has(item.key));
  const count = picked.length;

  function toggle(item: SlackImportItem) {
    haptics.selection();
    setSelected((current) => {
      const next = new Set(current ?? defaultSelection);
      if (next.has(item.key)) next.delete(item.key);
      else next.add(item.key);
      return next;
    });
  }

  async function runImport() {
    if (count === 0) return;
    try {
      const result = await importItems.mutateAsync({
        items: picked,
        listId: existingList?.id ?? null,
        accountId: existingList ? undefined : chosenAccount,
      });
      if (result.failed.length > 0) {
        haptics.error();
        setSelected(new Set(picked.filter((item) => !result.imported.includes(item.key)).map((item) => item.key)));
        setAlert({
          title: result.imported.length > 0 ? 'Partly imported' : 'Import failed',
          message: `${result.imported.length > 0 ? `${result.imported.length} imported. ` : ''}These didn't save, and are still selected so you can retry:\n\n${result.failed
            .slice(0, 3)
            .map((item) => `${item.title}: ${item.message}`)
            .join('\n')}`,
        });
        return;
      }
      haptics.success();
      setSelectedListId(result.listId);
      setDoneLabel(`Imported ${count} task${count === 1 ? '' : 's'}`);
      setTimeout(() => router.dismissTo('/'), 900);
    } catch (error) {
      haptics.error();
      setAlert({ title: 'Import failed', message: error instanceof Error ? error.message : 'Please try again.' });
    }
  }

  const screenOptions = (
    <Stack.Screen options={{ ...themedStackScreenOptions(colors), headerShown: true, headerLargeTitle: false, title: 'Import from Slack' }} />
  );

  if (credentials.isLoading || (connected && itemsQuery.isLoading)) {
    return (
      <>
        {screenOptions}
        <LoadingState message="Loading Slack…" fullScreen />
      </>
    );
  }

  if (!connected || itemsQuery.data?.needsReconnect || slackLists.length === 0 && !itemsQuery.data?.remindersAvailable) {
    const reconnect = connected && itemsQuery.data?.needsReconnect;
    return (
      <View className="flex-1 items-center justify-center gap-3 px-10" style={{ backgroundColor: colors.bg }}>
        {screenOptions}
        <SlackTile size={72} />
        <Text style={{ fontSize: 20, fontWeight: '700', color: colors.text, textAlign: 'center' }}>
          {!connected ? 'Connect Slack first' : reconnect ? 'Slack needs a new token' : 'Add a Slack list'}
        </Text>
        <Text style={{ fontSize: 15, color: colors.text2, textAlign: 'center', lineHeight: 21 }}>
          {!connected
            ? 'Paste a token from your own Slack app, then add the lists you want to import from.'
            : reconnect
              ? 'Slack stopped accepting the saved token. Paste a fresh one in Settings.'
              : "Slack doesn't share which lists you have. Paste a list's link in Settings and its items show up here."}
        </Text>
        <Pressable
          onPress={() => router.push('/settings/slack')}
          accessibilityRole="button"
          style={({ pressed }) => ({
            marginTop: 8,
            height: 48,
            paddingHorizontal: 24,
            borderRadius: pressed ? 14 : 24,
            borderCurve: 'continuous',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.accent,
          })}>
          <Text style={{ color: colors.onAccent, fontSize: 16, fontWeight: '600' }}>Open Slack settings</Text>
        </Pressable>
      </View>
    );
  }

  // Group by where each item came from, keeping Slack's order.
  const groups = new Map<string, SlackImportItem[]>();
  for (const item of visible) {
    groups.set(item.sourceName, [...(groups.get(item.sourceName) ?? []), item]);
  }
  const warnings = itemsQuery.data?.warnings ?? [];

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {screenOptions}
      <SettingsScreen>
        {itemsQuery.isError ? (
          <SettingsGroup footer={<Text style={{ color: colors.danger }}>{itemsQuery.error.message}</Text>}>
            <SettingsRow icon="refresh" title="Try again" onPress={() => void itemsQuery.refetch()} />
          </SettingsGroup>
        ) : null}
        {warnings.length > 0 ? (
          <Text style={{ color: colors.danger, fontSize: 13, paddingHorizontal: 16 }}>{warnings.join('\n')}</Text>
        ) : null}

        <SettingsGroup
          title="Into"
          footer={
            existingList
              ? undefined
              : `A list called ${SLACK_TASK_LIST_NAME} is made on the account you pick. Later imports go into it too.`
          }>
          {existingList ? (
            <SettingsRow
              leading={<SlackTile />}
              title={existingList.name}
              subtitle={existingList.account_name}
            />
          ) : (
            accounts.map((account, index) => (
              <Fragment key={account.id}>
                {index > 0 ? <RowSeparator /> : null}
                <SettingsRow
                  icon={account.id === LOCAL_ACCOUNT_ID ? 'cellphone' : 'cloud-check-outline'}
                  title={`${SLACK_TASK_LIST_NAME} on ${account.name}`}
                  selected={account.id === chosenAccount}
                  onPress={() => {
                    haptics.selection();
                    setAccountId(account.id);
                  }}
                  trailing={
                    account.id === chosenAccount ? (
                      <MaterialCommunityIcons name="check" size={22} color={colors.accent} />
                    ) : undefined
                  }
                />
              </Fragment>
            ))
          )}
        </SettingsGroup>

        <SettingsGroup>
          <SettingsToggleRow
            icon="check-circle-outline"
            title={IOS ? 'Show Done Items' : 'Show done items'}
            value={includeDone}
            onValueChange={setIncludeDone}
          />
        </SettingsGroup>

        {visible.length === 0 ? (
          <Text style={{ fontSize: 15, color: colors.text2, textAlign: 'center', paddingVertical: 24 }}>
            Nothing open in your Slack lists.
          </Text>
        ) : null}

        {[...groups].map(([name, groupItems]) => (
          <SettingsGroup
            key={name}
            title={name}
            footer={name === 'Reminders' ? 'Slack is retiring its reminders API, so some reminders may be missing.' : undefined}>
            {groupItems.map((item, index) => (
              <Fragment key={item.key}>
                {index > 0 ? <RowSeparator /> : null}
                <SettingsRow
                  leading={<Check checked={chosen.has(item.key)} />}
                  title={`${item.parentKey ? '↳ ' : ''}${item.title}`}
                  subtitle={describe(item, importedSet.has(item.key))}
                  onPress={() => toggle(item)}
                />
              </Fragment>
            ))}
          </SettingsGroup>
        ))}
        <View style={{ height: 88 }} />
      </SettingsScreen>

      <View
        pointerEvents="box-none"
        style={{ position: 'absolute', left: 16, right: 16, bottom: insets.bottom + 16 }}>
        <Pressable
          onPress={runImport}
          disabled={importItems.isPending || count === 0}
          accessibilityRole="button"
          accessibilityLabel={`Import ${count} tasks`}
          android_ripple={{ color: colors.separator }}
          style={({ pressed }) => ({
            height: 56,
            borderRadius: pressed ? 16 : 28,
            borderCurve: 'continuous',
            overflow: 'hidden',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            opacity: count === 0 ? 0.5 : 1,
            backgroundColor: colors.accent,
            boxShadow: '0 6px 16px rgba(0,0,0,0.22)',
          })}>
          <MaterialCommunityIcons name="tray-arrow-down" size={22} color={colors.onAccent} />
          <Text style={{ color: colors.onAccent, fontSize: 17, fontWeight: '600' }}>
            {count === 0 ? 'Pick items to import' : `Import ${count} task${count === 1 ? '' : 's'}`}
          </Text>
        </Pressable>
      </View>

      <ProgressOverlay
        visible={importItems.isPending || doneLabel != null}
        state={doneLabel ? 'done' : 'working'}
        label={doneLabel ?? `Importing ${count} task${count === 1 ? '' : 's'}…`}
      />

      <NativeAlert
        visible={alert != null}
        title={alert?.title ?? ''}
        message={alert?.message ?? ''}
        onDismiss={() => setAlert(null)}
      />
    </View>
  );
}

function describe(item: SlackImportItem, alreadyImported: boolean): string | undefined {
  const parts: string[] = [];
  if (alreadyImported) parts.push('Already imported');
  if (item.done) parts.push('Done in Slack');
  if (item.dueAt) parts.push(formatRelativeDue(item.dueAt).label);
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

function Check({ checked }: { checked: boolean }) {
  const { colors } = useTheme();
  if (IOS) {
    return (
      <View style={{ width: 30, alignItems: 'center' }}>
        <SymbolView
          name={checked ? 'checkmark.circle.fill' : 'circle'}
          size={24}
          tintColor={checked ? colors.accent : colors.text3}
        />
      </View>
    );
  }
  return (
    <View style={{ width: 40, alignItems: 'center' }}>
      <MaterialCommunityIcons
        name={checked ? 'checkbox-marked' : 'checkbox-blank-outline'}
        size={24}
        color={checked ? colors.accent : colors.text2}
      />
    </View>
  );
}
