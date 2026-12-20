import { afterEach, beforeEach, expect, it, rs } from "@rstest/core";

beforeEach(() => {
  rs.resetModules();
  rs.stubGlobal("NativeModules", {
    bridge: {
      call: (_name: string, _params: unknown, reply: (value: string) => void) => reply("{}"),
    },
  });
});

afterEach(() => {
  rs.unstubAllGlobals();
});

it("shares the first dump and keeps newer mutations over the snapshot", async () => {
  const { hydrateStorage, webStorage, flushStorage } = await import("./storage");
  const read = rs.fn(async () => ({
    entries: { early: "old", during: "old", removed: "old", untouched: "saved" },
  }));
  webStorage.setItem("early", "new");
  const first = hydrateStorage(read);
  const second = hydrateStorage(read);
  webStorage.setItem("during", "new");
  webStorage.removeItem("removed");
  await Promise.all([first, second, flushStorage()]);
  expect(read).toHaveBeenCalledTimes(1);
  expect(webStorage.getItem("early")).toBe("new");
  expect(webStorage.getItem("during")).toBe("new");
  expect(webStorage.getItem("removed")).toBeNull();
  expect(webStorage.getItem("untouched")).toBe("saved");
});

it("does not resurrect cleared keys when the dump arrives", async () => {
  const { hydrateStorage, webStorage, flushStorage } = await import("./storage");
  const first = hydrateStorage(async () => ({ entries: { removed: "old" } }));
  webStorage.clear();
  webStorage.setItem("later", "new");
  await Promise.all([first, flushStorage()]);
  expect(webStorage.getItem("removed")).toBeNull();
  expect(webStorage.getItem("later")).toBe("new");
});
