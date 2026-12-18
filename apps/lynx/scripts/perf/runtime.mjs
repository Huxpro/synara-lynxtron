// Memory and long-thread scrolling, Electron (production renderer) and Lynx on one backend, off-screen.
import { fileURLToPath } from "node:url";
import {
  PERF,
  WT,
  FIXTURE_THREAD,
  TOKEN,
  pathsFor,
  prepareElectronHome,
  startElectron,
  startLynx,
  stop,
  waitForRuntime,
  cdpPage,
  nativeDriver,
  footprintMb,
  childPids,
  sleep,
  stats,
  workflow,
  writeFileSync,
  join,
} from "./lib.mjs";

const fixture = await import(`${WT}/scripts/comparison-fixture.mjs`);
const colours = await import(`${WT}/scripts/comparison-colours.mjs`);
const shot = async (name, buffer) => writeFileSync(join(PERF, name), await buffer);
const TURNS = Number(process.argv[2] ?? 100);
const SWIPES = 10;
const POINT = { x: 372, y: 430 };
const report = {
  startedAt: new Date().toISOString(),
  turns: TURNS,
  memory: {},
  scroll: {},
  open: {},
};
const log = (...args) => console.log("[runtime]", ...args);
// The provider echoes whatever follows the marker, so the body gives each row real Markdown.
const body = (index) => `${index}

## Step ${index}: tighten the parser

The tokenizer now keeps a single cursor and never copies the input. Three things changed in this pass, and each one is covered by a focused test before the next was started.

- Replace the regular expression scan with a hand-written loop over char codes.
- Keep line and column in the cursor so an error can point at the source.
- Return a discriminated union instead of throwing for recoverable input.

\`\`\`ts
export function next(cursor: Cursor): Token | Failure {
  const code = cursor.source.charCodeAt(cursor.offset);
  if (Number.isNaN(code)) return { kind: "eof", at: cursor.offset };
  return isDigit(code) ? readNumber(cursor) : readSymbol(cursor, code);
}
\`\`\`

Row ${index} of the history ends here`;
const seedsInNativeTree = async (native) => {
  const tree = JSON.stringify(await native.documentRoot());
  const found = [...tree.matchAll(/Row (\d+) of the history/g)].map((m) => Number(m[1]));
  return found.length
    ? { min: Math.min(...found), max: Math.max(...found), count: new Set(found).size }
    : null;
};

function memory(rootPid, excludePid) {
  const excluded = new Set(excludePid ? childPids(excludePid).map((r) => r.pid) : []);
  const rows = childPids(rootPid).filter((r) => !excluded.has(r.pid));
  const { per, raw } = footprintMb(rows.map((r) => r.pid));
  const processes = rows.map((r) => ({
    pid: r.pid,
    kind: /--type=([a-z-]+)/.exec(r.command)?.[1] ?? (r.pid === rootPid ? "main" : "child"),
    mb: per[r.pid]?.mb ?? null,
  }));
  const total = processes.reduce((a, p) => a + (p.mb ?? 0), 0);
  return {
    totalMb: Math.round(total),
    processes: processes.map((p) => `${p.kind}:${Math.round(p.mb ?? -1)}`),
    raw,
  };
}

const frameSummary = (intervals) => {
  if (!intervals.length) return { n: 0 };
  const s = stats(intervals);
  const total = intervals.reduce((a, b) => a + b, 0);
  const base = s.median;
  return {
    frames: s.n,
    seconds: Math.round(total / 100) / 10,
    fps: Math.round((s.n / total) * 10000) / 10,
    medianMs: Math.round(s.median * 10) / 10,
    p95Ms: Math.round(s.p95 * 10) / 10,
    p99Ms:
      Math.round([...intervals].sort((a, b) => a - b)[Math.floor(intervals.length * 0.99)] * 10) /
      10,
    maxMs: Math.round(s.max * 10) / 10,
    over33ms: intervals.filter((v) => v > 33.4).length,
    over50ms: intervals.filter((v) => v > 50).length,
    over100ms: intervals.filter((v) => v > 100).length,
    droppedVsMedian: intervals.reduce((a, v) => a + Math.max(0, Math.round(v / base) - 1), 0),
  };
};

