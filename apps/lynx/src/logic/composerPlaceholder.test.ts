import { describe, expect, it } from "@rstest/core";

import {
  resolveChatComposerPlaceholder,
  resolveEmptyComposerEditorMinHeightPx,
  resolveSessionPhase,
} from "./composerPlaceholder";

describe("composer placeholder", () => {
  it("reserves the wrapped placeholder height across pane widths", () => {
    const wrapping = {
      chatFontSizePx: 18,
      placeholder: "Add feedback to refine the plan, or leave this blank to implement it",
    };
    expect(resolveEmptyComposerEditorMinHeightPx({ ...wrapping, availableWidthPx: 1024 })).toBe(39);
    expect(resolveEmptyComposerEditorMinHeightPx({ ...wrapping, availableWidthPx: 328 })).toBe(
      58.5,
    );
    expect(resolveEmptyComposerEditorMinHeightPx({ ...wrapping, availableWidthPx: 192 })).toBe(
      97.5,
    );
    expect(resolveEmptyComposerEditorMinHeightPx({ ...wrapping, availableWidthPx: 0 })).toBe(39);
    expect(
      resolveEmptyComposerEditorMinHeightPx({ availableWidthPx: 192, chatFontSizePx: 18 }),
    ).toBe(39);
  });
});

describe("resolveChatComposerPlaceholder", () => {
  const idle = {
    approvalPending: false,
    pendingQuestion: null,
    planFollowUp: false,
    subagent: false,
    phase: "ready",
  } as const;

  it("prefers pending interactions over the session phase", () => {
    expect(resolveChatComposerPlaceholder({ ...idle, approvalPending: true })).toBe(
      "Resolve this approval request to continue",
    );
    expect(resolveChatComposerPlaceholder({ ...idle, pendingQuestion: { freeform: true } })).toBe(
      "Type your answer to continue",
    );
    expect(resolveChatComposerPlaceholder({ ...idle, pendingQuestion: { freeform: false } })).toBe(
      "Or type your own answer…",
    );
    expect(resolveChatComposerPlaceholder({ ...idle, subagent: true })).toBe(
      "Message this subagent",
    );
  });

  it("follows the session phase for an ordinary thread", () => {
    expect(resolveChatComposerPlaceholder({ ...idle, phase: "running" })).toBe(
      "Ask for follow-up changes",
    );
    expect(resolveChatComposerPlaceholder({ ...idle, phase: "disconnected" })).toBe(
      "Do anything in Synara",
    );
    expect(resolveChatComposerPlaceholder(idle)).toBe("Do anything in Synara");
  });

  it("reads a missing or closed session as disconnected", () => {
    expect(
      [null, "closed", "connecting", "running", "ready", "error"].map(resolveSessionPhase),
    ).toEqual(["disconnected", "disconnected", "connecting", "running", "ready", "ready"]);
  });

  it("maps raw orchestration statuses the way the web store's legacy mapping does", () => {
    expect(
      ["idle", "stopped", "starting", "running", "ready", "interrupted", "error"].map(
        resolveSessionPhase,
      ),
    ).toEqual(["disconnected", "disconnected", "connecting", "running", "ready", "ready", "ready"]);
  });
});
