import { render } from "@lynx-js/react/testing-library";
import { describe, expect, it, rs } from "@rstest/core";
import { readFileSync } from "node:fs";

import { EmptyThreadContextTray } from "./EmptyThreadContextTray.lynx";

const defaultProps = {
  branch: null,
  envMode: "local" as const,
  onTemporaryChange: rs.fn(),
  projectName: "Environment Current",
  temporary: false,
};

describe("empty Thread context tray", () => {
  it("does not invent a branch when the server snapshot has none", () => {
    render(<EmptyThreadContextTray {...defaultProps} />);

    // A local thread shows no environment chip (upstream marks only Worktree).
    const statuses = elementTree.root?.querySelectorAll(".EmptyThreadContextStatus");
    expect(statuses).toHaveLength(0);
    expect(elementTree.root?.textContent).toContain("Environment Current");
    expect(elementTree.root?.textContent).not.toContain("Worktree");
    expect(elementTree.root?.textContent).not.toContain("main");
  });

  it("puts the computer control first, before the project", () => {
    render(
      <EmptyThreadContextTray
        {...defaultProps}
        computerControl={<text className="TestComputerControl">This computer</text>}
      />,
    );

    const text = elementTree.root?.textContent ?? "";
    expect(elementTree.root?.querySelectorAll(".TestComputerControl")).toHaveLength(1);
    expect(text.indexOf("This computer")).toBeGreaterThanOrEqual(0);
    expect(text.indexOf("This computer")).toBeLessThan(text.indexOf("Environment Current"));
  });

  it("renders the exact branch supplied by the server snapshot", () => {
    render(<EmptyThreadContextTray {...defaultProps} branch="feature/fidelity" />);

    const statuses = elementTree.root?.querySelectorAll(".EmptyThreadContextStatus");
    expect(statuses).toHaveLength(1);
    expect(elementTree.root?.textContent).toContain("feature/fidelity");
  });

  it("renders live environment and temporary controls for landing drafts", () => {
    const onEnvModeChange = rs.fn();
    const onTemporaryChange = rs.fn();
    render(
      <EmptyThreadContextTray
        {...defaultProps}
        onEnvModeChange={onEnvModeChange}
        onTemporaryChange={onTemporaryChange}
        projectControl={<text className="ProjectControl">github</text>}
      />,
    );

    expect(elementTree.root?.querySelector(".ProjectControl")?.textContent).toBe("github");
    expect(elementTree.root?.textContent).toContain("Temporary");
    // Upstream's composer row: a Worktree checkbox after Temporary, unchecked for Local.
    const worktree = elementTree.root?.querySelector(".EmptyThreadWorktreeToggle");
    expect(worktree?.textContent).toBe("Worktree");
    expect(worktree?.getAttribute("accessibility-label")).toBe("Worktree");
    expect(worktree?.getAttribute("class")).not.toContain("EmptyThreadWorktreeToggle--checked");
  });

  it("resolves toolbar icon paint explicitly instead of relying on SVG inheritance", () => {
    const source = readFileSync(
      new URL("./EmptyThreadContextTray.lynx.tsx", import.meta.url),
      "utf8",
    );

    expect(source).toContain('const secondaryIconColor = semanticIconColor("secondary")');
    expect(source.match(/color=\{secondaryIconColor\}/g)).toHaveLength(3);
    expect(source).toContain('? semanticIconColor("accent")');
    expect(source).not.toContain("svgColors.accentForeground");
  });
});
