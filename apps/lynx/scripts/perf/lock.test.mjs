import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const lockModule = new URL("./lock.mjs", import.meta.url).href;

// Each waiter takes the lock, records its name, holds it briefly, releases it.
const waiter = (dir, name, holdMs) =>
  spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `const { acquirePerfLock } = await import(${JSON.stringify(lockModule)});
       const release = await acquirePerfLock({ timeoutMs: 20000 });
       const { appendFileSync } = await import("node:fs");
       appendFileSync(${JSON.stringify(join(dir, "order"))}, ${JSON.stringify(name)} + "\\n");
       await new Promise((r) => setTimeout(r, ${holdMs}));
       release();`,
    ],
    { env: { ...process.env, TMPDIR: dir }, stdio: "inherit" },
  );
const exited = (child) => new Promise((resolve) => child.on("exit", resolve));

test("waiters get the lock in the order they started waiting", async () => {
  const dir = mkdtempSync(join(tmpdir(), "perf-lock-"));
  try {
    const first = waiter(dir, "a", 1500);
    await new Promise((r) => setTimeout(r, 400));
    const second = waiter(dir, "b", 200);
    await new Promise((r) => setTimeout(r, 300));
    const third = waiter(dir, "c", 200);
    await Promise.all([first, second, third].map(exited));
    const { readFileSync } = await import("node:fs");
    assert.deepEqual(readFileSync(join(dir, "order"), "utf8").trim().split("\n"), ["a", "b", "c"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a dead holder and dead waiters do not block the queue", async () => {
  const dir = mkdtempSync(join(tmpdir(), "perf-lock-"));
  try {
    const dead = 2 ** 22 + 12345;
    writeFileSync(
      join(dir, "synara-perf-compare.lock"),
      JSON.stringify({ pid: dead, root: "/gone", at: 1 }),
    );
    const { mkdirSync } = await import("node:fs");
    mkdirSync(join(dir, "synara-perf-compare.lock.queue"));
    writeFileSync(
      join(dir, "synara-perf-compare.lock.queue", `${String(1).padStart(15, "0")}-${dead}.json`),
      JSON.stringify({ pid: dead, at: 1 }),
    );
    const code = await exited(waiter(dir, "a", 0));
    assert.equal(code, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
