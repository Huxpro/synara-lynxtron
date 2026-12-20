import { beforeEach, describe, expect, it } from "@rstest/core";
import { readFileSync } from "node:fs";
import { fireEvent, render, waitFor } from "@lynx-js/react/testing-library";

import { buildFeedbackReport } from "../../logic/feedbackDelivery";
import { FeedbackDialogLynx } from "./FeedbackDialog.lynx";

beforeEach(() => {
  Object.assign(lynx, {
    requestAnimationFrame(callback: () => void) {
      callback();
      return 0;
    },
    createSelectorQuery() {
      return {
        select() {
          return this;
        },
        invoke() {
          return this;
        },
        exec() {},
      };
    },
  });
});

describe("Native Feedback dialog parity", () => {
  it("reuses the shared feedback policy and exposes a real Native form", () => {
    const source = readFileSync(new URL("./FeedbackDialog.lynx.tsx", import.meta.url), "utf8");
    const styles = readFileSync(new URL("./feedback-dialog.css", import.meta.url), "utf8");

    expect(source).toContain("FEEDBACK_CATEGORIES.map");
    // Category and details only, as upstream sends since v2.3.0: no session diagnostics.
    expect(source).toContain(
      'await bridgeCall("feedbackSubmit", { submission: { category, details } });',
    );
    expect(source).not.toContain("windowGetViewport");
    expect(source).not.toContain("getThreadDetailSnapshot");
    expect(source).toContain('placeholder: "Share details (required)"');
    expect(source).toContain("maxlength: 5000");
    expect(source).toContain('t("common:feedbackSendsCategoryAndDetails")');
    expect(source).toContain("props.onOpenChange(false);");
    const hostSource = readFileSync(
      new URL("../../main/desktop/hostServices.ts", import.meta.url),
      "utf8",
    );
    const desktopSource = readFileSync(
      new URL("../../main/desktop/main.ts", import.meta.url),
      "utf8",
    );
    expect(hostSource).toContain('case "feedbackSubmit":');
    expect(hostSource).toContain("buildFeedbackReport({ category: submission.category");
    expect(desktopSource).toContain('name === "feedbackSubmit" ||');
    expect(styles).toMatch(
      /\.FeedbackDialogLynx\s*\{[^}]*width:\s*576px;[^}]*border-radius:\s*18px;/s,
    );
    expect(styles).toMatch(
      /\.FeedbackCategoryChip\s*\{[^}]*border-width:\s*1px;[^}]*border-style:\s*solid;[^}]*border-top-color:\s*var\(--border\);[^}]*border-right-color:\s*var\(--border\);[^}]*border-bottom-color:\s*var\(--border\);[^}]*border-left-color:\s*var\(--border\);/s,
    );
    expect(styles).toMatch(
      /\.FeedbackDetailsInput\s*\{[^}]*min-height:\s*128px;[^}]*border-width:\s*1px;[^}]*border-style:\s*solid;[^}]*border-top-color:\s*var\(--border\);[^}]*border-right-color:\s*var\(--border\);[^}]*border-bottom-color:\s*var\(--border\);[^}]*border-left-color:\s*var\(--border\);/s,
    );
  });

  it("is connected to the shared palette feedback action", () => {
    const paletteSource = readFileSync(
      new URL("./SidebarSearchPalette.lynx.tsx", import.meta.url),
      "utf8",
    );

    expect(paletteSource).toContain("onOpenFeedback={() => setFeedbackOpen(true)}");
    expect(paletteSource).toContain("<FeedbackDialogLynx");
  });

  it("renders Electron-equivalent categories and a gated submit action", async () => {
    render(<FeedbackDialogLynx open onOpenChange={() => undefined} />);

    await waitFor(() =>
      expect(elementTree.root?.querySelector(".FeedbackDialogLynx")).toBeTruthy(),
    );
    expect(elementTree.root?.querySelector(".FeedbackDialogTitle")?.textContent).toBe(
      "Share feedback",
    );
    expect(elementTree.root?.querySelectorAll(".FeedbackCategoryChip")).toHaveLength(6);
    expect(
      elementTree.root
        ?.querySelector(".FeedbackDetailsInput textarea")
        ?.getAttribute("placeholder"),
    ).toBe("Share details (required)");
    const submit = elementTree.root?.querySelector(".FeedbackSubmitButton");
    expect(submit?.getAttribute("accessibility-state")).toBe('{"disabled":true}');

    const bug = elementTree.root?.querySelector('[accessibility-label="Bug feedback"]');
    if (!bug) throw new Error("expected Bug category");
    fireEvent.tap(bug);
    expect(bug.getAttribute("class")).toContain("FeedbackCategoryChip--selected");
  });

  it("opens as upstream's bug report when the rail button asks for the bug category", async () => {
    render(<FeedbackDialogLynx open onOpenChange={() => undefined} initialCategory="bug" />);

    await waitFor(() =>
      expect(elementTree.root?.querySelector(".FeedbackDialogTitle")?.textContent).toBe(
        "Report a bug",
      ),
    );
    expect(
      elementTree.root
        ?.querySelector('[accessibility-label="Bug feedback"]')
        ?.getAttribute("class"),
    ).toContain("FeedbackCategoryChip--selected");

    const railSource = readFileSync(new URL("./AppRailHelp.lynx.tsx", import.meta.url), "utf8");
    expect(railSource).toContain("useFeedbackDialogStore((state) => state.openBugReport)");
    expect(railSource).toContain("<AppRailBugReport onOpen={openBugReport} />");
  });

  it("sends the category and redacted details, and nothing about the session", () => {
    const report = buildFeedbackReport({
      category: "bug",
      details: "Crash with token sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789",
      provider: "codex",
    } as { category: string; details: string });
    expect(Object.keys(report).sort()).toEqual(["category", "details"]);
    expect(report.category).toBe("bug");
    expect(report.details).not.toContain("abcdefghijklmnopqrstuvwxyz0123456789");
    expect(buildFeedbackReport({ details: "x" }).category).toBeNull();
  });
});
