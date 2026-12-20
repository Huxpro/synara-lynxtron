// FILE: platform/storage.ts (Lynx impl)
// Purpose: L1 storage port for the Lynx target, contract-aligned with
//   synara/apps/web/src/platform/storage.ts (KeyValueStorage: get/set/remove/clear).
//   Sync localStorage semantics via an in-memory mirror; writes go through to
//   the main-process JSON file over the bridge; hydrate once before render
//   (hydrateStorage) to make disk state visible.
// Layer: L1 platform port (lynx implementation)
//
// Threading (P6-C1): this module must stay importable from BOTH threads. The
// shared Web graph reaches the storage port through ordinary static imports, so
// a module-level `background-only` marker fails the main-thread compile of any
// screen that pulls it in. The host bridge itself is still background-only, so
// the BTS entry passes it directly for startup. Other callers import it inside a background-only function.

export interface KeyValueStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
  clear: () => void;
}

const mirror = new Map<string, string>();
// Writes may precede the first storageDump or arrive while its reply is in flight.
const changedBeforeHydration = new Set<string>();
let clearedBeforeHydration = false;
let hydrated = false;
let hydratePromise: Promise<void> | null = null;
let hydrationError: unknown = null;
let persistQueue = Promise.resolve();

function isBackgroundThread(): boolean {
  // Rspeedy defines `__MAIN_THREAD__` per bundle; the typeof guard keeps the
  // module usable under Rstest, where the flag may not be injected.
  return typeof __MAIN_THREAD__ === "undefined" ? true : !__MAIN_THREAD__;
}

async function callBridge(method: string, params: Record<string, unknown>): Promise<unknown> {
  "background only";
  const { bridgeCall } = await import(/* webpackMode: "eager" */ "./bridge");
  return bridgeCall(method, params);
}

function enqueuePersist(method: string, params: Record<string, unknown> = {}): Promise<void> {
  // Keep localStorage-style mirror writes synchronous while serializing host
  // writes. Serialization preserves set/remove/clear order even if bridge
  // callbacks complete out of order.
  if (!isBackgroundThread()) return Promise.resolve();
  if (!hydrated) {
    if (method === "storageClear") clearedBeforeHydration = true;
    else if (typeof params.key === "string") changedBeforeHydration.add(params.key);
  }
  const operation = persistQueue.then(() => callBridge(method, params));
  persistQueue = operation.then(
    () => undefined,
    (error) => {
      console.warn("[storage] persist failed", method, String(error));
    },
  );
  return operation.then(() => undefined);
}

function persist(method: string, params: Record<string, unknown> = {}): void {
  // Fire-and-forget: the queue already reports a failed host write, and the
  // synchronous localStorage-style callers have nobody to hand a rejection to.
  // Without this the failure also surfaces as an unhandled rejection.
  enqueuePersist(method, params).catch(() => undefined);
}

/** Load the on-disk KV into the mirror. Await before first render. */
export async function hydrateStorage(request: typeof callBridge = callBridge): Promise<void> {
  if (hydrated) return;
  if (!isBackgroundThread()) return;
  hydratePromise ??= (async () => {
    try {
      const res = (await request("storageDump", {})) as {
        entries?: Record<string, string>;
      };
      for (const [k, v] of Object.entries(res.entries ?? {})) {
        if (!clearedBeforeHydration && !changedBeforeHydration.has(k)) mirror.set(k, v);
      }
    } catch (e) {
      hydrationError = e;
      console.warn("[storage] hydrate failed (starting empty)", String(e));
    }
    changedBeforeHydration.clear();
    clearedBeforeHydration = false;
    hydrated = true;
  })();
  await hydratePromise;
}

export function getStorageHydrationError(): unknown {
  return hydrationError;
}

export async function retryHydrateStorage(): Promise<void> {
  hydrated = false;
  hydratePromise = null;
  hydrationError = null;
  mirror.clear();
  await hydrateStorage();
}

export async function setPersistedStorageItem(key: string, value: string): Promise<void> {
  mirror.set(key, value);
  await enqueuePersist("storageSet", { key, value });
}

/** Await all queued host writes (tests, shutdown hooks, and explicit exports). */
export async function flushStorage(): Promise<void> {
  await persistQueue;
}

/**
 * Web registers `beforeunload`/`pagehide`/`visibilitychange` so a debounced
 * persist cannot lose the last write. Lynxtron has no page-hide lifecycle and
 * every write already reaches the host bridge immediately, so there is nothing
 * to hook. The signature is kept identical so shared call sites stay unchanged.
 */
export interface FlushBeforePageHideEnv {
  readonly window?: unknown;
  readonly document?: unknown;
}

export function flushStorageBeforePageHide(
  _flush: () => void,
  _env?: FlushBeforePageHideEnv,
): void {
  // Intentionally empty: no page-hide lifecycle on this platform.
}

/** Lynxtron has no `StorageEvent`, so no event area is ever this store. */
export function isWebStorageArea(_area: unknown): boolean {
  return false;
}

export const webStorage: KeyValueStorage = {
  getItem: (key) => mirror.get(key) ?? null,
  setItem: (key, value) => {
    mirror.set(key, value);
    persist("storageSet", { key, value });
  },
  removeItem: (key) => {
    mirror.delete(key);
    persist("storageRemove", { key });
  },
  clear: () => {
    mirror.clear();
    persist("storageClear");
  },
};

export const sessionWebStorage: KeyValueStorage = (() => {
  const session = new Map<string, string>();
  return {
    getItem: (key) => session.get(key) ?? null,
    setItem: (key, value) => {
      session.set(key, value);
    },
    removeItem: (key) => {
      session.delete(key);
    },
    clear: () => {
      session.clear();
    },
  };
})();
