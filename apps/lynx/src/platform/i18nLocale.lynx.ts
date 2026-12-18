// FILE: platform/i18nLocale.lynx.ts
// Purpose: Lynx port of upstream's `apps/web/src/i18n/locale.ts`. Upstream resolves locales
//   through `@synara/shared/uiLocale`, which builds `Intl.Locale` values while it loads; the
//   Lynx main thread has no `Intl`. The Native app ships the English catalog only (see
//   `platform/i18n.lynx.ts`), so resolution is constant here. The stored preference keeps
//   upstream's shape: app settings still validate and round-trip it.
// Layer: Lynx platform port (replaces the upstream module, see `lynxResourceReplacements`)

import {
  UI_LANGUAGE_PREFERENCES,
  UI_LOCALE_REGISTRY,
  type UiLanguagePreference as LanguagePreference,
  type UiLocale as SupportedLocale,
} from "@synara/contracts/uiLocale";
import { APP_SETTINGS_STORAGE_KEY } from "~/appSettingsStorage";

export { UI_LANGUAGE_PREFERENCES as LANGUAGE_PREFERENCES, UI_LOCALE_REGISTRY };
export type { LanguagePreference, SupportedLocale };

/**
 * `normalizeLanguagePreference` of upstream's `@synara/shared/uiLocale`
 * (`plan/upstream-parallel-copies.json` fails the build when upstream changes it).
 */
export function normalizeLanguagePreference(value: unknown): LanguagePreference {
  return typeof value === "string" && UI_LANGUAGE_PREFERENCES.includes(value as LanguagePreference)
    ? (value as LanguagePreference)
    : "system";
}

export const UI_LOCALES: SupportedLocale[] = ["en"];
export const AVAILABLE_LANGUAGE_PREFERENCES: LanguagePreference[] = ["system", "en"];

/** A preference the Native app cannot show follows System, as an unavailable one does upstream. */
export function resolveLanguagePreference(preference: LanguagePreference): LanguagePreference {
  return AVAILABLE_LANGUAGE_PREFERENCES.includes(preference) ? preference : "system";
}

export function resolveLocale(
  _preference: LanguagePreference,
  _languages: readonly string[],
): SupportedLocale {
  return "en";
}

export function readLanguagePreference(storage?: Pick<Storage, "getItem">): LanguagePreference {
  try {
    const raw = (storage ?? globalThis.localStorage)?.getItem(APP_SETTINGS_STORAGE_KEY);
    const settings: unknown = raw ? JSON.parse(raw) : null;
    return typeof settings === "object" && settings !== null && "language" in settings
      ? normalizeLanguagePreference(settings.language)
      : "system";
  } catch {
    return "system";
  }
}
