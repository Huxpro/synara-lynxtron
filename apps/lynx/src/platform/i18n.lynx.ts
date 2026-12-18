// FILE: platform/i18n.lynx.ts
// Purpose: Lynx port of upstream's `apps/web/src/i18n/index.ts` (the UI message runtime).
//   Upstream builds it on i18next, which selects plural forms through `Intl.PluralRules`;
//   the Lynx main thread has no `Intl`, and every module here loads on both threads. This
//   port reads upstream's catalog with the two i18next features the catalog uses:
//   `{{name}}` interpolation and `_one`/`_other` plurals. The interface is English only,
//   as upstream's is.
// Layer: Lynx platform port (replaces the upstream module, see `lynxResourceReplacements`)

import { isUiMessageKey } from "@synara/shared/uiLocale";
import { uiLocalizationResources } from "@synara/shared/uiLocalizationResources";

const LYNX_UI_LOCALE = "en";

/** Upstream's English catalog, by namespace. */
export const LYNX_UI_MESSAGES: Readonly<Record<string, Readonly<Record<string, string>>>> =
  uiLocalizationResources[LYNX_UI_LOCALE];

/** English plural category, as `Intl.PluralRules("en")` selects it for cardinals. */
function englishPluralSuffix(count: number): "_one" | "_other" {
  return count === 1 ? "_one" : "_other";
}

function lookUp(message: string, values: Record<string, unknown> | undefined): string | undefined {
  const separator = message.indexOf(":");
  const catalog = LYNX_UI_MESSAGES[message.slice(0, separator)];
  const key = message.slice(separator + 1);
  if (!catalog) return undefined;
  const count = values?.count;
  if (typeof count === "number") {
    const plural = catalog[`${key}${englishPluralSuffix(count)}`];
    if (plural !== undefined) return plural;
  }
  return catalog[key];
}

function interpolate(template: string, values: Record<string, unknown> | undefined): string {
  return template.replace(/\{\{\s*([^{}\s,]+)\s*\}\}/g, (_match, name: string) => {
    const value = values?.[name];
    return value === undefined || value === null ? "" : String(value);
  });
}

/** Upstream's `t`: a catalog key becomes its message; any other string is data and passes. */
export function t(message: string, values?: Record<string, unknown>): string {
  if (!isUiMessageKey(message, LYNX_UI_MESSAGES)) return message;
  const template = lookUp(message, values);
  if (template !== undefined) return interpolate(template, values);
  // i18next returns `defaultValue` for a missing key, else the key without its namespace.
  const fallback = values?.defaultValue;
  return typeof fallback === "string" ? fallback : message.slice(message.indexOf(":") + 1);
}

const TRANSLATION = { t, locale: LYNX_UI_LOCALE, formatLocale: LYNX_UI_LOCALE } as const;

/** One language, so one stable value: no subscription and no render on a language change. */
export function useTranslation(): { t: typeof t; locale: string; formatLocale: string } {
  return TRANSLATION;
}

export function getFormatLocale(): string {
  return LYNX_UI_LOCALE;
}

/** The members of upstream's i18next instance that shared modules read. */
export const i18n = {
  language: LYNX_UI_LOCALE,
  t,
  getFixedT: (_locale?: string) => t,
  changeLanguage: async (): Promise<void> => {},
};
