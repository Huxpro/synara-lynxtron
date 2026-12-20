import { describe, expect, it } from "@rstest/core";

import {
  createSystemAppearanceWatcher,
  parseSystemAppearanceProbeSequence,
} from "./systemAppearance";
import { readFileSync } from "node:fs";

describe("desktop system appearance", () => {
  it("publishes only real system appearance transitions", async () => {
    let nextDark = false;
    const scheduled: { current: (() => void) | null } = { current: null };
    const changes: boolean[] = [];
    let cleared = false;
    const watcher = createSystemAppearanceWatcher({
      initialDark: false,
      readDark: async () => nextDark,
      onChange: (dark) => changes.push(dark),
      schedule: (callback) => {
        scheduled.current = callback;
        return { unref() {} } as ReturnType<typeof setInterval>;
      },
      clear: () => {
        cleared = true;
      },
    });

    await watcher.refresh();
    expect(changes).toEqual([]);
    nextDark = true;
    await scheduled.current?.();
    await scheduled.current?.();
    expect(changes).toEqual([true]);
    nextDark = false;
    await watcher.refresh();
    expect(changes).toEqual([true, false]);
    watcher.dispose();
    expect(cleared).toBe(true);
  });

  it("coalesces slow reads without starving updates and ignores completion after disposal", async () => {
    const complete: Array<(dark: boolean) => void> = [];
    const changes: boolean[] = [];
    const watcher = createSystemAppearanceWatcher({
      initialDark: false,
      readDark: () => new Promise<boolean>((resolve) => complete.push(resolve)),
      onChange: (dark) => changes.push(dark),
      schedule: () => ({ unref() {} }) as ReturnType<typeof setInterval>,
      clear: () => {},
    });
    const first = watcher.refresh();
    await watcher.refresh();
    await watcher.refresh();
    expect(complete).toHaveLength(1);
    complete[0]!(true);
    await Promise.resolve();
    expect(changes).toEqual([true]);
    expect(complete).toHaveLength(2);
    await watcher.refresh();
    watcher.dispose();
    complete[1]!(false);
    await first;
    expect(changes).toEqual([true]);
    expect(complete).toHaveLength(2);
  });

  it("parses only explicit light and dark appearance probe steps", () => {
    expect(parseSystemAppearanceProbeSequence(undefined)).toEqual([]);
    expect(parseSystemAppearanceProbeSequence(" light, dark,invalid,DARK ")).toEqual([
      false,
      true,
      true,
    ]);
  });

  it("desktop bridge exposes the current system appearance on demand", () => {
    const source = readFileSync(new URL("./main.ts", import.meta.url), "utf8");
    expect(source).toMatch(/name === ["']runtimeGetSystemAppearance["']/);
    expect(source).toMatch(/dark: await readCurrentSystemDark\(\)/);
    expect(source).toMatch(/readDark: readCurrentSystemDark/);
    expect(source).toContain("startSystemAppearanceProbe(w, shellPaths.logFile)");
  });
});
