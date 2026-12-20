import { expect, it } from "@rstest/core";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { startOwnedBackend } from "./ownedBackend";

async function withChild(
  script: string,
  check: (
    backend: Awaited<ReturnType<typeof startOwnedBackend>>,
    failures: Error[],
  ) => Promise<void>,
) {
  const home = mkdtempSync(path.join(tmpdir(), "lynx-backend-"));
  const entry = path.join(home, "apps/server/dist/index.mjs");
  mkdirSync(path.dirname(entry), { recursive: true });
  writeFileSync(entry, script);
  const failures: Error[] = [];
  const backend = await startOwnedBackend({
    entry,
    home,
    version: "test",
    node: process.execPath,
    env: {
      SYNARA_DESKTOP_AUTH_TOKEN: "local test+token",
      SYNARA_BROWSER_HOST_CAPABILITY: "unrelated",
    },
    onFailure: (error) => failures.push(error),
  });
  try {
    await check(backend, failures);
  } finally {
    backend.stop();
    if (backend.pid) {
      const deadline = Date.now() + 3000;
      while (Date.now() < deadline) {
        try {
          process.kill(backend.pid, 0);
        } catch {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(() => process.kill(backend.pid!, 0)).toThrow();
    }
    rmSync(home, { recursive: true, force: true });
  }
}

it("starts an authenticated local server and closes its parent pipe on stop", async () => {
  await withChild(
    `
    const env = process.env;
    if (env.SYNARA_HOST !== "127.0.0.1" || env.SYNARA_MODE !== "desktop" ||
      env.SYNARA_AUTH_TOKEN !== "local test+token" || env.SYNARA_BROWSER_HOST_CAPABILITY ||
      env.SYNARA_DESKTOP_PARENT_STDIN !== "1") process.exit(2);
    process.stdin.resume();
    process.stdin.once("end",()=>process.exit(0));
    process.send({type:"synara:server:startup-ready",port:Number(env.SYNARA_PORT)});
  `,
    async (backend, failures) => {
      await backend.ready;
      expect(new URL(backend.url).searchParams.get("token")).toBe("local test+token");
      backend.stop();
      expect(failures).toHaveLength(0);
    },
  );
});

it("rejects startup when the child reports the wrong port and exits", async () => {
  await withChild(
    `
    process.send({type:"synara:server:startup-ready",port:0},()=>process.exit(1));
  `,
    async (backend, failures) => {
      await expect(backend.ready).rejects.toThrow();
      expect(failures).toHaveLength(1);
    },
  );
});
