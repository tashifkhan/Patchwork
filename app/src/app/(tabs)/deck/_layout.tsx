import { Stack } from 'expo-router/stack';

import { useTheme } from '@/components/theme/context';
import { themedStackScreenOptions } from '@/lib/screen-options';

/**
 * Deep links and notifications can open a sub-page directly. Keep this tab's
 * main screen underneath so the back button always has somewhere to go.
 */
export const unstable_settings = { initialRouteName: 'index' };

export default function DeckLayout() {
  const { colors } = useTheme();

  return (
    <Stack screenOptions={themedStackScreenOptions(colors)}>
      <Stack.Screen name="index" options={{ title: 'Boards' }} />
      <Stack.Screen name="board/[ref]" options={{ title: 'Board', headerShown: false }} />
      <Stack.Screen name="card/[cardId]" options={{ title: 'Card', headerLargeTitle: false }} />
      <Stack.Screen name="issue/[key]" options={{ title: 'Issue', headerLargeTitle: false }} />
      <Stack.Screen name="assistant/[ref]" options={{ title: 'Board assistant', headerLargeTitle: false }} />
    </Stack>
  );
}
