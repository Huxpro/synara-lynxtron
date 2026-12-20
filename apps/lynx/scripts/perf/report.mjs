// Markdown report for a bench.mjs result; `node report.mjs <result.json> [--compare-to <earlier.json>]`.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";

import { compare, holm, summarize } from "./metrics.mjs";

// How each number is produced and what it is known to over- or under-count. `lower` says which
// direction is better.
export const METRICS = {
  "size.runtimeAppMb": {
    title: "Runtime app on disk (MiB)",
    lower: true,
    how: "`du` of the .app that runs: Electron's dev launcher bundle, the staged Lynxtron app.",
    bias: "Neither is a packaged, signed release; Electron's dev bundle has no asar packing and Lynxtron's runtime is the devtool build.",
  },
  "size.rendererAssetsMb": {
    title: "Renderer assets (MiB)",
    lower: true,
    how: "Every file the renderer loads, without .map/.gz/.br: Electron, the production web build (`apps/web/dist`); Lynx, `main.lynx.bundle`, `lazy-bundle/` and `static/`.",
    bias: "The web build ships its icon, image and font sets as files; the Lynx bundle inlines what it uses. Read with the code row.",
  },
  "size.rendererCodeMb": {
    title: "Renderer code (MiB)",
    lower: true,
    how: "Electron: .js, .mjs and .css of the web build. Lynx: every .bundle (main plus lazy bundles).",
    bias: "A Lynx bundle holds the compiled template and styles as well as JS.",
  },
  "size.mainProcessCodeMb": {
    title: "Main-process code (MiB)",
    lower: true,
    how: "Electron: `apps/desktop/dist-electron`. Lynx: everything in `apps/lynx/dist/desktop` that is not renderer (main chunks, native addons, bundled node_modules such as sharp).",
    bias: "The Electron row does not count its node_modules, which the dev runtime resolves from the workspace.",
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
  "coldstart.fromBackendReadyMs": {
    title: "Cold start: backend ready → visually complete (ms, same definition both sides)",
    lower: true,
    how: "From max(spawn, backend ready) to the same visually complete frame as above. Lynx's backend (the host Electron's) is up before Lynx spawns, so for Lynx this is spawn → complete; for Electron it is its own backend's `startedAt` (written once the HTTP server listens) → complete.",
    bias: "Electron's main and renderer start in parallel with its backend (backend ready ≈ 60% of the way to complete), so work Electron overlaps with backend start is not counted; this favours Electron. Read it with the end-to-end row: the true Electron figure for an attached backend lies between the two.",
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
    title: "First launch on a fresh profile: visually complete (ms; not comparable)",
    lower: true,
    how: "As cold start, on the run that creates the profile (one sample per benchmark).",
    bias: "Not comparable: Electron's first launch shows a one-time announcement dialog that Lynx does not have. One sample; no test.",
    exploratoryOnly: true,
  },
  "coldstartFresh.windowShownMs": {
    title: "First launch on a fresh profile: window on screen (ms; not comparable)",
    lower: true,
    how: "As cold start, on the run that creates the profile.",
    bias: "As above.",
    exploratoryOnly: true,
  },
  "idle.memoryMb": {
    title: "Idle memory, 11-message thread (MB)",
    lower: true,
    how: "`footprint` phys_footprint summed over the app's process tree, 20 s after both windows settled; three readings 1 s apart, the median one kept. A process footprint cannot read makes the sample invalid, not 0.",
    bias: "Electron is 4 processes (main, renderer, GPU, utility), backend excluded; Lynx is 1 process. The two apps are read one after the other (order alternates per run), a few seconds apart.",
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
    title: "Open long thread: whole window visually complete (ms)",
    lower: true,
    how: "Click to the first frame after which the window stays within 1% of its state 5 s later. The last turn's text is then checked in the page, and a screenshot is kept per run.",
    bias: "Whole window: the probe's posted mouse moves give Lynx no mouseleave, so after the click the row stays hovered and its hover card is over the transcript during this capture (Electron shows none), so this row includes that card; it is not a transcript-content figure. Read with the transcript row.",
  },
  "open.transcriptCompleteMs": {
    title: "Open long thread: transcript region visually complete (ms)",
    lower: true,
    how: "As the whole-window row, on a capture of the transcript column right of where Lynx places a row's hover card (row's right edge + 272 px) down to the composer. Harness 2 only.",
    bias: "Leaves out the transcript's left strip, which the card can cover.",
  },
  "open.transcriptFirstResponseMs": {
    title: "Open long thread: first change in the transcript region (ms)",
    lower: true,
    how: "Click to the first frame that changes ≥0.2% of the transcript region used by the transcript-complete row. From commit after 9143c7606.",
    bias: "The row's press highlight is outside the region, so this is the first change of the thread content itself.",
  },
  "open.memoryMb": {
    title: "Memory with the long thread open (MB)",
    lower: true,
    how: "`footprint` 8 s after that app's thread settled, which follows its own open capture (5 s), a click into the composer and a settle; each app is timed from its own click and order alternates per run.",
    bias: "As idle memory.",
  },
  "scroll.presentedShare": {
    title: "Scroll: counted frames / display slots during input",
    lower: false,
    how: "Per swipe window, slots = window / vsync, presented = transcript-changing frames inside (capped at the slots). Harness 2: 40 swipes of 400 px (12 pixel-precise wheel events at 16 ms, gesture phases, no momentum), 20 toward the top and 20 back; each swipe waits until the transcript region has not changed by ≥50 px for 250 ms (up to 3 s), and one that had to start before that is not counted. Only frames in which ≥50 px of the transcript region changed are counted, from each swipe's first posted delta to one vsync after its last. Harness 1 (commit 2d7010ed2 and earlier): whole-window frames at a fixed 150 ms cadence, so a swipe's window could hold the previous swipe's late frames or other animations. A run counts only if ≥90% of swipes moved the transcript, ≤10% were not isolated, and the transcript moved away from the start going up and away from the top coming back.",
    bias: "A frame count, not a smoothness score: it says how often the transcript changed while input arrived, not whether motion looked even. The window starts at the first delta, so each swipe's input latency is in it as missed slots; isolated latency is the row to read for responsiveness.",
  },
  "scroll.missedPer1000": {
    title: "Scroll: display slots without a counted frame, per 1000",
    lower: true,
    how: "(slots − presented) per 1000 slots over the swipe windows above.",
    bias: "As above; not a dropped-frame count. The pacer floor (Noise) bounds what the capture misses on an idle window, not under this load.",
  },
  "scroll.p95Ms": {
    title: "Scroll: p95 interval between counted frames (ms)",
    lower: true,
    how: "95th percentile of intervals between counted frames inside each swipe window, the window's edges included.",
    bias: "Display is 60 Hz on this machine, so 16.7 ms is the floor.",
  },
  "scroll.tailMs": {
    title: "Scroll: transcript still changing after the last delta (ms)",
    lower: true,
    how: "Per swipe, last counted frame after the last delta's vsync and before the next swipe, minus the last delta; median over swipes.",
    bias: "No momentum events are sent, but the cause is not identified: catch-up rendering, smooth-scroll interpolation or late layout all count. Harness 1 paused only 150 ms, so its tails are cut at the next swipe (≈210 ms).",
  },
  "scroll.p99Ms": {
    title: "Scroll: p99 interval between counted frames (ms)",
    lower: true,
    how: "99th percentile of intervals between counted frames inside the swipes.",
    bias: "As above.",
  },
  "scroll.maxMs": {
    title: "Scroll: longest interval between counted frames (ms)",
    lower: true,
    how: "Largest interval between counted frames inside the swipes.",
    bias: "One hitch per run decides it; read with over50Ms.",
  },
  "scroll.over50Ms": {
    title: "Scroll: intervals over 50 ms",
    lower: true,
    how: "Count of intervals between counted frames longer than 50 ms during the swipes.",
    bias: "",
  },
  "scroll.returnMismatchPct": {
    title: "Scroll: transcript differs after 20 swipes up and 20 back (% of thumbnail)",
    lower: true,
    how: "Share of the 64×40 grey thumbnail (harness 2: of the transcript region; harness 1: of the window) that differs between the frame before the first swipe (at the bottom of the thread) and the last frame after the same distance back. 0 means it came back to exactly the same place.",
    bias: "Up and down are the same posted distance, so a renderer that loses or rescales wheel deltas, or whose content height changes while rows are measured, does not return; a jump-to-bottom button showing up counts too.",
  },
  "scroll.inputToFirstFrameMs": {
    title: "Scroll: input to first changed frame (ms)",
    lower: true,
    how: "12 isolated swipes of 120 px (3 events), each after 700 ms of no input, alternating direction. First posted delta to the first presented frame in which ≥50 pixels of the transcript region changed at full resolution (display time, not arrival). A run counts only if ≥75% of the swipes showed a change.",
    bias: "Includes WindowServer composition; identical path for both. Frame arrival minus display time is checked per run (warning outside −1…100 ms).",
  },
  "scroll.memoryAfterMb": {
    title: "Memory after scrolling the long thread (MB)",
    lower: true,
    how: "`footprint` 6 s after the last swipe.",
    bias: "As idle memory.",
  },
  "stream.firstTranscriptChangeMs": {
    title:
      "Streaming: dispatch to first transcript region change (ms; may be the prompt, not the reply)",
    lower: true,
    how: "Turn dispatched over RPC to the first frame in which ≥4 pixels of the transcript region changed.",
    bias: "Not the first reply text: the provider's first delta comes ≥50 ms after the turn starts, and many samples are earlier, so the user's own message or a layout shift counts. Read the reply row.",
  },
  "stream.replyShownAfterBackendMs": {
    title: "Streaming: reply on the backend to the transcript changing (ms)",
    lower: true,
    how: "From the first moment the backend's thread holds reply text (polled over RPC every 20 ms) to the first frame at or after it in which ≥4 pixels of the transcript region changed. Harness 2 only.",
    bias: "Polling adds 0–20 ms plus one RPC to the start, the same for both. A prompt or layout change that lands after the reply is on the backend would still count.",
  },
  "stream.transcriptChangesPerSec": {
    title: "Streaming: transcript region changes per second",
    lower: false,
    how: "Frames in which at least 4 pixels of the upper 60% of the transcript column changed at full resolution, from the first streamed text to completion, per second. The provider sends 20 deltas per second.",
    bias: "A region change, not a content update: a renderer that animates the reveal of streamed text (Electron's smooth streamed text) changes the region between deltas, one that paints each delta once does not. Neither reading says how many deltas a frame carries. Read with the trail row.",
  },
  "stream.transcriptTrailMs": {
    title: "Streaming: transcript still changing after completion (ms)",
    lower: true,
    how: "Backend reports the turn complete (polled every 20 ms) to the last frame that changed the transcript region, with the capture kept 3 s past completion; a trail that reaches the end of the capture is invalid. Harness 1 stopped this capture at completion, so its values are renamed to the lower-bound row.",
    bias: "Content is complete on the backend at that moment, so this is how far the display trails it; a reveal animation counts here by design.",
  },
  "stream.transcriptTrailLowerBoundMs": {
    title:
      "Streaming: transcript still changing after completion (ms, lower bound: capture stopped at completion)",
    lower: true,
    how: "Harness 1: as the trail row, but the transcript capture stopped as soon as the backend reported completion.",
    bias: "Cut off at the stop; only says the trail is at least this long.",
  },
  "stream.textGapP95Ms": {
    title: "Streaming: p95 gap between transcript region changes (ms)",
    lower: true,
    how: "95th percentile of the intervals between those transcript updates. 50 ms is the provider's pace.",
    bias: "",
  },
  "stream.textGapMaxMs": {
    title: "Streaming: longest gap between transcript region changes (ms)",
    lower: true,
    how: "Largest interval between transcript updates while streaming.",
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
    how: "35 letters as pid-targeted key events (SkyLight, with the authentication message Chromium requires) at 150 ms; per key, the first frame in which the composer region (160×24 grey thumbnail) changes. A run requires the full composer text and a detected change in every key window (harness 1–2 allowed up to 10% timeouts).",
    bias: "A late frame can fall in the next key window. A caret blink inside the composer can land in a key's window (~3% of keys) and read as a fast response.",
  },
  "typing.keyToFrameMaxMs": {
    title: "Typing: key to frame, worst key (ms)",
    lower: true,
    how: "As above, the slowest key of a run.",
    bias: "",
  },
  "typing.keysTimedOut": {
    title: "Typing: keys with no frame within 150 ms",
    lower: true,
    how: "Keys whose composer region did not change before the next key.",
    bias: "Above 0 means keys were dropped, batched or missed by the thumbnail.",
  },
};

const GROUPS = {
  jsHeap: "JS heaps (V8, region tag 255)",
  malloc: "malloc",
  graphics: "graphics and IOSurface",
  other: "everything else",
};

/** Titles for derived memory rows: `<metric>AfterGc` and `<metric>[AfterGc].<category group>`. */
export function metaFor(key) {
  if (METRICS[key]) return METRICS[key];
  const match = /^(.*?)(AfterGc)?(?:\.(jsHeap|malloc|graphics|other))?$/.exec(key);
  const base = match && METRICS[match[1]];
  if (!base || (!match[2] && !match[3])) return null;
  const parts = [base.title.replace(/ \(MB\)$/, "")];
  if (match[2]) parts.push("after full GC");
  if (match[3]) parts.push(GROUPS[match[3]]);
  return {
    title: `${parts.join(", ")} (MB)`,
    lower: true,
    derived: true,
    how: match[2]
      ? "Right after the plain footprint: HeapProfiler.collectGarbage on the renderer JS heaps (Electron's renderer over CDP; both Lynx VMs, background and main thread, over the DevTool), 3 s, then footprint again. Removes the renderers' pending V8 garbage; Electron's main process is not collected, so this is not all live memory."
      : "Dirty bytes of footprint's region categories for the process tree, grouped.",
    bias: match[3] ? "Category totals count only regions of 1 MB or more." : "",
  };
}

// Three significant figures for display only; statistics use the raw samples.
const num = (v) =>
  v === null || v === undefined || Number.isNaN(v)
    ? "—"
    : Math.abs(v) >= 100
      ? String(Math.round(v))
      : String(Number(v.toPrecision(3)));
const fmt = (s) =>
  !s || (!s.n && !s.invalid)
    ? "—"
    : `${s.n ? (s.n === 1 ? num(s.median) : `${num(s.median)} (${num(s.min)}–${num(s.max)}, n=${s.n})`) : "—"}${s.invalid ? ` ⚠ ${s.invalid} invalid` : ""}`;

/** Bumped when a metric's definition changes; results record the version they were taken with. */
export const HARNESS = 3;

// Harness 1 rows whose names claimed more than they measured.
const LEGACY_KEYS = {
  "stream.firstTextShownMs": "stream.firstTranscriptChangeMs",
  "stream.transcriptTrailMs": "stream.transcriptTrailLowerBoundMs",
};

// Harness-2 runs whose code still listed open's whole-window row as the primary; their JSON summary
// was computed that way, and reports re-rendered later use the transcript-region row.
const OPEN_PRIMARY_WHOLE_WINDOW_COMMITS = ["5c791afb2", "9143c7606"];

// Rows whose definition changed in harness 2; across harness versions they are shown, not tested.
const CHANGED_IN_HARNESS_2 =
  /^scroll\.(presentedShare|missedPer1000|p95Ms|p99Ms|maxMs|over50Ms|tailMs|returnMismatchPct)$|^stream\./;

/** A result with harness-1 keys renamed to what they measured. */
export function normalize(result) {
  if (!result || (result.harness ?? 1) >= 2 || result.normalized) return result;
  const rename = (table) =>
    table && Object.fromEntries(Object.entries(table).map(([k, v]) => [LEGACY_KEYS[k] ?? k, v]));
  return {
    ...result,
    normalized: true,
    samples: rename(result.samples),
    sampleRuns: rename(result.sampleRuns),
    notes: rename(result.notes),
  };
}

/**
 * Declared before the runs that use them: the comparisons the report draws conclusions from. Holm
 * controls the family-wise error over these; every other row is exploratory. Harness 2 judges open on the transcript region, since Lynx's hover card is in the whole window (stated to the optimisation sessions before the first harness-2 run, though the code at 5c791afb2/9143c7606 still listed the whole-window row; the report shows both). Harness 1's streaming
 * primary turned out not to measure the first reply text; it stays in that family under its honest
 * name, and harness 2 replaces it with the reply row.
 */
export function primaryFor(result) {
  return [
    "coldstart.visuallyCompleteMs",
    "idle.memoryMbAfterGc",
    (result?.harness ?? 1) >= 2 ? "open.transcriptCompleteMs" : "open.visuallyCompleteMs",
    "open.memoryMbAfterGc",
    "scroll.missedPer1000",
    "scroll.inputToFirstFrameMs",
    (result?.harness ?? 1) >= 2
      ? "stream.replyShownAfterBackendMs"
      : "stream.firstTranscriptChangeMs",
    "typing.keyToFrameP50Ms",
  ];
}

/** The two sides a result compares, baseline first: Electron and Lynx, or two Lynx builds. */
export const sidesOf = (result) => result?.sides ?? ["electron", "lynx"];
const nameOf = (side) => ({ electron: "Electron", lynx: "Lynx" })[side] ?? side;
/** The test of the second side against the first (named lynxVsElectron before builds could be compared). */
const testOf = (row) => row?.vs ?? row?.lynxVsElectron;

/** Pairs the two sides' samples taken in the same run (session, cold-start round, or block). */
function pairs(result, key) {
  const [first, second] = sidesOf(result);
  const values = result.samples[key];
  const runs = result.sampleRuns?.[key];
  if (!runs?.[first] || !runs?.[second]) return null;
  const byRun = (renderer) => {
    const map = new Map();
    values[renderer].forEach((v, i) => {
      if (typeof v === "number" && Number.isFinite(v)) map.set(runs[renderer][i], v);
    });
    return map;
  };
  const a = byRun(first);
  const b = byRun(second);
  const shared = [...a.keys()].filter((run) => b.has(run));
  return { x: shared.map((r) => a.get(r)), y: shared.map((r) => b.get(r)) };
}

const withHolm = (rows) => {
  const tested = rows.filter((r) => r.c && typeof r.c.p === "number");
  const adjusted = holm(tested.map((r) => r.c.p));
  tested.forEach((r, i) => {
    r.c.holmP = adjusted[i];
    r.c.verdict = adjusted[i] < 0.05 ? "different" : "not shown different";
  });
};

/** Per-side summaries plus the test of the second side against the first for every metric. */
export function analyze(input, { primary = primaryFor(normalize(input)) } = {}) {
  const result = normalize(input);
  const summary = {};
  for (const [key, byRenderer] of Object.entries(result.samples ?? {})) {
    summary[key] = {};
    for (const [renderer, values] of Object.entries(byRenderer)) {
      const s = summarize(values);
      s.invalid = values.filter((v) => !(typeof v === "number" && Number.isFinite(v))).length;
      summary[key][renderer] = s;
    }
    const [first, second] = sidesOf(result).map((side) => summary[key][side]);
    if (!first || !second || /\.(warnings|errors|details)$/.test(key)) continue;
    const paired = pairs(result, key);
    const c = paired
      ? compare(summarize(paired.x), summarize(paired.y), { paired: true })
      : compare(first, second);
    if (paired && paired.x.length) {
      const d = paired.y.map((v, i) => v - paired.x[i]);
      c.diffMedian = summarize(d).median;
      c.diffMean = d.reduce((a, v) => a + v, 0) / d.length;
    }
    c.primary = primary.includes(key);
    summary[key].vs = c;
  }
  withHolm(primary.map((key) => ({ c: summary[key]?.vs })));
  return summary;
}

/** Where the primary family of a re-rendered result differs from the one its run computed. */
function openPrimaryNote(result, renderedAt) {
  const commit = result.environment?.commit;
  if ((result.harness ?? 1) < 2 || !OPEN_PRIMARY_WHOLE_WINDOW_COMMITS.includes(commit)) return "";
  const family = primaryFor(result).map((k) =>
    k === "open.transcriptCompleteMs" ? "open.visuallyCompleteMs" : k,
  );
  const whole = testOf(analyze(result, { primary: family })["open.visuallyCompleteMs"]);
  const region = testOf(result.summary?.["open.transcriptCompleteMs"]);
  return ` **Provenance of the open row:** the data were collected at \`${commit}\`, whose code listed open's whole-window row as the primary, and the JSON summary written by that run uses it; this report was re-rendered${renderedAt ? ` at \`${renderedAt}\`` : ""} with the transcript-region row as the primary instead (the change was announced to the optimisation sessions before the first harness-2 run but had not landed in code). Sensitivity: with the whole-window row in the family, open reads ${whole ? `${whole.verdict}, Holm p=${num(whole.holmP)}, mean Δ ${signed(whole.diffMean)}` : "—"}; with the transcript row, ${region ? `${region.verdict}, Holm p=${num(region.holmP)}, mean Δ ${signed(region.diffMean)}` : "—"}.`;
}

const signed = (v) => (v > 0 ? `+${num(v)}` : num(v));
const verdict = (c, lower, subject = "Lynx") => {
  if (!c) return "";
  if (c.verdict === "too few samples")
    return c.n === 1 ? "one measurement (no test)" : `too few valid pairs (n=${c.n})`;
  const p = `${c.test}, n=${c.n}, p=${num(c.p)}${c.holmP !== undefined ? `, Holm p=${num(c.holmP)}` : ""}`;
  const shift =
    c.diffMedian !== undefined
      ? `Δ ${signed(c.diffMedian)} (per-run ${signed(c.diffMin)}…${signed(c.diffMax)})`
      : `Δ ${signed(c.delta)}`;
  const tag = c.primary ? "" : "exploratory: ";
  if (c.verdict !== "different") return `${tag}not shown different; ${shift}; ${p}`;
  // The paired test is on the mean difference; its sign decides the direction.
  const direction = c.diffMean ?? c.delta;
  if (c.diffMedian !== undefined && Math.sign(c.diffMedian) !== Math.sign(direction))
    return `${tag}**different, direction unclear** (mean Δ ${signed(direction)}, median Δ ${signed(c.diffMedian)}); ${p}`;
  const better = lower ? direction < 0 : direction > 0;
  return `${tag}**${subject} ${better ? "better" : "worse"}**; ${shift}; ${p}`;
};

export function renderReport(input, inputPrevious, { renderedAt } = {}) {
  const result = normalize(input);
  const previous = normalize(inputPrevious);
  if (previous && !!result.ownBackend !== !!previous.ownBackend)
    throw new Error("Cannot compare shared and independent backend launches");
  function reportMeta(key) {
    const meta = metaFor(key);
    if (!result.ownBackend || !meta) return meta;
    if (key === "coldstart.backendReadyMs")
      return {
        ...meta,
        title: "Own backend listening (ms)",
        bias: "HTTP listen can precede command readiness.",
      };
    if (key === "coldstart.fromBackendReadyMs")
      return {
        ...meta,
        how: "Each backend's HTTP listen timestamp to that app's visually complete frame.",
        bias: "Both hosts can overlap startup with their backend.",
      };
    if (key === "coldstart.windowShownMs" || key === "coldstart.visuallyCompleteMs")
      return {
        ...meta,
        bias: "Both launch their own server. Capture begins after the window appears.",
      };
    return meta;
  }
  const PRIMARY = primaryFor(result);
  const sides = sidesOf(result);
  const [A, B] = sides.map(nameOf);
  const builds = result.compareBuild;
  const cells = (row) => `${fmt(row[sides[0]])} | ${fmt(row[sides[1]])}`;
  const lines = [];
  const env = result.environment ?? {};
  lines.push(
    builds
      ? `# Lynx build ${A} vs ${B} performance — ${result.runId}`
      : `# Electron vs Lynx performance — ${result.runId}`,
    "",
  );
  if (result.error) lines.push(`> **Run failed:** \`${result.error.split("\n")[0]}\``, "");
  lines.push(
    builds
      ? `Harness commit \`${env.commit}\`${env.dirty ? " (uncommitted changes)" : ""} on \`${env.branch}\` · Lynxtron ${env.lynxtron} for both builds · backend: the harness checkout's Electron (${env.electron}), one fresh instance per build-run · ${env.cpuModel}, ${env.cpus} cores, ${env.memoryGb} GB · display ${env.displays?.map((d) => `${d.width}×${d.height}@${d.hz}Hz`).join(", ")} · ${result.runs} blocks.`
      : `Commit \`${env.commit}\`${env.dirty ? " (uncommitted changes)" : ""} on \`${env.branch}\` · Electron ${env.electron} (production web build via \`vite preview\`) · Lynxtron ${env.lynxtron} (bundle \`${env.lynxBundle}\`) · ${env.cpuModel}, ${env.cpus} cores, ${env.memoryGb} GB · display ${env.displays?.map((d) => `${d.width}×${d.height}@${d.hz}Hz`).join(", ")} · ${result.runs} runs per metric.`,
    "",
  );
  if (result.ownBackend)
    lines.push(
      `**Independent backends** · Each host starts the same server entry (digest ${env.serverEntry}) in its own profile. Electron uses its embedded Node and Lynxtron uses Node ${result.nodeVersion}. No warm host. Each measured round verifies server ownership, the fixture transcript and child exit.`,
      "",
    );
  if (result.lynxBuild)
    lines.push(
      `Lynx build: \`${result.lynxBuild.source}\`${result.lynxBuild.commit ? ` at \`${result.lynxBuild.commit}\`` : ""}, digest \`${result.lynxBuild.digest.slice(0, 16)}\`, run from the snapshot \`${result.lynxBuild.path}\`.`,
      "",
    );
  if (builds) {
    const same = builds.builds[0]?.digest === builds.builds[1]?.digest;
    lines.push(
      "| Build | Source | Commit | Digest (sha256 of the tree) | Files | Snapshot |",
      "| --- | --- | --- | --- | --- | --- |",
      ...builds.builds.map(
        (b) =>
          `| ${b.label} | \`${b.source}\` | ${b.commit ? `\`${b.commit}\`${b.sourceDirty ? " (uncommitted changes)" : ""}` : "—"} | \`${b.digest.slice(0, 16)}\` | ${b.files} | \`${b.path}\` |`,
      ),
      "",
      `Order seed ${builds.orderSeed}. Session blocks: ${builds.orders.session.map((o) => o.join("→")).join(", ")}. Cold-start rounds (round 0 is the fresh profile): ${builds.orders.coldstart.map((o) => o.join("→")).join(", ")}.${same ? " **Both sides are the same artifact: this is an A/A run, and any primary called different is noise.**" : ""}`,
      "",
    );
  }
  if ((result.harness ?? 1) < 2)
    lines.push(
      "> **Harness 1 result, read with these limits (review S50522):** open's whole-window time includes Lynx's hover card over the transcript (posted mouse moves give Lynx no mouseleave, so the clicked row stays hovered); streaming's first row is the first transcript region change and can be the prompt, not the reply; the streaming trail was cut at completion, so only a lower bound; scroll pacing counted whole-window frames at a fixed 150 ms cadence, so a swipe's slots could hold the previous swipe's late frames (Lynx's tails, ≈208 ms, end at the next swipe) or other animations. Scroll pacing is therefore a frame-count proxy, not a smoothness or dropped-frame verdict.",
      "",
    );
  const summary = result.summary ?? {};
  const errors = Object.values(result.notes?.["session.errors"] ?? {}).flat();
  lines.push(
    `Each cell is **median (min–max, n = valid samples)**; ⚠ counts samples dropped as invalid (see Warnings). ${builds ? `Each block runs ${A} and ${B} one after the other, in an order drawn per block (half AB, half BA, shuffled with the recorded seed), so each block gives one pair` : "Electron and Lynx run in the same session (or the same cold-start round) and alternate which goes first, so each run gives one pair"}. The last column is an exact two-sided paired sign-flip test on the per-run differences (${B} − ${A}); with n pairs no p can be below 2/2ⁿ. Δ is the median per-run difference, with the smallest and largest; the test, and the better/worse call, use the mean difference, and a row says so when mean and median disagree in sign. *Not shown different* means these runs cannot tell the two apart; it does not mean they are equal.`,
    "",
    `**Primary comparisons** are the ${PRIMARY.length} rows below; their p-values are Holm-corrected across those ${PRIMARY.length}, and only they support a conclusion. Every other row is exploratory (uncorrected p, for leads only).${openPrimaryNote(result, renderedAt)}`,
    "",
    `| Primary metric | ${A} | ${B} | ${B} vs ${A} |`,
    "| --- | --- | --- | --- |",
  );
  for (const key of PRIMARY) {
    const row = summary[key];
    if (!row) continue;
    lines.push(
      `| ${reportMeta(key).title} | ${cells(row)} | ${verdict(testOf(row), reportMeta(key).lower, B)} |`,
    );
  }
  lines.push(
    "",
    `Session runs that failed outright: ${errors.length}${errors.length ? ` (${errors.join("; ")})` : ""}.`,
    "",
    "## All metrics",
    "",
  );
  lines.push(`| Metric | ${A} | ${B} | ${B} vs ${A} |`, "| --- | --- | --- | --- |");
  const keys = Object.keys(summary);
  for (const key of keys) {
    const meta = reportMeta(key);
    if (!meta || meta.derived) continue;
    const row = summary[key];
    lines.push(`| ${meta.title} | ${cells(row)} | ${verdict(testOf(row), meta.lower, B)} |`);
    // Memory rows carry their after-GC and per-category breakdown right below them.
    for (const derived of keys
      .filter((k) => k.startsWith(`${key}AfterGc`) || k.startsWith(`${key}.`))
      .sort()) {
      const d = summary[derived];
      const dm = reportMeta(derived);
      lines.push(
        `| ↳ ${dm.title.replace(meta.title.replace(/ \(MB\)$/, "") + ", ", "")} | ${cells(d)} | ${verdict(testOf(d), true, B)} |`,
      );
    }
  }
  lines.push("");

  if (previous?.samples) {
    const earlier = Math.min(previous.harness ?? 1, result.harness ?? 1);
    const later = Math.max(previous.harness ?? 1, result.harness ?? 1);
    const sameHarness = (previous.harness ?? 1) === (result.harness ?? 1);
    lines.push(
      `## Against ${previous.runId} (commit \`${previous.environment?.commit}\`)`,
      "",
      `Descriptive only. The two batches differ in time and machine state and may differ in build, so a difference here is not attributed to a build and is never called better or worse (a same-commit A/A moved several primaries; see the README). Exact two-sided Mann–Whitney U per renderer, Holm over the primary rows of each renderer; a row with p < 0.05 reads *observed difference*.${sameHarness ? "" : ` The earlier result is harness ${previous.harness ?? 1} and this one harness ${result.harness ?? 1}: rows whose definition changed between them are shown without a test.`}`,
      "",
      "| Metric | Renderer | Earlier | This | Difference |",
      "| --- | --- | --- | --- | --- |",
    );
    const rows = [];
    for (const key of Object.keys(summary)) {
      const meta = reportMeta(key);
      if (!meta || /\.(warnings|errors|details)$/.test(key)) continue;
      for (const renderer of sides) {
        const before = summarize(previous.samples[key]?.[renderer] ?? []);
        const after = summary[key][renderer];
        if (!before.n || !after?.n) continue;
        const untestable =
          (earlier < 2 && later >= 2 && CHANGED_IN_HARNESS_2.test(key)) ||
          (earlier < 3 && later >= 3 && key.startsWith("typing.keyToFrame"));
        const c = untestable ? null : compare(before, after);
        if (c) c.primary = PRIMARY.includes(key);
        rows.push({ key, renderer, meta, before, after, c });
      }
    }
    for (const renderer of sides)
      withHolm(rows.filter((r) => r.c?.primary && r.renderer === renderer));
    for (const { meta, renderer, before, after, c } of rows) {
      const shift = `Δ ${signed(after.median - before.median)}`;
      const text = !c
        ? `${shift} (definition changed between harness versions; not tested)`
        : c.verdict === "too few samples"
          ? `${shift} (too few samples to test)`
          : `${c.primary ? "" : "exploratory: "}${c.verdict === "different" ? "**observed difference**" : "no difference shown"}; ${shift}; p=${num(c.p)}${c.holmP !== undefined ? `, Holm p=${num(c.holmP)}` : ""}`;
      lines.push(`| ${meta.title} | ${renderer} | ${fmt(before)} | ${fmt(after)} | ${text} |`);
    }
    lines.push("");
  }

  lines.push("## Noise", "");
  lines.push(
    "The capture's own floor comes from a reference window that changes on every display frame (`probe/pacer.swift`), captured the same way as the apps before and after the run. Missed frames there are the capture's or the machine's, not a renderer's. It is taken on an otherwise idle window, so it bounds what the capture drops at rest; it does not prove the capture drops nothing while an app keeps the GPU and WindowServer busy.",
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
    "Before each measured run the harness waits up to 3 minutes for the machine to drop under `--max-busy` (default 60% of all cores busy); a run that went ahead above it is marked ⚠. Other Synara/Lynxtron instances are other sessions' apps on this machine.",
    "",
    "| Phase | Load (1 min) | CPU busy (% of machine) | Memory free | Other Synara/Lynxtron processes |",
    "| --- | --- | --- | --- | --- |",
  );
  for (const l of result.load ?? [])
    lines.push(
      `| ${l.phase}${l.overLimit ? " ⚠" : ""} | ${l.loadavg1} | ${l.cpuBusyPct}% | ${l.memoryFreePct}% | ${l.foreignSynaraProcesses} |`,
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
    const meta = reportMeta(key);
    if (meta && !meta.derived) lines.push(`| ${meta.title} | ${meta.how} | ${meta.bias || "—"} |`);
  }
  if (result.ownBackend) {
    lines.push(
      "",
      "ScreenCaptureKit captures each inactive 1280×820 window on the same display. Each app reuses its own seeded profile after round zero.",
    );
    return lines.join("\n");
  }
  lines.push(
    `| Memory rows marked ↳ after full GC | ${reportMeta("idle.memoryMbAfterGc").how} | Forcing GC is an intervention; it runs only after the plain footprint is taken, so it never changes that number. |`,
    `| Memory rows marked ↳ by category | ${reportMeta("idle.memoryMb.jsHeap").how} | Only regions of 1 MB or more are counted, so categories do not add up to the total. |`,
  );
  lines.push(
    "",
    (builds
      ? `Compare-build: only Lynx is measured; Electron-specific notes above do not apply. Each build-run launches a fresh off-screen Electron from the harness checkout as its backend (cloned from the seed, 4 s warm-up), then a fresh-profile Lynx on the snapshot of that build, at the Lynx spot (1280×820), parked and settled the same way. The two builds of a block run back to back, never at once, so idle and memory readings are not simultaneous. Both builds use the same Lynxtron runtime and backend; a change to either is not measured. Data come from one seed (${result.seed?.turns ?? "?"}-turn thread, ${result.seed?.messages ?? "?"} messages). `
      : "") +
      "Common to every scenario: both apps run side by side on screen (1280×820 each, never activated), on one backend started by the Electron instance, with data cloned from one seed (the comparison fixture plus a " +
      `${result.seed?.turns ?? "?"}-turn thread, ${result.seed?.messages ?? "?"} messages, ${result.seed?.characters ?? "?"} characters).` +
      " Frames are ScreenCaptureKit window captures (`probe/main.swift`): a frame exists when WindowServer composited new content for the window, stamped with its display time. Input is posted to each app's pid through SkyLight with the window-local point, the way Owl's computer use reaches background windows; both apps get identical events. The Lynx DevTool and Electron's CDP never time anything. They find element positions before an interaction, verify the result after it, set Electron's theme and acknowledged announcements once per launch (Lynx gets the same through its seeded state file), and run the GC for the after-GC memory rows, which is an intervention made only after the plain footprint is read.",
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
  result.summary = analyze(result);
  const renderedAt = spawnSync("git", ["rev-parse", "--short=9", "HEAD"], {
    cwd: dirname(new URL(import.meta.url).pathname),
    encoding: "utf8",
  }).stdout.trim();
  const previous = values["compare-to"]
    ? JSON.parse(readFileSync(values["compare-to"], "utf8"))
    : null;
  const out = join(dirname(positionals[0]), previous ? "report-vs-previous.md" : "report.md");
  writeFileSync(out, renderReport(result, previous, { renderedAt }));
  console.log(out);
}
