import { Stack, router, useLocalSearchParams } from 'expo-router';

import { EmptyState } from '@/components/ui/empty-state';
import { LoadingState } from '@/components/ui/loading';
import { JiraAssistantChat } from '@/features/boards/assistant/jira-chat';
import { DeckAssistantChat } from '@/features/boards/deck-assistant/deck-chat';
import { parseBoardRef } from '@/features/boards/model';
import { useDeckBoard } from '@/features/boards/queries';
import { useBoardDetail } from '@/features/boards/use-board-detail';
import { View } from '@/tw';

/**
 * A board's assistant. Jira boards get the Jira assistant and Nextcloud
 * Deck boards the Deck one; each has its own tools and custom instructions.
 */
export default function BoardAssistantScreen() {
  const { ref = '', voice } = useLocalSearchParams<{ ref: string; voice?: string }>();
  const parsed = parseBoardRef(ref);
  const deckId = parsed?.source === 'deck' ? Number(parsed.id) : null;
  const detail = useBoardDetail(ref);
  const deck = useDeckBoard(deckId);

  if (detail.isLoading || (deckId != null && deck.isLoading)) {
    return (
      <>
        <Stack.Screen options={{ title: 'Assistant' }} />
        <LoadingState message="Loading the board…" />
      </>
    );
  }

  if (parsed?.source === 'jira' && detail.jira && detail.jiraCredentials) {
    return <JiraAssistantChat boardRef={ref} detail={detail} credentials={detail.jiraCredentials} jira={detail.jira} voice={voice === '1'} />;
  }
  if (deckId != null && deck.data) {
    return <DeckAssistantChat boardRef={ref} boardId={deckId} boardTitle={detail.summary?.title ?? 'this board'} detail={deck.data} voice={voice === '1'} />;
  }

  const cause = detail.error ?? deck.error;
  return (
    <>
      <Stack.Screen options={{ title: 'Assistant' }} />
      <View className="bg-sf-bg flex-1 justify-center">
        <EmptyState
          icon="robot-confused-outline"
          title="This board didn't load"
          subtitle={cause instanceof Error ? cause.message : 'Open the board from Boards and try again.'}
          actions={[{ label: 'Back', onPress: () => router.back(), variant: 'filled' }]}
        />
      </View>
    </>
  );
}
