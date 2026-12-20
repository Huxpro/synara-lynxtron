import assert from "node:assert/strict";
import { test } from "node:test";

import { compare, firstChange, pacing, summarize, visuallyComplete } from "./metrics.mjs";

const frame = (t, value, size = 64 * 40) => ({
  t,
  thumb: Buffer.alloc(size, value).toString("base64"),
});

test("pacing counts frames a 60 Hz display did not get", () => {
  const vsync = 1000 / 60;
  const times = [0, 1, 2, 3, 5, 6, 7].map((i) => i * vsync);
  const p = pacing(
    times.map((t) => ({ t })),
    [{ start: 0, end: 7 * vsync }],
    vsync,
  );
  assert.equal(p.missedFrames, 1);
  assert.equal(p.maxMs, 33.3);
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

test("compare separates shifted sets and not overlapping ones", () => {
  const a = summarize([100, 102, 98, 101, 99]);
  assert.equal(compare(a, summarize([150, 152, 149, 151, 148])).verdict, "real");
  assert.equal(compare(a, summarize([101, 97, 103, 99, 100])).verdict, "within noise");
});
