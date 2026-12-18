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

import { PROVIDER_DISPLAY_NAMES, type ModelSelection, type ProviderKind } from "@synara/contracts";
import { canCreateThreadHandoff } from "@synara-web/lib/threadHandoff";
import { derivePendingApprovals, derivePendingUserInputs } from "@synara-web/session-logic";
import type { Thread } from "@synara-web/types";

/**
 * `handoffDisabled` of `ChatView.tsx` for a store thread: upstream's
 * `canCreateThreadHandoff` with the thread's own busy and pending state. (A
 * group coordinator, which upstream also excludes, has no Lynx surface. Since
 * v2.1.0 upstream's send gate reads `providerSwitchBlocked`, which is this value
 * everywhere but a mate's chat; Lynx has no Mates.)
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
 * `null` lets the send proceed. Since v1.6.8 a handoff is also a switch to another
 * account of the thread's own provider (`turnNeedsProviderHandoff`), named by its
 * account label; the Lynx composer has no account list, so it passes none and the
 * provider's name is shown.
 */
export function resolveProviderHandoffSendRefusal(input: {
  readonly needsProviderHandoff: boolean;
  readonly handoffDisabled: boolean;
  readonly threadProvider: ProviderKind;
  readonly target: Pick<ModelSelection, "provider" | "instanceId">;
  readonly targetAccountLabel?: string | undefined;
}): ProviderHandoffSendRefusal | null {
  if (!input.handoffDisabled || !input.needsProviderHandoff) {
    return null;
  }
  const providerName = PROVIDER_DISPLAY_NAMES[input.target.provider] ?? input.target.provider;
  const targetName =
    input.target.provider === input.threadProvider
      ? (input.targetAccountLabel ?? providerName)
      : providerName;
  return {
    title: `Cannot switch to ${targetName} yet`,
    description:
      "Wait for the current turn to finish and answer any pending request, then send again.",
  };
}
