/** Upstream's scene box (`SCENE_MIN_WIDTH_PX`, `SCENE_ASPECT`) in EmptyChatBackdrop.tsx. */
const SCENE_MIN_WIDTH_PX = 1600;
const SCENE_ASPECT = 9 / 16;
export const MIN_EMPTY_CHAT_BACKDROP_INTENSITY = 10;
export const MAX_EMPTY_CHAT_BACKDROP_INTENSITY = 100;
const MIN_INTENSITY = MIN_EMPTY_CHAT_BACKDROP_INTENSITY;
const MAX_INTENSITY = MAX_EMPTY_CHAT_BACKDROP_INTENSITY;

/**
 * Upstream's `EMPTY_CHAT_BACKGROUND_OPTIONS` (AppearanceSettingsView.tsx) without "gradient":
 * that style is animated on a canvas and is not ported, so Lynx does not offer it.
 */
export const EMPTY_CHAT_BACKGROUND_OPTIONS = [
  { value: "temple", label: "Temple" },
  { value: "off", label: "Off" },
] as const;

export type EmptyChatBackgroundChoice = "temple" | "gradient" | "off";

/** The Appearance row's value: upstream shows "off" whenever `showAsciiBackground` is false. */
export function resolveEmptyChatBackgroundChoice(
  record: Readonly<Record<string, unknown>>,
): EmptyChatBackgroundChoice {
  if (record.showAsciiBackground === false) return "off";
  return record.emptyChatBackdropStyle === "gradient" ? "gradient" : "temple";
}

/** The stored keys a choice writes, as upstream's segmented control does. */
export function emptyChatBackgroundPatch(
  choice: "temple" | "off",
): Readonly<Record<string, unknown>> {
  return choice === "off"
    ? { showAsciiBackground: false }
    : { showAsciiBackground: true, emptyChatBackdropStyle: "temple" };
}

export function normalizeEmptyChatBackdropIntensity(value: number): number {
  if (!Number.isFinite(value)) return MAX_INTENSITY;
  return Math.min(MAX_INTENSITY, Math.max(MIN_INTENSITY, Math.round(value)));
}

export interface EmptyChatBackdropSettings {
  /** Upstream `showAsciiBackground` with `emptyChatBackdropStyle: "temple"`. */
  readonly shown: boolean;
  /** Upstream `emptyChatBackdropIntensity / 100`. */
  readonly opacity: number;
}

/** The backdrop keys of the stored app settings record, with upstream's defaults and clamp. */
export function resolveEmptyChatBackdropSettings(
  record: Readonly<Record<string, unknown>>,
): EmptyChatBackdropSettings {
  const style = record.emptyChatBackdropStyle ?? "temple";
  const intensity =
    typeof record.emptyChatBackdropIntensity === "number"
      ? normalizeEmptyChatBackdropIntensity(record.emptyChatBackdropIntensity)
      : MAX_INTENSITY;
  return {
    // The "gradient" style is animated on a canvas upstream and is not ported.
    shown: record.showAsciiBackground !== false && style === "temple",
    opacity: intensity / 100,
  };
}

/** Upstream's scene: it covers the pane, never under 1600px wide, anchored bottom-centre. */
export function resolveEmptyChatBackdropScene(pane: {
  readonly width: number;
  readonly height: number;
}): { readonly width: number; readonly height: number } {
  const width = Math.max(pane.width, SCENE_MIN_WIDTH_PX, pane.height / SCENE_ASPECT);
  return { width, height: width * SCENE_ASPECT };
}
