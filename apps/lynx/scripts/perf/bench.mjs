// Electron (production renderer) against Lynx, measured from outside both renderers.
//
//   bun run perf:compare [--scenarios coldstart,scroll] [--renderers lynx] [--runs 5] [--label x]
//                        [--compare-to <earlier result.json>] [--out <dir>]
//
// Frames come from ScreenCaptureKit (what WindowServer composited for each window), input is
// OS-level (pid-targeted wheel, click and key events), memory is `footprint`, CPU is `ps` time.
// The renderers' own hooks are not used for any reported number. See README.md beside this file.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { cpus, loadavg, tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import * as lib from "./lib.mjs";
import {
  changedShare,
  compare,
  firstChange,
  pacing,
  round,
  summarize,
  visuallyComplete,
} from "./metrics.mjs";
import { buildProbe, startProbe } from "./probe.mjs";
import { renderReport } from "./report.mjs";

const SCENARIOS = ["size", "coldstart", "idle", "open", "scroll", "stream", "typing"];
const SESSION_SCENARIOS = ["idle", "open", "scroll", "stream", "typing"];
const { values: argv } = parseArgs({
  options: {
    scenarios: { type: "string", default: SCENARIOS.join(",") },
    renderers: { type: "string", default: "electron,lynx" },
    runs: { type: "string", default: "5" },
    turns: { type: "string", default: "100" },
    label: { type: "string", default: "" },
    out: { type: "string" },
    "compare-to": { type: "string" },
    "keep-state": { type: "boolean", default: false },
    "lock-timeout": { type: "string", default: "1800" },
  },
});
const scenarios = argv.scenarios.split(",").filter(Boolean);
for (const s of scenarios) if (!SCENARIOS.includes(s)) throw new Error(`unknown scenario ${s}`);
const renderers = argv.renderers.split(",").filter(Boolean);
const RUNS = Number(argv.runs);
const TURNS = Number(argv.turns);
const runId = new Date().toISOString().replace(/[:.]/g, "-") + (argv.label ? `-${argv.label}` : "");
const OUT = argv.out ?? join(lib.PERF, "results", runId);
mkdirSync(OUT, { recursive: true });
const log = (...parts) => console.log(`[perf ${new Date().toISOString().slice(11, 19)}]`, ...parts);

const owned = new Set();
const cleanups = [];
async function cleanup() {
  for (const fn of cleanups.splice(0).reverse()) {
    try {
      await fn();
    } catch {}
  }
}
process.on("SIGINT", async () => {
  log("interrupted; stopping owned processes");
  await cleanup();
  process.exit(130);
});

