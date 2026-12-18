import { describe, expect, it } from "@rstest/core";

import {
  resolveEmptyChatBackdropScene,
  resolveEmptyChatBackdropSettings,
} from "./emptyChatBackdrop.logic";

describe("empty chat backdrop", () => {
  it("is shown at full intensity by default", () => {
    expect(resolveEmptyChatBackdropSettings({})).toEqual({ shown: true, opacity: 1 });
  });

  it("follows the stored switch, style and intensity", () => {
    expect(resolveEmptyChatBackdropSettings({ showAsciiBackground: false }).shown).toBe(false);
    expect(resolveEmptyChatBackdropSettings({ emptyChatBackdropStyle: "gradient" }).shown).toBe(
      false,
    );
    expect(resolveEmptyChatBackdropSettings({ emptyChatBackdropIntensity: 40 }).opacity).toBe(0.4);
    expect(resolveEmptyChatBackdropSettings({ emptyChatBackdropIntensity: 0 }).opacity).toBe(0.1);
    expect(resolveEmptyChatBackdropSettings({ emptyChatBackdropIntensity: 500 }).opacity).toBe(1);
  });

  it("keeps the scene at 1600×900 until the pane outgrows it", () => {
    expect(resolveEmptyChatBackdropScene({ width: 970, height: 774 })).toEqual({
      width: 1600,
      height: 900,
    });
    expect(resolveEmptyChatBackdropScene({ width: 2000, height: 800 })).toEqual({
      width: 2000,
      height: 1125,
    });
    expect(resolveEmptyChatBackdropScene({ width: 1000, height: 1080 })).toEqual({
      width: 1920,
      height: 1080,
    });
  });
});
