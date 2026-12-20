// Launch and process helpers for the Electron-vs-Lynx benchmark (bench.mjs); see README.md.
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
const { loadLynxDevtoolConnector } = await import(`${WT}/scripts/lynx-devtool-connector.mjs`);
export const basePaths = launcher.resolveDesktopComparisonPaths(WT);
const theme = await import(`${WT}/scripts/comparison-theme.mjs`);

// Both apps get the comparison harness's theme (dark, the default pack) and have its one-time
// announcements acknowledged; left alone, Electron follows the system (light here) and Lynx does not.
export const THEME = theme.comparisonThemeStorageValue("dark", theme.DEFAULT_COMPARISON_THEME_PACK);
const acknowledged = Object.fromEntries(
  launcher.COMPARISON_ACKNOWLEDGED_ANNOUNCEMENT_KEYS.map((key) => [key, '{"acknowledged":true}']),
);
export const electronThemeExpression = `(() => { localStorage.setItem('synara:theme', ${JSON.stringify(THEME)}); for (const [k, v] of Object.entries(${JSON.stringify(acknowledged)})) localStorage.setItem(k, v); location.reload(); })(); undefined`;
export function seedLynxState(paths) {
  launcher.writeComparisonRendererState(paths, acknowledged, THEME);
}
export const electronThemeApplied = `localStorage.getItem('synara:theme') === ${JSON.stringify(THEME)}`;
const electronLauncher = await import(`${WT}/apps/desktop/scripts/electron-launcher.mjs`);
// The background launcher app (LSUIElement) is what the comparison harness runs: no Dock icon, no focus.
export const ELECTRON_EXE = electronLauncher.resolveElectronPath({ background: true });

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

const options = (cdpPort, threadId = FIXTURE_THREAD, onscreen = false, webPort = PREVIEW_PORT) => ({
  ...launcher.DEFAULT_DESKTOP_COMPARISON_OPTIONS,
  threadId,
  width: 1280,
  height: 820,
  webPort,
  electronCdpPort: cdpPort,
  onscreenWindows: onscreen,
  regularApp: false,
});

// On-screen runs place the two windows side by side so neither covers the other.
export const WINDOW_ORIGIN = { electron: { x: 0, y: 40 }, lynx: { x: 1280, y: 40 } };
function placeWindows(paths, opts) {
  launcher.writeComparisonWindowStates(paths, opts);
  if (!opts.onscreenWindows) return;
  const electron = JSON.parse(readFileSync(paths.electronWindowState, "utf8"));
  electron.bounds = { ...electron.bounds, ...WINDOW_ORIGIN.electron };
  writeFileSync(paths.electronWindowState, JSON.stringify(electron, null, 2) + "\n");
  const lynx = JSON.parse(readFileSync(paths.lynxWindowState, "utf8"));
  lynx.bounds = { ...lynx.bounds, ...WINDOW_ORIGIN.lynx };
  writeFileSync(paths.lynxWindowState, JSON.stringify(lynx));
}

/** Fresh home cloned from the fixture seed, as the harness does. */
export function prepareElectronHome(paths) {
  launcher.prepareDesktopComparisonHome(paths);
}

export function startElectron(
  paths,
  cdpPort,
  threadId = FIXTURE_THREAD,
  onscreen = false,
  webPort = PREVIEW_PORT,
) {
  const opts = options(cdpPort, threadId, onscreen, webPort);
  placeWindows(paths, opts);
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

export function startLynx(
  paths,
  wsUrl,
  threadId = FIXTURE_THREAD,
  onscreen = false,
  backendWebPort,
) {
  const opts = options(0, threadId, onscreen, backendWebPort);
  placeWindows(paths, opts);
  const { lynx: command, electron } = launcher.desktopComparisonCommands(
    opts,
    paths,
    TOKEN,
    ELECTRON_EXE,
  );
  const env = {
    ...process.env,
    ...command.env,
    SYNARA_WS_URL: wsUrl,
    SYNARA_LYNX_OWN_BACKEND: backendWebPort ? "1" : "0",
  };
  if (backendWebPort)
    Object.assign(env, {
      SYNARA_LYNX_BACKEND_HOME: paths.electronHome,
      SYNARA_LYNX_NODE_EXECUTABLE: process.execPath,
      SYNARA_LYNX_SERVER_ENTRY: join(WT, "apps/server/dist/index.mjs"),
      SYNARA_DESKTOP_AUTH_TOKEN: TOKEN,
      SYNARA_DISABLE_THREAD_RETENTION: electron.env.SYNARA_DISABLE_THREAD_RETENTION,
      SYNARA_SKIP_SHELL_ENVIRONMENT_SYNC: electron.env.SYNARA_SKIP_SHELL_ENVIRONMENT_SYNC,
      VITE_DEV_SERVER_URL: electron.env.VITE_DEV_SERVER_URL,
    });
  const spawnedAt = Date.now();
  const child = spawn(command.command, command.args, {
    cwd: command.cwd,
    env,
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
  const { createDefaultConnector, clientIdForPort } = await loadLynxDevtoolConnector();
  const connector = createDefaultConnector();
  const clientId = clientIdForPort(port);
  // A full GC of both VMs (background and main thread), so a footprint reads as live memory rather
  // than V8's pending garbage.
  const collectGarbage = async () => {
    const [session] = (await connector.sendListSessionMessage(clientId)).slice(-1);
    for (const mainThread of [false, true])
      await connector.sendCDPMessage(
        clientId,
        session.session_id,
        "HeapProfiler.collectGarbage",
        {},
        mainThread,
      );
  };
  return { ...driver, port, json: evaluate, collectGarbage };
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
    per[match[2]] = { name: match[1].trim(), mb: Number(match[3]) * scale, categories: {} };
  }
  // Dirty bytes per region category from each process's own table, e.g. "Malloc Small" or
  // "App-Specific Tag 16" (V8 tags its pages 255). The TOTAL row, the "Shared with" tables and the
  // multi-process summary would count regions twice.
  let pid = null;
  for (const line of text.split("\n")) {
    const header = /\[(\d+)\]: .*Footprint/.exec(line);
    if (header) {
      pid = header[1];
      continue;
    }
    if (/^(Shared with|Auxiliary data)/.test(line.trim())) {
      pid = null;
      continue;
    }
    const row =
      /^\s*([\d.]+) (B|KB|MB|GB)\s+[\d.]+ (?:B|KB|MB|GB)\s+[\d.]+ (?:B|KB|MB|GB)\s+\d+\s+(.+)$/.exec(
        line,
      );
    if (!row || !per[pid] || row[3].trim() === "TOTAL") continue;
    const mb = Number(row[1]) * { B: 1 / 1048576, KB: 1 / 1024, MB: 1, GB: 1024 }[row[2]];
    if (mb >= 1) per[pid].categories[row[3].trim()] = Math.round(mb);
  }
  return { per, raw: Object.keys(per).length === 0 ? text.slice(0, 600) : undefined };
}

export function childPids(rootPid) {
  const out = execFileSync("ps", ["-axo", "pid=,ppid=,command="], {
    encoding: "utf8",
    maxBuffer: 256 * 2 ** 20,
  });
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
