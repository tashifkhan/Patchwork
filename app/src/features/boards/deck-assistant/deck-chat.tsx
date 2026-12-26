import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useMemo } from 'react';

import type { DeckBoardDetail } from '@/api/types';
import { AssistantChat } from '@/components/assistant/assistant-chat';
import { rows } from '@/features/assistant/engine';
import type { AssistantAdapter, Snapshot } from '@/features/assistant/types';
import { queryKeys } from '@/lib/query-client';

import { cardRow } from './domain';
import { deckActionRefs, deckAssistantContext, describeDeckAction, type DeckAssistantContext } from './plan';
import { askDeckAssistant, describeAttachedCard, runDeckAction, type StagedDeckAction } from './run';

/**
 * The Deck assistant for one Nextcloud Deck board: add, edit, move and
 * delete cards, and add or rename columns. It sees the columns and what's
 * overdue, and looks cards up as it needs them.
 */
export function DeckAssistantChat({ boardRef, boardId, boardTitle, detail, voice }: { boardRef: string; boardId: number; boardTitle: string; detail: DeckBoardDetail; voice: boolean }) {
  const client = useQueryClient();
  const live = useMemo(() => deckAssistantContext(boardId, boardTitle, detail), [boardId, boardTitle, detail]);

  function openCard(card: { id: number; stackId: number }) {
    router.push({ pathname: '/deck/card/[cardId]', params: { cardId: String(card.id), boardId: String(boardId), stackId: String(card.stackId) } });
  }

  // A waiting plan keeps the board as it was asked about (`frozen`).
  const adapterFor = (frozen: Snapshot<DeckAssistantContext>): AssistantAdapter<StagedDeckAction> => {
    const context = () => frozen.current ?? live;
    return {
    key: `board:${boardRef}`,
    href: `/deck/assistant/${encodeURIComponent(boardRef)}`,
    scope: 'deck',
    title: 'Deck assistant',
    subtitle: boardTitle,
    chip: { icon: 'view-column-outline', label: `${boardTitle} · ${live.cards.length} cards` },
    greeting: 'Deck assistant',
    heading: `What should happen on ${boardTitle}?`,
    intro: `It reads the ${live.cards.length} cards here as it needs to and drafts the changes. Nothing reaches Deck until you approve.`,
    suggestions: [
      { label: "What's overdue?", prompt: "What's overdue on this board?", icon: 'alert-circle-outline' },
      { label: 'Add some cards', prompt: 'Add cards for: write the launch email, update the FAQ, book the photographer', icon: 'card-plus-outline' },
      { label: 'Tidy Done', prompt: 'Delete cards that have been in Done the longest, keep the newest five', icon: 'broom' },
      { label: 'Due this week', prompt: 'What is due this week?', icon: 'calendar-week' },
      { label: 'Add a column', prompt: 'Add a Review column', icon: 'view-column-outline' },
    ],
    placeholder: 'Ask the board',
    talkLabel: 'Talk to the board',
    thinking: 'Reading the board…',
    target: 'Deck',
    async ask({ request, attached, history, current, instructions, onLookup, signal }) {
      if (!current.length) frozen.current = live;
      return askDeckAssistant({ env: { context: context() }, request, attached, history, current: current.map((entry) => entry.action), instructions, onLookup, signal });
    },
    async apply(entry) {
      return runDeckAction(context(), entry);
    },
    afterApply() {
      void client.invalidateQueries({ queryKey: queryKeys.deckBoard(boardId) });
      void client.invalidateQueries({ queryKey: queryKeys.deckBoards });
      frozen.current = null;
    },
    describe: (entry) => describeDeckAction(entry.action, context()),
    deletes(entries) {
      const count = entries.reduce((sum, entry) => sum + (entry.action.type === 'delete_card' ? entry.action.refs.length : 0), 0);
      return count ? { count, title: count === 1 ? 'Delete 1 card?' : `Delete ${count} cards?`, message: "Deck can't bring deleted cards back." } : null;
    },
    opensOnly: (entry) => entry.action.type === 'open',
    canOpen: (entry) => !!(entry.touched?.length ?? deckActionRefs(entry.action).length),
    open(entries) {
      const first = entries.flatMap((entry) => entry.touched ?? [])[0];
      if (first) openCard(first);
    },
    reviewLabel: (entries) => (entries.flatMap((entry) => entry.touched ?? []).length === 1 ? 'Open it' : 'Open first'),
    attachOptions() {
      const current = context();
      return [
        ...current.stacks.map((stack) => ({
          id: `stack:${stack.id}`,
          title: stack.title,
          subtitle: `${current.cards.filter((card) => card.stackId === stack.id).length} cards`,
          icon: 'view-column-outline' as const,
          group: 'Columns',
        })),
        ...current.cards.map((card) => ({ id: `card:${card.ref}`, title: card.title, subtitle: card.stack, icon: 'card-text-outline' as const, group: 'Cards' })),
      ];
    },
    describeAttachment(id) {
      const current = context();
      if (id.startsWith('card:')) {
        const card = current.byRef.get(id.slice(5));
        return card ? describeAttachedCard(card) : null;
      }
      if (id.startsWith('stack:')) {
        const stack = current.stacks.find((candidate) => `stack:${candidate.id}` === id);
        if (!stack) return null;
        const cards = current.cards.filter((card) => card.stackId === stack.id).sort((a, b) => a.order - b.order);
        return `Column "${stack.title}", ${cards.length} cards:\n${rows(cards.map(cardRow), cards.length, 60)}`;
      }
      return null;
    },
    };
  };

  return <AssistantChat chatKey={`board:${boardRef}`} adapterFor={adapterFor} autoListen={voice} />;
}
