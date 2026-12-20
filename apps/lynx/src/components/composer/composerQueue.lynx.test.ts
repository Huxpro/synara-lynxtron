import { afterEach, describe, expect, it } from "@rstest/core";

import type { LynxComposerDraftContent } from "../../adapters/composerDraftStore.lynx";
import { compactQueuedComposerPreview } from "./ComposerQueuedHeader.lynx";
import { buildComposerTurnStartCommand } from "./composerDispatch.logic";
import {
  buildLynxQueuedPreviewText,
  lynxComposerQueueOwnsToken,
  useLynxComposerQueueStore,
  type LynxQueuedComposerTurn,
} from "./composerQueue.lynx";

const content = (prompt: string, token?: string): LynxComposerDraftContent => ({
  assistantSelections: [],
  files: token
    ? [{ id: "f1", mimeType: "text/plain", name: "notes.txt", sizeBytes: 3, token, type: "file" }]
    : [],
  images: [],
  nonPersistedImageIds: [],
  fileComments: [],
  mentions: [],
  pastedTexts: [],
  terminalContexts: [],
  prompt,
  skills: [],
});

const turn = (id: string, prompt: string, token?: string): LynxQueuedComposerTurn => ({
  id,
  createdAt: "2026-12-18T00:00:00.000Z",
  previewText: prompt,
  content: content(prompt, token),
  modelSelection: { provider: "codex", model: "gpt-5" } as never,
  runtimeMode: "full-access",
  interactionMode: "default",
});

afterEach(() => {
  useLynxComposerQueueStore.setState(useLynxComposerQueueStore.getInitialState(), true);
});

describe("Lynx composer queue", () => {
  it("keeps queued turns in order and puts a failed one back at the front", () => {
    const store = useLynxComposerQueueStore.getState();
    store.enqueue("t1", turn("a", "first"));
    store.enqueue("t1", turn("b", "second"));
    const removed = store.remove("t1", "a");
    expect(removed?.id).toBe("a");
    store.insert("t1", removed!, 0);
    expect(
      useLynxComposerQueueStore.getState().queuesByThreadId.t1?.turns.map((entry) => entry.id),
    ).toEqual(["a", "b"]);
  });

  it("clears the pause markers together with the last queued turn", () => {
    const store = useLynxComposerQueueStore.getState();
    store.enqueue("t1", turn("a", "first"));
    store.pauseAfterStop("t1", "turn-1");
    expect(useLynxComposerQueueStore.getState().queuesByThreadId.t1?.stoppedTurnId).toBe("turn-1");
    store.resume("t1", "turn-1");
    expect(useLynxComposerQueueStore.getState().queuesByThreadId.t1).toMatchObject({
      stoppedTurnId: null,
      resumedTurnId: "turn-1",
    });
    store.remove("t1", "a");
    expect(useLynxComposerQueueStore.getState().queuesByThreadId.t1).toBeUndefined();
  });

  it("holds a queued turn's picked files until it leaves the queue", () => {
    useLynxComposerQueueStore.getState().enqueue("t1", turn("a", "", "token-1"));
    expect(lynxComposerQueueOwnsToken("token-1")).toBe(true);
    useLynxComposerQueueStore.getState().remove("t1", "a");
    expect(lynxComposerQueueOwnsToken("token-1")).toBe(false);
  });

  it("previews the first line, or the attachment when there is no text", () => {
    expect(
      compactQueuedComposerPreview(buildLynxQueuedPreviewText(content("\n- fix the test\nmore"))),
    ).toBe("fix the test");
    expect(buildLynxQueuedPreviewText(content("", "token-1"))).toBe("File: notes.txt");
  });

  it("sends a steer with the running turn it redirects", () => {
    const base = {
      assistantDeliveryMode: "streaming",
      commandId: "c",
      createdAt: "2026-12-18T00:00:00.000Z",
      interactionMode: "default",
      messageId: "m",
      modelSelection: { provider: "codex", model: "gpt-5" },
      runtimeMode: "full-access",
      text: "go",
      threadId: "t1",
    } as const;
    expect(
      buildComposerTurnStartCommand({
        ...base,
        dispatchMode: "steer",
        expectedActiveTurnId: "turn-1",
      } as never),
    ).toMatchObject({ dispatchMode: "steer", expectedActiveTurnId: "turn-1" });
    const plain = buildComposerTurnStartCommand(base as never) as Record<string, unknown>;
    expect("dispatchMode" in plain).toBe(false);
    expect("expectedActiveTurnId" in plain).toBe(false);
  });
});
