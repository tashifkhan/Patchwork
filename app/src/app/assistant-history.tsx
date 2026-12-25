import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Stack, router, useLocalSearchParams, type Href } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable } from 'react-native';

import { AssistantMark } from '@/components/assistant/assistant-mark';
import { useTheme } from '@/components/theme/context';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { NativeAlert } from '@/components/ui/native-alert';
import { SheetSurface } from '@/components/ui/sheet-surface';
import { ToggleChip } from '@/components/ui/toggle-chip';
import type { ConversationSummary } from '@/features/assistant/history';
import { forget, loadHistory, openChat, useAssistantStore } from '@/features/assistant/runs';
import type { IconName } from '@/features/assistant/types';
import { haptics } from '@/lib/haptics';
import type { AssistantScope } from '@/stores/settings-store';
import { Text, View } from '@/tw';

const SCOPES: Record<AssistantScope, { label: string; icon: IconName }> = {
  todos: { label: 'To-dos', icon: 'format-list-checks' },
  jira: { label: 'Jira', icon: 'jira' },
  deck: { label: 'Deck', icon: 'view-column-outline' },
};

const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

function dayLabel(time: number) {
  const day = new Date(time).toDateString();
  if (day === new Date().toDateString()) return 'Today';
  if (day === new Date(Date.now() - 86_400_000).toDateString()) return 'Yesterday';
  return dayFormat.format(time);
}

function outcome(entry: ConversationSummary) {
  const parts = [
    entry.applied ? `${entry.applied} applied` : '',
    entry.failed ? `${entry.failed} failed` : '',
    entry.waiting ? `${entry.waiting} not applied` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : entry.reply;
}

type Row = { kind: 'day'; id: string; label: string } | { kind: 'chat'; id: string; entry: ConversationSummary };

/**
 * Everything the assistants did, for every assistant, newest first. Kept on
 * this device. Tap one to read it or carry on where it stopped.
 */
export default function AssistantHistoryScreen() {
  const { colors } = useTheme();
  const { key } = useLocalSearchParams<{ key?: string }>();
  const history = useAssistantStore((state) => state.history);
  const conversations = useAssistantStore((state) => state.conversations);
  const [scope, setScope] = useState<AssistantScope | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConversationSummary | 'all' | null>(null);

  useEffect(() => {
    loadHistory().catch(() => setFailed("Couldn't read the history from this device. Close this and try again."));
  }, []);

  const scopes = useMemo(() => (Object.keys(SCOPES) as AssistantScope[]).filter((id) => history?.some((entry) => entry.scope === id)), [history]);
  const rows = useMemo(() => {
    const list: Row[] = [];
    let day = '';
    for (const entry of history ?? []) {
      if (scope && entry.scope !== scope) continue;
      const label = dayLabel(entry.updatedAt);
      if (label !== day) list.push({ kind: 'day', id: `day-${label}`, label });
      day = label;
      list.push({ kind: 'chat', id: entry.id, entry });
    }
    return list;
  }, [history, scope]);

  async function open(entry: ConversationSummary) {
    haptics.tap();
    if (!(await openChat(entry))) {
      setFailed('That conversation is no longer on this device.');
      return;
    }
    router.back();
    // The chat under this sheet switches by itself. Any other one has to be opened.
    if (entry.key !== key) router.navigate(entry.href as Href);
  }

  return (
    <SheetSurface title="Assistant history" subtitle="Kept on this device only">
      <Stack.Screen options={{ title: 'Assistant history' }} />
      <FlatList
        data={rows}
        keyExtractor={(row) => row.id}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 32, flexGrow: 1 }}
        ListHeaderComponent={
          scopes.length > 1 ? (
            <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 4, paddingBottom: 4 }}>
              <ToggleChip label="All" selected={scope == null} onPress={() => setScope(null)} />
              {scopes.map((id) => (
                <ToggleChip key={id} label={SCOPES[id].label} selected={scope === id} onPress={() => setScope(scope === id ? null : id)} />
              ))}
            </View>
          ) : null
        }
        ListEmptyComponent={
          history ? <EmptyState icon="history" title="Nothing yet" subtitle="What you ask the assistants, and every change they make, is listed here." /> : null
        }
        ListFooterComponent={
          rows.length ? (
            <View style={{ paddingTop: 20, paddingHorizontal: 4 }}>
              <Button label="Clear history" variant="outlined" onPress={() => setConfirm('all')} />
            </View>
          ) : null
        }
        renderItem={({ item }) =>
          item.kind === 'day' ? (
            <Text accessibilityRole="header" style={{ fontSize: 14, fontWeight: '600', color: colors.accent, paddingHorizontal: 8, paddingTop: 16, paddingBottom: 6 }}>
              {item.label}
            </Text>
          ) : (
            <HistoryRow entry={item.entry} working={(conversations[item.id]?.phase ?? 'idle') !== 'idle'} onOpen={() => void open(item.entry)} onDelete={() => setConfirm(item.entry)} />
          )
        }
      />
      <NativeAlert
        visible={confirm != null}
        title={confirm === 'all' ? 'Clear the history?' : 'Delete this conversation?'}
        message={confirm === 'all' ? 'Every conversation is deleted from this device. Changes the assistants already made stay.' : 'Changes it already made stay.'}
        confirmLabel={confirm === 'all' ? 'Clear' : 'Delete'}
        dismissLabel="Cancel"
        onDismiss={() => setConfirm(null)}
        onConfirm={() => {
          const target = confirm;
          setConfirm(null);
          forget((entry) => target === 'all' || entry.id === target?.id).catch(() => setFailed("Couldn't delete that. Try again."));
        }}
      />
      <NativeAlert visible={failed != null} title="Assistant history" message={failed ?? ''} onDismiss={() => setFailed(null)} />
    </SheetSurface>
  );
}

function HistoryRow({ entry, working, onOpen, onDelete }: { entry: ConversationSummary; working: boolean; onOpen: () => void; onDelete: () => void }) {
  const { colors } = useTheme();
  const where = entry.scope === 'todos' ? '' : `${entry.subtitle} · `;
  return (
    <Pressable
      onPress={onOpen}
      onLongPress={onDelete}
      accessibilityRole="button"
      accessibilityLabel={`${entry.request}. ${working ? 'Working' : outcome(entry)}`}
      android_ripple={{ color: colors.separator }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: 12, paddingVertical: 10, borderRadius: 20, overflow: 'hidden' }}>
      <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryContainer }}>
        {working ? (
          <AssistantMark size={20} working color={colors.onPrimaryContainer} />
        ) : (
          <MaterialCommunityIcons name={SCOPES[entry.scope].icon} size={20} color={colors.onPrimaryContainer} />
        )}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 22, fontWeight: '500', color: colors.text }}>
          {entry.request}
        </Text>
        <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 18, color: working ? colors.accent : entry.failed ? colors.danger : colors.text2 }}>
          {working ? 'Working…' : outcome(entry)}
        </Text>
        <Text numberOfLines={1} style={{ fontSize: 12, lineHeight: 16, color: colors.text3 }}>
          {`${where}${timeFormat.format(entry.updatedAt)}`}
        </Text>
      </View>
      <Pressable onPress={onDelete} hitSlop={4} accessibilityRole="button" accessibilityLabel={`Delete ${entry.request}`} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
        <MaterialCommunityIcons name="trash-can-outline" size={20} color={colors.text3} />
      </Pressable>
    </Pressable>
  );
}
