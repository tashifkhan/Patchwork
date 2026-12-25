import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router, useSegments, type Href } from 'expo-router';
import { Platform, Pressable, useWindowDimensions } from 'react-native';
import { useKeyboardState } from 'react-native-keyboard-controller';
import Animated, { FadeInDown, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AssistantMark } from '@/components/assistant/assistant-mark';
import { useTheme } from '@/components/theme/context';
import { useLiquidGlass, GlassSurface } from '@/components/ui/glass-surface';
import { useToastStore } from '@/components/ui/toast';
import { describeLookup } from '@/features/assistant/engine';
import { dismiss, openChat, useDockedChats } from '@/features/assistant/runs';
import type { Conversation, IconName } from '@/features/assistant/types';
import { useDumpSort } from '@/features/brain-dump/sort-run';
import { useAdaptiveLayout } from '@/hooks/use-adaptive-layout';
import { haptics } from '@/lib/haptics';
import { useFloatingTabBar, useTabBarFabOffset } from '@/lib/tab-bar';
import { Text, View } from '@/tw';

/** One thing the AI is doing, or finished, while the user is somewhere else. */
interface DockItem {
  id: string;
  title: string;
  status: string;
  busy: boolean;
  failed: boolean;
  /** When it last changed, so the newest result shows first. */
  at: number;
  open: () => void;
  dismiss: () => void;
}

const plural = (count: number) => `${count} change${count === 1 ? '' : 's'}`;

function chatStatus(chat: Conversation) {
  if (chat.phase === 'applying') return `Applying ${chat.staged.filter((entry) => entry.status === 'done').length + 1} of ${chat.staged.filter((entry) => entry.enabled).length}`;
  if (chat.phase === 'thinking') return chat.live.length ? describeLookup(chat.live[chat.live.length - 1].call) : 'Thinking…';
  if (chat.error) return "Couldn't finish";
  if (!chat.staged.length) return 'Answer ready';
  if (!chat.applied) return `${plural(chat.staged.length)} to review`;
  const failed = chat.staged.filter((entry) => entry.status === 'failed').length;
  return failed ? `${failed} didn't apply` : `${plural(chat.staged.filter((entry) => entry.status === 'done').length)} applied`;
}

function useDockItems(): DockItem[] {
  const chats = useDockedChats();
  const sort = useDumpSort();
  const items = chats.map((chat): DockItem => ({
    id: chat.id,
    title: chat.scope === 'todos' ? chat.title : chat.subtitle,
    status: chatStatus(chat),
    busy: chat.phase !== 'idle',
    at: chat.updatedAt,
    failed: !!chat.error || chat.staged.some((entry) => entry.status === 'failed'),
    open: () => void openChat(chat).then(() => router.navigate(chat.href as Href)),
    dismiss: () => dismiss(chat.id),
  }));
  if (sort.docked) {
    items.push({
      id: 'brain-dump',
      title: 'Brain dump',
      status: sort.status,
      busy: sort.busy,
      failed: sort.failed,
      at: sort.at,
      open: sort.open,
      dismiss: sort.dismiss,
    });
  }
  return items.sort((a, b) => Number(b.busy) - Number(a.busy) || b.at - a.at);
}

/**
 * Shows that an assistant is still working after you leave its chat, and
 * what it came back with. One tap returns to it. It sits in the tabs only,
 * out of the way of sheets, the keyboard and the chats themselves.
 */
export function AssistantDock() {
  const items = useDockItems();
  const segments = useSegments() as string[];
  const keyboard = useKeyboardState((state) => state.isVisible);
  if (!items.length || keyboard || segments[0] !== '(tabs)' || segments.includes('assistant')) return null;
  return <Pill item={items[0]} more={items.length - 1} />;
}

/** Bottom-left, level with the + button. */
function useCorner() {
  const insets = useSafeAreaInsets();
  const floating = useFloatingTabBar();
  const { navigationRail } = useAdaptiveLayout();
  const fab = useTabBarFabOffset(12);
  const toast = useToastStore((state) => state.toast != null);
  // Material and iOS tab bars inset their screens. The dock is drawn above both, so it adds the bar itself.
  const bar = floating || navigationRail ? 0 : Platform.OS === 'ios' ? 52 : insets.bottom + 80;
  return { left: navigationRail ? 96 : 16, bottom: fab + bar + (toast ? 64 : 0) };
}

interface LookProps {
  item: DockItem;
  /** How many others there are. */
  more: number;
}

function press(item: DockItem) {
  haptics.tap();
  item.open();
}

function a11y(item: DockItem) {
  return { accessibilityRole: 'button', accessibilityLabel: `${item.title}: ${item.status}`, accessibilityLiveRegion: 'polite' } as const;
}

function StateIcon({ item, size, color }: { item: DockItem; size: number; color: string }) {
  if (item.busy) return <AssistantMark size={size} working color={color} />;
  const name: IconName = item.failed ? 'alert-circle-outline' : 'check';
  return <MaterialCommunityIcons name={name} size={size + 2} color={color} />;
}

/** A pill beside the + button: who is working, and on what. */
function Pill({ item, more }: LookProps) {
  const { colors } = useTheme();
  const glass = useLiquidGlass();
  const corner = useCorner();
  const { width } = useWindowDimensions();
  const ring = item.failed ? colors.danger : colors.accent;
  return (
    <Animated.View entering={FadeInDown.springify().damping(20).stiffness(240)} exiting={FadeOut.duration(140)} style={{ position: 'absolute', ...corner, maxWidth: Math.min(320, width - corner.left - 104) }}>
      <GlassSurface radius={28} fallbackColor={colors.surfaceContainerHighest} shadow={false} style={glass ? undefined : { boxShadow: '0 4px 14px rgba(0,0,0,0.24)' }}>
        <View className="flex-row items-center">
          <Pressable {...a11y(item)} onPress={() => press(item)} android_ripple={{ color: colors.separator }} style={{ flexShrink: 1, height: 56, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 10, paddingRight: item.busy ? 20 : 8 }}>
            <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryContainer }}>
              <StateIcon item={item} size={18} color={item.failed ? ring : colors.onPrimaryContainer} />
            </View>
            <View style={{ flexShrink: 1 }}>
              <Text numberOfLines={1} style={{ fontSize: 12, lineHeight: 16, color: colors.text2 }}>
                {more ? `${item.title} +${more}` : item.title}
              </Text>
              <Text numberOfLines={1} style={{ fontSize: 14, lineHeight: 19, fontWeight: '600', color: item.failed ? colors.danger : colors.text }}>
                {item.status}
              </Text>
            </View>
          </Pressable>
          {item.busy ? null : (
            <Pressable
              onPress={() => {
                haptics.selection();
                item.dismiss();
              }}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel="Dismiss"
              style={{ width: 40, height: 56, alignItems: 'center', justifyContent: 'center' }}>
              <MaterialCommunityIcons name="close" size={18} color={colors.text2} />
            </Pressable>
          )}
        </View>
      </GlassSurface>
    </Animated.View>
  );
}
