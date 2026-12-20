import { beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, fireEvent, render } from "@lynx-js/react/testing-library";
import { createActiveTrailStore } from "@synara-web/components/chat/messageTrail.logic";

import { TranscriptMessageTrail } from "./Transcript";

const rows = Array.from({ length: 6 }, (_, index) => ({
  kind: "message",
  id: `row-${index}`,
  message: { id: `message-${index}`, role: "user", text: `Question ${index}` },
})) as never;

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

async function renderTrail() {
  const onSelect = rs.fn();
  const activeStore = createActiveTrailStore();
  const { container } = render(
    <TranscriptMessageTrail
      activeStore={activeStore}
      onSelect={onSelect}
      rows={rows}
      viewportWidth={1200}
    />,
  );
  await settle();
  const ticks = () =>
    Array.from(container.querySelectorAll<HTMLElement>(".TranscriptMessageTrailTick"));
  const items = () =>
    Array.from(container.querySelectorAll<HTMLElement>(".TranscriptMessageTrailItem"));
  const track = container.querySelector<HTMLElement>(".TranscriptMessageTrailTrack")!;
  return { activeStore, items, onSelect, ticks, track };
}

describe("transcript message trail", () => {
  beforeEach(() => {
    // The testing environment does not implement this element API yet.
    const mainThread = (
      globalThis as unknown as { lynxTestingEnv: { mainThread: { globalThis: object } } }
    ).lynxTestingEnv.mainThread.globalThis;
    Object.assign(mainThread, {
      __QuerySelectorAll: (element: Element, selector: string) =>
        Array.from(element.querySelectorAll(selector)),
    });
  });

  it("paints the active and visible ticks from the store", async () => {
    const trail = await renderTrail();
    trail.activeStore.set({
      currentId: "message-1" as never,
      visibleIds: ["message-2", "message-3"] as never,
    });
    await settle();
    expect(trail.ticks().map((tick) => tick.style.opacity)).toEqual([
      "0.2",
      "0.9",
      "0.52",
      "0.52",
      "0.2",
      "0.2",
    ]);
  });

  it("fans the ticks out around a focused item and activates it from the keyboard", async () => {
    const trail = await renderTrail();
    fireEvent.focus(trail.items()[2]!);
    await settle();
    expect(trail.ticks().map((tick) => tick.style.width)).toEqual([
      "12px",
      "20px",
      "30px",
      "20px",
      "12px",
      "6px",
    ]);
    expect(trail.items()[2]!.textContent).toContain("Question 2");
    fireEvent.keydown(trail.track, { key: "Enter" });
    expect(trail.onSelect).toHaveBeenCalledWith("message-2");
    fireEvent.blur(trail.items()[2]!);
    await settle();
    expect(trail.ticks().every((tick) => tick.style.width === "6px")).toBe(true);
    expect(trail.items()[2]!.textContent).toBe("");
  });

  it("selects the tapped message", async () => {
    const trail = await renderTrail();
    fireEvent.tap(trail.items()[4]!);
    expect(trail.onSelect).toHaveBeenCalledWith("message-4");
  });
});
