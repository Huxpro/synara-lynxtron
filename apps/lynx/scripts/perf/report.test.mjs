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
