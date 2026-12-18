// FILE: storedAppSettings.lynx.ts
// Purpose: Read and merge the app settings record that Electron's `useAppSettings` owns
//   (same storage key, same keys). Native's settings slices build on these two functions.
// Why not upstream's `useAppSettings`: it re-encodes the whole record through its schema,
//   which drops keys this build does not know; Native merges only the keys it writes.

import { APP_SETTINGS_STORAGE_KEY } from "@synara-web/appSettingsStorageProjection.logic";

import { webStorage } from "../platform/storage";

/** The stored record, or an empty one when nothing readable is stored. */
export function readStoredAppSettingsRecord(): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(webStorage.getItem(APP_SETTINGS_STORAGE_KEY) ?? "{}");
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** Merges the patch into the stored record; every other key is written back untouched. */
export function mergeStoredAppSettings(patch: Record<string, unknown>): void {
  "background only";
  webStorage.setItem(
    APP_SETTINGS_STORAGE_KEY,
    JSON.stringify({ ...readStoredAppSettingsRecord(), ...patch }),
  );
}
