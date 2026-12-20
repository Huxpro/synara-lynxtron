// Markdown report for a bench.mjs result; `node report.mjs <result.json> [--compare-to <earlier.json>]`.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";

import { compare } from "./metrics.mjs";

// How each number is produced and what it is known to over- or under-count. `lower` says which
// direction is better.
export const METRICS = {
  "size.runtimeAppMb": {
    title: "Runtime app on disk (MB)",
    lower: true,
    how: "`du` of the .app that runs: Electron's dev launcher bundle, the staged Lynxtron app.",
    bias: "Neither is a packaged, signed release; Electron's dev bundle has no asar packing and Lynxtron's runtime is the devtool build.",
  },
  "size.rendererCodeMb": {
    title: "Renderer code (MB)",
    lower: true,
    how: "Electron: every .js file of the production web build. Lynx: the main.lynx.bundle.",
    bias: "Lynx counts its whole bundle (template + JS); Electron counts JS only, without CSS or fonts.",
  },
  "coldstart.windowShownMs": {
    title: "Cold start: window on screen (ms)",
    lower: true,
    how: "Process spawn to the window first listed by ScreenCaptureKit (polled every 10 ms).",
    bias: "Electron starts its own backend in this time; Lynx attaches to one that is already running.",
  },
  "coldstart.visuallyCompleteMs": {
    title: "Cold start: visually complete (ms)",
    lower: true,
    how: "Spawn to the first captured frame after which the window stays within 1% (64×40 grey thumbnail, >10 levels) of its frame 6 s after spawn.",
    bias: "Includes Electron's backend start (see backendReadyMs). Capture starts only once the window exists, so content painted before that is stamped at capture start for both.",
  },
  "coldstart.backendReadyMs": {
    title: "Electron: own backend ready (ms)",
    lower: true,
    how: "Spawn to the backend's `startedAt` in server-runtime.json.",
    bias: "Context only: Lynx has no backend of its own.",
  },
  "coldstart.internalFirstContentfulPaintMs": {
    title: "Electron: renderer FCP (ms, internal)",
    lower: true,
    how: "Chromium's first-contentful-paint entry, read over CDP after the run.",
    bias: "Renderer-internal; not comparable with Lynx. Context only.",
  },
  "coldstart.internalUiReadyMs": {
    title: "Lynx: `renderer ui ready` log mark (ms, internal)",
    lower: true,
    how: "Timestamp of the desktop-main log line.",
    bias: "Renderer-internal; not comparable with Electron. Context only.",
  },
  "coldstart.mainStartedMs": {
    title: "Lynx: main process started (ms, internal)",
    lower: true,
    how: "Timestamp of the first `startup` log line.",
    bias: "Context only.",
  },
  "coldstartFresh.visuallyCompleteMs": {
    title: "First launch on a fresh profile: visually complete (ms)",
    lower: true,
    how: "As cold start, on the run that creates the profile (one sample per benchmark).",
    bias: "One sample; no spread.",
  },
  "coldstartFresh.windowShownMs": {
    title: "First launch on a fresh profile: window on screen (ms)",
    lower: true,
    how: "As cold start, on the run that creates the profile.",
    bias: "One sample; no spread.",
  },
  "idle.memoryMb": {
    title: "Idle memory, 11-message thread (MB)",
    lower: true,
    how: "`footprint` phys_footprint summed over the app's process tree, 20 s after both windows settled.",
    bias: "Electron is 4 processes (main, renderer, GPU, utility), backend excluded; Lynx is 1 process.",
  },
  "idle.cpuPct": {
    title: "Idle CPU (% of one core)",
    lower: true,
    how: "`ps` CPU time of the process tree over 10 s of idle, divided by wall time.",
    bias: "10 s window; scheduler noise on a shared machine shows in the spread.",
  },
  "open.firstResponseMs": {
    title: "Open long thread: first visual response (ms)",
    lower: true,
    how: "OS click on the sidebar row (pid-targeted mouse down) to the first frame that changes ≥0.2% of the window.",
    bias: "A hover or press highlight counts as a response.",
  },
  "open.visuallyCompleteMs": {
    title: "Open long thread: visually complete (ms)",
    lower: true,
    how: "Click to the first frame after which the window stays within 1% of its state 5 s later.",
    bias: "Late layout shifts (code highlighting, measured row heights) extend it, as they should.",
  },
  "open.memoryMb": {
    title: "Memory with the long thread open (MB)",
    lower: true,
    how: "`footprint` 8 s after the long thread opened.",
    bias: "As idle memory.",
  },
  "scroll.presentedShare": {
    title: "Scroll: frames presented / display frames",
    lower: false,
    how: "Frames WindowServer composited for the window during the swipes, over the display's frame count for the same time. 40 swipes of 400 px (12 pixel-precise wheel events at 16 ms, gesture phases, no momentum).",
    bias: "A frame is counted only when the window content changed, so a renderer that is already at the scroll limit reads as dropping frames; the workload never reaches either end of the thread.",
  },
  "scroll.missedPer1000": {
    title: "Scroll: missed frames per 1000",
    lower: true,
    how: "Sum over presented-frame intervals of (interval / vsync − 1), per 1000 frames.",
    bias: "As above.",
  },
  "scroll.p95Ms": {
    title: "Scroll: p95 frame interval (ms)",
    lower: true,
    how: "95th percentile of presented-frame intervals inside the swipes.",
    bias: "Display is 60 Hz on this machine, so 16.7 ms is the floor.",
  },
  "scroll.p99Ms": {
    title: "Scroll: p99 frame interval (ms)",
    lower: true,
    how: "99th percentile of presented-frame intervals inside the swipes.",
    bias: "As above.",
  },
  "scroll.maxMs": {
    title: "Scroll: longest frame (ms)",
    lower: true,
    how: "Largest presented-frame interval inside the swipes.",
    bias: "One hitch per run decides it; read with over50Ms.",
  },
  "scroll.over50Ms": {
    title: "Scroll: intervals over 50 ms",
    lower: true,
    how: "Count of presented-frame intervals longer than 50 ms during the swipes.",
    bias: "",
  },
  "scroll.inputToFirstFrameMs": {
    title: "Scroll: input to first moved frame (ms)",
    lower: true,
    how: "Median over swipes of first wheel event to the first frame that changes ≥1% of the window.",
    bias: "Includes WindowServer composition; identical path for both.",
  },
  "scroll.memoryAfterMb": {
    title: "Memory after scrolling the long thread (MB)",
    lower: true,
    how: "`footprint` 6 s after the last swipe.",
    bias: "As idle memory.",
  },
  "stream.firstDeltaShownMs": {
    title: "Streaming: dispatch to first text on screen (ms)",
    lower: true,
    how: "Turn dispatched over RPC to the first frame that changes; the deterministic provider then streams 200 lines at 50 ms.",
    bias: "Includes the backend and provider round trip, the same for both.",
  },
  "stream.missedPer1000": {
    title: "Streaming: missed frames per 1000",
    lower: true,
    how: "Between the first streamed text and completion (provider sends 20 deltas per second), as in scroll. Both apps animate a working indicator every frame while a turn runs, so a missed frame is a stall.",
    bias: "Relies on that indicator animating every frame in both; a renderer that stopped animating it would read as missing frames.",
  },
  "stream.longestGapMs": {
    title: "Streaming: longest gap between frames (ms)",
    lower: true,
    how: "Largest presented-frame interval while streaming.",
    bias: "",
  },
  "stream.completeToSettledMs": {
    title: "Streaming: completion to settled (ms)",
    lower: true,
    how: "Backend reports the turn complete (polled every 20 ms) to the window's visually complete frame.",
    bias: "Polling adds up to 20 ms on the backend side for both.",
  },
  "stream.cpuPct": {
    title: "Streaming: CPU (% of one core)",
    lower: true,
    how: "`ps` CPU time of the app's process tree from dispatch to completion over wall time.",
    bias: "Electron's backend is excluded; the other app also receives the events, idle.",
  },
  "typing.keyToFrameP50Ms": {
    title: "Typing: key to frame, median (ms)",
    lower: true,
    how: "35 letters as pid-targeted key events (SkyLight, with the authentication message Chromium requires) at 150 ms; per key, the first frame in which the composer region (160×24 grey thumbnail) changes. The typed text is then checked in the composer.",
    bias: "A caret blink inside the composer can land in a key's window (~3% of keys) and read as a fast response.",
  },
  "typing.keyToFrameMaxMs": {
    title: "Typing: key to frame, worst key (ms)",
    lower: true,
    how: "As above, the slowest key of a run.",
    bias: "",
  },
  "typing.keysShownPct": {
    title: "Typing: keys that produced a frame within 150 ms (%)",
    lower: false,
    how: "Share of keys whose composer region changed before the next key.",
    bias: "Under 100% means keys were dropped or batched.",
  },
};

