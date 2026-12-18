// Shared helpers for the Electron-vs-Lynx performance runs. Everything launches off-screen.
// Before a run: build the server and desktop (`bun run compare:desktop` does), build the web
// app (`bun run --cwd apps/web build`) and serve it with
// `vite preview --host 127.0.0.1 --port 8895 --strictPort` from apps/web, and build Lynx with
// SYNARA_TRANSCRIPT_PROFILE=1. Then `node apps/lynx/scripts/perf/coldstart.mjs 6` and
// `node apps/lynx/scripts/perf/runtime.mjs 100 1`. Results land in .synara-desktop-comparison/perf.
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, cpSync } from "node:fs";
import { join, resolve } from "node:path";

export const WT = resolve(import.meta.dirname, "../../../..");
export const PERF = join(WT, ".synara-desktop-comparison", "perf");
mkdirSync(PERF, { recursive: true });
export const TOKEN = "synara-local-desktop-comparison";
export const FIXTURE_THREAD = "comparison-fixture-transcript-v2";
export const PREVIEW_PORT = 8895;

const launcher = await import(`${WT}/scripts/dev-electron-lynxtron.mjs`);
export const workflow = await import(`${WT}/scripts/comparison-workflow.mjs`);
export const basePaths = launcher.resolveDesktopComparisonPaths(WT);
export const ELECTRON_EXE = join(
  WT,
  "apps/desktop/.electron-runtime/Synara (Dev).app/Contents/MacOS/Electron",
);

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function pathsFor(name) {
  const root = join(PERF, "state", name);
  const electronHome = join(root, "electron");
  const lynxUserDataDir = join(root, "lynx");
  return {
    ...basePaths,
    electronHome,
    electronUserDataDir: join(root, "electron-profile"),
    electronWindowState: join(electronHome, "userdata", "desktop-window-state.json"),
    runtimeState: join(electronHome, "dev", "server-runtime.json"),
    lynxUserDataDir,
    lynxWindowState: join(lynxUserDataDir, "synara-lynx-slice", "window-state.json"),
    lynxKvState: join(lynxUserDataDir, "synara-lynx-slice", "kv.json"),
    lynxLog: join(lynxUserDataDir, "synara-lynx-slice", "logs", "desktop-main.log"),
  };
}

const options = (cdpPort, threadId = FIXTURE_THREAD) => ({
  ...launcher.DEFAULT_DESKTOP_COMPARISON_OPTIONS,
  threadId,
  width: 1280,
  height: 820,
  webPort: PREVIEW_PORT,
  electronCdpPort: cdpPort,
  onscreenWindows: false,
  regularApp: false,
});

/** Fresh home cloned from the fixture seed, as the harness does. */
export function prepareElectronHome(paths) {
  launcher.prepareDesktopComparisonHome(paths);
}

export function startElectron(paths, cdpPort, threadId = FIXTURE_THREAD) {
  const opts = options(cdpPort, threadId);
  launcher.writeComparisonWindowStates(paths, opts);
  const command = launcher.desktopComparisonCommands(opts, paths, TOKEN, ELECTRON_EXE).electron;
  const spawnedAt = Date.now();
  const child = spawn(command.command, command.args, {
    cwd: command.cwd,
    env: { ...process.env, ...command.env },
    stdio: "ignore",
    detached: false,
  });
  return { child, spawnedAt, cdpPort, paths, url: command.env.VITE_DEV_SERVER_URL };
}

export function startLynx(paths, wsUrl, threadId = FIXTURE_THREAD) {
  const opts = options(0, threadId);
  launcher.writeComparisonWindowStates(paths, opts);
  const command = launcher.desktopComparisonCommands(opts, paths, TOKEN, ELECTRON_EXE).lynx;
  const spawnedAt = Date.now();
  const child = spawn(command.command, command.args, {
    cwd: command.cwd,
    env: { ...process.env, ...command.env, SYNARA_WS_URL: wsUrl },
    stdio: "ignore",
  });
  return { child, spawnedAt, paths };
}

export async function stop(instance, label) {
  const { child } = instance;
  if (child.exitCode === null && child.signalCode === null) {
    child.kill("SIGTERM");
    const deadline = Date.now() + 8000;
    while (child.exitCode === null && child.signalCode === null && Date.now() < deadline)
      await sleep(50);
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  }
  // An Electron main that dies leaves its backend child; stop the one this run owns.
  if (
    instance.paths?.runtimeState &&
    existsSync(instance.paths.runtimeState) &&
    label === "electron"
  ) {
    try {
      const { pid } = JSON.parse(readFileSync(instance.paths.runtimeState, "utf8"));
      const cmd = spawnSync("ps", ["-o", "command=", "-p", String(pid)], {
        encoding: "utf8",
      }).stdout;
      if (cmd.includes(WT)) process.kill(pid, "SIGTERM");
    } catch {}
  }
  await sleep(400);
}