// ---------------------------------------------------------------------------------------------
// Machine lock: two benchmark runs on one machine measure each other.
const LOCK = join(tmpdir(), "synara-perf-compare.lock");
async function acquireLock() {
  const deadline = Date.now() + Number(argv["lock-timeout"]) * 1000;
  for (;;) {
    try {
      const fd = openSync(LOCK, "wx");
      writeFileSync(fd, JSON.stringify({ pid: process.pid, root: lib.WT, at: Date.now() }));
      closeSync(fd);
      cleanups.push(() => unlinkSync(LOCK));
      return;
    } catch {
      let holder = null;
      try {
        holder = JSON.parse(readFileSync(LOCK, "utf8"));
        process.kill(holder.pid, 0);
      } catch {
        rmSync(LOCK, { force: true });
        continue;
      }
      if (Date.now() > deadline) throw new Error(`perf lock held by ${JSON.stringify(holder)}`);
      log(`waiting for another benchmark (pid ${holder.pid}, ${holder.root})`);
      await lib.sleep(15000);
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Environment and noise.
function machineLoad() {
  const ps = spawnSync("ps", ["-axo", "pcpu=,command="], { encoding: "utf8" }).stdout;
  let cpu = 0;
  let foreignSynara = 0;
  for (const line of ps.split("\n")) {
    const match = /^\s*([\d.]+)\s+(.*)$/.exec(line);
    if (!match) continue;
    cpu += Number(match[1]);
    if (
      /Synara|Lynxtron|lynxtron/.test(match[2]) &&
      !match[2].includes(lib.WT) &&
      /--type=renderer|MacOS\/(Electron|Synara)/.test(match[2])
    )
      foreignSynara += 1;
  }
  const pressure = spawnSync("memory_pressure", ["-Q"], { encoding: "utf8" }).stdout;
  return {
    at: new Date().toISOString(),
    loadavg1: round(loadavg()[0], 1),
    cpuBusyPct: round(cpu / cpus().length, 1),
    memoryFreePct: Number(/(\d+)%/.exec(pressure)?.[1] ?? NaN),
    foreignSynaraProcesses: foreignSynara,
  };
}

function fileDigest(path) {
  return existsSync(path)
    ? createHash("sha256").update(readFileSync(path)).digest("hex").slice(0, 12)
    : null;
}

function dirSize(path) {
  if (!existsSync(path)) return null;
  const out = spawnSync("du", ["-sk", path], { encoding: "utf8" }).stdout;
  return Number(out.split(/\s/)[0]) * 1024;
}

function environment(probeInfo) {
  const git = (...a) => spawnSync("git", a, { cwd: lib.WT, encoding: "utf8" }).stdout.trim();
  const lynxPkg = JSON.parse(
    readFileSync(join(lib.WT, "apps/lynx/node_modules/@lynx-js/lynxtron/package.json"), "utf8"),
  );
  const electronPkg = JSON.parse(
    readFileSync(join(lib.WT, "apps/desktop/node_modules/electron/package.json"), "utf8"),
  );
  return {
    commit: git("rev-parse", "--short", "HEAD"),
    branch: git("rev-parse", "--abbrev-ref", "HEAD"),
    dirty: git("status", "--porcelain", "--untracked-files=no").length > 0,
    lynxtron: lynxPkg.version,
    electron: electronPkg.version,
    lynxBundle: fileDigest(join(lib.WT, "apps/lynx/dist/desktop/main.lynx.bundle")),
    webIndex: fileDigest(join(lib.WT, "apps/web/dist/index.html")),
    cpus: cpus().length,
    cpuModel: cpus()[0]?.model,
    memoryGb: round(totalmem() / 2 ** 30),
    displays: probeInfo.displays,
    access: probeInfo.access,
  };
}

// ---------------------------------------------------------------------------------------------
// Processes.
const freePort = () =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
    server.on("error", reject);
  });

async function startPreview() {
  const port = await freePort();
  const child = spawn(
    process.execPath,
    [
      join(lib.WT, "apps/web/node_modules/vite/bin/vite.js"),
      "preview",
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--strictPort",
    ],
    { cwd: join(lib.WT, "apps/web"), stdio: "ignore" },
  );
  owned.add(child.pid);
  cleanups.push(() => child.kill("SIGTERM"));
  for (let i = 0; i < 100; i += 1) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/`)).ok) return { port, child };
    } catch {}
    await lib.sleep(100);
  }
  throw new Error("vite preview did not start");
}

function treeOf(pid, exclude = []) {
  const excluded = new Set(exclude.flatMap((p) => lib.childPids(p).map((r) => r.pid)));
  return lib.childPids(pid).filter((r) => !excluded.has(r.pid));
}

function cpuSeconds(pids) {
  if (!pids.length) return 0;
  const out = spawnSync("ps", ["-o", "time=", "-p", pids.join(",")], { encoding: "utf8" }).stdout;
  let total = 0;
  for (const line of out.split("\n")) {
    const parts = line.trim().split(/[:-]/).map(Number);
    if (!line.trim() || parts.some(Number.isNaN)) continue;
    let seconds = 0;
    for (const part of parts) seconds = seconds * 60 + part;
    total += seconds;
  }
  return total;
}

function memory(rows) {
  const { per } = lib.footprintMb(rows.map((r) => r.pid));
  const processes = rows.map((r) => ({
    kind: /--type=([a-z-]+)/.exec(r.command)?.[1] ?? "main",
    mb: per[r.pid]?.mb ?? null,
  }));
  return {
    totalMb: round(processes.reduce((a, p) => a + (p.mb ?? 0), 0)),
    byKind: processes.reduce((acc, p) => {
      acc[p.kind] = round((acc[p.kind] ?? 0) + (p.mb ?? 0));
      return acc;
    }, {}),
  };
}

// ---------------------------------------------------------------------------------------------
// Perf seed: the comparison fixture plus a long thread, built once and cloned per launch.
const SEED_VERSION = 1;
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
const LONG_THREAD = "perf-long-thread";
const PROJECT = "comparison-fixture-project-v2";

async function dispatchTurns(backend, threadId, texts) {
  const fixture = await import(`${lib.WT}/scripts/comparison-fixture.mjs`);
  let thread;
  for (const [index, text] of texts.entries()) {
    const before = (await backend.thread(threadId))?.messages?.length ?? 0;
    await backend.request(
      "orchestration.dispatchCommand",
      fixture.comparisonFixtureTurnCommand(threadId, index, text),
    );
    thread = await lib.workflow.waitFor(
      async () => {
        const t = await backend.thread(threadId);
        return t?.latestTurn?.state === "completed" && t.messages.length >= before + 2 ? t : null;
      },
      { label: `turn ${index} on ${threadId}`, timeoutMs: 30000, intervalMs: 30 },
    );
  }
  return thread;
}

async function createThread(backend, threadId, title) {
  const fixture = await import(`${lib.WT}/scripts/comparison-fixture.mjs`);
  const snapshot = await backend.snapshot();
  const project = snapshot.projects.find((p) => p.id === PROJECT);
  await backend.request("orchestration.dispatchCommand", {
    ...fixture.comparisonFixtureSetupCommands(project.workspaceRoot)[1],
    commandId: `${threadId}:create`,
    threadId,
    title,
    branch: null,
    worktreePath: null,
  });
}

async function ensureSeed() {
  const seedHome = join(lib.PERF, `seed-v${SEED_VERSION}-t${TURNS}`);
  const manifestPath = join(seedHome, "perf-seed.json");
  const fixtureManifest = join(lib.basePaths.seedHome, "..", "fixture.json");
  const fixtureStamp = existsSync(fixtureManifest) ? statSync(fixtureManifest).mtimeMs : 0;
  if (existsSync(manifestPath)) {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    if (manifest.fixtureStamp === fixtureStamp) return { seedHome, manifest };
  }
  log(`building the perf seed (${TURNS}-turn thread); once per fixture`);
  const paths = lib.pathsFor("seed-builder");
  lib.prepareElectronHome(paths);
  const port = await freePort();
  const electron = lib.startElectron(paths, port, undefined, false, previewPort);
  owned.add(electron.child.pid);
  try {
    const runtime = await lib.waitForRuntime(paths, electron.spawnedAt);
    const backend = await lib.workflow.openBackend({ backend: { port: runtime.port } });
    await backend.request("server.updateSettings", {
      providers: {
        codex: {
          binaryPath: fileURLToPath(
            new URL(`file://${lib.WT}/apps/lynx/scripts/transcript-card-provider.mjs`),
          ),
        },
      },
    });
    await createThread(backend, LONG_THREAD, "Perf long thread");
    const texts = Array.from({ length: TURNS }, (_, i) => "CHAT-88 SEED " + body(i));
    const thread = await dispatchTurns(backend, LONG_THREAD, texts);
    backend.close?.();
    const manifest = {
      fixtureStamp,
      turns: TURNS,
      messages: thread.messages.length,
      characters: thread.messages.reduce((a, m) => a + m.text.length, 0),
    };
    await lib.stop(electron, "electron");
    rmSync(seedHome, { recursive: true, force: true });
    mkdirSync(join(seedHome, "dev"), { recursive: true });
    const db = join(paths.electronHome, "dev", "state.sqlite");
    const backup = spawnSync("sqlite3", [db, `.backup '${join(seedHome, "dev", "state.sqlite")}'`]);
    if (backup.status !== 0) throw new Error("could not back up the perf seed database");
    for (const name of ["settings.json", "keybindings.json"]) {
      const source = join(paths.electronHome, "dev", name);
      if (existsSync(source)) cpSync(source, join(seedHome, "dev", name));
    }
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    return { seedHome, manifest };
  } finally {
    await lib.stop(electron, "electron");
  }
}

