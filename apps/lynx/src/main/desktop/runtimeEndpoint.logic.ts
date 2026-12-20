export function resolveSynaraWsUrl(configuredUrl: unknown): string {
  const candidate =
    (typeof configuredUrl === "string" ? configuredUrl.trim() : "") || "ws://127.0.0.1:58090";
  const parsed = new URL(candidate);
  if (parsed.protocol !== "ws:" && parsed.protocol !== "wss:") {
    throw new Error("Synara endpoint requires a ws:// or wss:// URL.");
  }
  return `${parsed.origin}${parsed.search}`;
}

let owned: { url: string; ready: Promise<void> } | undefined;

export function bindOwnedBackend(backend: NonNullable<typeof owned>) {
  owned = backend;
}

export function runtimeWsUrl() {
  return owned?.url ?? resolveSynaraWsUrl(process.env.SYNARA_WS_URL);
}

export async function readyWsUrl() {
  if (owned) await owned.ready;
  return runtimeWsUrl();
}
