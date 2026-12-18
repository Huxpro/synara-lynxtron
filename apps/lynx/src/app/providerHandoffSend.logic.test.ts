import { describe, expect, it } from "@rstest/core";
import type { ModelSelection, OrchestrationThreadActivity } from "@synara/contracts";
import { makeThread } from "@synara-web/storeTestFixtures";
import type { ChatMessage, Thread } from "@synara-web/types";

import {
  isProviderHandoffDisabled,
  resolveProviderHandoffSendRefusal,
} from "./providerHandoffSend.logic";
import { projectThreadTranscriptRows } from "./threadPageProjection.logic";

const CODEX: ModelSelection = { provider: "codex", model: "gpt-5.6-luna" } as ModelSelection;
const CLAUDE: ModelSelection = {
  provider: "claudeAgent",
  model: "claude-opus-5-5",
} as ModelSelection;

const message = (id: string, role: "user" | "assistant", text: string): ChatMessage =>
  ({
    id,
    role,
    text,
    turnId: null,
    streaming: false,
    source: "native",
    createdAt: "2026-10-10T00:00:00.000Z",
  }) as ChatMessage;

function startedThread(overrides: Partial<Thread> = {}): Thread {
  return makeThread({
    modelSelection: CODEX,
    messages: [message("m1", "user", "Remember PLUM"), message("m2", "assistant", "Noted.")],
    ...overrides,
  });
}

function handoffActivity(
  kind: "provider.handoff" | "provider.handoff.failed",
  createdAt: string,
  payload: Record<string, unknown> = {},
): OrchestrationThreadActivity {
  return {
    id: `${kind}:${createdAt}`,
    kind,
    tone: kind === "provider.handoff" ? "info" : "error",
    summary: "Handed off",
    payload: {
      sourceProvider: "codex",
      sourceModel: CODEX.model,
      targetProvider: "claudeAgent",
      targetModel: CLAUDE.model,
      ...payload,
    },
    turnId: null,
    createdAt,
  } as unknown as OrchestrationThreadActivity;
}

describe("in-thread provider handoff on send", () => {
  it("refuses the send up front, with upstream's toast copy, while the thread cannot hand off", () => {
    const refused = {
      needsProviderHandoff: true,
      handoffDisabled: true,
      threadProvider: "codex",
      target: { provider: "claudeAgent" },
    } as const;
    expect(resolveProviderHandoffSendRefusal(refused)).toEqual({
      title: "Cannot switch to Claude yet",
      description:
        "Wait for the current turn to finish and answer any pending request, then send again.",
    });
    expect(
      resolveProviderHandoffSendRefusal({ ...refused, needsProviderHandoff: false }),
    ).toBeNull();
    expect(resolveProviderHandoffSendRefusal({ ...refused, handoffDisabled: false })).toBeNull();
    // Another account of the thread's own provider is named by its account label.
    expect(
      resolveProviderHandoffSendRefusal({
        ...refused,
        threadProvider: "claudeAgent",
        target: { provider: "claudeAgent", instanceId: "claude-work" as never },
        targetAccountLabel: "Work",
      })?.title,
    ).toBe("Cannot switch to Work yet");
  });

  it("disables the handoff by upstream's rule: busy, nothing to carry, or an imported-only thread", () => {
    expect(isProviderHandoffDisabled(startedThread())).toBe(false);
    expect(isProviderHandoffDisabled(startedThread({ messages: [] }))).toBe(true);
    expect(
      isProviderHandoffDisabled(
        startedThread({
          session: { orchestrationStatus: "running" } as Thread["session"],
        }),
      ),
    ).toBe(true);
    // A thread that is itself a handoff needs a native message of its own first.
    const handoff = {
      sourceThreadId: "t",
      sourceProvider: "codex",
    } as unknown as Thread["handoff"];
    expect(
      isProviderHandoffDisabled(
        startedThread({
          handoff,
          messages: [{ ...message("m1", "user", "Imported"), source: "handoff-import" } as never],
        }),
      ),
    ).toBe(true);
    expect(isProviderHandoffDisabled(startedThread({ handoff }))).toBe(false);
  });

  it("projects a handoff activity as its own transcript row carrying upstream's handoff info", () => {
    const rows = projectThreadTranscriptRows(
      startedThread({
        activities: [
          handoffActivity("provider.handoff", "2026-10-10T00:00:05.000Z", {
            contextText: "User: Remember PLUM",
          }),
          handoffActivity("provider.handoff.failed", "2026-10-10T00:00:06.000Z", {
            detail: "claude is not signed in",
          }),
        ],
      }),
    );
    const handoffs = rows.flatMap((row) =>
      row.kind === "work"
        ? row.groupedEntries.flatMap((entry) =>
            entry.providerHandoff ? [entry.providerHandoff] : [],
          )
        : [],
    );
    expect(handoffs).toMatchObject([
      {
        status: "completed",
        sourceProvider: "codex",
        targetProvider: "claudeAgent",
        contextText: "User: Remember PLUM",
      },
      { status: "failed", failureDetail: "claude is not signed in" },
    ]);
    // Never folded into a message row's work group.
    expect(
      rows.some(
        (row) =>
          row.kind === "message" &&
          [...(row.leadingWorkEntries ?? []), ...(row.inlineWorkEntries ?? [])].some(
            (entry) => entry.providerHandoff,
          ),
      ),
    ).toBe(false);
  });
});
