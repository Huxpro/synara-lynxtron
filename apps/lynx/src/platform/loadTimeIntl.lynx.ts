// `Intl` for upstream modules that build a formatter while they load.
//
// The Lynx main thread has no `Intl` and loads every module of the bundle, so
// `const FORMAT = new Intl.NumberFormat("en-US")` at the top of a module stops
// the main thread before the first element (`ReferenceError: Intl is not
// defined`, then "Snapshot not found" for every patch). Upstream's
// `lib/automationForm.ts` does this from v1.8.1.
//
// The background thread, where the formatters are used, gets the engine's own
// `Intl`. The main thread gets constructors that build an empty object, so the
// module loads; nothing on the main thread formats with them.
//
// Bound per file by `lynxLoadTimeIntlRule` (lynx.config.ts), not for all of
// `apps/web/src`: upstream code that probes `typeof Intl` to pick a fallback
// must keep seeing no `Intl` on the main thread.

class UnavailableOnMainThread {}

const mainThreadIntl = {
  Collator: UnavailableOnMainThread,
  DateTimeFormat: UnavailableOnMainThread,
  DisplayNames: UnavailableOnMainThread,
  ListFormat: UnavailableOnMainThread,
  Locale: UnavailableOnMainThread,
  NumberFormat: UnavailableOnMainThread,
  PluralRules: UnavailableOnMainThread,
  RelativeTimeFormat: UnavailableOnMainThread,
  Segmenter: UnavailableOnMainThread,
} as unknown as typeof globalThis.Intl;

const loadTimeIntl: typeof globalThis.Intl = typeof Intl === "undefined" ? mainThreadIntl : Intl;

export { loadTimeIntl as Intl };