// ---------------------------------------------------------------------------------------------
// One launched app with its capture handles.
const VSYNC = { ms: 1000 / 60 };
let probe;
let previewPort;

async function launchElectron(name, seedHome, { fresh = true } = {}) {
  const paths = { ...lib.pathsFor(name), seedHome };
  if (fresh) lib.prepareElectronHome(paths);
  const cdpPort = await freePort();
  const instance = lib.startElectron(paths, cdpPort, undefined, true, previewPort);
  owned.add(instance.child.pid);
  return { kind: "electron", instance, paths, cdpPort };
}

async function launchLynx(name, wsUrl, { fresh = true } = {}) {
  const paths = lib.pathsFor(name);
  if (fresh) rmSync(paths.lynxUserDataDir, { recursive: true, force: true });
  const instance = lib.startLynx(paths, wsUrl, undefined, true);
  owned.add(instance.child.pid);
  return { kind: "lynx", instance, paths };
}

async function windowOf(app, timeoutMs = 30000) {
  const pids =
    app.kind === "electron"
      ? treeOf(app.instance.child.pid).map((r) => r.pid)
      : [app.instance.child.pid];
  const reply = await probe.call("waitWindow", { pids, timeoutMs });
  app.window = reply.window;
  return reply;
}

async function attachDrivers(app) {
  if (app.kind === "electron") {
    app.driver = await lib.workflow.openElectronDriver(app.cdpPort);
  } else {
    app.driver = await lib.nativeDriver(app.instance.child.pid);
  }
}

/** Element centre in window points, located before any measured interaction. */
async function locate(app, target) {
  const box = await lib.workflow.waitFor(() => app.driver.find(target[app.kind]), {
    label: `${app.kind} ${JSON.stringify(target[app.kind])}`,
    timeoutMs: 20000,
  });
  // The DevTool's DOM agent tracks every mutation once enabled; release it before measuring.
  if (app.kind === "lynx") await app.driver.send("DOM.disable").catch(() => {});
  return box;
}

