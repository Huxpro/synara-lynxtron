import assert from "node:assert/strict";
import { test } from "node:test";

import {
  balancedOrders,
  compare,
  firstChange,
  holm,
  pacing,
  prng,
  summarize,
  typingMetrics,
  typingTrace,
  visuallyComplete,
} from "./metrics.mjs";

const frame = (t, value, size = 64 * 40) => ({
  t,
  thumb: Buffer.alloc(size, value).toString("base64"),
});

test("pacing counts empty display slots, including at the window edges", () => {
  const vsync = 1000 / 60;
  const window = { start: 0, end: 12 * vsync };
  const all = Array.from({ length: 12 }, (_, i) => ({ t: (i + 0.5) * vsync }));
  assert.equal(pacing(all, [window], vsync).missedSlots, 0);
  const late = all.slice(3);
  const p = pacing(late, [window], vsync);
  assert.equal(p.missedSlots, 3);
  assert.ok(p.maxMs > 3 * vsync);
  assert.equal(pacing([], [window], vsync).missedSlots, 12);
});

test("visually complete ignores frames that already match the final one", () => {
  const frames = [frame(0, 0), frame(100, 120), frame(200, 200), frame(300, 200), frame(400, 200)];
  assert.equal(visuallyComplete(frames).t, 200);
  assert.equal(visuallyComplete([frame(0, 0), frame(50, 200), frame(90, 0)]).t, 90);
});

test("first change is measured against the last frame before the input", () => {
  const frames = [frame(0, 10), frame(40, 10), frame(60, 90)];
  assert.equal(firstChange(frames, 30), 60);
});

test("summary reports median and spread", () => {
  const s = summarize([10, 12, 11, 30, 9]);
  assert.equal(s.median, 11);
  assert.equal(s.min, 9);
  assert.equal(s.max, 30);
  assert.equal(s.iqr, 2);
});

test("unpaired comparison is an exact Mann–Whitney test", () => {
  const a = summarize([100, 102, 98, 101, 99]);
  const far = compare(a, summarize([150, 152, 149, 151, 148]));
  assert.equal(far.verdict, "different");
  assert.ok(Math.abs(far.p - 2 / 252) < 1e-9);
  assert.equal(compare(a, summarize([101, 97, 103, 99, 100])).verdict, "not shown different");
});

test("paired comparison cannot reach p < 0.05 with five pairs", () => {
  const a = summarize([1, 2, 3, 4, 5]);
  const b = summarize([11, 12, 13, 14, 15]);
  assert.equal(compare(a, b, { paired: true }).p, 0.0625);
  const a8 = summarize([1, 2, 3, 4, 5, 6, 7, 8]);
  const b8 = summarize([11, 12, 13, 14, 15, 16, 17, 18]);
  assert.equal(compare(a8, b8, { paired: true }).p, 2 / 256);
});

test("Holm adjusts the smallest p by the family size", () => {
  assert.deepEqual(holm([0.01, 0.04, 0.03]), [0.03, 0.06, 0.06]);
});

test("block orders are balanced, shuffled and reproducible from the seed", () => {
  const orders = balancedOrders(10, ["a", "b"], prng(7));
  assert.equal(orders.filter(([first]) => first === "a").length, 5);
  assert.deepEqual(orders, balancedOrders(10, ["a", "b"], prng(7)));
  assert.notDeepEqual(
    orders.map((o) => o.join("")),
    ["ab", "ab", "ab", "ab", "ab", "ba", "ba", "ba", "ba", "ba"],
  );
  assert.equal(balancedOrders(11, ["a", "b"], prng(7)).length, 11);
});

test("typing trace separates full-resolution changes from thumbnail hits and preserves deadlines", () => {
  const frames = [frame(0, 10), { ...frame(30, 12), changedPx: 3 }, frame(160, 20), frame(460, 50)];
  const trace = typingTrace([10, 160, 310], frames);
  assert.deepEqual(trace.keys, [
    { post: 10, until: 160, shown: null, pixelChange: 30 },
    { post: 160, until: 310, shown: 160, pixelChange: null },
    { post: 310, until: 460, shown: null, pixelChange: null },
  ]);
  assert.equal(trace.frames[1].thumb, frames[1].thumb);
  assert.equal("pixels" in trace.frames[1], false);
});

test("a late frame in the next post window invalidates timing without hiding the miss", () => {
  const input = { text: "th", typed: true };
  const late = typingTrace([10, 158], [frame(0, 10), frame(231, 30), frame(247, 50)]);
  assert.equal(late.keys[1].shown, 231);
  const metrics = typingMetrics({ ...input, ...late });
  assert.equal(metrics.keysTimedOut, 1);
  assert.deepEqual(metrics.keyToFrameMs, []);
  const timely = typingTrace([10, 158], [frame(0, 10), frame(45, 30), frame(199, 50)]);
  assert.deepEqual(typingMetrics({ ...input, ...timely }).keyToFrameMs, [35, 41]);
  assert.deepEqual(typingMetrics({ ...input, ...timely, typed: false }).keyToFrameMs, []);
});
