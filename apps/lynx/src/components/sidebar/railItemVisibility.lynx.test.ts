import { beforeEach, describe, expect, it } from "@rstest/core";
import { readFileSync } from "node:fs";

import { DEFAULT_HIDDEN_RAIL_ITEMS } from "@synara-web/appRail.logic";
import { APP_SETTINGS_STORAGE_KEY } from "@synara-web/appSettingsStorageProjection.logic";

import { webStorage } from "../../platform/storage";
import { readHiddenRailItems, writeRailItemVisible } from "./railItemVisibility.lynx";

const stored = () => JSON.parse(webStorage.getItem(APP_SETTINGS_STORAGE_KEY) ?? "{}");

describe("rail item visibility", () => {
  beforeEach(() => {
    webStorage.removeItem(APP_SETTINGS_STORAGE_KEY);
  });

  it("starts from upstream's default, with Tasks standing for Kanban", () => {
    expect(readHiddenRailItems()).toEqual(
      DEFAULT_HIDDEN_RAIL_ITEMS.map((id) => (id === "kanban" ? "tasks" : id)),
    );
    expect(readHiddenRailItems()).toContain("pullRequests");
    expect(readHiddenRailItems()).toContain("automations");
  });

  it("reads what Customize stored, and never hides Home", () => {
    webStorage.setItem(
      APP_SETTINGS_STORAGE_KEY,
      JSON.stringify({ hiddenRailItems: ["home", "inbox", "not-an-item", 7] }),
    );
    expect(readHiddenRailItems()).toEqual(["inbox"]);
    webStorage.setItem(APP_SETTINGS_STORAGE_KEY, JSON.stringify({ hiddenRailItems: [] }));
    expect(readHiddenRailItems()).toEqual([]);
  });

  it("shows and hides one item and keeps every other stored setting", () => {
    webStorage.setItem(APP_SETTINGS_STORAGE_KEY, JSON.stringify({ unknownToNative: { a: 1 } }));
    writeRailItemVisible("automations", true);
    expect(readHiddenRailItems()).not.toContain("automations");
    expect(readHiddenRailItems()).toContain("pullRequests");
    expect(stored().unknownToNative).toEqual({ a: 1 });
    writeRailItemVisible("inbox", false);
    expect(readHiddenRailItems()).toContain("inbox");
    writeRailItemVisible("inbox", true);
    expect(readHiddenRailItems()).not.toContain("inbox");
  });

  it("drives the rail and its More menu", () => {
    const rail = readFileSync(new URL("./AppRail.lynx.tsx", import.meta.url), "utf8");
    expect(rail).toContain("hidden: new Set(hiddenItems)");
    expect(rail).not.toContain("DEFAULT_HIDDEN_RAIL_ITEMS");
    expect(rail).toContain(
      "onCheckedChange={(visible) => props.onItemVisibleChange(item.id, visible)}",
    );
    expect(rail).not.toContain("Customize is not available");
  });
});