async function dismissElectronDialogs(app) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const closed = await app.driver.evaluate(
      `(() => { const b = [...document.querySelectorAll("[role=dialog] button, [role=alertdialog] button")].find((e) => /^(Got it|Close|Skip|Not now|Dismiss|Done)$/i.test(e.innerText.trim()) || e.getAttribute("aria-label") === "Close"); if (!b) return false; b.click(); return true; })()`,
    );
    if (!closed) return attempt;
    await lib.sleep(500);
  }
  return 6;
}

async function capture(app, id, durationMs, options = {}) {
  await probe.call("captureStart", { id, windowId: app.window.id, fps: 120, ...options });
  return {
    async stop(extraMs = 0) {
      await lib.sleep(extraMs);
      return probe.call("captureStop", { id });
    },
    durationMs,
  };
}

async function settle(app, { quietMs = 1500, timeoutMs = 20000, tolerance = 0.01 } = {}) {
  const id = `settle-${app.kind}`;
  await probe.call("captureStart", { id, windowId: app.window.id, fps: 30 });
  const deadline = Date.now() + timeoutMs;
  let last = null;
  let quietSince = Date.now();
  while (Date.now() < deadline) {
    await lib.sleep(250);
    const { frames } = await probe.call("captureStop", { id });
    await probe.call("captureStart", { id, windowId: app.window.id, fps: 30 });
    const latest = frames.at(-1);
    if (latest && last && changedShare(last, latest) > tolerance) quietSince = Date.now();
    if (latest) last = latest;
    if (Date.now() - quietSince >= quietMs) break;
  }
  await probe.call("captureStop", { id });
  return Date.now() - quietSince >= quietMs;
}

const pointIn = (app, x, y) => ({ x: app.window.x + x, y: app.window.y + y });

// ---------------------------------------------------------------------------------------------
// Scenarios.
const results = { runId, scenarios, renderers, runs: RUNS, samples: {}, notes: {}, load: [] };
const sample = (scenario, renderer, metric, value, extra) => {
  const key = `${scenario}.${metric}`;
  results.samples[key] ??= {};
  results.samples[key][renderer] ??= [];
  results.samples[key][renderer].push(value);
  if (extra) {
    results.notes[key] ??= {};
    (results.notes[key][renderer] ??= []).push(extra);
  }
};

function sizeScenario() {
  const electronApp = lib.ELECTRON_EXE.replace(/\/Contents\/MacOS\/.*$/, "");
  const lynxApp = lib.basePaths.ownedLynxtronApp;
  const webDist = join(lib.WT, "apps/web/dist");
  const jsBytes = (dir) => {
    let raw = 0;
    let files = 0;
    const walk = (d) => {
      for (const entry of readdirSync(d, { withFileTypes: true })) {
        const p = join(d, entry.name);
        if (entry.isDirectory()) walk(p);
        else if (entry.name.endsWith(".js")) {
          raw += statSync(p).size;
          files += 1;
        }
      }
    };
    walk(dir);
    return { raw, files };
  };
  const webJs = jsBytes(webDist);
  const lynxBundle = join(lib.WT, "apps/lynx/dist/desktop/main.lynx.bundle");
  sample("size", "electron", "runtimeAppMb", round(dirSize(electronApp) / 2 ** 20, 1));
  sample("size", "lynx", "runtimeAppMb", round(dirSize(lynxApp) / 2 ** 20, 1));
  sample("size", "electron", "rendererCodeMb", round(webJs.raw / 2 ** 20, 2), {
    files: webJs.files,
  });
  sample("size", "lynx", "rendererCodeMb", round(statSync(lynxBundle).size / 2 ** 20, 2), {
    files: 1,
  });
}

async function coldstartOnce(app, wsUrl) {
  const t0 = app.instance.spawnedAt;
  const shown = await windowOf(app);
  const cap = await capture(app, "coldstart", 6000);
  const startedAt = Date.now();
  await lib.sleep(Math.max(0, 6000 - (startedAt - t0)));
  const { frames } = await cap.stop();
  const first = frames[0];
  const complete = visuallyComplete(frames);
  await probe.call("snapshot", {
    windowId: app.window.id,
    path: join(OUT, `coldstart-${app.kind}-${app.run}.png`),
    scale: 0.5,
  });
  const final = frames.at(-1);
  const timeline = [];
  let lastShare = -1;
  for (const f of frames) {
    const share = round(changedShare(f, final), 3);
    if (Math.abs(share - lastShare) >= 0.005) timeline.push([round(f.t - t0), share]);
    lastShare = share;
  }
  const out = {
    timeline,
    windowShownMs: shown.at - t0,
    captureStartMs: first ? first.t - t0 : null,
    visuallyCompleteMs: complete ? complete.t - t0 : null,
  };
  if (app.kind === "electron") {
    try {
      const page = await lib.cdpPage(app.cdpPort, 5000);
      const timing = await page.evaluate(
        `(() => { const p = Object.fromEntries(performance.getEntriesByType("paint").map((e) => [e.name, e.startTime])); return { origin: performance.timeOrigin, fcp: p["first-contentful-paint"] }; })()`,
      );
      out.internalFirstContentfulPaintMs = round(timing.origin + timing.fcp - t0);
      page.close();
      const runtime = JSON.parse(readFileSync(app.paths.runtimeState, "utf8"));
      out.backendReadyMs = Date.parse(runtime.startedAt) - t0;
    } catch {}
  } else {
    const marks = lib.lynxLogMarks(app.paths, t0);
    if (marks.uiReady) out.internalUiReadyMs = marks.uiReady - t0;
    if (marks.mainStarted) out.mainStartedMs = marks.mainStarted - t0;
  }
  return { ...out, frames: frames.length };
}

