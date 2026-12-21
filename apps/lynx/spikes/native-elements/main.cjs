const { app, LynxWindow } = require("lynxtron");
const path = require("node:path");
const fs = require("node:fs");
const out = process.env.PROBE_OUT || "/tmp/ne-probe.jsonl";
app.whenReady().then(() => {
  const w = new LynxWindow({
    width: 900, height: 900, x: 40, y: 40, show: false, title: "ne-probe",
    lynxPreference: { preload: path.join(__dirname, "preload.cjs") },
  });
  w.showInactive();
  w.loadFile(path.join(__dirname, "dist", "main.lynx.bundle"), {
    globalProps: { mode: process.env.PROBE_MODE || "markdown", rows: Number(process.env.PROBE_ROWS || 40), reps: Number(process.env.PROBE_REPS || 12), holdMs: Number(process.env.PROBE_HOLD || 30000) },
  });
});
