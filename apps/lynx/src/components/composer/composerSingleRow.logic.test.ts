import { describe, expect, it } from "@rstest/core";

import { resolveComposerSingleRow } from "./composerSingleRow.logic";

const base = { eligible: true, surfaceWidthPx: 726, chatFontSizePx: 13 } as const;

describe("resolveComposerSingleRow", () => {
  it("is a row for an empty draft and for a short line", () => {
    expect(resolveComposerSingleRow({ ...base, text: "" })).toBe(true);
    expect(resolveComposerSingleRow({ ...base, text: "Fix the failing test" })).toBe(true);
  });

  it("leaves the row for a line break or a line wider than the editor slot", () => {
    expect(resolveComposerSingleRow({ ...base, text: "one\ntwo" })).toBe(false);
    expect(resolveComposerSingleRow({ ...base, text: "a".repeat(75) })).toBe(true);
    expect(resolveComposerSingleRow({ ...base, text: "a".repeat(76) })).toBe(false);
  });

  it("counts wide characters at a full em", () => {
    expect(resolveComposerSingleRow({ ...base, text: "字".repeat(45) })).toBe(true);
    expect(resolveComposerSingleRow({ ...base, text: "字".repeat(46) })).toBe(false);
  });

  it("stays a block when the composer is not eligible or has no room", () => {
    expect(resolveComposerSingleRow({ ...base, eligible: false, text: "" })).toBe(false);
    expect(resolveComposerSingleRow({ ...base, surfaceWidthPx: 120, text: "" })).toBe(false);
  });
});