async function coldstartScenario(seedHome) {
  // Lynx has no backend of its own; a host Electron keeps one up for every launch, Electron's too.
  const host = await launchElectron("coldstart-host", seedHome);
  cleanups.push(() => lib.stop(host.instance, "electron"));
  const runtime = await lib.waitForRuntime(host.paths, host.instance.spawnedAt);
  const wsUrl = `ws://127.0.0.1:${runtime.port}/?token=${lib.TOKEN}`;
  await lib.sleep(4000);
  // Same seed for both; the Electron profile is created once and then reused, like Lynx's.
  const order = (i) => (i % 2 ? [...renderers].reverse() : renderers);
  for (let i = 0; i <= RUNS; i += 1) {
    for (const kind of order(i)) {
      const app =
        kind === "electron"
          ? await launchElectron("coldstart-electron", seedHome, { fresh: i === 0 })
          : await launchLynx("coldstart-lynx", wsUrl, { fresh: i === 0 });
      app.run = i;
      let out;
      try {
        out = await coldstartOnce(app, wsUrl);
      } catch (error) {
        out = { error: String(error.message ?? error) };
      }
      await lib.stop(app.instance, kind);
      const { timeline, ...shown } = out;
      log(`coldstart ${kind} #${i}${i === 0 ? " (fresh profile)" : ""}`, JSON.stringify(shown));
      (results.notes.coldstartTimelines ??= []).push({ kind, run: i, timeline });
      const scenario = i === 0 ? "coldstartFresh" : "coldstart";
      for (const metric of ["windowShownMs", "visuallyCompleteMs"]) {
        if (out[metric] !== undefined) sample(scenario, kind, metric, out[metric]);
      }
      for (const metric of [
        "internalFirstContentfulPaintMs",
        "backendReadyMs",
        "internalUiReadyMs",
        "mainStartedMs",
      ]) {
        if (out[metric] !== undefined) sample(scenario, kind, metric, out[metric]);
      }
      if (out.error) sample(scenario, kind, "errors", 1, out);
      await lib.sleep(1500);
    }
  }
  await lib.stop(host.instance, "electron");
}

async function idleSample(app, excludePid) {
  const rows = () => treeOf(app.instance.child.pid, excludePid ? [excludePid] : []);
  const before = cpuSeconds(rows().map((r) => r.pid));
  const t = Date.now();
  await lib.sleep(10000);
  const cpu = ((cpuSeconds(rows().map((r) => r.pid)) - before) / ((Date.now() - t) / 1000)) * 100;
  return { cpuPct: round(cpu, 1), ...memory(rows()) };
}

async function openThread(app, threadId, captureMs = 5000) {
  const row = await locate(app, {
    electron: { attribute: ["data-thread-id", threadId] },
    lynx: { attribute: ["data-thread-id", threadId] },
  });
  const cap = await capture(app, "open", captureMs);
  await lib.sleep(300);
  const p = pointIn(app, row.x, row.y);
  const { at } = await probe.call("click", { pid: app.window.pid, windowId: app.window.id, ...p });
  const { frames } = await cap.stop(captureMs);
  const complete = visuallyComplete(frames, { since: at });
  const response = firstChange(frames, at);
  return {
    firstResponseMs: response ? round(response - at, 1) : null,
    visuallyCompleteMs: complete ? round(complete.t - at, 1) : null,
  };
}

async function verifyLongThread(app) {
  const marker = `Row ${TURNS - 1} of the history`;
  if (app.kind === "electron")
    return app.driver.evaluate(`document.body.innerText.includes(${JSON.stringify(marker)})`);
  const tree = JSON.stringify(await app.driver.documentRoot());
  await app.driver.send("DOM.disable").catch(() => {});
  return tree.includes(marker);
}

