// Node side of perf-probe (probe/main.swift): window frame capture and OS input, compiled on demand.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

const SOURCE_DIR = join(import.meta.dirname, "probe");

function compile(source, output) {
  if (existsSync(output) && statSync(output).mtimeMs >= statSync(source).mtimeMs) return output;
  mkdirSync(join(output, ".."), { recursive: true });
  // Command-line swiftc finds the SwiftUI and Observation macro plugins only with an explicit SDK.
  const sdk = spawnSync("xcrun", ["--sdk", "macosx", "--show-sdk-path"], { encoding: "utf8" });
  const result = spawnSync("xcrun", ["swiftc", "-O", source, "-o", output], {
    encoding: "utf8",
    env: { ...process.env, SDKROOT: sdk.stdout.trim() },
  });
  if (result.status !== 0) throw new Error(`swiftc ${source} failed:\n${result.stderr}`);
  return output;
}

export function buildProbe(binDir) {
  return {
    probe: compile(join(SOURCE_DIR, "main.swift"), join(binDir, "perf-probe")),
    pacer: compile(join(SOURCE_DIR, "pacer.swift"), join(binDir, "perf-pacer")),
  };
}

export function sourceDigest() {
  return ["main.swift", "pacer.swift"].map((f) => readFileSync(join(SOURCE_DIR, f), "utf8").length);
}

/** One long-lived helper; `call` sends a command and resolves with its reply. */
export function startProbe(binary) {
  const child = spawn(binary, [], { stdio: ["pipe", "pipe", "inherit"] });
  const pending = new Map();
  let seq = 0;
  createInterface({ input: child.stdout }).on("line", (line) => {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    const entry = pending.get(message.seq);
    if (!entry) return;
    pending.delete(message.seq);
    if (message.error) entry.reject(new Error(`perf-probe: ${message.error}`));
    else entry.resolve(message);
  });
  child.on("exit", () => {
    for (const { reject } of pending.values()) reject(new Error("perf-probe exited"));
    pending.clear();
  });
  const call = (cmd, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      child.stdin.write(JSON.stringify({ cmd, seq: id, ...params }) + "\n");
    });
  return {
    call,
    child,
    close() {
      child.stdin.end();
      setTimeout(() => child.kill("SIGKILL"), 2000).unref();
    },
  };
}