export async function waitForRuntime(paths, since, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (existsSync(paths.runtimeState)) {
      try {
        const runtime = JSON.parse(readFileSync(paths.runtimeState, "utf8"));
        if (Date.parse(runtime.startedAt) >= since - 2000) return runtime;
      } catch {}
    }
    await sleep(25);
  }
  throw new Error("backend runtime state did not appear");
}

/** Minimal CDP page client. */
export async function cdpPage(port, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  let target;
  while (Date.now() < deadline) {
    try {
      const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
      target = targets.find((t) => t.type === "page" && t.url.startsWith("http://127.0.0.1:"));
      if (target) break;
    } catch {}
    await sleep(15);
  }
  if (!target) throw new Error("no Electron page target");
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let id = 0;
  const pending = new Map();
  const listeners = new Set();
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    } else for (const listener of listeners) listener(message);
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const messageId = ++id;
      pending.set(messageId, { resolve, reject });
      socket.send(JSON.stringify({ id: messageId, method, params }));
    });
  const evaluate = async (expression) => {
    const result = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result.value;
  };
  return {
    send,
    evaluate,
    on: (l) => listeners.add(l),
    close: () => socket.close(),
    connectedAt: Date.now(),
  };
}

export function lynxDevtoolPort(pid) {
  const out = spawnSync("lsof", ["-aPn", "-p", String(pid), "-iTCP", "-sTCP:LISTEN"], {
    encoding: "utf8",
  }).stdout;
  const ports = [...out.matchAll(/:(\d+) \(LISTEN\)/g)].map((m) => Number(m[1]));
  return ports.find((p) => p >= 8901 && p <= 8920) ?? null;
}

export async function nativeDriver(pid, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  let port = null;
  while (Date.now() < deadline && port === null) {
    port = lynxDevtoolPort(pid);
    if (port === null) await sleep(100);
  }
  if (port === null) throw new Error("no Lynx DevTool listener");
  const driver = await workflow.openNativeDriver(port);
  const evaluate = async (expression) => {
    const result = await driver.evaluate(expression);
    const value = result?.value ?? result?.result?.value;
    return typeof value === "string" ? JSON.parse(value) : value;
  };
  return { ...driver, port, json: evaluate };
}

export function lynxLogMarks(paths, since) {
  if (!existsSync(paths.lynxLog)) return {};
  const marks = {};
  for (const line of readFileSync(paths.lynxLog, "utf8").split("\n")) {
    const match = /^\[([^\]]+)\] (.*)$/.exec(line);
    if (!match) continue;
    const at = Date.parse(match[1]);
    if (at < since - 5) continue;
    if (match[2].startsWith("startup ") && marks.mainStarted === undefined) marks.mainStarted = at;
    if (match[2].startsWith("renderer ui ready route") && marks.uiReady === undefined)
      marks.uiReady = at;
  }
  return marks;
}

export function footprintMb(pids) {
  const out = spawnSync("footprint", pids.map(String), { encoding: "utf8" });
  const text = out.stdout + out.stderr;
  const per = {};
  for (const match of text.matchAll(
    /^(.+?) \[(\d+)\]:.*?\n(?:.*\n)*?.*?phys_footprint: ([\d.]+) (KB|MB|GB)/gm,
  )) {
    const scale = match[4] === "GB" ? 1024 : match[4] === "KB" ? 1 / 1024 : 1;
    per[match[2]] = { name: match[1].trim(), mb: Number(match[3]) * scale };
  }
  return { per, raw: Object.keys(per).length === 0 ? text.slice(0, 600) : undefined };
}

export function childPids(rootPid) {
  const out = execFileSync("ps", ["-axo", "pid=,ppid=,command="], { encoding: "utf8" });
  const rows = out
    .split("\n")
    .map((line) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line))
    .filter(Boolean)
    .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), command: m[3] }));
  const result = [];
  const walk = (pid) => {
    for (const row of rows.filter((r) => r.ppid === pid)) {
      result.push(row);
      walk(row.pid);
    }
  };
  const root = rows.find((r) => r.pid === rootPid);
  if (root) result.push(root);
  walk(rootPid);
  return result;
}

export const stats = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const q = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  const mean = sorted.reduce((a, b) => a + b, 0) / (sorted.length || 1);
  return {
    n: sorted.length,
    min: sorted[0],
    median: q(0.5),
    mean: Math.round(mean * 10) / 10,
    p95: q(0.95),
    max: sorted.at(-1),
  };
};

export { mkdirSync, rmSync, writeFileSync, existsSync, readFileSync, cpSync, join };