const fmt = (s) =>
  !s || !s.n
    ? "—"
    : s.n === 1
      ? `${s.median}`
      : `${s.median} (${s.min}–${s.max}${s.noisePct !== null ? `, ±${round1(s.noisePct / 2)}%` : ""})`;
const round1 = (v) => Math.round(v * 10) / 10;
const verdict = (c, lower) => {
  if (!c || c.verdict === "too few samples" || c.delta === undefined) return c?.verdict ?? "";
  if (c.verdict !== "real") return `within noise (p=${c.p})`;
  const better = lower ? c.delta < 0 : c.delta > 0;
  return `**${better ? "Lynx better" : "Lynx worse"}** (${c.delta > 0 ? "+" : ""}${c.delta}${c.deltaPct !== null ? `, ${c.deltaPct > 0 ? "+" : ""}${c.deltaPct}%` : ""}; p=${c.p})`;
};

export function renderReport(result, previous) {
  const lines = [];
  const env = result.environment ?? {};
  lines.push(`# Electron vs Lynx performance — ${result.runId}`, "");
  if (result.error) lines.push(`> **Run failed:** \`${result.error.split("\n")[0]}\``, "");
  lines.push(
    `Commit \`${env.commit}\`${env.dirty ? " (uncommitted changes)" : ""} on \`${env.branch}\` · Electron ${env.electron} (production web build via \`vite preview\`) · Lynxtron ${env.lynxtron} (bundle \`${env.lynxBundle}\`) · ${env.cpuModel}, ${env.cpus} cores, ${env.memoryGb} GB · display ${env.displays?.map((d) => `${d.width}×${d.height}@${d.hz}Hz`).join(", ")} · ${result.runs} runs per metric.`,
    "",
  );
  lines.push(
    "Each cell is **median (min–max, ±half the IQR as % of the median)**. The last column runs a two-sided Mann–Whitney U test on the two sample sets: *within noise* means the difference is not distinguishable from run-to-run variation at p < 0.05.",
    "",
  );
  lines.push("| Metric | Electron | Lynx | Lynx vs Electron |", "| --- | --- | --- | --- |");
  for (const [key, row] of Object.entries(result.summary ?? {})) {
    const meta = METRICS[key];
    if (!meta) continue;
    lines.push(
      `| ${meta.title} | ${fmt(row.electron)} | ${fmt(row.lynx)} | ${verdict(row.lynxVsElectron, meta.lower)} |`,
    );
  }
  lines.push("");

  if (previous?.summary) {
    lines.push(
      `## Against ${previous.runId} (commit \`${previous.environment?.commit}\`)`,
      "",
      "| Metric | Renderer | Before | After | Change |",
      "| --- | --- | --- | --- | --- |",
    );
    for (const [key, row] of Object.entries(result.summary ?? {})) {
      const meta = METRICS[key];
      if (!meta) continue;
      for (const renderer of ["electron", "lynx"]) {
        const before = previous.summary[key]?.[renderer];
        const after = row[renderer];
        if (!before?.n || !after?.n) continue;
        const c = compare(before, after);
        const text =
          c.verdict === "real"
            ? `**${(meta.lower ? c.delta < 0 : c.delta > 0) ? "better" : "worse"}** (${c.delta > 0 ? "+" : ""}${c.delta}; p=${c.p})`
            : `within noise (${c.delta > 0 ? "+" : ""}${c.delta ?? "?"}; p=${c.p ?? "—"})`;
        lines.push(`| ${meta.title} | ${renderer} | ${fmt(before)} | ${fmt(after)} | ${text} |`);
      }
    }
    lines.push("");
  }

  lines.push("## Noise", "");
  lines.push(
    "The capture's own floor comes from a reference window that changes on every display frame (`probe/pacer.swift`), captured the same way as the apps before and after the run. Missed frames there are the capture's or the machine's, not a renderer's.",
    "",
    "| When | Presented / display frames | Missed per 1000 | p99 (ms) | Max (ms) |",
    "| --- | --- | --- | --- | --- |",
  );
  for (const c of result.calibration ?? [])
    lines.push(
      `| ${c.label} | ${c.presentedShare} | ${c.missedPer1000} | ${c.p99Ms} | ${c.maxMs} |`,
    );
  lines.push(
    "",
    "| Phase | Load (1 min) | CPU busy (% of machine) | Memory free | Other Synara/Lynxtron instances |",
    "| --- | --- | --- | --- | --- |",
  );
  for (const l of result.load ?? [])
    lines.push(
      `| ${l.phase} | ${l.loadavg1} | ${l.cpuBusyPct}% | ${l.memoryFreePct}% | ${l.foreignSynaraProcesses} |`,
    );
  lines.push("");
  const warnings = Object.entries(result.notes ?? {}).filter(([k]) => /warnings|errors/.test(k));
  if (warnings.length) {
    lines.push("## Warnings", "");
    for (const [key, byRenderer] of warnings)
      for (const [renderer, list] of Object.entries(byRenderer))
        lines.push(
          `- ${key} (${renderer}): ${list.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join("; ")}`,
        );
    lines.push("");
  }

  lines.push(
    "## How each metric is measured",
    "",
    "| Metric | How | Known bias |",
    "| --- | --- | --- |",
  );
  for (const key of Object.keys(result.summary ?? {})) {
    const meta = METRICS[key];
    if (meta) lines.push(`| ${meta.title} | ${meta.how} | ${meta.bias || "—"} |`);
  }
  lines.push(
    "",
    "Common to every scenario: both apps run side by side on screen (1280×820 each, never activated), on one backend started by the Electron instance, with data cloned from one seed (the comparison fixture plus a " +
      `${result.seed?.turns ?? "?"}-turn thread, ${result.seed?.messages ?? "?"} messages, ${result.seed?.characters ?? "?"} characters).` +
      " Frames are ScreenCaptureKit window captures (`probe/main.swift`): a frame exists when WindowServer composited new content for the window, stamped with its display time. Input is posted to each app's pid through SkyLight with the window-local point, the way Owl's computer use reaches background windows; both apps get identical events. The Lynx DevTool and Electron's CDP are used only to find element positions before an interaction and to verify the result after it, never to time anything.",
    "",
  );
  return lines.join("\n");
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { "compare-to": { type: "string" } },
  });
  const result = JSON.parse(readFileSync(positionals[0], "utf8"));
  const previous = values["compare-to"]
    ? JSON.parse(readFileSync(values["compare-to"], "utf8"))
    : null;
  const out = join(dirname(positionals[0]), previous ? "report-vs-previous.md" : "report.md");
  writeFileSync(out, renderReport(result, previous));
  console.log(out);
}
