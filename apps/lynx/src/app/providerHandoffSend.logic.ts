// FILE: app/providerHandoffSend.logic.ts
// Purpose: The decisions upstream makes inline when a message is sent with a
//   provider other than the thread's own picked in the composer ("in-thread
//   handoff on send"). Upstream keeps these two in `ChatView.tsx`, inside the
//   component, so they are mirrored here statement by statement;
//   `plan/upstream-parallel-copies.json` lists each as a fragment and fails the
//   build when upstream changes one. Whether a send needs a handoff and where
//   its message lands afterwards are upstream's own exports
//   (`turnNeedsProviderHandoff`, `createdAtAfterProviderHandoff`); the handoff
//   itself is upstream's `continueThreadHandoff`
//   (`generated/threadHandoff.generated.ts`).
// Layer: L3 orchestration (Lynx), pure

import { PROVIDER_DISPLAY_NAMES, type ProviderKind } from "@synara/contracts";
import { canCreateThreadHandoff } from "@synara-web/lib/threadHandoff";
import { derivePendingApprovals, derivePendingUserInputs } from "@synara-web/session-logic";
import type { Thread } from "@synara-web/types";

/**
 * `handoffDisabled` of `ChatView.tsx` for a store thread: upstream's
 * `canCreateThreadHandoff` with the thread's own busy and pending state. (A
 * group coordinator, which upstream also excludes, has no Lynx surface.)
 */
export function isProviderHandoffDisabled(
  thread: Pick<
    Thread,
    "handoff" | "messages" | "session" | "activities" | "pendingInteractions" | "latestTurn"
  >,
): boolean {
  return !canCreateThreadHandoff({
    thread,
    isBusy: thread.latestTurn?.state === "running",
    hasPendingApprovals:
      derivePendingApprovals(thread.activities, thread.pendingInteractions).length > 0,
    hasPendingUserInput:
      derivePendingUserInputs(thread.activities, thread.pendingInteractions).length > 0,
  });
}

export interface ProviderHandoffSendRefusal {
  readonly title: string;
  readonly description: string;
}

/**
 * `canSendWithProviderHandoff` of `ChatView.tsx`: a send that would hand the
 * thread off is refused up front, before anything is dispatched, while the
 * thread cannot be handed off (a running turn, a pending approval or question).
 * `null` lets the send proceed.
 */
export function resolveProviderHandoffSendRefusal(input: {
  readonly providerHandoffPendingForSend: boolean;
  readonly handoffDisabled: boolean;
  readonly selectedProvider: ProviderKind;
}): ProviderHandoffSendRefusal | null {
  if (!input.providerHandoffPendingForSend || !input.handoffDisabled) {
    return null;
  }
  const targetName = PROVIDER_DISPLAY_NAMES[input.selectedProvider] ?? input.selectedProvider;
  return {
    title: `Cannot switch to ${targetName} yet`,
    description:
      "Wait for the current turn to finish and answer any pending request, then send again.",
  };
}
