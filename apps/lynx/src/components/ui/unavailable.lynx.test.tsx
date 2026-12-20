import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { fireEvent, render } from "@lynx-js/react/testing-library";

import { Button } from "./button.lynx";
import { useLynxInteractiveState } from "./interactive-state.lynx";
import { readLynxToasts, toastManager } from "./toast.lynx";
import { LynxUnavailable } from "./unavailable.lynx";

function Pressable(props: { readonly unavailable?: string | null; readonly onTap: () => void }) {
  const interaction = useLynxInteractiveState({
    baseClassName: "Pressable",
    accessibleLabel: "Pressable",
    unavailable: props.unavailable,
    onActivate: props.onTap,
  });
  return <view className={interaction.className} {...interaction.eventProps} />;
}

function query(selector: string) {
  const element = elementTree.root?.querySelector(selector);
  if (!element) throw new Error(`expected ${selector}`);
  return element;
}

afterEach(() => {
  toastManager.close();
});

describe("LynxUnavailable", () => {
  it("dims an interactive control and announces instead of activating it", () => {
    const onTap = rs.fn();
    render(<Pressable unavailable="The Spaces panel" onTap={onTap} />);

    const element = query(".Pressable");
    expect(element.getAttribute("class")).toContain("ui-unavailable");
    expect(element.getAttribute("accessibility-value")).toBe("Not available in the Native app yet");
    fireEvent.tap(element);
    expect(onTap).not.toHaveBeenCalled();
    expect(readLynxToasts().map((toast) => toast.title)).toEqual([
      "The Spaces panel is not available in the Native app yet",
    ]);
  });

  it("leaves a control alone when the feature is null", () => {
    const onTap = rs.fn();
    render(
      <LynxUnavailable feature={null}>
        <Pressable onTap={onTap} />
      </LynxUnavailable>,
    );

    const element = query(".Pressable");
    expect(element.getAttribute("class")).not.toContain("ui-unavailable");
    fireEvent.tap(element);
    expect(onTap).toHaveBeenCalledTimes(1);
    expect(readLynxToasts()).toEqual([]);
  });

  it("reaches a Button through the scope without changing its props", () => {
    const onClick = rs.fn();
    render(
      <LynxUnavailable feature="The app tour">
        <Button onClick={onClick}>Replay</Button>
      </LynxUnavailable>,
    );

    const button = query(".LxButton");
    expect(button.getAttribute("class")).toContain("ui-unavailable");
    fireEvent.tap(button);
    expect(onClick).not.toHaveBeenCalled();
    expect(readLynxToasts().map((toast) => toast.title)).toEqual([
      "The app tour is not available in the Native app yet",
    ]);
  });

  it("dims through the shared disabled opacity token, inline so no control rule outranks it", () => {
    render(
      <LynxUnavailable feature="Layout">
        <Pressable onTap={() => {}} />
        <Button>Open</Button>
      </LynxUnavailable>,
    );

    for (const selector of [".Pressable", ".LxButton"]) {
      expect(query(selector).getAttribute("style")).toContain(
        "opacity: var(--control-disabled-opacity)",
      );
    }
  });
});
