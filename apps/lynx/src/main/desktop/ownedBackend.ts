import { spawnProcess } from "@synara/shared/processRuntime";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { totalmem } from "node:os";
import path from "node:path";
import {
  backendCompileCacheEnv,
  resolveBackendCompileCacheDir,
} from "../../../../desktop/src/backendCompileCache";
import { resolveBackendNodeArgs } from "../../../../desktop/src/backendNodeOptions";
import { resolveDesktopBackendAuthToken } from "../../../../desktop/src/desktopWsBridge";
import { ServerListeningDetector } from "../../../../desktop/src/serverListeningDetector";

function allocatePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close((error) => {
        if (error) reject(error);
        else if (address && typeof address !== "string") resolve(address.port);
        else reject(new Error("Missing backend loopback port"));
      });
    });
  });
}

export async function startOwnedBackend(input: {
  home: string;
  version: string;
  entry: string;
  node: string;
  env: NodeJS.ProcessEnv;
  onFailure: (error: Error) => void;
}) {
  const { env, home, entry } = input;
  if (!path.isAbsolute(home) || !path.isAbsolute(entry))
    throw new Error("Expected absolute backend paths");
  const port = await allocatePort();
  const token = resolveDesktopBackendAuthToken(env, randomUUID);
  const cache = resolveBackendCompileCacheDir(
    path.join(home, env.VITE_DEV_SERVER_URL ? "dev" : "userdata"),
    input.version,
  );
  const args = resolveBackendNodeArgs({
    configuredMaxOldSpaceMb: env.SYNARA_BACKEND_MAX_OLD_SPACE_MB,
    existingNodeOptions: env.NODE_OPTIONS,
    totalMemoryBytes: totalmem(),
  });
  const child = spawnProcess(input.node, [...args, entry], {
    cwd: path.resolve(path.dirname(entry), "../../.."),
    stdio: ["pipe", "ignore", "inherit", "ipc"],
    requireExecutable: true,
    env: {
      ...env,
      ...backendCompileCacheEnv(env, cache),
      SYNARA_MODE: "desktop",
      SYNARA_HOST: "127.0.0.1",
      SYNARA_PORT: String(port),
      SYNARA_AUTH_TOKEN: token,
      SYNARA_HOME: home,
      SYNARA_NO_BROWSER: "1",
      SYNARA_SERVER_ENTRY: entry,
      SYNARA_DESKTOP_PARENT_STDIN: "1",
      SYNARA_DESKTOP_AUTH_TOKEN: undefined,
      SYNARA_DESKTOP_SHUTDOWN_TOKEN: undefined,
      SYNARA_BROWSER_HOST_PIPE_PATH: undefined,
      SYNARA_BROWSER_USE_PIPE_PATH: undefined,
      SYNARA_BROWSER_HOST_CAPABILITY: undefined,
      SYNARA_BROWSER_HOST_CAPABILITY_FD: undefined,
      SYNARA_CUA_HOST_SOCKET: undefined,
      SYNARA_PUBLIC_URL: undefined,
      UV_THREADPOOL_SIZE: env.UV_THREADPOOL_SIZE || "16",
    },
  });
  const detector = new ServerListeningDetector();
  let stopped = false;
  const timeout = setTimeout(() => fail(new Error("Synara backend startup timed out")), 60_000);
  timeout.unref();
  function stop() {
    if (stopped) return;
    stopped = true;
    clearTimeout(timeout);
    detector.fail(new Error("Synara backend stopped"));
    // The server's desktopParentLifetime scope also observes EOF on abrupt host exit.
    child.stdin?.end();
  }
  function fail(error: Error) {
    if (stopped) return;
    stop();
    input.onFailure(error);
  }
  child.stdin?.on("error", fail);
  child.once("error", fail);
  child.once("exit", (code, signal) =>
    fail(new Error(`Synara backend exited (${signal ?? code})`)),
  );
  child.on("message", (message) => {
    if (
      typeof message === "object" &&
      message !== null &&
      "type" in message &&
      message.type === "synara:server:startup-ready" &&
      "port" in message &&
      message.port === port
    ) {
      clearTimeout(timeout);
      detector.markReady();
    }
  });
  return {
    pid: child.pid,
    url: `ws://127.0.0.1:${port}/?token=${encodeURIComponent(token)}`,
    ready: detector.promise,
    stop,
  };
}
