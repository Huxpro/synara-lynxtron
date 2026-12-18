/** Upstream's scene box (`SCENE_MIN_WIDTH_PX`, `SCENE_ASPECT`) in EmptyChatBackdrop.tsx. */
const SCENE_MIN_WIDTH_PX = 1600;
const SCENE_ASPECT = 9 / 16;
const MIN_INTENSITY = 10;
const MAX_INTENSITY = 100;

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
    typeof record.emptyChatBackdropIntensity === "number" &&
    Number.isFinite(record.emptyChatBackdropIntensity)
      ? Math.min(
          MAX_INTENSITY,
          Math.max(MIN_INTENSITY, Math.round(record.emptyChatBackdropIntensity)),
        )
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
