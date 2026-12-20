import assert from "node:assert/strict";
import { test } from "node:test";
import { analyze, HARNESS, renderReport } from "./report.mjs";

test("independent cold starts label both backend timestamps and cannot mix launch modes", () => {
  const result = {
    harness: HARNESS,
    ownBackend: true,
    nodeVersion: "v24",
    environment: { serverEntry: "abcd" },
    samples: { "coldstart.backendReadyMs": { electron: [500], lynx: [600] } },
    runs: 1,
  };
  const run = { ...result, summary: analyze(result) };
  const report = renderReport(run);
  assert.match(report, /Independent backends/);
  assert.match(report, /Own backend listening/);
  assert.doesNotMatch(report, /Lynx has no backend|one backend started by the Electron/);
  assert.throws(() => renderReport(run, { ...run, ownBackend: false }), /Cannot compare/);
  assert.throws(() => renderReport({ ...run, ownBackend: false }, run), /Cannot compare/);
});

test("crossing harness 3 suppresses only timing comparisons affected by late keys", () => {
  const samples = {
    "typing.keyToFrameP50Ms": { electron: [20, 21], lynx: [30, 31] },
    "typing.keyToFrameMaxMs": { electron: [40, 41], lynx: [50, 51] },
    "typing.keysTimedOut": { electron: [0, 0], lynx: [1, 0] },
    "scroll.missedPer1000": { electron: [180, 190], lynx: [310, 330] },
  };
  const format = (harness) => {
    const result = { harness, environment: {}, samples, runs: 2 };
    return { ...result, summary: analyze(result) };
  };
  for (const [a, b] of [
    [3, 2],
    [2, 3],
  ]) {
    const report = renderReport(format(a), format(b));
    const excluded = report
      .split("\n")
      .filter((line) => line.includes("(definition changed between"));
    assert.equal(excluded.length, 4);
    assert.ok(excluded.every((line) => line.startsWith("| Typing: key to frame")));
  }
});
