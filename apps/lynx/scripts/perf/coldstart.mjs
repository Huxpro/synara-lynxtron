// Cold start to first screen, Electron (production renderer) and Lynx, off-screen.
// usage: node coldstart.mjs <runs>
import {
  PERF,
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
  lynxLogMarks,
  sleep,
  stats,
  workflow,
  rmSync,
  writeFileSync,
  join,
} from "./lib.mjs";

const runs = Number(process.argv[2] ?? 5);
const report = { startedAt: new Date().toISOString(), runs, electron: [], lynx: [] };
const log = (...args) => console.log("[coldstart]", ...args);

// The mark both renderers must show: a phrase from the fixture thread's last message.
async function fixtureMark(port) {
  const backend = await workflow.openBackend({ backend: { port } });
  const thread = await backend.thread(FIXTURE_THREAD);
  backend.close?.();
  const text = thread.messages.at(-1).text;
  // List numbers are drawn by the renderer, not part of the text either one exposes.
  const line =
    text
      .split("\n")
      .map((l) => l.replace(/^\s*\d+\.\s*/, "").trim())
      .find((l) => l.length >= 12) ?? text;
  return line.slice(0, 22);
}

async function electronRun(paths, cdpPort, index, mark) {
  const instance = startElectron(paths, cdpPort);
  const t0 = instance.spawnedAt;
  const sample = { index, fresh: index === 0 };
  try {
    const runtimePromise = waitForRuntime(paths, t0).then((runtime) => {
      sample.backendReady = Date.parse(runtime.startedAt) - t0;
      return runtime;
    });
    const page = await cdpPage(cdpPort);
    sample.cdpAttached = page.connectedAt - t0;
    const deadline = Date.now() + 60000;
    let contentAt = 0;
    while (Date.now() < deadline) {
      try {
        contentAt = await page.evaluate(
          `(() => document.body && document.body.innerText.includes(${JSON.stringify(mark)}) ? Date.now() : 0)()`,
        );
      } catch {}
      if (contentAt) break;
      await sleep(8);
    }
    if (!contentAt) throw new Error("Electron never showed the fixture message");
    sample.content = contentAt - t0;
    const timing = await page.evaluate(`(() => {
      const paint = Object.fromEntries(performance.getEntriesByType("paint").map((e) => [e.name, e.startTime]));
      const nav = performance.getEntriesByType("navigation")[0];
      return { timeOrigin: performance.timeOrigin, fp: paint["first-paint"], fcp: paint["first-contentful-paint"],
        domContentLoaded: nav?.domContentLoadedEventEnd, loadEvent: nav?.loadEventEnd,
        resources: performance.getEntriesByType("resource").length,
        transfer: performance.getEntriesByType("resource").reduce((a, e) => a + (e.encodedBodySize || 0), 0) };
    })()`);
    sample.navigationStart = Math.round(timing.timeOrigin - t0);
    sample.firstContentfulPaint = Math.round(timing.timeOrigin + timing.fcp - t0);
    sample.domContentLoaded = Math.round(timing.timeOrigin + timing.domContentLoaded - t0);
    sample.resources = timing.resources;
    sample.resourceBytes = timing.transfer;
    await runtimePromise;
    page.close();
  } catch (error) {
    sample.error = String(error.message ?? error);
  }
  await stop(instance, "electron");
  return sample;
}

async function lynxRun(paths, wsUrl, index) {
  const instance = startLynx(paths, wsUrl);
  const t0 = instance.spawnedAt;
  const sample = { index, fresh: index === 0 };
  try {
    const driver = await nativeDriver(instance.child.pid);
    sample.devtoolAttached = Date.now() - t0;
    const deadline = Date.now() + 60000;
    let snapshot = null;
    while (Date.now() < deadline) {
      try {
        snapshot = await driver.json(
          "JSON.stringify((() => { const p = globalThis.__synaraTranscriptProfile; if (!p) return { missing: true }; const e = p.estimates(); return { firstRowsAt: p.snapshot().firstRowsAt, rows: e && e.rows ? e.rows.length : 0, threadId: e && e.threadId }; })())",
        );
      } catch (error) {
        sample.lastEvaluateError = String(error.message ?? error).slice(0, 120);
      }
      if (snapshot?.firstRowsAt) break;
      await sleep(100);
    }
    if (!snapshot?.firstRowsAt)
      throw new Error("Lynx never rendered transcript rows: " + JSON.stringify(snapshot));
    sample.content = snapshot.firstRowsAt - t0;
    sample.rows = snapshot.rows;
    const marks = lynxLogMarks(paths, t0);
    if (marks.mainStarted) sample.mainStarted = marks.mainStarted - t0;
    if (marks.uiReady) sample.uiReady = marks.uiReady - t0;
  } catch (error) {
    sample.error = String(error.message ?? error);
  }
  await stop(instance, "lynx");
  return sample;
}

// A host Electron keeps a backend alive for the Lynx runs (Lynx has no backend of its own).
const hostPaths = pathsFor("coldstart-host");
rmSync(join(PERF, "state"), { recursive: true, force: true });
prepareElectronHome(hostPaths);
const host = startElectron(hostPaths, 9241);
let exitCode = 0;
try {
  const runtime = await waitForRuntime(hostPaths, host.spawnedAt);
  const wsUrl = `ws://127.0.0.1:${runtime.port}/?token=${TOKEN}`;
  await sleep(6000);
  const mark = await fixtureMark(runtime.port);
  report.mark = mark;
  log("mark:", JSON.stringify(mark), "host backend", runtime.port);

  const lynxPaths = pathsFor("coldstart-lynx");
  for (let index = 0; index <= runs; index += 1) {
    const sample = await lynxRun(lynxPaths, wsUrl, index);
    report.lynx.push(sample);
    log("lynx", JSON.stringify(sample));
    await sleep(1500);
  }
  await stop(host, "electron");

  const electronPaths = pathsFor("coldstart-electron");
  prepareElectronHome(electronPaths);
  for (let index = 0; index <= runs; index += 1) {
    const sample = await electronRun(electronPaths, 9242, index, mark);
    report.electron.push(sample);
    log("electron", JSON.stringify(sample));
    await sleep(1500);
  }
  const warm = (list, key) =>
    stats(list.filter((s) => !s.fresh && !s.error && s[key] !== undefined).map((s) => s[key]));
  report.summary = {
    electron: Object.fromEntries(
      ["backendReady", "navigationStart", "firstContentfulPaint", "content"].map((k) => [
        k,
        warm(report.electron, k),
      ]),
    ),
    lynx: Object.fromEntries(
      ["mainStarted", "uiReady", "content"].map((k) => [k, warm(report.lynx, k)]),
    ),
  };
  log("summary", JSON.stringify(report.summary, null, 1));
} catch (error) {
  exitCode = 1;
  report.error = String(error.stack ?? error);
  log("FAILED", report.error);
  await stop(host, "electron");
}
writeFileSync(join(PERF, "coldstart.json"), JSON.stringify(report, null, 2));
process.exit(exitCode);
