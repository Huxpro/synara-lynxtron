// Electron (production renderer) against Lynx, measured from outside both renderers.
//
//   bun run perf:compare [--scenarios coldstart,scroll] [--renderers lynx] [--runs 5] [--label x]
//                        [--compare-to <earlier result.json>] [--out <dir>]
//   bun run perf:compare --compare-build <lynx build A>,<lynx build B> [--build-labels base,change]
//                        [--order-seed n]   (Lynx build against Lynx build; see README.md)
//
// Frames come from ScreenCaptureKit (what WindowServer composited for each window), input is
// OS-level (pid-targeted wheel, click and key events), memory is `footprint`, CPU is `ps` time.
// The renderers' own hooks are not used for any reported number. See README.md beside this file.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { cpus, loadavg, totalmem } from "node:os";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import * as lib from "./lib.mjs";
import {
  balancedOrders,
  changedShare,
  firstChange,
  pacing,
  prng,
  round,
  summarize,
  visuallyComplete,
} from "./metrics.mjs";
import { acquirePerfLock } from "./lock.mjs";
import { buildProbe, startProbe } from "./probe.mjs";
import { analyze, HARNESS, renderReport } from "./report.mjs";

const SCENARIOS = ["size", "coldstart", "idle", "open", "scroll", "stream", "typing"];
const SESSION_SCENARIOS = ["idle", "open", "scroll", "stream", "typing"];
const { values: argv } = parseArgs({
  options: {
    scenarios: { type: "string", default: SCENARIOS.join(",") },
    renderers: { type: "string", default: "electron,lynx" },
    runs: { type: "string", default: "10" },
    turns: { type: "string", default: "100" },
    label: { type: "string", default: "" },
    out: { type: "string" },
    "compare-to": { type: "string" },
    "keep-state": { type: "boolean", default: false },
    "lock-timeout": { type: "string", default: "1800" },
    "max-busy": { type: "string", default: "60" },
    "compare-build": { type: "string" },
    "build-labels": { type: "string", default: "a,b" },
    "order-seed": { type: "string" },
    aa: { type: "boolean", default: false },
    "own-backend": { type: "boolean" },
    "lynx-build": { type: "string" },
  },
});
const scenarios = argv.scenarios.split(",").filter(Boolean);
for (const s of scenarios) if (!SCENARIOS.includes(s)) throw new Error(`unknown scenario ${s}`);
const renderers = argv.renderers.split(",").filter(Boolean);
const buildSources = argv["compare-build"]?.split(",").filter(Boolean);
const ownBackend = argv["own-backend"];
if (ownBackend && (buildSources || scenarios.join(",") !== "coldstart" || argv["compare-to"]))
  throw new Error(
    "--own-backend requires --scenarios coldstart without --compare-build or --compare-to",
  );
const buildLabels = argv["build-labels"].split(",").filter(Boolean);
if (buildSources) {
  if (buildSources.length !== 2 || buildLabels.length !== 2 || buildLabels[0] === buildLabels[1])
    throw new Error("--compare-build takes two build dirs and --build-labels two distinct labels");
  if (buildLabels.some((l) => ["electron", "lynx", "both"].includes(l) || !/^[\w.-]+$/.test(l)))
    throw new Error(`--build-labels must be plain names other than electron/lynx: ${buildLabels}`);
}
const ORDER_SEED = Number(argv["order-seed"] ?? Math.floor(Math.random() * 2 ** 31));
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
      await Promise.race([fn(), lib.sleep(10000)]);
    } catch {}
  }
  // Whatever an interrupted step left behind: every process this run started, with its children
  // (Electron's helpers and backend, the provider the backend spawned).
  for (const pid of owned) {
    for (const row of lib.childPids(pid).reverse()) {
      try {
        process.kill(row.pid, "SIGKILL");
      } catch {}
    }
  }
  // Orphans re-parented to launchd (a backend whose Electron died) still name this run's state dir.
  const ps = spawnSync("ps", ["-axo", "pid=,command="], {
    encoding: "utf8",
    maxBuffer: 256 * 2 ** 20,
  }).stdout;
  for (const line of ps.split("\n")) {
    const match = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (match && match[2].includes(join(lib.PERF, "state")) && Number(match[1]) !== process.pid) {
      try {
        process.kill(Number(match[1]), "SIGKILL");
      } catch {}
    }
  }
}
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, async () => {
    log(`${signal}; stopping owned processes`);
    await cleanup();
    process.exit(130);
  });
}

// ---------------------------------------------------------------------------------------------
// Machine lock: two benchmark runs on one machine measure each other.
async function acquireLock() {
  const release = await acquirePerfLock({
    timeoutMs: Number(argv["lock-timeout"]) * 1000,
    root: lib.WT,
    label: argv.label,
    log,
  });
  cleanups.push(release);
}

// ---------------------------------------------------------------------------------------------
// Environment and noise.
function machineLoad() {
  const ps = spawnSync("ps", ["-axo", "pcpu=,command="], {
    encoding: "utf8",
    maxBuffer: 256 * 2 ** 20,
  }).stdout;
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

// Waits (up to 3 min) for the machine to drop under --max-busy % CPU before a measured run, and
// records what it was when the run went ahead anyway.
async function quietMachine(phase) {
  const limit = Number(argv["max-busy"]);
  const deadline = Date.now() + 180000;
  let load = machineLoad();
  while (load.cpuBusyPct > limit && Date.now() < deadline) {
    log(`machine ${load.cpuBusyPct}% busy (limit ${limit}%); waiting before ${phase}`);
    await lib.sleep(15000);
    load = machineLoad();
  }
  load.overLimit = load.cpuBusyPct > limit;
  results.load.push({ phase, ...load });
  return load;
}

function fileDigest(path) {
  return existsSync(path)
    ? createHash("sha256").update(readFileSync(path)).digest("hex").slice(0, 12)
    : null;
}

/** sha256 over every file's relative path and bytes, in sorted order: the identity of a build. */
function treeDigest(dir) {
  const hash = createHash("sha256");
  const files = [];
  const walk = (d) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, entry.name);
      if (entry.isDirectory()) walk(p);
      else files.push(p);
    }
  };
  walk(dir);
  for (const p of files.map((f) => relative(dir, f)).sort()) {
    hash.update(`${p}\0`);
    hash.update(readFileSync(join(dir, p)));
    hash.update("\0");
  }
  return { digest: hash.digest("hex"), files: files.length };
}

/**
 * Copies a Lynx build (`apps/lynx/dist/desktop`, or a checkout holding one) into its own directory,
 * named by label and digest, so a rebuild of the source during the run cannot change what is measured.
 */