const paths = pathsFor("runtime");
prepareElectronHome(paths);
const electron = startElectron(paths, 9244);
let lynx = null;
let exitCode = 0;
try {
  const runtime = await waitForRuntime(paths, electron.spawnedAt);
  const wsUrl = `ws://127.0.0.1:${runtime.port}/?token=${TOKEN}`;
  const page = await cdpPage(9244);
  lynx = startLynx(pathsFor("runtime-lynx"), wsUrl);
  const native = await nativeDriver(lynx.child.pid);
  log("both up; idling 25 s on the 11-message fixture thread");
  await sleep(25000);
  report.memory.idleSmallThread = {
    electron: memory(electron.child.pid, runtime.pid),
    lynx: memory(lynx.child.pid),
    backend: memory(runtime.pid),
  };
  log("idle", JSON.stringify(report.memory.idleSmallThread));

  // Long thread through the deterministic provider the transcript profile already uses.
  const backend = await workflow.openBackend({ backend: { port: runtime.port } });
  const snapshot = await backend.snapshot();
  const project = snapshot.projects.find((p) => p.id === "comparison-fixture-project-v2");
  const threadId = "perf-long-" + Date.now();
  await backend.request("server.updateSettings", {
    providers: {
      codex: {
        binaryPath: fileURLToPath(
          new URL(`file://${WT}/apps/lynx/scripts/transcript-card-provider.mjs`),
        ),
      },
    },
  });
  await backend.request("orchestration.dispatchCommand", {
    ...fixture.comparisonFixtureSetupCommands(project.workspaceRoot)[1],
    commandId: threadId + ":create",
    threadId,
    title: "Perf long thread",
    branch: null,
    worktreePath: null,
  });
  let seeded;
  for (let index = 0; index < TURNS; index += 1) {
    await backend.request(
      "orchestration.dispatchCommand",
      fixture.comparisonFixtureTurnCommand(threadId, index, "CHAT-88 SEED " + body(index)),
    );
    seeded = await workflow.waitFor(
      async () => {
        const thread = await backend.thread(threadId);
        return thread?.latestTurn?.state === "completed" &&
          thread.messages.length === 2 * (index + 1)
          ? thread
          : null;
      },
      { label: `seed turn ${index}`, timeoutMs: 20000, intervalMs: 30 },
    );
    if ((index + 1) % 25 === 0) log(`seeded ${index + 1} turns`);
  }
  report.thread = {
    messages: seeded.messages.length,
    characters: seeded.messages.reduce((a, m) => a + m.text.length, 0),
  };
  const lastText = seeded.messages
    .at(-1)
    .text.split("\n")
    .map((l) => l.replace(/^[\s#>*\-\d.]+/, "").trim())
    .find((l) => l.length >= 10)
    .slice(0, 20);
  log("thread", JSON.stringify(report.thread), "mark", JSON.stringify(lastText));
  await sleep(3000);

  // First-run announcements cover the window on a fresh profile; close them the way a person would.
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const closed = await page.evaluate(
      `(() => { const b = [...document.querySelectorAll("[role=dialog] button, [role=alertdialog] button")].find((e) => /^(Got it|Close|Skip|Not now|Dismiss|Done)$/i.test(e.innerText.trim()) || e.getAttribute("aria-label") === "Close"); if (!b) return false; b.click(); return true; })()`,
    );
    if (!closed) break;
    await sleep(400);
  }
  report.electronDialogsLeft = await page.evaluate(
    `document.querySelectorAll("[role=dialog],[role=alertdialog]").length`,
  );
  // Open the long thread.
  const electronOpenAt = Date.now();
  await page.evaluate(
    `(() => { const row = document.querySelector('[data-thread-id=${JSON.stringify(threadId).slice(1, -1)}]') ?? [...document.querySelectorAll("a,button,[role=button],li,div")].filter((e) => e.children.length < 6 && e.innerText?.trim() === "Perf long thread").at(-1); if (!row) return "no row"; row.click(); return "clicked"; })()`,
  );
  let electronShown = 0;
  while (!electronShown && Date.now() - electronOpenAt < 30000) {
    electronShown = await page.evaluate(
      `(() => { const main = document.querySelector("main") ?? document.body; return main.innerText.includes(${JSON.stringify(`Row ${TURNS - 1} of the history`)}) ? Date.now() : 0 })()`,
    );
    if (!electronShown) await sleep(8);
  }
  report.open.electronMs = electronShown ? electronShown - electronOpenAt : null;
  if (!electronShown) {
    report.open.electronDiagnostic = await page.evaluate(
      `({ href: location.href, text: document.body.innerText.replace(/\\s+/g, " ").slice(-300) })`,
    );
    throw new Error(
      "Electron did not open the long thread: " + JSON.stringify(report.open.electronDiagnostic),
    );
  }

  await native.json(
    `JSON.stringify(globalThis.__synaraTranscriptProfile.reset(${JSON.stringify(threadId)}) ?? null)`,
  );
  const lynxOpenAt = Date.now();
  await native.tap({ attribute: ["data-thread-id", threadId] });
  const lynxTapDone = Date.now();
  let lynxState = null;
  while (Date.now() - lynxOpenAt < 30000) {
    lynxState = await native.json(
      "JSON.stringify((() => { const s = globalThis.__synaraTranscriptProfile.snapshot(); return { rowCount: s.rowCount, rendered: Object.keys(s.rowRenders).length, pipelines: s.pipelines.length, last: s.pipelines.at(-1) }; })())",
    );
    if (lynxState.rowCount >= 2 * TURNS) break;
    await sleep(50);
  }
  report.open.lynx = {
    tapRoundTripMs: lynxTapDone - lynxOpenAt,
    observedAfterMs: Date.now() - lynxOpenAt,
    state: lynxState,
    note: "upper bound: includes DevTool tap and polling round trips",
  };
  log("open", JSON.stringify(report.open));
  await sleep(12000);
  report.memory.longThreadOpen = {
    electron: memory(electron.child.pid, runtime.pid),
    lynx: memory(lynx.child.pid),
    electronNodes: await page.evaluate(`document.querySelectorAll("*").length`),
  };
  log("long thread open", JSON.stringify(report.memory.longThreadOpen));

  // Scroll workload: SWIPES toward the top, then SWIPES back; 400 px per swipe in 12 steps at 16 ms.
  await page.evaluate(
    `(() => { const f = (window.__perfFrames = { intervals: [], last: 0, active: true }); const tick = (t) => { if (!f.active) return; if (f.last) f.intervals.push(t - f.last); f.last = t; requestAnimationFrame(tick); }; requestAnimationFrame(tick); return 0; })()`,
  );
  const scroller = `(() => { const el = [...document.querySelectorAll("*")].filter((e) => e.scrollHeight > e.clientHeight + 1000 && /auto|scroll/.test(getComputedStyle(e).overflowY)).sort((a, b) => b.scrollHeight - a.scrollHeight)[0]; return el ? { top: Math.round(el.scrollTop), height: el.scrollHeight, client: el.clientHeight, nodes: document.querySelectorAll("*").length } : null; })()`;
  const electronBefore = await page.evaluate(scroller);
  const electronStart = Date.now();
  let electronTop;
  for (const direction of [-1, 1]) {
    for (let swipe = 0; swipe < SWIPES; swipe += 1) {
      for (let step = 0; step < 12; step += 1) {
        await page.send("Input.dispatchMouseEvent", {
          type: "mouseWheel",
          x: POINT.x + 300,
          y: POINT.y,
          deltaX: 0,
          deltaY: direction * 33.3,
        });
        await sleep(16);
      }
      await sleep(120);
    }
    if (direction === -1) electronTop = await page.evaluate(scroller);
  }
  const electronSeconds = (Date.now() - electronStart) / 1000;
  await sleep(500);
  const electronFrames = await page.evaluate(
    `(() => { window.__perfFrames.active = false; return window.__perfFrames.intervals; })()`,
  );
  report.scroll.electron = {
    workloadSeconds: electronSeconds,
    before: electronBefore,
    atTop: electronTop,
    after: await page.evaluate(scroller),
    frames: frameSummary(electronFrames),
  };
  log("scroll electron", JSON.stringify(report.scroll.electron));

  const lynxBefore = await seedsInNativeTree(native);
  await native.json(
    `JSON.stringify(globalThis.__synaraTranscriptProfile.reset(${JSON.stringify(threadId)}) ?? null)`,
  );
  await sleep(300);
  const lynxStart = Date.now();
  let lynxAtTop;
  let renderedAtTop;
  for (const direction of [-1, 1]) {
    for (let swipe = 0; swipe < SWIPES; swipe += 1) await native.scroll(POINT, direction * 400);
    if (direction === -1) lynxAtTop = await seedsInNativeTree(native);
    if (direction === -1)
      renderedAtTop = await native.json(
        "JSON.stringify(Object.keys(globalThis.__synaraTranscriptProfile.snapshot().rowRenders).length)",
      );
  }
  const lynxSeconds = (Date.now() - lynxStart) / 1000;
  await sleep(500);
  await native.json("JSON.stringify(globalThis.__synaraTranscriptProfile.stop() ?? null)");
  await sleep(800);
  const lynxSnapshot = await native.json(
    "JSON.stringify(globalThis.__synaraTranscriptProfile.snapshot())",
  );
  report.scroll.lynx = {
    workloadSeconds: lynxSeconds,
    capability: lynxSnapshot.frameCapability,
    rowsInTree: {
      before: lynxBefore,
      afterScrollUp: lynxAtTop,
      after: await seedsInNativeTree(native),
    },
    rowsRenderedAfterScrollUp: renderedAtTop,
    rowRenders: Object.values(lynxSnapshot.rowRenders).reduce((a, b) => a + b, 0),
    parentRenders: lynxSnapshot.parentRenders,
    frames: frameSummary(lynxSnapshot.frameIntervals),
  };
  log("scroll lynx", JSON.stringify(report.scroll.lynx));

  await sleep(8000);
  report.memory.afterLongThreadScroll = {
    electron: memory(electron.child.pid, runtime.pid),
    lynx: memory(lynx.child.pid),
    backend: memory(runtime.pid),
    electronJsHeapMb: Math.round(
      (await page.evaluate("performance.memory.usedJSHeapSize")) / 1048576,
    ),
  };
  log("after", JSON.stringify(report.memory.afterLongThreadScroll));
  // Unmeasured pass: the same input again, with a picture of each window to show it moved.
  const recorders = await import("./record-lib.mjs");
  await shot("lynx-at-bottom.png", colours.nativeScreenshot(native.port));
  const nativeRecorder = await recorders.recordNative(native.port);
  await sleep(300);
  const lynxRecordStart = Date.now();
  for (let swipe = 0; swipe < SWIPES; swipe += 1) await native.scroll(POINT, -400);
  await sleep(600);
  const lynxRecordMs = Date.now() - lynxRecordStart;
  const lynxVideoFrames = await nativeRecorder.stop();
  await shot("lynx-after-scroll-up.png", colours.nativeScreenshot(native.port));
  await shot("electron-at-bottom.png", colours.electronScreenshot(page));
  const electronRecorder = recorders.recordElectron(page);
  await electronRecorder.started;
  await sleep(300);
  const electronRecordStart = Date.now();
  for (let swipe = 0; swipe < SWIPES; swipe += 1) {
    for (let step = 0; step < 12; step += 1) {
      await page.send("Input.dispatchMouseEvent", {
        type: "mouseWheel",
        x: POINT.x + 300,
        y: POINT.y,
        deltaX: 0,
        deltaY: -33.3,
      });
      await sleep(16);
    }
    await sleep(120);
  }
  await sleep(600);
  const electronRecordMs = Date.now() - electronRecordStart;
  const electronVideoFrames = await electronRecorder.stop();
  await shot("electron-after-scroll-up.png", colours.electronScreenshot(page));
  const rebase = (frames, t0) => frames.map((f) => ({ at: f.at - t0, data: f.data }));
  report.scrollVideo = recorders.encodeSideBySide(
    join(PERF, "scroll-side-by-side.mp4"),
    0,
    Math.max(lynxRecordMs, electronRecordMs),
    rebase(electronVideoFrames, electronRecordStart),
    rebase(lynxVideoFrames, lynxRecordStart),
    ["Electron 2.4.1+ (production renderer)", "Lynx (Lynxtron 0.0.34)"],
  );
  log("scroll video", JSON.stringify(report.scrollVideo));
  backend.close?.();
  page.close();
} catch (error) {
  exitCode = 1;
  report.error = String(error.stack ?? error);
  log("FAILED", report.error);
}
if (lynx) await stop(lynx, "lynx");
await stop(electron, "electron");
writeFileSync(
  join(PERF, `runtime-${process.argv[3] ?? "1"}.json`),
  JSON.stringify(report, null, 2),
);
process.exit(exitCode);
