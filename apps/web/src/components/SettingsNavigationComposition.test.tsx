import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { SettingsNavigationComposition } from "./SettingsNavigationComposition";
import { resolveSettingsNavigationCompositionGroups } from "./SettingsNavigationComposition.logic";

describe("SettingsNavigationComposition", () => {
  it("keeps the canonical group and item order while projecting availability", () => {
    const groups = resolveSettingsNavigationCompositionGroups({
      activeSection: "appearance",
      availableSections: ["general", "appearance"],
    });

    // Upstream's settings redesign (v1.5.4): a pinned group without a heading, then five.
    expect(groups.map((group) => group.label)).toEqual([
      "You",
      "Synara",
      "Agents",
      "Connections",
      "Workspace",
      "System",
    ]);
    expect(groups.map((group) => group.hideLabel)).toEqual([
      true,
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(groups[0]?.items.map((item) => item.id)).toEqual(["profile", "accounts"]);
    expect(groups[1]?.items.slice(0, 3).map((item) => item.id)).toEqual([
      "general",
      "appearance",
      "layout",
    ]);
    expect(groups[1]?.items.find((item) => item.id === "appearance")).toMatchObject({
      active: true,
      available: true,
    });
    expect(groups[0]?.items.find((item) => item.id === "profile")).toMatchObject({
      active: false,
      available: false,
    });
  });

  it("renders disabled unavailable rows from the same physical composition", () => {
    const markup = renderToStaticMarkup(
      <SettingsNavigationComposition
        activeSection="general"
        availableSections={["general", "appearance"]}
        onSelectSection={vi.fn()}
      />,
    );

    expect(markup).toContain('aria-label="Settings sections"');
    expect(markup).toContain('aria-label="General"');
    expect(markup).toContain('aria-label="Appearance"');
    expect(markup).toContain("General");
    expect(markup).toContain("Appearance");
    expect(markup).toContain("Providers");
    // The pinned group has no visible heading.
    expect(markup).not.toContain(">You<");
    expect(markup).toContain("disabled");
  });
});
