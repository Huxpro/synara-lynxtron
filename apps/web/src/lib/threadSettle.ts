import type { NativeApi, ThreadId } from "@synara/contracts";

import { newCommandId } from "./utils";

type ThreadCommandDispatcher = Pick<NativeApi["orchestration"], "dispatchCommand">;

export interface OptimisticSettledMutation {
  readonly desiredSettled: boolean;
  readonly commandSequence: number | null;
  /** Prevents Done -> Undo from treating the pre-Done snapshot as acknowledgement of Undo. */
  readonly observedDifferentState: boolean;
}

export function createOptimisticSettledMutation(input: {
  desiredSettled: boolean;
  serverSettledAtDispatch: boolean;
}): OptimisticSettledMutation {
  return {
    desiredSettled: input.desiredSettled,
    commandSequence: null,
    observedDifferentState: input.serverSettledAtDispatch !== input.desiredSettled,
  };
}

export function recordOptimisticSettledMutationSequence(
  mutation: OptimisticSettledMutation,
  commandSequence: number,
): OptimisticSettledMutation {
  if (mutation.commandSequence === commandSequence) return mutation;
  return { ...mutation, commandSequence };
}

export function reconcileOptimisticSettledMutation(
  mutation: OptimisticSettledMutation,
  serverSettled: boolean,
  projectionSequence: number = 0,
): { acknowledged: boolean; mutation: OptimisticSettledMutation } {
  // Reconnect replay can batch Done -> Undo into one update; the durable sequence proves the latest command was projected.
  if (mutation.commandSequence !== null && projectionSequence >= mutation.commandSequence) {
    return { acknowledged: true, mutation };
  }
  if (serverSettled === mutation.desiredSettled) {
    return { acknowledged: mutation.observedDifferentState, mutation };
  }
  if (mutation.observedDifferentState) {
    return { acknowledged: false, mutation };
  }
  return {
    acknowledged: false,
    mutation: { ...mutation, observedDifferentState: true },
  };
}

/**
 * Reconciles every pending settle override against the projected threads. Returns the
 * same map when nothing changed, and the ids whose latest command the projection has
 * acknowledged (or whose thread is gone) so callers can drop their expiry timers.
 */
export function reconcileOptimisticSettledMutations(
  current: ReadonlyMap<ThreadId, OptimisticSettledMutation>,
  resolveServerSettled: (threadId: ThreadId) => boolean | undefined,
  projectionSequence: number,
): {
  next: ReadonlyMap<ThreadId, OptimisticSettledMutation>;
  releasedThreadIds: ThreadId[];
} {
  let next: Map<ThreadId, OptimisticSettledMutation> | null = null;
  const releasedThreadIds: ThreadId[] = [];
  for (const [threadId, mutation] of current) {
    const serverSettled = resolveServerSettled(threadId);
    if (serverSettled === undefined) {
      next ??= new Map(current);
      next.delete(threadId);
      releasedThreadIds.push(threadId);
      continue;
    }
    const reconciliation = reconcileOptimisticSettledMutation(
      mutation,
      serverSettled,
      projectionSequence,
    );
    if (reconciliation.acknowledged) {
      next ??= new Map(current);
      next.delete(threadId);
      releasedThreadIds.push(threadId);
    } else if (reconciliation.mutation !== mutation) {
      next ??= new Map(current);
      next.set(threadId, reconciliation.mutation);
    }
  }
  return { next: next ?? current, releasedThreadIds };
}

export async function setThreadSettledFromClient(
  api: ThreadCommandDispatcher,
  threadId: ThreadId,
  isSettled: boolean,
): Promise<number> {
  const result = await api.dispatchCommand({
    type: "thread.meta.update",
    commandId: newCommandId(),
    threadId,
    isSettled,
  });
  return result.sequence;
}
