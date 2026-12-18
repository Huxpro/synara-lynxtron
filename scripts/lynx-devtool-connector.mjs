// One place that knows where the Lynx DevTool connector comes from.
//
// The harness used to import `scripts/connector.mjs` from a lynx-devtool skill
// checkout under one user's home directory. That skill no longer ships a
// connector (its programmatic API moved to the `agent-lynx` package), so every
// script that drives Native stopped at "connector is missing". The connector is
// now a pinned devDependency of apps/lynx and resolves the same way on any
// machine.
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const lynxPackageJson = resolve(repositoryRoot, "apps", "lynx", "package.json");

/**
 * The `agent-lynx` CLI entry, to run with `node`. Do not pass `--no-daemon`: it
 * would open a second connection to an app the daemon already serves.
 */
export function resolveLynxDevtoolCli() {
  const packageJsonPath = createRequire(lynxPackageJson).resolve("agent-lynx/package.json");
  const bin = JSON.parse(readFileSync(packageJsonPath, "utf8")).bin["agent-lynx"];
  return resolve(dirname(packageJsonPath), bin);
}

/** The DevTool client id of the Desktop app that owns `port`. */
export function lynxDesktopClientId(port) {
  return `desktop:localhost:${port}`;
}

/**
 * Returns `{ createDefaultConnector, clientIdForPort, source }`.
 *
 * `clientIdForPort` gives the id the connector reports for the Desktop app that
 * owns a DebugRouter port. The harness always starts from a port it derived
 * from an owned PID, and the id format belongs to the connector
 * (`desktop:localhost:<port>` today, `localhost:<port>` in the old skill
 * script), so no caller spells it out.
 *
 * `LYNX_DEVTOOL_CONNECTOR` still wins when set: it names a module that exports
 * `createDefaultConnector`, as before. Otherwise the connector is `agent-lynx`'s
 * default, which talks to its shared local daemon (`agent-lynx daemon status`).
 * The daemon is required, not a convenience: a Desktop DebugRouter serves one
 * connection at a time, and the direct Desktop transport opens one per request,
 * so two overlapping requests end each other with "ended cleanly (EOF)". The
 * daemon holds one connection per app and multiplexes every caller over it.
 */
export async function loadLynxDevtoolConnector(env = process.env) {
  const override = env.LYNX_DEVTOOL_CONNECTOR?.trim();
  if (override) {
    const overridePath = resolve(override);
    if (!existsSync(overridePath)) {
      throw new Error(`Lynx DevTool connector is missing at ${overridePath}.`);
    }
    const module = await import(pathToFileURL(overridePath).href);
    return {
      createDefaultConnector: module.createDefaultConnector,
      clientIdForPort: module.clientIdForPort ?? ((port) => `localhost:${port}`),
      source: overridePath,
    };
  }
  let entry;
  try {
    entry = createRequire(lynxPackageJson).resolve("agent-lynx/connector");
  } catch {
    throw new Error(
      "Lynx DevTool connector is missing: `agent-lynx` is not installed. Run `bun install`, or set LYNX_DEVTOOL_CONNECTOR to a module that exports createDefaultConnector.",
    );
  }
  const { createDefaultConnector } = await import(pathToFileURL(entry).href);
  return {
    createDefaultConnector,
    clientIdForPort: lynxDesktopClientId,
    source: entry,
  };
}

/**
 * A Desktop DebugRouter serves one connection. Anything else on the machine that
 * lists Lynx clients (another checkout's connector daemon, a DevTool window)
 * probes every port in 8901-8920 and takes ours over for a moment; the request
 * in flight then ends without a reply ("ended cleanly (EOF) while waiting for a
 * response"; the retired skill script said "No response found for clientId").
 * Reading the tree or a box again is harmless, so those are asked again; input
 * and evaluation may already have happened and are never resent.
 */
export async function sendWithReadRetry(sendOnce, method, { attempts = 5, delayMs = 400 } = {}) {
  const repeatable = method === "DOM.getDocument" || method === "DOM.getBoxModel";
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await sendOnce();
    } catch (error) {
      const lostReply =
        /No response found for clientId|ended cleanly \(EOF\) while waiting for a response/.test(
          String(error?.message ?? error),
        );
      if (!repeatable || !lostReply || attempt >= attempts) throw error;
      await new Promise((resolveWait) => setTimeout(resolveWait, delayMs));
    }
  }
}
