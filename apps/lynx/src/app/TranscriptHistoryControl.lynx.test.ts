import { describe, expect, it } from "@rstest/core";

import { historyControlLabel } from "./TranscriptHistoryControl.lynx";

describe("historyControlLabel", () => {
  it("offers older pages while a cursor remains", () => {
    expect(historyControlLabel({ nextCursor: "c", loading: false, error: null })).toBe(
      "Load earlier messages",
    );
  });
  it("reports loading, then a retry after a failure", () => {
    expect(historyControlLabel({ nextCursor: "c", loading: true, error: null })).toBe(
      "Loading earlier messages…",
    );
    expect(historyControlLabel({ nextCursor: "c", loading: false, error: "offline" })).toBe(
      "Retry loading earlier messages",
    );
  });
  it("marks the start of the conversation when nothing older remains", () => {
    expect(historyControlLabel({ nextCursor: null, loading: false, error: null })).toBe(
      "Start of conversation",
    );
  });
});
