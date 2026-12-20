import { execFile } from "node:child_process";
import { promisify } from "node:util";

const runDefaults = promisify(execFile);

export type ReadSystemDark = () => Promise<boolean>;

export function parseSystemAppearanceProbeSequence(value: string | undefined): readonly boolean[] {
  if (!value) return [];
  return value
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry): entry is "dark" | "light" => entry === "dark" || entry === "light")
    .map((entry) => entry === "dark");
}

export async function readMacSystemDark(): Promise<boolean> {
  if (process.platform !== "darwin") return false;
  try {
    const { stdout } = await runDefaults(
      "/usr/bin/defaults",
      ["read", "-g", "AppleInterfaceStyle"],
      { timeout: 2_000 },
    );
    return stdout.trim().toLowerCase() === "dark";
  } catch {
    // `defaults` exits non-zero when AppleInterfaceStyle is absent, which is
    // the canonical macOS representation of light appearance.
    return false;
  }
}

export function createSystemAppearanceWatcher(input: {
  readonly initialDark: boolean;
  readonly onChange: (dark: boolean) => void;
  readonly readDark?: ReadSystemDark;
  readonly schedule?: (callback: () => void, intervalMs: number) => ReturnType<typeof setInterval>;
  readonly clear?: (timer: ReturnType<typeof setInterval>) => void;
  readonly intervalMs?: number;
}) {
  const readDark = input.readDark ?? readMacSystemDark;
  const schedule = input.schedule ?? setInterval;
  const clear = input.clear ?? clearInterval;
  let currentDark = input.initialDark;
  let reading = false;
  let queued = false;
  let disposed = false;
  const refresh = async () => {
    if (disposed) return;
    if (reading) {
      queued = true;
      return;
    }
    reading = true;
    try {
      do {
        queued = false;
        const nextDark = await readDark();
        if (disposed) return;
        if (nextDark !== currentDark) {
          currentDark = nextDark;
          input.onChange(nextDark);
        }
      } while (queued);
    } finally {
      reading = false;
    }
  };
  const timer = schedule(refresh, input.intervalMs ?? 1_000);
  timer.unref?.();
  return {
    refresh,
    dispose() {
      disposed = true;
      queued = false;
      clear(timer);
    },
  };
}