const SWIPES = 20;
async function scrollRun(app) {
  const composer = await locate(app, {
    electron: { testId: "composer-editor" },
    lynx: { label: "Message composer" },
  });
  // Over the transcript column, clear of the composer and the header.
  const point = pointIn(app, composer.x, Math.max(120, composer.y - composer.height / 2 - 220));
  const cap = await capture(app, "scroll", 0);
  await lib.sleep(400);
  const windows = [];
  const latencies = [];
  // 8000 px toward the top (rows that were never rendered) and back.
  for (const direction of [1, -1]) {
    for (let i = 0; i < SWIPES; i += 1) {
      const r = await probe.call("scroll", {
        pid: app.window.pid,
        windowId: app.window.id,
        ...point,
        dy: direction * 400,
        steps: 12,
        intervalMs: 16,
      });
      windows.push({ start: r.started, end: r.ended + 100 });
      await lib.sleep(150);
    }
  }
  const { frames } = await cap.stop(500);
  for (const w of windows) {
    const t = firstChange(frames, w.start, { tolerance: 0.01 });
    latencies.push(t && t < w.end ? t - w.start : null);
  }
  const moved = latencies.filter((v) => v !== null).length;
  return {
    ...pacing(frames, windows, VSYNC.ms),
    inputToFirstFrameMs: summarize(latencies.filter((v) => v !== null)).median,
    swipesThatMoved: moved,
    swipes: windows.length,
  };
}

async function streamRun(app, backend, threadId) {
  await openThread(app, threadId, 2500);
  await settle(app, { quietMs: 1000 });
  const pids = () =>
    treeOf(app.instance.child.pid, app.excludePid ? [app.excludePid] : []).map((r) => r.pid);
  const cap = await capture(app, "stream", 0);
  await lib.sleep(300);
  const cpuBefore = cpuSeconds(pids());
  const fixture = await import(`${lib.WT}/scripts/comparison-fixture.mjs`);
  const dispatchedAt = Date.now();
  await backend.request(
    "orchestration.dispatchCommand",
    fixture.comparisonFixtureTurnCommand(threadId, 1, "CHAT-88 STREAM"),
  );
  const done = await lib.workflow.waitFor(
    async () => {
      const t = await backend.thread(threadId);
      return t?.latestTurn?.state === "completed" && t.messages.length >= 4 ? Date.now() : null;
    },
    { label: "stream turn", timeoutMs: 40000, intervalMs: 20 },
  );
  const cpu = cpuSeconds(pids()) - cpuBefore;
  const wall = (Date.now() - dispatchedAt) / 1000;
  const { frames } = await cap.stop(3000);
  const first = firstChange(frames, dispatchedAt);
  const complete = visuallyComplete(frames, { since: done - 200 });
  const active = [{ start: first ?? dispatchedAt, end: done }];
  const p = pacing(frames, active, VSYNC.ms);
  return {
    firstDeltaShownMs: first ? round(first - dispatchedAt) : null,
    missedPer1000: p.missedPer1000,
    longestGapMs: p.maxMs,
    completeToSettledMs: complete ? round(Math.max(0, complete.t - done)) : null,
    cpuPct: round((cpu / wall) * 100, 1),
  };
}

async function typingRun(app) {
  const composer = await locate(app, {
    electron: { testId: "composer-editor" },
    lynx: { label: "Message composer" },
  });
  await probe.call("click", {
    pid: app.window.pid,
    windowId: app.window.id,
    ...pointIn(app, composer.x, composer.y),
  });
  await lib.sleep(600);
  const roi = {
    x: composer.x - composer.width / 2,
    y: composer.y - composer.height / 2,
    width: composer.width,
    height: composer.height,
  };
  const cap = await capture(app, "typing", 0, { roi, thumbWidth: 160, thumbHeight: 24, scale: 1 });
  await lib.sleep(400);
  // No spaces: a space moves only the caret, which the thumbnail can miss.
  const text = "thequickbrownfoxjumpsoverthelazydog";
  const { keys } = await probe.call("type", { pid: app.window.pid, text, intervalMs: 150 });
  const { frames } = await cap.stop(600);
  const latencies = keys.map((t, i) => {
    const next = keys[i + 1] ?? t + 150;
    const shown = firstChange(frames, t, { tolerance: 0, threshold: 4 });
    return shown !== null && shown < next ? shown - t : null;
  });
  const shown = latencies.filter((v) => v !== null);
  const typed =
    app.kind === "electron"
      ? await app.driver.evaluate(
          `document.querySelector('[data-testid="composer-editor"]')?.innerText.includes(${JSON.stringify(text)})`,
        )
      : JSON.stringify(await app.driver.documentRoot()).includes(text);
  if (app.kind === "lynx") await app.driver.send("DOM.disable").catch(() => {});
  return {
    typed,
    keyToFrameMs: shown,
    keysShown: shown.length,
    keys: keys.length,
  };
}

