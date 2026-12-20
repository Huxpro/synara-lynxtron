import { act, render } from "@lynx-js/react/testing-library";
import { createElement } from "@lynx-js/react";
import { afterEach, beforeEach, describe, expect, it } from "@rstest/core";

import { setLynxReducedMotion } from "../platform/motion.lynx";
import { useSmoothStreamedText } from "./useSmoothStreamedText.lynx";

function Probe(props: { readonly text: string; readonly streaming: boolean }) {
  const shown = useSmoothStreamedText(props.text, props.streaming);
  return createElement("text", { className: "Probe", "data-length": shown.length }, shown);
}

const shownLength = () =>
  Number(elementTree.root?.querySelector(".Probe")?.getAttribute("data-length") ?? -1);
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const LONG = `Hello${" world".repeat(40)}`;

describe("useSmoothStreamedText on Lynx", () => {
  beforeEach(() => setLynxReducedMotion(false));
  afterEach(() => setLynxReducedMotion(false));

  it("reveals an appended streaming delta over several frames, as upstream does", async () => {
    const view = render(createElement(Probe, { text: "Hello", streaming: true }));
    expect(shownLength()).toBe(5);
    await act(async () => view.rerender(createElement(Probe, { text: LONG, streaming: true })));
    await wait(60);
    expect(shownLength()).toBeGreaterThan(5);
    expect(shownLength()).toBeLessThan(LONG.length);
    await wait(4000);
    expect(shownLength()).toBe(LONG.length);
  });

  it("shows the whole text at once when the host reduces motion", async () => {
    await act(async () => setLynxReducedMotion(true));
    const view = render(createElement(Probe, { text: "Hello", streaming: true }));
    await act(async () => view.rerender(createElement(Probe, { text: LONG, streaming: true })));
    expect(shownLength()).toBe(LONG.length);
  });

  it("shows settled text at once", async () => {
    const view = render(createElement(Probe, { text: "Hello", streaming: false }));
    await act(async () => view.rerender(createElement(Probe, { text: LONG, streaming: false })));
    expect(shownLength()).toBe(LONG.length);
  });
});
