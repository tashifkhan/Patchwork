import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Stack, router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Fragment, useState } from 'react';
import { Linking, Platform, Pressable } from 'react-native';

import { SLACK_NEW_APP_URL, fetchSlackListInfo, parseSlackListRef } from '@/api/slack';
import {
  RowSeparator,
  SETTINGS_IOS,
  SettingsActionRow,
  SettingsGroup,
  SettingsLinkRow,
  SettingsRow,
  SettingsScreen,
  SettingsTextField,
} from '@/components/settings/settings-list';
import { useTheme } from '@/components/theme/context';
import { LoadingState } from '@/components/ui/loading';
import { NativeAlert } from '@/components/ui/native-alert';
import { SlackTile } from '@/features/slack/slack-icon';
import { useConnectSlack, useDisconnectSlack, useSlackCredentials } from '@/features/slack/slack-import';
import { haptics } from '@/lib/haptics';
import { useSettingsStore } from '@/stores/settings-store';
import { Text, View } from '@/tw';

/**
 * Slack, connected with a user token from the person's own Slack app.
 * Disconnected, the page is a three-step setup. Connected, it shows the
 * workspace, the Slack Lists followed for import, and the import entry.
 */
export default function SlackSettingsScreen() {
  const { colors } = useTheme();
  const credentials = useSlackCredentials();
  const connect = useConnectSlack();
  const disconnect = useDisconnectSlack();
  const lists = useSettingsStore((s) => s.slackLists);
  const addList = useSettingsStore((s) => s.addSlackList);
  const removeList = useSettingsStore((s) => s.removeSlackList);

  const [token, setToken] = useState('');
  const [reconnecting, setReconnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState('');
  const [adding, setAdding] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  const creds = credentials.data ?? null;
  const connected = creds != null;
  const showForm = !connected || reconnecting;

  async function submit() {
    if (Platform.OS === 'web') {
      setError('Slack works in the iOS and Android apps. Slack blocks these requests from browsers.');
      return;
    }
    setError(null);
    try {
      await connect.mutateAsync(token);
      haptics.success();
      setToken('');
      setReconnecting(false);
    } catch (cause) {
      haptics.error();
      setError(cause instanceof Error ? cause.message : 'Could not connect to Slack.');
    }
  }

  async function submitList() {
    if (!creds) return;
    const ref = parseSlackListRef(link);
    if (!ref) {
      setListError("That doesn't look like a Slack list link. In Slack, open the list and copy its link.");
      return;
    }
    setAdding(true);
    setListError(null);
    try {
      addList(await fetchSlackListInfo(creds.token, ref));
      haptics.success();
      setLink('');
    } catch (cause) {
      haptics.error();
      setListError(cause instanceof Error ? cause.message : 'Could not read that list.');
    } finally {
      setAdding(false);
    }
  }

  if (credentials.isLoading) {
    return <LoadingState message="Checking Slack…" fullScreen />;
  }

  return (
    <>
      <Stack.Screen options={{ title: 'Slack', headerLargeTitle: false }} />
      <SettingsScreen>
        <View className="items-center gap-3" style={{ paddingTop: 8 }}>
          <SlackTile size={72} />
          <Text style={{ fontSize: 22, fontWeight: '700', color: colors.text }}>
            {creds ? creds.teamName : 'Slack'}
          </Text>
          <Text
            style={{ fontSize: 15, lineHeight: 21, color: colors.text2, textAlign: 'center', maxWidth: 320 }}>
            {connected
              ? 'Pick items from your Slack Lists and turn them into tasks. They go into a list called Slack.'
              : 'Import the items in your Slack Lists as Patchwork tasks. The token stays encrypted on this device.'}
          </Text>
        </View>

        {creds ? (
          <>
            <SettingsGroup title="Workspace">
              <SettingsRow
                leading={<SlackTile />}
                title={creds.teamName}
                subtitle={`${creds.userName ? `@${creds.userName} · ` : ''}${creds.teamUrl.replace(/^https:\/\//, '').replace(/\/$/, '')}`}
                onPress={() => {
                  haptics.tap();
                  setError(null);
                  setReconnecting(true);
                }}
              />
            </SettingsGroup>

            <SettingsGroup>
              <SettingsRow
                leading={<SlackTile />}
                title="Import from Slack"
                subtitle={SETTINGS_IOS ? undefined : 'Choose items to turn into tasks'}
                showChevron
                onPress={() => router.push('/slack-import')}
              />
            </SettingsGroup>

            <SettingsGroup
              title={SETTINGS_IOS ? 'Slack Lists' : 'Slack lists'}
              footer={
                listError ? (
                  <Text style={{ color: colors.danger }}>{listError}</Text>
                ) : (
                  "Slack doesn't share which lists you have, so add each one by its link. In Slack, open the list and copy its link from the ⋯ menu."
                )
              }>
              {lists.map((list) => (
                <Fragment key={list.id}>
                  <SettingsRow
                    icon="format-list-checks"
                    title={list.name}
                    subtitle={list.id}
                    trailing={<RemoveButton label={`Remove ${list.name}`} onPress={() => removeList(list.id)} />}
                  />
                  <RowSeparator />
                </Fragment>
              ))}
              <SettingsTextField
                label={SETTINGS_IOS ? 'List Link' : 'List link'}
                icon="link-variant"
                value={link}
                onChangeText={(value) => {
                  setLink(value);
                  if (listError) setListError(null);
                }}
                onSubmitEditing={submitList}
                placeholder="https://acme.slack.com/lists/…"
                autoCapitalize="none"
                keyboardType="url"
                returnKeyType="done"
              />
              <RowSeparator />
              <SettingsActionRow
                title={adding ? 'Checking…' : 'Add list'}
                variant="tonal"
                androidIcon="plus"
                onPress={submitList}
                disabled={!link.trim()}
                loading={adding}
              />
            </SettingsGroup>
          </>
        ) : null}

        {showForm ? (
          <>
            {SETTINGS_IOS ? (
              <Stack.Toolbar placement="right">
                <Stack.Toolbar.Button
                  variant="done"
                  disabled={!token.trim() || connect.isPending}
                  accessibilityLabel="Connect Slack"
                  onPress={submit}>
                  Connect
                </Stack.Toolbar.Button>
              </Stack.Toolbar>
            ) : null}
            <SettingsGroup title={SETTINGS_IOS ? 'Set Up' : 'Connect in three steps'}>
              <SettingsRow
                leading={<NumberTile n={1} />}
                title="Create the Patchwork app"
                subtitle="Opens Slack with the app filled in. Pick your workspace and tap Create."
                onPress={() => Linking.openURL(SLACK_NEW_APP_URL)}
                trailing={
                  SETTINGS_IOS ? (
                    <SymbolView name="arrow.up.right" size={14} weight="semibold" tintColor={colors.text3} />
                  ) : (
                    <MaterialCommunityIcons name="open-in-new" size={20} color={colors.text2} />
                  )
                }
              />
              <RowSeparator />
              <SettingsRow
                leading={<NumberTile n={2} />}
                title="Install it to your workspace"
                subtitle="Under OAuth & Permissions, tap Install, then copy the User OAuth Token. It starts with xoxp-."
              />
              <RowSeparator />
              <SettingsRow leading={<NumberTile n={3} />} title="Paste the token below" />
            </SettingsGroup>

            <SettingsGroup
              title={SETTINGS_IOS ? 'Token' : 'User token'}
              footer={
                error ? (
                  <Text style={{ color: colors.danger }}>{error}</Text>
                ) : connect.isPending ? (
                  'Checking with Slack…'
                ) : (
                  'Patchwork only reads from Slack. Stored encrypted on this device.'
                )
              }>
              <SettingsTextField
                label={SETTINGS_IOS ? 'User Token' : 'User token'}
                icon="key-variant"
                value={token}
                onChangeText={(value) => {
                  setToken(value);
                  if (error) setError(null);
                }}
                onSubmitEditing={submit}
                placeholder="xoxp-…"
                secureTextEntry
                autoCapitalize="none"
                returnKeyType="go"
                mono
              />
              {SETTINGS_IOS ? null : (
                <>
                  <RowSeparator />
                  <SettingsActionRow
                    title={connect.isPending ? 'Checking…' : 'Connect'}
                    variant="filled"
                    androidIcon="slack"
                    onPress={submit}
                    disabled={!token.trim()}
                    loading={connect.isPending}
                  />
                </>
              )}
              {connected ? (
                <>
                  <RowSeparator />
                  <SettingsActionRow
                    title="Cancel"
                    onPress={() => {
                      setReconnecting(false);
                      setError(null);
                      setToken('');
                    }}
                  />
                </>
              ) : null}
            </SettingsGroup>
            {SETTINGS_IOS ? (
              <SettingsGroup>
                <SettingsLinkRow title="Open Slack Apps" onPress={() => Linking.openURL('https://api.slack.com/apps')} />
              </SettingsGroup>
            ) : null}
          </>
        ) : null}

        {connected ? (
          <SettingsGroup>
            <SettingsRow icon="logout" title="Disconnect" danger onPress={() => setConfirmDisconnect(true)} />
          </SettingsGroup>
        ) : null}
      </SettingsScreen>

      <NativeAlert
        visible={confirmDisconnect}
        title="Disconnect Slack?"
        message="The token is removed from this device. Tasks you already imported stay where they are."
        confirmLabel="Disconnect"
        dismissLabel="Cancel"
        onDismiss={() => setConfirmDisconnect(false)}
        onConfirm={() => {
          setConfirmDisconnect(false);
          disconnect.mutate();
        }}
      />
    </>
  );
}

function RemoveButton({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
      {SETTINGS_IOS ? (
        <SymbolView name="xmark.circle.fill" size={20} tintColor={colors.text3} />
      ) : (
        <MaterialCommunityIcons name="close" size={20} color={colors.text2} />
      )}
    </Pressable>
  );
}

function NumberTile({ n }: { n: number }) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        width: SETTINGS_IOS ? 30 : 40,
        height: SETTINGS_IOS ? 30 : 40,
        borderRadius: SETTINGS_IOS ? 7 : 20,
        borderCurve: 'continuous',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: SETTINGS_IOS ? colors.accent : colors.primaryContainer,
      }}>
      <Text
        style={{
          color: SETTINGS_IOS ? colors.onAccent : colors.onPrimaryContainer,
          fontSize: 15,
          fontWeight: '700',
        }}>
        {n}
      </Text>
    </View>
  );
}
