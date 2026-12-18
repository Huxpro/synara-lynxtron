// FILE: platform/executionStorage.lynx.ts
// Purpose: Lynx port of upstream's `apps/web/src/lib/hosts/executionStorage.ts`.
//   Upstream (v1.5.0) persists its stores through a storage scoped to the computer the
//   window controls, read from `globalThis.localStorage`. Lynx has no storage global: its
//   storage is the host-backed port in `./storage`. Lynx also controls only the local
//   computer and never initializes an execution context, in which case upstream's scope is
//   the unprefixed key. So this port hands the stores the Lynx storage port with the keys
//   unchanged, which keeps everything saved before v1.5.0 readable.
// Layer: Lynx platform port (replaces the upstream module, see `lynxResourceReplacements`)

import { type KeyValueStorage, sessionWebStorage, webStorage } from "./storage";

/** The port has no key enumeration; nothing upstream enumerates these storages. */
function asStorage(storage: KeyValueStorage): Storage {
  return {
    get length() {
      return 0;
    },
    key: () => null,
    getItem: (key) => storage.getItem(key),
    setItem: (key, value) => storage.setItem(key, value),
    removeItem: (key) => storage.removeItem(key),
    clear: () => storage.clear(),
  };
}

export const executionStorage: Storage = asStorage(webStorage);
export const executionSessionStorage: Storage = asStorage(sessionWebStorage);

export function getExecutionStorage(): Storage {
  return executionStorage;
}

/** Without an execution context upstream's scope is the storage itself. */
export function createExecutionStorage(storage: Storage): Storage {
  return storage;
}

/**
 * Upstream claims unscoped (pre-v1.5.0) keys for the first verified local computer, and
 * claims nothing before a context exists. Lynx keeps its keys unscoped, so nothing is claimed.
 */
export function claimLegacyExecutionStorage(_storage: Storage | undefined): boolean {
  return false;
}
