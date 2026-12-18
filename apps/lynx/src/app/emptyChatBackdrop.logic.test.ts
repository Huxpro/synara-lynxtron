import { describe, expect, it } from "@rstest/core";

import {
  emptyChatBackgroundPatch,
  normalizeEmptyChatBackdropIntensity,
  resolveEmptyChatBackgroundChoice,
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

  it("reads and writes the Appearance row the way upstream's segmented control does", () => {
    expect(resolveEmptyChatBackgroundChoice({})).toBe("temple");
    expect(resolveEmptyChatBackgroundChoice({ showAsciiBackground: false })).toBe("off");
    expect(resolveEmptyChatBackgroundChoice({ emptyChatBackdropStyle: "gradient" })).toBe(
      "gradient",
    );
    // Off keeps the stored style, so turning the backdrop back on elsewhere restores it.
    expect(emptyChatBackgroundPatch("off")).toEqual({ showAsciiBackground: false });
    expect(emptyChatBackgroundPatch("temple")).toEqual({
      showAsciiBackground: true,
      emptyChatBackdropStyle: "temple",
    });
    const turnedOff = { emptyChatBackdropStyle: "temple", ...emptyChatBackgroundPatch("off") };
    expect(resolveEmptyChatBackdropSettings(turnedOff).shown).toBe(false);
    expect(
      resolveEmptyChatBackdropSettings({ ...turnedOff, ...emptyChatBackgroundPatch("temple") })
        .shown,
    ).toBe(true);
  });

  it("clamps intensity to upstream's 10 to 100", () => {
    expect(normalizeEmptyChatBackdropIntensity(3)).toBe(10);
    expect(normalizeEmptyChatBackdropIntensity(250)).toBe(100);
    expect(normalizeEmptyChatBackdropIntensity(42.4)).toBe(42);
    expect(normalizeEmptyChatBackdropIntensity(Number.NaN)).toBe(100);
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