async function sessionScenarios(seedHome) {
  const want = (s) => scenarios.includes(s);
  for (let i = 0; i < RUNS; i += 1) {
    log(`session run ${i + 1}/${RUNS}`);
    const electron = await launchElectron("session-electron", seedHome);
    cleanups.push(() => lib.stop(electron.instance, "electron"));
    const runtime = await lib.waitForRuntime(electron.paths, electron.instance.spawnedAt);
    electron.excludePid = runtime.pid;
    const wsUrl = `ws://127.0.0.1:${runtime.port}/?token=${lib.TOKEN}`;
    const lynx = await launchLynx("session-lynx", wsUrl);
    cleanups.push(() => lib.stop(lynx.instance, "lynx"));
    const apps = { electron, lynx };
    const backend = await lib.workflow.openBackend({ backend: { port: runtime.port } });
    try {
      for (const app of Object.values(apps)) {
        await windowOf(app);
        await attachDrivers(app);
      }
      results.notes.electronDialogsDismissed ??= [];
      results.notes.electronDialogsDismissed.push(await dismissElectronDialogs(electron));
      await Promise.all(Object.values(apps).map((app) => settle(app, { quietMs: 2000 })));
      results.load.push({ phase: `session ${i + 1}`, ...machineLoad() });

      if (want("idle")) {
        await lib.sleep(10000);
        const idle = await Promise.all([idleSample(electron, runtime.pid), idleSample(lynx)]);
        for (const [kind, value] of [
          ["electron", idle[0]],
          ["lynx", idle[1]],
        ]) {
          if (!renderers.includes(kind)) continue;
          sample("idle", kind, "memoryMb", value.totalMb, value.byKind);
          sample("idle", kind, "cpuPct", value.cpuPct);
        }
        log("idle", JSON.stringify(idle));
      }

      const needLong = want("open") || want("scroll");
      if (needLong) {
        for (const kind of renderers) {
          const app = apps[kind];
          const open = await openThread(app, LONG_THREAD);
          const ok = await verifyLongThread(app);
          log(`open ${kind}`, JSON.stringify(open), ok ? "" : "(long thread NOT shown)");
          if (!ok) throw new Error(`${kind} did not show the long thread`);
          if (want("open")) {
            sample("open", kind, "firstResponseMs", open.firstResponseMs);
            sample("open", kind, "visuallyCompleteMs", open.visuallyCompleteMs);
          }
        }
        await lib.sleep(8000);
        if (want("open")) {
          for (const kind of renderers) {
            const app = apps[kind];
            const m = memory(
              treeOf(app.instance.child.pid, kind === "electron" ? [runtime.pid] : []),
            );
            sample("open", kind, "memoryMb", m.totalMb, m.byKind);
          }
        }
      }
      if (want("scroll")) {
        for (const kind of renderers) {
          const s = await scrollRun(apps[kind]);
          log(`scroll ${kind}`, JSON.stringify(s));
          for (const metric of [
            "presentedShare",
            "missedPer1000",
            "p95Ms",
            "p99Ms",
            "maxMs",
            "over50Ms",
            "inputToFirstFrameMs",
          ])
            sample("scroll", kind, metric, s[metric], metric === "maxMs" ? s : undefined);
          if (s.swipesThatMoved < s.swipes * 0.9)
            sample(
              "scroll",
              kind,
              "warnings",
              1,
              `only ${s.swipesThatMoved}/${s.swipes} swipes moved`,
            );
        }
        await lib.sleep(6000);
        for (const kind of renderers) {
          const app = apps[kind];
          const m = memory(
            treeOf(app.instance.child.pid, kind === "electron" ? [runtime.pid] : []),
          );
          sample("scroll", kind, "memoryAfterMb", m.totalMb, m.byKind);
        }
      }
      if (want("stream") || want("typing")) {
        await backend.request("server.updateSettings", {
          providers: {
            codex: {
              binaryPath: fileURLToPath(
                new URL(`file://${lib.WT}/apps/lynx/scripts/transcript-card-provider.mjs`),
              ),
            },
          },
        });
        for (const kind of renderers) {
          const threadId = `perf-stream-${kind}-${i}-${Date.now()}`;
          await createThread(backend, threadId, `Perf stream ${kind}`);
          await dispatchTurns(backend, threadId, ["CHAT-88 SEED stream target"]);
          await lib.sleep(1000);
          const app = apps[kind];
          if (want("stream")) {
            const s = await streamRun(app, backend, threadId);
            log(`stream ${kind}`, JSON.stringify(s));
            for (const [metric, value] of Object.entries(s)) sample("stream", kind, metric, value);
          } else {
            await openThread(app, threadId, 2000);
          }
          if (want("typing")) {
            const t = await typingRun(app);
            log(
              `typing ${kind}`,
              JSON.stringify({ ...t, keyToFrameMs: summarize(t.keyToFrameMs) }),
            );
            const s = summarize(t.keyToFrameMs);
            sample("typing", kind, "keyToFrameP50Ms", s.median ?? null);
            sample("typing", kind, "keyToFrameMaxMs", s.max ?? null);
            sample("typing", kind, "keysShownPct", round((t.keysShown / t.keys) * 100));
            if (!t.typed)
              sample("typing", kind, "warnings", 1, "typed text not found in the composer");
          }
        }
      }
    } catch (error) {
      log("session failed:", error.stack ?? error);
      sample("session", "both", "errors", 1, String(error.message ?? error));
    } finally {
      backend.close?.();
      for (const app of Object.values(apps)) {
        try {
          app.driver?.close?.();
        } catch {}
      }
      await lib.stop(lynx.instance, "lynx");
      await lib.stop(electron.instance, "electron");
    }
  }
}