function snapshotBuild(source, label) {
  const abs = resolve(source);
  const dir = existsSync(join(abs, "main.lynx.bundle")) ? abs : join(abs, "apps/lynx/dist/desktop");
  if (!existsSync(join(dir, "main.lynx.bundle")))
    throw new Error(`no Lynx build (main.lynx.bundle) in ${source}`);
  const { digest, files } = treeDigest(dir);
  const target = join(lib.PERF, "builds", `${label}-${digest.slice(0, 12)}`);
  if (!existsSync(target)) {
    const partial = `${target}.partial-${process.pid}`;
    rmSync(partial, { recursive: true, force: true });
    cpSync(dir, partial, { recursive: true, verbatimSymlinks: true });
    renameSync(partial, target);
  }
  if (treeDigest(target).digest !== digest)
    throw new Error(`snapshot ${target} does not match ${dir}; delete it and rerun`);
  const git = (...a) =>
    spawnSync("git", ["-C", dir, ...a], { encoding: "utf8" }).stdout?.trim() || null;
  return {
    label,
    source: dir,
    path: target,
    digest,
    files,
    mainBundle: fileDigest(join(dir, "main.lynx.bundle")),
    commit: git("rev-parse", "--short=9", "HEAD"),
    branch: git("rev-parse", "--abbrev-ref", "HEAD"),
    sourceDirty: git("status", "--porcelain", "--untracked-files=no")?.length > 0,
  };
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
    ...(ownBackend ? { serverEntry: fileDigest(join(lib.WT, "apps/server/dist/index.mjs")) } : {}),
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

// footprint's region categories, grouped so a change can be placed: JS heaps (V8 tags its pages 255,
// shown as App-Specific Tag 16), malloc, GPU/graphics memory, and the rest.
function categoryGroup(name) {
  if (/App-Specific Tag 16|\b255\b/i.test(name)) return "jsHeap";
  if (/^Malloc/i.test(name)) return "malloc";
  if (/graphics|IOSurface|IOAccelerator|CoreAnimation|Metal/i.test(name)) return "graphics";
  return "other";
}

function memory(rows) {
  const { per } = lib.footprintMb(rows.map((r) => r.pid));
  const processes = rows.map((r) => ({
    kind: /--type=([a-z-]+)/.exec(r.command)?.[1] ?? "main",
    mb: per[r.pid]?.mb ?? null,
    categories: per[r.pid]?.categories ?? {},
  }));
  const byCategory = {};
  for (const p of processes)
    for (const [name, mb] of Object.entries(p.categories)) {
      const group = categoryGroup(name);
      byCategory[group] = (byCategory[group] ?? 0) + mb;
    }
  const missing = processes.filter((p) => p.mb === null).map((p) => p.kind);
  return {
    // A process footprint could not read is an invalid sample, not 0 MB.
    totalMb: missing.length ? null : processes.reduce((a, p) => a + p.mb, 0),
    missing,
    byKind: processes.reduce((acc, p) => {
      acc[p.kind] = round((acc[p.kind] ?? 0) + (p.mb ?? 0));
      return acc;
    }, {}),
    byCategory,
  };
}

/** Full GC of every JS heap the app has (Electron's renderer; Lynx's two VMs), then 3 s to settle. */
async function collectGarbage(app) {
  if (app.kind === "electron") await app.driver.send("HeapProfiler.collectGarbage");
  else await app.driver.collectGarbage();
  await lib.sleep(3000);
}

/** Three footprint readings 1 s apart; the one with the median total stands for the point. */
async function steadyMemory(rows) {
  const readings = [];
  for (let i = 0; i < 3; i += 1) {
    if (i) await lib.sleep(1000);
    readings.push(memory(rows()));
  }
  const valid = readings.filter((r) => r.totalMb !== null).sort((a, b) => a.totalMb - b.totalMb);
  if (valid.length < readings.length) return { ...readings.find((r) => r.totalMb === null) };
  return { ...valid[1], spreadMb: valid[2].totalMb - valid[0].totalMb };
}

/** footprint by category, then again after a full GC; records both. */
async function recordMemory(scenario, metric, app, exclude) {
  const rows = () => treeOf(app.instance.child.pid, exclude);
  const record = (name, reading) => {
    if (reading.totalMb === null) {
      sample(scenario, app.label, name, null);
      sample(scenario, app.label, "warnings", 1, `${name}: no footprint for ${reading.missing}`);
      return;
    }
    sample(scenario, app.label, name, reading.totalMb, {
      byKind: reading.byKind,
      spreadMb: reading.spreadMb,
    });
    for (const [group, mb] of Object.entries(reading.byCategory))
      sample(scenario, app.label, `${name}.${group}`, mb);
  };
  record(metric, await steadyMemory(rows));
  try {
    await collectGarbage(app);
    record(`${metric}AfterGc`, await steadyMemory(rows));
  } catch (error) {
    sample(scenario, app.label, "warnings", 1, `GC before ${metric} failed: ${error.message}`);
  }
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

async function launchElectron(name, seedHome, { fresh = true, onscreen = true } = {}) {
  const paths = { ...lib.pathsFor(name), seedHome };
  if (fresh) lib.prepareElectronHome(paths);
  const cdpPort = await freePort();
  const instance = lib.startElectron(paths, cdpPort, undefined, onscreen, previewPort);
  owned.add(instance.child.pid);
  return { kind: "electron", label: "electron", instance, paths, cdpPort };
}

/** The Lynx process must be running the snapshot it was given, not some other build dir. */
function assertLoads(app, dir) {
  const args = spawnSync("ps", ["-o", "args=", "-p", String(app.instance.child.pid)], {
    encoding: "utf8",
  }).stdout;
  if (!args.includes(dir))
    throw new Error(`Lynx ${app.label} is not running ${dir}: ${args.trim()}`);
}

let lynxBuild;
async function launchLynx(name, wsUrl, { fresh = true, app = lynxBuild?.path, backendSeed } = {}) {
  const paths = { ...lib.pathsFor(name), ...(app ? { lynxApp: app } : {}) };
  if (backendSeed && fresh) lib.prepareElectronHome({ ...paths, seedHome: backendSeed });
  if (fresh) {
    rmSync(paths.lynxUserDataDir, { recursive: true, force: true });
    lib.seedLynxState(paths);
  }
  const instance = lib.startLynx(
    paths,
    wsUrl,
    undefined,
    true,
    backendSeed ? previewPort : undefined,
  );
  owned.add(instance.child.pid);
  const lynx = { kind: "lynx", label: name, instance, paths };
  if (app) assertLoads(lynx, app);
  lynx.label = "lynx";
  return lynx;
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

/**
 * Input and capture assume the window is where the harness put it, on screen, at the agreed size.
 * A new window animates in (and Electron's is listed before it is on screen), so wait for it to land.
 */
async function checkPlacement(app, timeoutMs = 5000) {
  const want = { ...lib.WINDOW_ORIGIN[app.kind], width: 1280, height: 820 };
  const deadline = Date.now() + timeoutMs;
  let w;
  while (Date.now() < deadline) {
    const { windows } = await probe.call("windows", { pid: app.window.pid });
    w = windows.find((x) => x.id === app.window.id);
    if (w?.onScreen && ["x", "y", "width", "height"].every((k) => Math.abs(w[k] - want[k]) <= 1)) {
      app.window = w;
      return;
    }
    await lib.sleep(100);
  }
  throw new Error(`${app.kind} window is not in place: ${JSON.stringify(w)}`);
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

/**
 * Leaves the pointer over the composer row, off the sidebar: a pointer left on a thread row keeps
 * Lynx's hover card up, and the title bar did not dismiss it.
 */
const park = (app) =>
  probe.call("move", {
    pid: app.window.pid,
    windowId: app.window.id,
    ...pointIn(app, app.window.width * 0.6, app.window.height - 50),
  });

// ---------------------------------------------------------------------------------------------
// Scenarios.
const results = {
  harness: HARNESS,
  ...(ownBackend ? { ownBackend: true, nodeVersion: process.version } : {}),
  runId,
  scenarios,
  renderers: buildSources ? buildLabels : renderers,
  ...(buildSources ? { sides: buildLabels } : {}),
  runs: RUNS,
  samples: {},
  sampleRuns: {},
  notes: {},
  load: [],
};
// The run (session or cold-start round) a sample belongs to; both sides of one run form a pair.
let currentRun = 0;
const sample = (scenario, renderer, metric, value, extra) => {
  const key = `${scenario}.${metric}`;
  results.samples[key] ??= {};
  results.samples[key][renderer] ??= [];
  results.samples[key][renderer].push(value);
  results.sampleRuns[key] ??= {};
  (results.sampleRuns[key][renderer] ??= []).push(currentRun);
  if (extra) {
    results.notes[key] ??= {};
    (results.notes[key][renderer] ??= []).push(extra);
  }
};

function sizeScenario(builds) {
  const electronApp = lib.ELECTRON_EXE.replace(/\/Contents\/MacOS\/.*$/, "");
  const lynxApp = lib.basePaths.ownedLynxtronApp;
  // Bytes of the files a build ships, skipping source maps and the precompressed copies vite emits.
  const bytes = (dir, keep = () => true) => {
    let total = 0;
    let files = 0;
    const walk = (d) => {
      for (const entry of readdirSync(d, { withFileTypes: true })) {
        const p = join(d, entry.name);
        if (entry.isDirectory()) walk(p);
        else if (!/\.(map|gz|br)$/.test(entry.name) && keep(p)) {
          total += statSync(p).size;
          files += 1;
        }
      }
    };
    if (existsSync(dir)) walk(dir);
    return { mib: total / 2 ** 20, files };
  };
  const lynxRows = (lynxDist) => {
    const lynxRenderer = (p) =>
      p.endsWith(".lynx.bundle") ||
      p.startsWith(join(lynxDist, "lazy-bundle")) ||
      p.startsWith(join(lynxDist, "static"));
    return {
      runtimeAppMb: { mib: dirSize(lynxApp) / 2 ** 20 },
      rendererAssetsMb: bytes(lynxDist, lynxRenderer),
      rendererCodeMb: bytes(lynxDist, (p) => p.endsWith(".bundle")),
      mainProcessCodeMb: bytes(lynxDist, (p) => !lynxRenderer(p)),
    };
  };
  const rows = builds
    ? Object.fromEntries(Object.values(builds).map((b) => [b.label, lynxRows(b.path)]))
    : {
        electron: {
          runtimeAppMb: { mib: dirSize(electronApp) / 2 ** 20 },
          rendererAssetsMb: bytes(join(lib.WT, "apps/web/dist")),
          rendererCodeMb: bytes(join(lib.WT, "apps/web/dist"), (p) => /\.(m?js|css)$/.test(p)),
          mainProcessCodeMb: bytes(join(lib.WT, "apps/desktop/dist-electron")),
        },
        lynx: lynxRows(lynxBuild?.path ?? join(lib.WT, "apps/lynx/dist/desktop")),
      };
  for (const [kind, metrics] of Object.entries(rows))
    for (const [metric, { mib, files }] of Object.entries(metrics))
      sample("size", kind, metric, mib, files === undefined ? undefined : { files });
}

function fixtureMarker(seedHome) {
  const result = spawnSync(
    "sqlite3",
    [
      "-readonly",
      join(seedHome, "dev", "state.sqlite"),
      `SELECT text FROM projection_thread_messages WHERE thread_id='${lib.FIXTURE_THREAD}' AND role='assistant' ORDER BY created_at DESC LIMIT 1`,
    ],
    { encoding: "utf8" },
  );
  const marker = result.stdout
    ?.trim()
    .split("\n")
    .at(-1)
    ?.replace(/^\d+\.\s*/, "")
    .trim();
  if (result.status !== 0 || !marker) throw new Error("Cannot read cold start fixture marker");
  return marker;
}

async function coldstartOnce(app, marker) {
  const t0 = app.instance.spawnedAt;
  const shown = await windowOf(app);
  const cap = await capture(app, "coldstart", 6000);
  const startedAt = Date.now();
  await lib.sleep(Math.max(0, 6000 - (startedAt - t0)));
  const { frames } = await cap.stop();
  await checkPlacement(app);
  const first = frames[0];
  const complete = visuallyComplete(frames);
  await probe.call("snapshot", {
    windowId: app.window.id,
    path: join(OUT, `coldstart-${app.label ?? app.kind}-${app.run}.png`),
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
      // A first launch shows a one-time announcement; dismissing it (persisted in the reused
      // profile) keeps later launches on the same screen as Lynx.
      const driver = await lib.workflow.openElectronDriver(app.cdpPort);
      app.driver = driver;
      out.dialogsDismissed = await dismissElectronDialogs(app);
      out.themeApplied = await driver.evaluate(lib.electronThemeApplied);
      // Persisted in the reused profile, so every later launch starts dark like Lynx.
      if (!out.themeApplied) await driver.evaluate(lib.electronThemeExpression).catch(() => {});
      await lib.sleep(500);
      const runtime = JSON.parse(readFileSync(app.paths.runtimeState, "utf8"));
      out.backendReadyMs = Date.parse(runtime.startedAt) - t0;
    } catch {}
  } else {
    const marks = lib.lynxLogMarks(app.paths, t0);
    if (marks.uiReady) out.internalUiReadyMs = marks.uiReady - t0;
    if (marks.mainStarted) out.mainStartedMs = marks.mainStarted - t0;
  }
  if (ownBackend) {
    const runtime = JSON.parse(readFileSync(app.paths.runtimeState, "utf8"));
    const ready = Date.parse(runtime.startedAt);
    if (
      !(ready >= t0 && ready <= Date.now()) ||
      runtime.pid === app.instance.child.pid ||
      !treeOf(app.instance.child.pid).some(
        (row) =>
          row.pid === runtime.pid &&
          row.ppid === app.instance.child.pid &&
          row.command.includes(join(lib.WT, "apps/server/dist/index.mjs")),
      )
    )
      throw new Error("No fresh backend belonging to this host");
    app.backendPid = runtime.pid;
    out.backendReadyMs = ready - t0;
    if (!complete || !frames.length) throw new Error("Missing cold-start frames");
    if (app.run > 0) {
      if (app.kind === "electron" && (!out.themeApplied || out.dialogsDismissed))
        throw new Error("Unexpected Electron profile state");
      if (!app.driver) await attachDrivers(app);
      if (!(await verifyTranscript(app, marker))) throw new Error("Fixture transcript missing");
    }
  }
  return { ...out, frames: frames.length };
}

async function coldstartScenario(
  seedHome,
  {
    labels = renderers,
    orderFor = (i) => (i % 2 ? [...labels].reverse() : labels),
    launch = (label, fresh, wsUrl) =>
      label === "electron"
        ? launchElectron("coldstart-electron", seedHome, { fresh })
        : launchLynx("coldstart-lynx", wsUrl, {
            fresh,
            backendSeed: ownBackend ? seedHome : undefined,
          }),
  } = {},
) {
  const marker = ownBackend ? fixtureMarker(seedHome) : undefined;
  let host;
  let wsUrl;
  if (!ownBackend) {
    host = await launchElectron("coldstart-host", seedHome, { onscreen: false });
    cleanups.push(() => lib.stop(host.instance, "electron"));
    const runtime = await lib.waitForRuntime(host.paths, host.instance.spawnedAt);
    wsUrl = `ws://127.0.0.1:${runtime.port}/?token=${lib.TOKEN}`;
    await lib.sleep(4000);
  }
  // Same seed for every subject; each profile is created once and then reused.
  for (let i = 0; i <= RUNS; i += 1) {
    await quietMachine(`coldstart ${i}`);
    currentRun = i;
    for (const label of orderFor(i)) {
      const app = await launch(label, i === 0, wsUrl);
      app.label = label;
      const kind = app.kind;
      app.run = i;
      let out;
      try {
        out = await coldstartOnce(app, marker);
      } catch (error) {
        out = { error: String(error.message ?? error) };
      }
      try {
        await app.driver?.close?.();
      } finally {
        await lib.stop(app.instance, kind);
      }
      if (ownBackend) {
        if (out.error) throw new Error(`${label} #${i}: ${out.error}`);
        const deadline = Date.now() + 10000;
        while (
          Date.now() < deadline &&
          lib.childPids(app.backendPid).some((row) => row.pid === app.backendPid)
        )
          await lib.sleep(100);
        if (lib.childPids(app.backendPid).some((row) => row.pid === app.backendPid))
          throw new Error("Backend survived host shutdown");
      }
      const { timeline, ...shown } = out;
      log(`coldstart ${label} #${i}${i === 0 ? " (fresh profile)" : ""}`, JSON.stringify(shown));
      (results.notes.coldstartTimelines ??= []).push({ label, run: i, timeline });
      const scenario = i === 0 ? "coldstartFresh" : "coldstart";
      // A shared backend is already listening when Lynx spawns.
      if (out.visuallyCompleteMs !== undefined && out.visuallyCompleteMs !== null) {
        const from = ownBackend || kind === "electron" ? out.backendReadyMs : 0;
        if (from !== undefined)
          out.fromBackendReadyMs = round(out.visuallyCompleteMs - Math.max(0, from));
      }
      for (const metric of ["windowShownMs", "visuallyCompleteMs", "fromBackendReadyMs"]) {
        if (out[metric] !== undefined) sample(scenario, label, metric, out[metric]);
      }
      for (const metric of [
        "internalFirstContentfulPaintMs",
        "backendReadyMs",
        "internalUiReadyMs",
        "mainStartedMs",
      ]) {
        if (out[metric] !== undefined) sample(scenario, label, metric, out[metric]);
      }
      if (out.error) sample(scenario, label, "errors", 1, out);
      if (i > 0 && out.themeApplied === false)
        sample(
          scenario,
          label,
          "warnings",
          1,
          `run ${i}: Electron was not in the comparison theme`,
        );
      if (i > 0 && out.dialogsDismissed)
        sample(scenario, label, "warnings", 1, `a dialog was on screen in run ${i}`);
      await lib.sleep(1500);
    }
  }
  if (host) await lib.stop(host.instance, "electron");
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
  const composer = await locate(app, {
    electron: { testId: "composer-editor" },
    lynx: { label: "Message composer" },
  });
  // The transcript column right of where Lynx puts a row's hover card (row's right edge + 8 px gap +
  // 256 px card), so a card that appears on click does not count as transcript content.
  const left = row.x + row.width / 2 + 8 + 256 + 8;
  const roi = {
    x: left,
    y: 60,
    width: Math.max(100, composer.x + composer.width / 2 - left),
    height: composer.y - composer.height / 2 - 10 - 60,
  };
  const cap = await capture(app, "open", captureMs);
  const content = await capture(app, "open-transcript", captureMs, { roi, scale: 1 });
  await lib.sleep(300);
  const p = pointIn(app, row.x, row.y);
  const { at } = await probe.call("click", { pid: app.window.pid, windowId: app.window.id, ...p });
  await lib.sleep(50);
  await park(app);
  await lib.sleep(captureMs);
  const { frames: transcriptFrames } = await content.stop(0);
  const { frames } = await cap.stop(0);
  const complete = visuallyComplete(frames, { since: at });
  const transcriptComplete = visuallyComplete(transcriptFrames, { since: at });
  const response = firstChange(frames, at);
  const transcriptResponse = firstChange(transcriptFrames, at);
  return {
    firstResponseMs: response ? round(response - at, 1) : null,
    transcriptFirstResponseMs: transcriptResponse ? round(transcriptResponse - at, 1) : null,
    visuallyCompleteMs: complete ? round(complete.t - at, 1) : null,
    transcriptCompleteMs: transcriptComplete ? round(transcriptComplete.t - at, 1) : null,
  };
}

/**
 * Clicks into the composer on both sides. The probe's posted mouse moves do not give Lynx a
 * mouseleave, so the clicked sidebar row stays hovered and its hover card stays up over the
 * transcript; a click elsewhere clears it.
 */
async function focusComposer(app) {
  const composer = await locate(app, {
    electron: { testId: "composer-editor" },
    lynx: { label: "Message composer" },
  });
  await probe.call("click", {
    pid: app.window.pid,
    windowId: app.window.id,
    ...pointIn(app, composer.x, composer.y),
  });
  await park(app);
}

async function verifyTranscript(app, marker) {
  if (app.kind === "electron")
    return app.driver.evaluate(`document.body.innerText.includes(${JSON.stringify(marker)})`);
  const tree = JSON.stringify(await app.driver.documentRoot());
  await app.driver.send("DOM.disable").catch(() => {});
  return tree.includes(marker);
}

/** The upper part of the transcript column, in window points, from the composer's position. */
function transcriptRoi(composer) {
  const top = 60;
  // List numbers hang left of the composer's edge, and they are what changes between streamed lines.
  return {
    x: composer.x - composer.width / 2 - 100,
    y: top,
    width: composer.width + 200,
    height: (composer.y - composer.height / 2 - 10 - top) * 0.6,
  };
}

const roiCapture = (app, id, roi) =>
  capture(app, id, 0, { roi, thumbWidth: 16, thumbHeight: 16, scale: 1, pixelDiff: true });

const SWIPES = 20;
const STILL_MS = 250;
const STILL_TIMEOUT_MS = 3000;

/** Waits until a pixel-diff capture has shown no change of MOVED_PX or more for STILL_MS. */
async function untilStill(id) {
  const deadline = Date.now() + STILL_TIMEOUT_MS;
  await lib.sleep(STILL_MS);
  while (Date.now() < deadline) {
    const { now, lastChange } = await probe.call("captureMark", { id });
    if (now - lastChange >= STILL_MS) return true;
    await lib.sleep(25);
  }
  return false;
}
const MOVED_PX = 50;
const LATENCY_SWIPES = 12;
async function scrollRun(app) {
  const composer = await locate(app, {
    electron: { testId: "composer-editor" },
    lynx: { label: "Message composer" },
  });
  // Over the transcript column, clear of the composer and the header.
  const point = pointIn(app, composer.x, Math.max(120, composer.y - composer.height / 2 - 220));
  const swipe = (dy, steps) =>
    probe.call("scroll", {
      pid: app.window.pid,
      windowId: app.window.id,
      ...point,
      dy,
      steps,
      intervalMs: 16,
    });

  // Pacing: 20 swipes of 400 px toward the top (rows that were never rendered), then 20 back. Each
  // swipe starts after the transcript has been still for a while, and only frames in which the
  // transcript itself changed are counted, so neither a previous swipe's late frames nor other
  // animations in the window fill a swipe's slots.
  const roi = transcriptRoi(composer);
  const cap = await capture(app, "scroll", 0, {
    roi,
    scale: 1,
    pixelDiff: true,
    quietPx: MOVED_PX,
  });
  await lib.sleep(300);
  await untilStill("scroll");
  const swipes = [];
  let topAt = null;
  for (const direction of [1, -1]) {
    for (let i = 0; i < SWIPES; i += 1) {
      const r = await swipe(direction * 400, 12);
      swipes.push(r);
      if (process.env.PERF_SCROLL_SHOTS && i === 5)
        for (const after of [80, 250, 450]) {
          await lib.sleep(Math.max(0, r.lastDelta + after - Date.now()));
          await probe
            .call("snapshot", {
              windowId: app.window.id,
              path: join(
                OUT,
                `scroll-tail-${app.label}-${app.run ?? 0}-${direction}-${after}ms.png`,
              ),
              scale: 1,
            })
            .catch(() => {});
        }
      r.quiet = await untilStill("scroll");
    }
    if (direction === 1) topAt = Date.now();
  }
  const { frames: all } = await cap.stop(500);
  await probe
    .call("snapshot", {
      windowId: app.window.id,
      path: join(OUT, `scroll-end-${app.label}-${app.run ?? 0}.png`),
      scale: 0.5,
    })
    .catch(() => {});
  const frames = all.filter((f) => (f.changedPx ?? 0) >= MOVED_PX);
  const before = (t) => all.filter((f) => f.t < t).at(-1) ?? all[0];
  const after = (t) => all.filter((f) => f.t <= t).at(-1);
  let moved = 0;
  let notIsolated = 0;
  const tails = [];
  const windows = [];
  swipes.forEach((r, i) => {
    const previous = swipes[i - 1];
    const next = swipes[i + 1]?.firstDelta ?? Infinity;
    const inSwipe = frames.filter((f) => f.t > r.firstDelta && f.t < next);
    if (inSwipe.length) moved += 1;
    // The transcript must have been still before this swipe's first delta.
    if (
      (previous && !previous.quiet) ||
      frames.some((f) => f.t > r.firstDelta - STILL_MS && f.t <= r.firstDelta)
    ) {
      notIsolated += 1;
      return;
    }
    // Frames are counted only while input was arriving: first posted delta to one vsync past the last.
    windows.push({ start: r.firstDelta, end: r.lastDelta + VSYNC.ms });
    const late = inSwipe.filter((f) => f.t > r.lastDelta + VSYNC.ms);
    tails.push(late.length ? late.at(-1).t - r.lastDelta : 0);
  });
  // Direction check on the transcript: the top looks unlike the bottom, and coming back moves away
  // from the top again.
  const start = before(swipes[0].firstDelta);
  const top = after(topAt);
  const end = all.at(-1);
  const direction = {
    awayFromStart: round(changedShare(start, top), 3),
    backAtStart: round(changedShare(start, end), 3),
    awayFromTop: round(changedShare(top, end), 3),
  };

  // Latency: isolated short swipes after the transcript has been still, timed from the first posted
  // delta to the first presented frame that changed in the transcript.
  const text = await roiCapture(app, "scroll-latency", roi);
  await lib.sleep(400);
  const isolated = [];
  for (let i = 0; i < LATENCY_SWIPES; i += 1) {
    await lib.sleep(700);
    isolated.push(await swipe((i % 2 ? -1 : 1) * 120, 3));
  }
  await lib.sleep(500);
  const { frames: roiFrames } = await text.stop(0);
  const latencies = [];
  const captureDelays = [];
  for (const r of isolated) {
    const shown = roiFrames.find(
      (f) => f.t >= r.firstDelta && f.t < r.firstDelta + 500 && (f.changedPx ?? 0) >= MOVED_PX,
    );
    latencies.push(shown ? shown.t - r.firstDelta : null);
    if (shown) captureDelays.push(shown.arrived - shown.t);
  }
  const shownLatencies = latencies.filter((v) => v !== null);
  return {
    ...pacing(frames, windows, VSYNC.ms),
    tailMs: summarize(tails).median ?? null,
    swipesThatMoved: moved,
    swipesNotIsolated: notIsolated,
    swipes: swipes.length,
    direction,
    inputToFirstFrameMs: shownLatencies.length ? summarize(shownLatencies).median : null,
    latencySwipesShown: shownLatencies.length,
    latencySwipes: isolated.length,
    captureDelayMs: summarize(captureDelays),
  };
}

async function streamRun(app, backend, threadId) {
  await openThread(app, threadId, 2500);
  await focusComposer(app);
  if (!(await settle(app, { quietMs: 1000 })))
    sample(
      "stream",
      app.label,
      "warnings",
      1,
      `run ${app.run}: window never settled before the stream`,
    );
  const composer = await locate(app, {
    electron: { testId: "composer-editor" },
    lynx: { label: "Message composer" },
  });
  // The upper part of the transcript column: auto-scrolled text moves there on every delta, and the
  // working indicator (a shimmer row under the last message) never reaches it.
  const transcript = transcriptRoi(composer);
  const pids = () =>
    treeOf(app.instance.child.pid, app.excludePid ? [app.excludePid] : []).map((r) => r.pid);
  const cap = await capture(app, "stream", 0);
  const text = await roiCapture(app, "stream-text", transcript);
  await lib.sleep(300);
  const cpuBefore = cpuSeconds(pids());
  const fixture = await import(`${lib.WT}/scripts/comparison-fixture.mjs`);
  const dispatchedAt = Date.now();
  await backend.request(
    "orchestration.dispatchCommand",
    fixture.comparisonFixtureTurnCommand(threadId, 1, "CHAT-88 STREAM"),
  );
  const midShot = (async () => {
    for (const second of process.env.PERF_STREAM_SHOTS ? [2, 3, 4, 5, 6, 7] : [5]) {
      await lib.sleep(second * 1000 - (Date.now() - dispatchedAt));
      await probe
        .call("snapshot", {
          windowId: app.window.id,
          path: join(OUT, `stream-${app.label}-${app.run ?? 0}-${second}s.png`),
          scale: 0.5,
        })
        .catch(() => {});
    }
  })();
  // The first moment the backend holds reply text (polled every 20 ms): nothing on screen before it
  // can be the reply, whatever the renderer paints for the prompt.
  let replyAt = null;
  const done = await lib.workflow.waitFor(
    async () => {
      const t = await backend.thread(threadId);
      const last = t?.messages?.at(-1);
      if (replyAt === null && t?.messages?.length >= 4 && last?.text?.includes("1. Streaming"))
        replyAt = Date.now();
      return t?.latestTurn?.state === "completed" && t.messages.length >= 4 ? Date.now() : null;
    },
    { label: "stream turn", timeoutMs: 40000, intervalMs: 20 },
  );
  await midShot;
  const cpu = cpuSeconds(pids()) - cpuBefore;
  const wall = (Date.now() - dispatchedAt) / 1000;
  // Both captures run 3 s past completion, so what the renderer still paints after it is seen.
  const TRAIL_MS = 3000;
  await lib.sleep(TRAIL_MS);
  const { frames: textFrames } = await text.stop(0);
  const { frames } = await cap.stop(0);
  const complete = visuallyComplete(frames, { since: done - 200 });
  // Content updates: a streamed line changes at least a digit, a handful of pixels at full resolution.
  const changed = textFrames.filter((f) => f.t >= dispatchedAt && f.changedPx >= 4);
  const start = changed[0]?.t ?? dispatchedAt;
  const updates = changed.filter((f) => f.t <= done).map((f) => f.t);
  if (process.env.PERF_STREAM_SHOTS)
    writeFileSync(
      join(OUT, `stream-${app.label}-${app.run ?? 0}-debug.json`),
      JSON.stringify({
        transcript,
        composer,
        start,
        done,
        frames: textFrames.map((f) => [round(f.t - start), f.changedPx ?? null]),
      }),
    );
  const gaps = updates.slice(1).map((t, i) => t - updates[i]);
  const gapStats = summarize(gaps);
  const sortedGaps = [...gaps].sort((a, b) => a - b);
  return {
    firstTranscriptChangeMs: changed.length ? changed[0].t - dispatchedAt : null,
    replyShownAfterBackendMs:
      replyAt === null ? null : (changed.find((f) => f.t >= replyAt)?.t ?? NaN) - replyAt,
    transcriptChangesPerSec: updates.length / Math.max(0.001, (done - start) / 1000),
    // How long the transcript keeps changing after the backend completed: a reveal animation (as
    // Electron's smooth streamed text) shows here, content that is painted as it arrives does not.
    transcriptTrailMs: changed.length ? Math.max(0, changed.at(-1).t - done) : null,
    // A trail that reaches the end of the capture is cut off, not measured.
    transcriptTrailTruncated: changed.length && changed.at(-1).t > done + TRAIL_MS - 100 ? 1 : 0,
    textGapP95Ms: sortedGaps.length
      ? sortedGaps[Math.min(sortedGaps.length - 1, Math.ceil(sortedGaps.length * 0.95) - 1)]
      : null,
    textGapMaxMs: gapStats.max ?? null,
    completeToSettledMs: complete ? Math.max(0, complete.t - done) : null,
    cpuPct: (cpu / wall) * 100,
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
  const typed = await composerHas(app, text);
  return {
    typed,
    keyToFrameMs: latencies.filter((v) => v !== null),
    keysTimedOut: latencies.filter((v) => v === null).length,
    keys: keys.length,
  };
}

/** Whether the composer itself (not the page anywhere) holds the typed text. */
async function composerHas(app, text) {
  if (app.kind === "electron")
    return app.driver.evaluate(
      `document.querySelector('[data-testid="composer-editor"]')?.innerText.includes(${JSON.stringify(text)}) === true`,
    );
  const root = await app.driver.documentRoot();
  await app.driver.send("DOM.disable").catch(() => {});
  const label = (node) => {
    const attributes = node?.attributes ?? [];
    for (let i = 0; i + 1 < attributes.length; i += 2)
      if (/^(accessibility-label|aria-label)$/.test(attributes[i])) return attributes[i + 1];
    return null;
  };
  const stack = [root];
  while (stack.length) {
    const node = stack.pop();
    if (label(node) === "Message composer") return JSON.stringify(node).includes(text);
    stack.push(...(node?.children ?? []));
  }
  return false;
}

/**
 * Every session scenario for the apps of one run, in `order` (labels). Samples go under each app's
 * label: the renderer kind in a Lynx-vs-Electron run, the build label in --compare-build.
 */
async function measureSession(apps, order, { backend, i, want }) {
  const exclude = (label) => (apps[label].excludePid ? [apps[label].excludePid] : []);
  const shot = (app, name) =>
    probe
      .call("snapshot", {
        windowId: app.window.id,
        path: join(OUT, `${name}-${app.label}-${i}.png`),
        scale: 0.5,
      })
      .catch(() => {});
  const settled = async (app, what) => {
    if (!(await settle(app, { quietMs: 1000 })))
      sample(what.split(".")[0], app.label, "warnings", 1, `run ${i}: ${what} never settled`);
  };
  if (want("idle")) {
    await lib.sleep(10000);
    // Both idle at once: neither is doing anything, so they cannot disturb each other's reading.
    const idle = await Promise.all(
      order.map((label) => idleSample(apps[label], ...exclude(label))),
    );
    for (const [index, label] of order.entries())
      sample("idle", label, "cpuPct", idle[index].cpuPct);
    for (const label of order) await recordMemory("idle", "memoryMb", apps[label], exclude(label));
  }

  if (want("open") || want("scroll")) {
    for (const kind of order) {
      const app = apps[kind];
      const open = await openThread(app, LONG_THREAD);
      const ok = await verifyTranscript(app, `Row ${TURNS - 1} of the history`);
      await shot(app, "open");
      await focusComposer(app);
      await settled(app, "open.thread");
      log(`open ${kind}`, JSON.stringify(open), ok ? "" : "(long thread NOT shown)");
      if (!ok) throw new Error(`${kind} did not show the long thread`);
      if (want("open")) {
        sample("open", kind, "firstResponseMs", open.firstResponseMs);
        sample("open", kind, "visuallyCompleteMs", open.visuallyCompleteMs);
        sample("open", kind, "transcriptCompleteMs", open.transcriptCompleteMs);
        sample("open", kind, "transcriptFirstResponseMs", open.transcriptFirstResponseMs);
        // Same delay after each app's own open, whichever went first.
        await lib.sleep(8000);
        await recordMemory("open", "memoryMb", app, exclude(kind));
      }
    }
  }
  if (want("scroll")) {
    for (const kind of order) {
      const app = apps[kind];
      const s = await scrollRun(app);
      log(`scroll ${kind}`, JSON.stringify({ ...s, captureDelayMs: s.captureDelayMs.median }));
      sample("scroll", kind, "details", 1, { ...s, captureDelayMs: undefined });
      // Moved up away from the start, then down away from the top again. Not landing exactly where
      // it started is reported (returnMismatchPct), not treated as a failed run.
      const valid =
        s.swipesThatMoved >= s.swipes * 0.9 &&
        s.swipesNotIsolated <= s.swipes * 0.1 &&
        s.direction.awayFromStart > 0.05 &&
        s.direction.awayFromTop > 0.05;
      sample("scroll", kind, "returnMismatchPct", s.direction.backAtStart * 100);
      if (!valid)
        sample("scroll", kind, "warnings", 1, {
          run: i,
          moved: `${s.swipesThatMoved}/${s.swipes}`,
          notIsolated: s.swipesNotIsolated,
          direction: s.direction,
        });
      for (const metric of [
        "presentedShare",
        "missedPer1000",
        "p95Ms",
        "p99Ms",
        "maxMs",
        "over50Ms",
        "tailMs",
      ])
        sample("scroll", kind, metric, valid ? s[metric] : null);
      const latencyValid = s.latencySwipesShown >= s.latencySwipes * 0.75;
      sample("scroll", kind, "inputToFirstFrameMs", latencyValid ? s.inputToFirstFrameMs : null);
      if (!latencyValid)
        sample(
          "scroll",
          kind,
          "warnings",
          1,
          `run ${i}: only ${s.latencySwipesShown}/${s.latencySwipes} isolated swipes showed a change`,
        );
      if (s.captureDelayMs.n && (s.captureDelayMs.min < -1 || s.captureDelayMs.max > 100))
        sample(
          "scroll",
          kind,
          "warnings",
          1,
          `run ${i}: frame arrival minus display time ${round(s.captureDelayMs.min)}…${round(s.captureDelayMs.max)} ms`,
        );
      await lib.sleep(6000);
      await recordMemory("scroll", "memoryAfterMb", app, exclude(kind));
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
    for (const kind of order) {
      const threadId = `perf-stream-${kind}-${i}-${Date.now()}`;
      await createThread(backend, threadId, `Perf stream ${kind}`);
      await dispatchTurns(backend, threadId, ["CHAT-88 SEED stream target"]);
      await lib.sleep(1000);
      const app = apps[kind];
      if (want("stream")) {
        const s = await streamRun(app, backend, threadId);
        log(`stream ${kind}`, JSON.stringify(s));
        const { transcriptTrailTruncated, ...metrics } = s;
        if (transcriptTrailTruncated) {
          metrics.transcriptTrailMs = null;
          sample(
            "stream",
            kind,
            "warnings",
            1,
            `run ${i}: transcript still changing 3 s after completion`,
          );
        }
        for (const [metric, value] of Object.entries(metrics))
          sample("stream", kind, metric, value);
      } else {
        await openThread(app, threadId, 2000);
        await focusComposer(app);
      }
      if (want("typing")) {
        const t = await typingRun(app);
        const s = summarize(t.keyToFrameMs);
        log(`typing ${kind}`, JSON.stringify({ ...t, keyToFrameMs: s.median }));
        // A run whose text did not land in the composer, or where keys went unseen, is not timed.
        const valid = t.typed && t.keysTimedOut <= t.keys * 0.1;
        sample("typing", kind, "keyToFrameP50Ms", valid ? s.median : null);
        sample("typing", kind, "keyToFrameMaxMs", valid ? s.max : null);
        sample("typing", kind, "keysTimedOut", t.keysTimedOut);
        if (!valid)
          sample(
            "typing",
            kind,
            "warnings",
            1,
            `run ${i}: ${t.typed ? "" : "text not in the composer; "}${t.keysTimedOut}/${t.keys} keys not shown within 150 ms`,
          );
      }
    }
  }
}

async function sessionScenarios(seedHome) {
  const want = (s) => scenarios.includes(s);
  for (let i = 0; i < RUNS; i += 1) {
    currentRun = i;
    // AB in even runs, BA in odd ones, so neither side always goes first on a warm machine.
    const order = i % 2 ? [...renderers].reverse() : renderers;
    log(`session run ${i + 1}/${RUNS} (${order.join(" → ")})`);
    const electron = await launchElectron("session-electron", seedHome);
    cleanups.push(() => lib.stop(electron.instance, "electron"));
    const runtime = await lib.waitForRuntime(electron.paths, electron.instance.spawnedAt);
    electron.excludePid = runtime.pid;
    const wsUrl = `ws://127.0.0.1:${runtime.port}/?token=${lib.TOKEN}`;
    const lynx = await launchLynx("session-lynx", wsUrl);
    cleanups.push(() => lib.stop(lynx.instance, "lynx"));
    const apps = { electron, lynx };
    for (const app of Object.values(apps)) {
      app.run = i;
      app.label = app.kind;
    }
    const backend = await lib.workflow.openBackend({ backend: { port: runtime.port } });
    try {
      for (const app of Object.values(apps)) {
        await windowOf(app);
        await checkPlacement(app);
        await attachDrivers(app);
      }
      await electron.driver.evaluate(lib.electronThemeExpression).catch(() => {});
      await lib.workflow.waitFor(
        async () =>
          (await electron.driver.evaluate(
            `document.readyState === "complete" && ${lib.electronThemeApplied} && !!document.querySelector('[data-testid="composer-editor"]')`,
          )) || null,
        { label: "Electron reloaded in the comparison theme", timeoutMs: 30000 },
      );
      results.notes.electronDialogsDismissed ??= [];
      results.notes.electronDialogsDismissed.push(await dismissElectronDialogs(electron));
      await Promise.all(Object.values(apps).map((app) => park(app)));
      await Promise.all(Object.values(apps).map((app) => settle(app, { quietMs: 2000 })));
      await quietMachine(`session ${i + 1}`);
      await measureSession(apps, order, { backend, i, want });
    } catch (error) {
      log("session failed:", error.stack ?? error);
      sample("session", "both", "errors", 1, `run ${i}: ${String(error.message ?? error)}`);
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

/**
 * --compare-build: each block runs both builds, in that block's recorded order, one after the other.
 * Each build-run gets its own backend (a fresh off-screen Electron cloned from the seed) and a fresh
 * Lynx profile, launched and warmed up the same way; only the Lynx window is measured.
 */
async function compareBuildSessions(seedHome, builds, orders) {
  const want = (s) => scenarios.includes(s);
  for (let i = 0; i < RUNS; i += 1) {
    currentRun = i;
    const order = orders[i];
    log(`block ${i + 1}/${RUNS} (${order.join(" → ")})`);
    for (const label of order) {
      const host = await launchElectron(`session-host-${label}`, seedHome, { onscreen: false });
      cleanups.push(() => lib.stop(host.instance, "electron"));
      let lynx;
      let backend;
      try {
        const runtime = await lib.waitForRuntime(host.paths, host.instance.spawnedAt);
        const wsUrl = `ws://127.0.0.1:${runtime.port}/?token=${lib.TOKEN}`;
        await lib.sleep(4000);
        lynx = await launchLynx(`session-${label}`, wsUrl, { app: builds[label].path });
        cleanups.push(() => lib.stop(lynx.instance, "lynx"));
        Object.assign(lynx, { label, run: i });
        backend = await lib.workflow.openBackend({ backend: { port: runtime.port } });
        await windowOf(lynx);
        await checkPlacement(lynx);
        await attachDrivers(lynx);
        await park(lynx);
        await settle(lynx, { quietMs: 2000 });
        await quietMachine(`block ${i + 1} ${label}`);
        await measureSession({ [label]: lynx }, [label], { backend, i, want });
      } catch (error) {
        log(`block ${i + 1} ${label} failed:`, error.stack ?? error);
        sample("session", label, "errors", 1, `run ${i}: ${String(error.message ?? error)}`);
      } finally {
        backend?.close?.();
        try {
          lynx?.driver?.close?.();
        } catch {}
        if (lynx) await lib.stop(lynx.instance, "lynx");
        await lib.stop(host.instance, "electron");
      }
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
    ...(buildSources || argv["lynx-build"]
      ? {}
      : {
          "Lynx build (cd apps/lynx && SYNARA_WS_URL= bun run build)": join(
            lib.WT,
            "apps/lynx/dist/desktop/main.lynx.bundle",
          ),
        }),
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
  if (argv["lynx-build"] && !buildSources) {
    lynxBuild = snapshotBuild(argv["lynx-build"], "lynx");
    results.lynxBuild = lynxBuild;
    log("lynx build", JSON.stringify(lynxBuild));
  }
  let builds;
  let orders;
  if (buildSources) {
    builds = Object.fromEntries(
      buildSources.map((source, i) => [buildLabels[i], snapshotBuild(source, buildLabels[i])]),
    );
    const random = prng(ORDER_SEED);
    orders = {
      // Round 0 (fresh profile) is not compared, so only rounds 1..RUNS are balanced.
      coldstart: [
        ...balancedOrders(1, buildLabels, random),
        ...balancedOrders(RUNS, buildLabels, random),
      ],
      session: balancedOrders(RUNS, buildLabels, random),
    };
    // A rebuilt output dir the harness does not load, or the same dir twice, would compare a build with itself.
    const same = builds[buildLabels[0]].digest === builds[buildLabels[1]].digest;
    if (same !== argv.aa)
      throw new Error(
        same
          ? `both builds have digest ${builds[buildLabels[0]].digest.slice(0, 12)}: pass --aa for an A/A, or point at two different builds`
          : "--aa was given but the two builds differ",
      );
    results.compareBuild = { builds: Object.values(builds), orderSeed: ORDER_SEED, orders };
    log("builds", JSON.stringify(results.compareBuild));
  }
  const binaries = buildProbe(join(lib.PERF, "bin"));
  probe = startProbe(binaries.probe);
  owned.add(probe.child.pid);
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
  if (lynxBuild) results.environment.lynxBundle = lynxBuild.mainBundle;
  results.load.push({ phase: "start", ...machineLoad() });
  log("environment", JSON.stringify(results.environment));
  results.calibration = [await calibration(binaries, "start")];

  if (scenarios.includes("size")) sizeScenario(builds);
  const needsApps = scenarios.some((s) => s !== "size");
  if (needsApps) {
    const preview = await startPreview();
    previewPort = preview.port;
    const { seedHome, manifest } = await ensureSeed();
    results.seed = manifest;
    if (scenarios.includes("coldstart"))
      await coldstartScenario(
        seedHome,
        builds && {
          labels: buildLabels,
          orderFor: (i) => orders.coldstart[i],
          launch: async (label, fresh, wsUrl) => {
            const app = await launchLynx(`coldstart-${label}`, wsUrl, {
              fresh,
              app: builds[label].path,
            });
            app.label = label;
            return app;
          },
        },
      );
    if (scenarios.some((s) => SESSION_SCENARIOS.includes(s))) {
      if (builds) await compareBuildSessions(seedHome, builds, orders.session);
      else await sessionScenarios(seedHome);
    }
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

results.summary = analyze(results);
const previous = argv["compare-to"] ? JSON.parse(readFileSync(argv["compare-to"], "utf8")) : null;
writeFileSync(join(OUT, "result.json"), JSON.stringify(results, null, 2));
writeFileSync(join(OUT, "report.md"), renderReport(results, previous));
log(`wrote ${join(OUT, "result.json")} and report.md`);
process.exit(exitCode);
