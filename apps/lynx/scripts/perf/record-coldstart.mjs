// One recorded cold start of each app (separate from the timed runs), laid on a shared clock.
import {
  PERF,
  TOKEN,
  pathsFor,
  prepareElectronHome,
  startElectron,
  startLynx,
  stop,
  waitForRuntime,
  cdpPage,
  lynxDevtoolPort,
  sleep,
  join,
  writeFileSync,
} from "./lib.mjs";
import { recordElectron, recordNative, encodeSideBySide } from "./record-lib.mjs";
const DURATION = 3500;
const hostPaths = pathsFor("record-host");
prepareElectronHome(hostPaths);
const host = startElectron(hostPaths, 9247);
const out = {};
try {
  const runtime = await waitForRuntime(hostPaths, host.spawnedAt);
  await sleep(5000);
  const lynxPaths = pathsFor("record-lynx");
  // One unrecorded launch first so both recordings are relaunches, as in the timed runs.
  let warm = startLynx(lynxPaths, `ws://127.0.0.1:${runtime.port}/?token=${TOKEN}`);
  await sleep(5000);
  await stop(warm, "lynx");
  await sleep(1000);
  const lynx = startLynx(lynxPaths, `ws://127.0.0.1:${runtime.port}/?token=${TOKEN}`);
  let port = null;
  while (port === null && Date.now() - lynx.spawnedAt < 20000) {
    port = lynxDevtoolPort(lynx.child.pid);
    if (port === null) await sleep(20);
  }
  const nativeRecorder = await recordNative(port);
  out.lynxAttachedMs = nativeRecorder.attachedAt - lynx.spawnedAt;
  await sleep(Math.max(0, DURATION - (Date.now() - lynx.spawnedAt)));
  const lynxFrames = await nativeRecorder.stop();
  await stop(lynx, "lynx");
  await stop(host, "electron");
  await sleep(1500);

  const electronPaths = pathsFor("record-electron");
  prepareElectronHome(electronPaths);
  warm = startElectron(electronPaths, 9248);
  await waitForRuntime(electronPaths, warm.spawnedAt);
  await sleep(6000);
  await stop(warm, "electron");
  await sleep(1500);
  const electron = startElectron(electronPaths, 9248);
  const page = await cdpPage(9248);
  const electronRecorder = recordElectron(page);
  out.electronAttachedMs = page.connectedAt - electron.spawnedAt;
  await sleep(Math.max(0, DURATION - (Date.now() - electron.spawnedAt)));
  const electronFrames = await electronRecorder.stop();
  await stop(electron, "electron");
  const rebase = (frames, t0) => frames.map((f) => ({ at: f.at - t0, data: f.data }));
  out.firstFrameMs = {
    electron: electronFrames[0]?.at - electron.spawnedAt,
    lynx: lynxFrames[0]?.at - lynx.spawnedAt,
  };
  out.video = encodeSideBySide(
    join(PERF, "coldstart-side-by-side.mp4"),
    0,
    DURATION,
    rebase(electronFrames, electron.spawnedAt),
    rebase(lynxFrames, lynx.spawnedAt),
    ["Electron 2.4.1+ (production renderer)", "Lynx (Lynxtron 0.0.34)"],
  );
} catch (error) {
  out.error = String(error.stack ?? error).slice(0, 600);
  await stop(host, "electron");
}
console.log("[record]", JSON.stringify(out));
writeFileSync(join(PERF, "record-coldstart.json"), JSON.stringify(out, null, 2));
process.exit(0);