async function calibration(binaries, label) {
  // A window that changes on every display frame; what the capture misses is the noise floor.
  const pacer = spawn(binaries.pacer, ["200", "200"], { stdio: "ignore" });
  owned.add(pacer.pid);
  try {
    const { window } = await probe.call("waitWindow", { pid: pacer.pid, timeoutMs: 5000 });
    await lib.sleep(500);
    await probe.call("captureStart", { id: "pacer", windowId: window.id, fps: 120 });
    const start = Date.now();
    await lib.sleep(3000);
    const { frames } = await probe.call("captureStop", { id: "pacer", thumbs: false });
    const p = pacing(frames, [{ start: start + 100, end: Date.now() - 100 }], VSYNC.ms);
    log(`capture noise floor (${label})`, JSON.stringify(p));
    return { label, ...p };
  } finally {
    pacer.kill("SIGTERM");
  }
}

// ---------------------------------------------------------------------------------------------
function checkBuilds() {
  const needed = {
    "web production build (bun run --cwd apps/web build)": join(lib.WT, "apps/web/dist/index.html"),
    "Lynx build (cd apps/lynx && SYNARA_WS_URL= bun run build)": join(
      lib.WT,
      "apps/lynx/dist/desktop/main.lynx.bundle",
    ),
    "server and desktop builds (bun run compare:desktop --exit-after-certify)":
      lib.basePaths.electronEntry,
    "comparison fixture (node scripts/comparison-fixture.mjs)": join(
      lib.basePaths.seedHome,
      "dev",
      "state.sqlite",
    ),
    "staged Lynxtron app (bun run compare:desktop --exit-after-certify)":
      lib.basePaths.ownedLynxtronApp,
  };
  const missing = Object.entries(needed).filter(([, p]) => !existsSync(p));
  if (missing.length)
    throw new Error(
      "missing builds:\n" + missing.map(([what, p]) => `  - ${what}: ${p}`).join("\n"),
    );
}

await acquireLock();
let exitCode = 0;
try {
  checkBuilds();
  const binaries = buildProbe(join(lib.PERF, "bin"));
  probe = startProbe(binaries.probe);
  cleanups.push(() => probe.close());
  const probeInfo = {
    displays: (await probe.call("displays")).displays,
    access: await probe.call("access"),
    input: await probe.call("config", {}),
  };
  if (!probeInfo.access.screen || !probeInfo.access.accessibility)
    throw new Error(
      `perf-probe needs Screen Recording and Accessibility for the terminal that runs it: ${JSON.stringify(probeInfo.access)}`,
    );
  const main = probeInfo.displays.find((d) => d.main) ?? probeInfo.displays[0];
  VSYNC.ms = 1000 / (main.hz || 60);
  results.environment = environment(probeInfo);
  results.load.push({ phase: "start", ...machineLoad() });
  log("environment", JSON.stringify(results.environment));
  results.calibration = [await calibration(binaries, "start")];

  if (scenarios.includes("size")) sizeScenario();
  const needsApps = scenarios.some((s) => s !== "size");
  if (needsApps) {
    const preview = await startPreview();
    previewPort = preview.port;
    const { seedHome, manifest } = await ensureSeed();
    results.seed = manifest;
    if (scenarios.includes("coldstart")) {
      results.load.push({ phase: "coldstart", ...machineLoad() });
      await coldstartScenario(seedHome);
    }
    if (scenarios.some((s) => SESSION_SCENARIOS.includes(s))) await sessionScenarios(seedHome);
  }
  results.load.push({ phase: "end", ...machineLoad() });
  results.calibration.push(await calibration(binaries, "end"));
} catch (error) {
  exitCode = 1;
  results.error = String(error.stack ?? error);
  log("FAILED", results.error);
}
await cleanup();
if (!argv["keep-state"]) rmSync(join(lib.PERF, "state"), { recursive: true, force: true });

results.summary = {};
for (const [key, byRenderer] of Object.entries(results.samples)) {
  results.summary[key] = {};
  for (const [renderer, values] of Object.entries(byRenderer))
    results.summary[key][renderer] = summarize(values);
  const { electron, lynx } = results.summary[key];
  if (electron && lynx) results.summary[key].lynxVsElectron = compare(electron, lynx);
}
const previous = argv["compare-to"] ? JSON.parse(readFileSync(argv["compare-to"], "utf8")) : null;
writeFileSync(join(OUT, "result.json"), JSON.stringify(results, null, 2));
writeFileSync(join(OUT, "report.md"), renderReport(results, previous));
log(`wrote ${join(OUT, "result.json")} and report.md`);
process.exit(exitCode);
