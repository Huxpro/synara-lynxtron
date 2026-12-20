import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  DOCK_ADD_PANEL,
  DOCK_TOGGLE,
  NAVIGATION_TARGETS,
  openDockWithPane,
  openKanbanSurface,
  openSettings,
  pick,
  SETTINGS_SECTION_LABELS,
  settledBox,
  showAppSidebar,
} from "./comparison-navigation.mjs";

/** A driver that records taps and finds whatever `visible` currently lists. */
function fakeDriver(kind, visible, onTap = () => undefined) {
  const taps = [];
  const key = (target) => JSON.stringify(target);
  return {
    kind,
    taps,
    find: async (target) => (visible.has(key(target)) ? { x: 100, y: 10, width: 40 } : null),
    tap: async (target) => {
      taps.push(target);
      onTap(target, visible, key);
    },
  };
}

describe("comparison navigation", () => {
  it("resolves one target per renderer, shared ones for both", () => {
    for (const kind of ["electron", "native"]) {
      expect(pick({ kind }, NAVIGATION_TARGETS.pullRequests)).toEqual({ label: "Code review" });
      expect(pick({ kind }, NAVIGATION_TARGETS.appSidebar)).toEqual({ label: "Home" });
    }
    expect(pick({ kind: "electron" }, NAVIGATION_TARGETS.settingsShown)).toEqual({
      selector: "button",
      text: "Keyboard shortcuts",
    });
    expect(pick({ kind: "native" }, NAVIGATION_TARGETS.settingsShown)).toEqual({
      label: "Keyboard shortcuts",
    });
  });

  it("names settings sections as upstream's catalog does", () => {
    const navigation = readFileSync(
      new URL("../apps/web/src/settingsNavigation.ts", import.meta.url),
      "utf8",
    );
    const messages = JSON.parse(
      readFileSync(
        new URL("../packages/shared/src/locales/en/settings.json", import.meta.url),
        "utf8",
      ),
    );
    for (const [section, label] of Object.entries(SETTINGS_SECTION_LABELS)) {
      const key = new RegExp(
        `id: "${section}",\\s+group: "[a-z]+",\\s+label: "settings:([A-Za-z_]+)"`,
      ).exec(navigation)?.[1];
      expect(key, section).toBeTruthy();
      expect(messages[key], section).toBe(label);
    }
  });

  it("opens Settings from the account menu on both renderers", async () => {
    const electron = fakeDriver("electron", new Set());
    await openSettings(electron);
    expect(electron.taps).toEqual([
      { label: "Sign in" },
      { selector: '[role="menuitem"]', text: "Settings" },
    ]);

    const native = fakeDriver("native", new Set());
    await openSettings(native);
    expect(native.taps).toEqual([
      { label: "Sign in" },
      { text: "Settings", within: ".AppRailAccountMenu" },
    ]);
  });

  it("returns both renderers to the app sidebar through the rail's Home", async () => {
    const newThread = (kind) => JSON.stringify(pick({ kind }, NAVIGATION_TARGETS.newThread));
    for (const kind of ["electron", "native"]) {
      const inApp = fakeDriver(kind, new Set([newThread(kind)]));
      await showAppSidebar(inApp);
      expect(inApp.taps).toEqual([{ label: "Home" }]);

      const inSettings = fakeDriver(kind, new Set(), (_target, visible) =>
        visible.add(newThread(kind)),
      );
      await showAppSidebar(inSettings);
      expect(inSettings.taps).toEqual([{ label: "Home" }]);
    }
  });

  it("reaches the Kanban board through Tasks; Electron also picks the Kanban view", async () => {
    const newThread = (kind) => JSON.stringify(pick({ kind }, NAVIGATION_TARGETS.newThread));
    const electron = fakeDriver("electron", new Set([newThread("electron")]));
    await openKanbanSurface(electron);
    expect(electron.taps).toEqual([
      { label: "Home" },
      { label: "Tasks" },
      { selector: "button", text: "Kanban" },
    ]);
    const active = JSON.stringify(pick({ kind: "native" }, NAVIGATION_TARGETS.kanbanActive));
    const native = fakeDriver("native", new Set([newThread("native")]), (target, visible) => {
      if (target.label === "Tasks") visible.add(active);
    });
    await openKanbanSurface(native);
    expect(native.taps).toEqual([{ label: "Home" }, { label: "Tasks" }]);
  });

  it("repeats a Native rail tap the app did not react to, and stops once it did", async () => {
    const newThread = JSON.stringify(pick({ kind: "native" }, NAVIGATION_TARGETS.newThread));
    const active = JSON.stringify(pick({ kind: "native" }, NAVIGATION_TARGETS.kanbanActive));
    let tasksTaps = 0;
    // The first Tasks tap is dropped; the second one lands.
    const native = fakeDriver("native", new Set([newThread]), (target, visible) => {
      if (target.label !== "Tasks") return;
      tasksTaps += 1;
      if (tasksTaps === 2) visible.add(active);
    });
    await openKanbanSurface(native);
    expect(native.taps).toEqual([{ label: "Home" }, { label: "Tasks" }, { label: "Tasks" }]);
  }, 10_000);

  it("opens a pane from the empty dock's launcher and leaves a populated dock alone", async () => {
    const launcher = { label: "Open Files" };
    const empty = fakeDriver("electron", new Set(), (target, visible, key) => {
      if (key(target) === key(DOCK_TOGGLE)) visible.add(key(launcher));
      if (key(target) === key(launcher)) visible.add(key(DOCK_ADD_PANEL));
    });
    await openDockWithPane(empty, "Open Files");
    expect(empty.taps).toEqual([DOCK_TOGGLE, launcher]);

    const populated = fakeDriver("native", new Set([JSON.stringify(DOCK_ADD_PANEL)]));
    await openDockWithPane(populated, "Open Files");
    expect(populated.taps).toEqual([]);
  });

  it("waits out a surface that holds still before its last move", async () => {
    // A Lynx for Web dialog keeps its entering pose for ~380 ms, then jumps into place.
    let clock = 0;
    const looks = [];
    const driver = {
      kind: "native",
      find: async () => {
        clock += 150;
        const box = clock <= 450 ? { x: 524.5, y: 593.8 } : { x: 522.2, y: 597.5 };
        looks.push(box.x);
        return box;
      },
    };
    const twoLooks = await settledBox(driver, { label: "trigger" });
    expect(twoLooks.x).toBe(524.5);

    clock = 0;
    const quiet = await settledBox(
      driver,
      { label: "trigger" },
      { quietMs: 600, now: () => clock },
    );
    expect(quiet.x).toBe(522.2);
  });
});
