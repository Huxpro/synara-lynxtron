// Screencast recorders (frames with arrival times) and a side-by-side encoder. Evidence only:
// a screencast delivers frames when the DevTool gets to them, so it does not measure frame rate.
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { WT, sleep } from "./lib.mjs";

const { loadLynxDevtoolConnector } = await import(`${WT}/scripts/lynx-devtool-connector.mjs`);

export function recordElectron(page) {
  const frames = [];
  let active = true;
  page.on((message) => {
    if (message.method !== "Page.screencastFrame") return;
    if (active) frames.push({ at: Date.now(), data: Buffer.from(message.params.data, "base64") });
    page.send("Page.screencastFrameAck", { sessionId: message.params.sessionId }).catch(() => {});
  });
  const started = page.send("Page.startScreencast", {
    format: "jpeg",
    quality: 80,
    everyNthFrame: 1,
  });
  return {
    started,
    async stop() {
      active = false;
      await page.send("Page.stopScreencast").catch(() => {});
      return frames;
    },
  };
}

export async function recordNative(port, format = "jpeg") {
  const { createDefaultConnector, clientIdForPort } = await loadLynxDevtoolConnector();
  const connector = createDefaultConnector();
  const clientId = clientIdForPort(port);
  let session;
  for (let attempt = 0; attempt < 100 && !session; attempt += 1) {
    session = (await connector.sendListSessionMessage(clientId).catch(() => [])).at(-1);
    if (!session) await sleep(40);
  }
  if (!session) throw new Error("no Lynx DevTool session to record");
  const frames = [];
  let controllerRef;
  let finish;
  const finished = new Promise((resolve) => (finish = resolve));
  const stream = await connector.sendCDPStream(
    clientId,
    Number(session.session_id),
    new ReadableStream({
      async start(controller) {
        controllerRef = controller;
        controller.enqueue({
          method: "Page.startScreencast",
          params: { format, quality: 80, mode: "lynxview" },
        });
        await finished;
        controller.close();
      },
    }),
    { signal: AbortSignal.timeout(120_000) },
  );
  const reader = (async () => {
    try {
      for await (const message of stream) {
        if (message.method !== "Page.screencastFrame" || !message.params?.data) continue;
        frames.push({ at: Date.now(), data: Buffer.from(message.params.data, "base64") });
        try {
          controllerRef.enqueue({ method: "Page.screencastFrameAck" });
        } catch {
          break;
        }
      }
    } catch {}
  })();
  return {
    attachedAt: Date.now(),
    async stop() {
      finish();
      await Promise.race([reader, sleep(1500)]);
      await stream[Symbol.asyncDispose]?.().catch(() => {});
      return frames;
    },
  };
}

/** Lays two recordings on one clock starting at t0 and writes an MP4. */
export function encodeSideBySide(out, t0, durationMs, left, right, labels) {
  const fps = 30;
  const dir = out.replace(/\.mp4$/, "-frames");
  rmSync(dir, { recursive: true, force: true });
  const black = join(dir, "black.jpg");
  mkdirSync(dir, { recursive: true });
  spawnSync("ffmpeg", [
    "-loglevel",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "color=c=black:s=1280x820",
    "-frames:v",
    "1",
    black,
  ]);
  const sides = [left, right].map((frames, side) => {
    const files = frames.map((frame, index) => {
      const file = join(dir, `s${side}-${index}.jpg`);
      if (frame.data[0] === 0x89) {
        const png = join(dir, `s${side}-${index}.png`);
        writeFileSync(png, frame.data);
        spawnSync("ffmpeg", ["-loglevel", "error", "-y", "-i", png, file]);
      } else writeFileSync(file, frame.data);
      return { at: frame.at, file };
    });
    const lines = [];
    const ticks = Math.ceil((durationMs / 1000) * fps);
    let cursor = 0;
    for (let tick = 0; tick < ticks; tick += 1) {
      const now = t0 + (tick * 1000) / fps;
      while (cursor < files.length && files[cursor].at <= now) cursor += 1;
      lines.push(`file '${cursor === 0 ? black : files[cursor - 1].file}'`, `duration ${1 / fps}`);
    }
    const list = join(dir, `s${side}.txt`);
    writeFileSync(list, lines.join("\n") + "\n");
    return list;
  });
  const scale =
    "scale=960:616:force_original_aspect_ratio=decrease,pad=960:616:(ow-iw)/2:(oh-ih)/2,setsar=1";
  const text = (label, x) =>
    `drawtext=text='${label}':x=${x}:y=14:fontsize=26:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=8`;
  const clock = `drawtext=text='%{eif\\:t*1000\\:d} ms':x=(w-tw)/2:y=h-48:fontsize=30:fontcolor=white:box=1:boxcolor=black@0.7:boxborderw=8`;
  const filter = `[0:v]${scale}[l];[1:v]${scale}[r];[l][r]hstack=inputs=2,${text(labels[0], 20)},${text(labels[1], 980)},${clock}[v]`;
  const run = (graph) =>
    spawnSync(
      "ffmpeg",
      [
        "-loglevel",
        "error",
        "-y",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        sides[0],
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        sides[1],
        "-filter_complex",
        graph,
        "-map",
        "[v]",
        "-r",
        String(fps),
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-crf",
        "23",
        out,
      ],
      { encoding: "utf8" },
    );
  let result = run(filter);
  if (result.status !== 0)
    result = run(`[0:v]${scale}[l];[1:v]${scale}[r];[l][r]hstack=inputs=2[v]`);
  rmSync(dir, { recursive: true, force: true });
  return {
    status: result.status,
    error: result.stderr?.slice(0, 300),
    leftFrames: left.length,
    rightFrames: right.length,
  };
}
