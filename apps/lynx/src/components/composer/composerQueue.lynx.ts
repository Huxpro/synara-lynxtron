import type { ModelSelection, RuntimeMode } from "@synara/contracts";
import { buildQueuedComposerPreviewText } from "@synara-web/components/chat/queuedComposerPreview";
import { create } from "zustand";

import type { LynxComposerDraftContent } from "../../adapters/composerDraftStore.lynx";
import { readStoredAppSettingsRecord } from "../../app/storedAppSettings.lynx";

/** Upstream's `QueuedComposerChatTurn`, holding the Lynx draft content it took from the composer. */
export interface LynxQueuedComposerTurn {
  readonly id: string;
  readonly createdAt: string;
  readonly previewText: string;
  readonly content: LynxComposerDraftContent;
  readonly modelSelection: ModelSelection;
  readonly runtimeMode: RuntimeMode;
  readonly interactionMode: "default" | "plan";
}

interface LynxComposerQueueThreadState {
  readonly turns: ReadonlyArray<LynxQueuedComposerTurn>;
  readonly stoppedTurnId: string | null;
  readonly resumedTurnId: string | null;
}

interface LynxComposerQueueState {
  readonly queuesByThreadId: Readonly<Record<string, LynxComposerQueueThreadState>>;
  readonly enqueue: (threadId: string, turn: LynxQueuedComposerTurn) => void;
  readonly insert: (threadId: string, turn: LynxQueuedComposerTurn, index: number) => void;
  readonly remove: (threadId: string, turnId: string) => LynxQueuedComposerTurn | null;
  readonly pauseAfterStop: (threadId: string, stoppedTurnId: string) => void;
  readonly resume: (threadId: string, pausedTurnId: string) => void;
}

const EMPTY_QUEUE: LynxComposerQueueThreadState = {
  turns: [],
  stoppedTurnId: null,
  resumedTurnId: null,
};

function withQueue(
  queues: Readonly<Record<string, LynxComposerQueueThreadState>>,
  threadId: string,
  next: LynxComposerQueueThreadState,
): Readonly<Record<string, LynxComposerQueueThreadState>> {
  const result = { ...queues };
  // Upstream clears the pause markers together with the last queued turn.
  if (next.turns.length === 0) delete result[threadId];
  else result[threadId] = next;
  return result;
}

export const useLynxComposerQueueStore = create<LynxComposerQueueState>()((set, get) => ({
  queuesByThreadId: {},
  enqueue: (threadId, turn) => get().insert(threadId, turn, Number.POSITIVE_INFINITY),
  insert: (threadId, turn, index) =>
    set((state) => {
      const current = state.queuesByThreadId[threadId] ?? EMPTY_QUEUE;
      const boundedIndex = Math.max(0, Math.min(current.turns.length, index));
      const turns = [
        ...current.turns.slice(0, boundedIndex),
        turn,
        ...current.turns.slice(boundedIndex),
      ];
      return {
        queuesByThreadId: withQueue(state.queuesByThreadId, threadId, { ...current, turns }),
      };
    }),
  remove: (threadId, turnId) => {
    const current = get().queuesByThreadId[threadId];
    const removed = current?.turns.find((turn) => turn.id === turnId) ?? null;
    if (!current || !removed) return null;
    set((state) => ({
      queuesByThreadId: withQueue(state.queuesByThreadId, threadId, {
        ...current,
        turns: current.turns.filter((turn) => turn.id !== turnId),
      }),
    }));
    return removed;
  },
  pauseAfterStop: (threadId, stoppedTurnId) =>
    set((state) => {
      const current = state.queuesByThreadId[threadId];
      if (!current || current.stoppedTurnId === stoppedTurnId) return state;
      return {
        queuesByThreadId: withQueue(state.queuesByThreadId, threadId, {
          ...current,
          stoppedTurnId,
        }),
      };
    }),
  resume: (threadId, pausedTurnId) =>
    set((state) => {
      const current = state.queuesByThreadId[threadId];
      if (!current) return state;
      return {
        queuesByThreadId: withQueue(state.queuesByThreadId, threadId, {
          ...current,
          stoppedTurnId: null,
          resumedTurnId: pausedTurnId,
        }),
      };
    }),
}));

export function useLynxComposerQueue(threadId: string): LynxComposerQueueThreadState {
  return useLynxComposerQueueStore((state) => state.queuesByThreadId[threadId] ?? EMPTY_QUEUE);
}

/** Whether a queued turn still holds this picked-file token, so it must not be released. */
export function lynxComposerQueueOwnsToken(token: string): boolean {
  return Object.values(useLynxComposerQueueStore.getState().queuesByThreadId).some((queue) =>
    queue.turns.some((turn) =>
      [...turn.content.files, ...turn.content.images].some((file) => file.token === token),
    ),
  );
}

/** Upstream's Settings → Behavior "Follow-up behavior" (`followUpBehavior`, default queue). */
export function readLynxFollowUpBehavior(): "queue" | "steer" {
  return readStoredAppSettingsRecord().followUpBehavior === "steer" ? "steer" : "queue";
}

export function buildLynxQueuedPreviewText(content: LynxComposerDraftContent): string {
  return buildQueuedComposerPreviewText({
    trimmedPrompt: content.prompt.trim(),
    images: content.images as never,
    files: content.files as never,
    assistantSelections: content.assistantSelections,
    browserAnnotations: [],
    terminalContexts: content.terminalContexts,
    fileComments: content.fileComments,
    pastedTexts: content.pastedTexts,
    pullRequestContexts: [],
  });
}
