import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable } from 'react-native';
import Animated, { FadeIn, SlideInDown } from 'react-native-reanimated';

import { useTheme } from '@/components/theme/context';
import { sheetOverlayStyle, useSheetPanel } from '@/components/ui/sheet-panel';
import { haptics } from '@/lib/haptics';
import { DURATION, EASING } from '@/lib/motion';
import { withAlpha } from '@/lib/theme';
import { Text, TextInput, View } from '@/tw';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

/** Something the user can hand the assistant in full: a to-do, a list, a card, an issue, a day. */
export interface AttachOption {
  id: string;
  title: string;
  subtitle?: string;
  icon: IconName;
  /** Section it's listed under, e.g. "To-dos" or "Lists". */
  group: string;
}

/**
 * Pick things to attach to the next message. Search narrows every group at
 * once; tapping a row toggles it. What's picked shows as chips above the
 * composer, and goes into the prompt in full so the AI doesn't have to look
 * it up.
 */
export function AttachSheet({
  options,
  picked,
  onToggle,
  onClose,
}: {
  options: AttachOption[];
  picked: string[];
  onToggle: (option: AttachOption) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const panel = useSheetPanel(8);
  const [query, setQuery] = useState('');
  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const matching = options.filter((option) => {
      const text = `${option.title} ${option.subtitle ?? ''} ${option.group}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
    // A flat list with a header row before each group.
    const out: ({ kind: 'header'; group: string } | { kind: 'row'; option: AttachOption })[] = [];
    let group = '';
    for (const option of matching.slice(0, 200)) {
      if (option.group !== group) {
        group = option.group;
        out.push({ kind: 'header', group });
      }
      out.push({ kind: 'row', option });
    }
    return out;
  }, [options, query]);

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <Animated.View entering={FadeIn.duration(DURATION.short4)} style={sheetOverlayStyle()}>
        <Pressable
          onPress={onClose}
          accessibilityLabel="Close"
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.32)', justifyContent: 'flex-end' }}>
          <Animated.View
            entering={SlideInDown.duration(DURATION.medium4).easing(EASING.emphasizedDecelerate)}
            onStartShouldSetResponder={() => true}
            style={{ ...panel.style, height: '78%' }}>
            {panel.background}
            <View className="items-center" style={{ paddingTop: 16, paddingBottom: 8 }}>
              <View style={{ width: 32, height: 4, borderRadius: 2, backgroundColor: colors.gray }} />
            </View>
            <View className="flex-row items-center" style={{ paddingHorizontal: 20, paddingBottom: 12, gap: 12 }}>
              <Text style={{ flex: 1, fontSize: 22, fontWeight: '600', color: colors.text }}>Attach</Text>
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel="Done"
                style={({ pressed }) => ({
                  height: 40,
                  paddingHorizontal: 18,
                  borderRadius: pressed ? 12 : 20,
                  justifyContent: 'center',
                  backgroundColor: colors.accent,
                })}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.onAccent }}>
                  {picked.length ? `Done · ${picked.length}` : 'Done'}
                </Text>
              </Pressable>
            </View>
            <View
              className="flex-row items-center"
              style={{ marginHorizontal: 16, marginBottom: 8, height: 48, borderRadius: 24, paddingHorizontal: 14, gap: 10, backgroundColor: colors.surfaceContainerHigh }}>
              <MaterialCommunityIcons name="magnify" size={22} color={colors.text2} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search"
                placeholderTextColor={colors.text3}
                accessibilityLabel="Search things to attach"
                autoFocus={false}
                style={{ flex: 1, fontSize: 16, color: colors.text }}
              />
            </View>
            <FlatList
              data={shown}
              keyboardShouldPersistTaps="handled"
              keyExtractor={(item) => (item.kind === 'header' ? `h:${item.group}` : item.option.id)}
              contentContainerStyle={{ paddingBottom: 12 }}
              ListEmptyComponent={
                <Text style={{ padding: 24, textAlign: 'center', fontSize: 15, color: colors.text2 }}>Nothing matches.</Text>
              }
              renderItem={({ item }) => {
                if (item.kind === 'header') {
                  return (
                    <Text style={{ paddingHorizontal: 20, paddingTop: 14, paddingBottom: 6, fontSize: 13, fontWeight: '600', color: colors.accent }}>
                      {item.group}
                    </Text>
                  );
                }
                const { option } = item;
                const on = picked.includes(option.id);
                return (
                  <Pressable
                    onPress={() => {
                      haptics.selection();
                      onToggle(option);
                    }}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={`${option.title}${option.subtitle ? `, ${option.subtitle}` : ''}`}
                    android_ripple={{ color: colors.separator }}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 14,
                      paddingHorizontal: 20,
                      paddingVertical: 10,
                      backgroundColor: on ? withAlpha(colors.accent, 0.1) : 'transparent',
                    }}>
                    <MaterialCommunityIcons name={option.icon} size={22} color={on ? colors.accent : colors.text2} />
                    <View style={{ flex: 1 }}>
                      <Text numberOfLines={1} style={{ fontSize: 16, color: colors.text }}>
                        {option.title}
                      </Text>
                      {option.subtitle ? (
                        <Text numberOfLines={1} style={{ fontSize: 13, color: colors.text2 }}>
                          {option.subtitle}
                        </Text>
                      ) : null}
                    </View>
                    <MaterialCommunityIcons
                      name={on ? 'checkbox-marked' : 'checkbox-blank-outline'}
                      size={22}
                      color={on ? colors.accent : colors.text3}
                    />
                  </Pressable>
                );
              }}
            />
          </Animated.View>
        </Pressable>
      </Animated.View>
    </Modal>
  );
}
