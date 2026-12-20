// Pure analysis of perf-probe captures and repeated samples. Every frame metric here is computed from
// what WindowServer composited for the window, so it means the same thing for Electron and Lynx.

export const thumb = (frame) => frame.pixels ?? (frame.pixels = Buffer.from(frame.thumb, "base64"));

/** Share of thumbnail pixels whose grey level moved by more than `threshold` (0–255). */
export function changedShare(a, b, threshold = 10) {
  const x = thumb(a);
  const y = thumb(b);
  let changed = 0;
  for (let i = 0; i < x.length; i += 1) if (Math.abs(x[i] - y[i]) > threshold) changed += 1;
  return changed / x.length;
}

export const isBlank = (frame) => {
  const pixels = thumb(frame);
  let min = 255;
  let max = 0;
  for (const value of pixels) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return max - min < 24;
};

/**
 * Visually complete: the first frame after which the window stays within `tolerance` of its final
 * frame. Small animated regions (a spinner, a blinking caret) stay below the tolerance.
 */
export function visuallyComplete(frames, { tolerance = 0.01, since = -Infinity } = {}) {
  const list = frames.filter((f) => f.t >= since && f.thumb);
  if (!list.length) return null;
  const final = list.at(-1);
  let index = list.length - 1;
  while (index > 0 && changedShare(list[index - 1], final) <= tolerance) index -= 1;
  return { t: list[index].t, index, frames: list.length };
}

/** First frame after `since` that differs from the last frame before it by more than `tolerance`. */
export function firstChange(frames, since, { tolerance = 0.002, threshold = 10 } = {}) {
  const before = frames.filter((f) => f.t < since && f.thumb).at(-1);
  for (const frame of frames) {
    if (frame.t < since || !frame.thumb) continue;
    if (!before || changedShare(before, frame, threshold) > tolerance) return frame.t;
  }
  return null;
}

/**
 * Frame pacing inside active windows (input or streaming in progress). A presented frame closes an
 * interval; an interval of k vsyncs means k − 1 frames were not presented.
 */
export function pacing(frames, windows, vsyncMs) {
  const times = frames.map((f) => f.t).sort((a, b) => a - b);
  const intervals = [];
  let expected = 0;
  for (const { start, end } of windows) {
    expected += (end - start) / vsyncMs;
    const inside = times.filter((t) => t >= start && t <= end);
    for (let i = 1; i < inside.length; i += 1) intervals.push(inside[i] - inside[i - 1]);
  }
  if (!intervals.length) return { frames: 0, expectedFrames: Math.round(expected) };
  const sorted = [...intervals].sort((a, b) => a - b);
  const at = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  const missed = intervals.reduce((a, v) => a + Math.max(0, Math.round(v / vsyncMs) - 1), 0);
  return {
    frames: intervals.length + windows.length,
    expectedFrames: Math.round(expected),
    presentedShare: round((intervals.length + windows.length) / Math.max(1, expected), 3),
    missedFrames: missed,
    missedPer1000: round((missed / Math.max(1, missed + intervals.length)) * 1000, 1),
    p50Ms: round(at(0.5), 1),
    p95Ms: round(at(0.95), 1),
    p99Ms: round(at(0.99), 1),
    maxMs: round(sorted.at(-1), 1),
    over2Vsync: intervals.filter((v) => v > vsyncMs * 2.5).length,
    over50Ms: intervals.filter((v) => v > 50).length,
  };
}

export const round = (value, digits = 0) =>
  value === null || value === undefined || Number.isNaN(value)
    ? null
    : Math.round(value * 10 ** digits) / 10 ** digits;

/** Median and spread of repeated samples; `noise` is the interquartile range over the median. */
export function summarize(values) {
  const list = values.filter((v) => typeof v === "number" && Number.isFinite(v));
  if (!list.length) return { n: 0 };
  const sorted = [...list].sort((a, b) => a - b);
  const quantile = (p) => {
    const position = (sorted.length - 1) * p;
    const low = Math.floor(position);
    const high = Math.ceil(position);
    return sorted[low] + (sorted[high] - sorted[low]) * (position - low);
  };
  const median = quantile(0.5);
  const iqr = quantile(0.75) - quantile(0.25);
  return {
    n: sorted.length,
    median: round(median, 1),
    min: round(sorted[0], 1),
    max: round(sorted.at(-1), 1),
    p25: round(quantile(0.25), 1),
    p75: round(quantile(0.75), 1),
    iqr: round(iqr, 1),
    noisePct: median ? round((iqr / Math.abs(median)) * 100, 1) : null,
    samples: list.map((v) => round(v, 1)),
  };
}

/**
 * Whether two sample sets differ beyond their own noise: Mann–Whitney U with a normal approximation
 * (two-sided), reported with the shift in medians. With five samples per side the smallest
 * attainable p is about 0.008, so p < 0.05 needs nearly separated sets.
 */
export function compare(a, b) {
  const x = (a?.samples ?? []).filter(Number.isFinite);
  const y = (b?.samples ?? []).filter(Number.isFinite);
  if (x.length < 2 || y.length < 2) return { verdict: "too few samples" };
  const all = [...x.map((v) => [v, 0]), ...y.map((v) => [v, 1])].sort((p, q) => p[0] - q[0]);
  const ranks = new Array(all.length);
  for (let i = 0; i < all.length; ) {
    let j = i;
    while (j + 1 < all.length && all[j + 1][0] === all[i][0]) j += 1;
    for (let k = i; k <= j; k += 1) ranks[k] = (i + j) / 2 + 1;
    i = j + 1;
  }
  const rankSumX = all.reduce((sum, item, i) => (item[1] === 0 ? sum + ranks[i] : sum), 0);
  const u = rankSumX - (x.length * (x.length + 1)) / 2;
  const mean = (x.length * y.length) / 2;
  const sd = Math.sqrt((x.length * y.length * (x.length + y.length + 1)) / 12);
  const z = sd ? (Math.abs(u - mean) - 0.5) / sd : 0;
  const p = Math.min(1, 2 * (1 - normalCdf(Math.max(0, z))));
  const delta = round(b.median - a.median, 1);
  const deltaPct = a.median ? round(((b.median - a.median) / Math.abs(a.median)) * 100, 1) : null;
  return {
    delta,
    deltaPct,
    p: round(p, 3),
    verdict: p < 0.05 ? "real" : "within noise",
  };
}

function normalCdf(z) {
  // Abramowitz–Stegun 7.1.26
  const t = 1 / (1 + 0.3275911 * (z / Math.SQRT2));
  const erf =
    1 -
    t *
      (0.254829592 +
        t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) *
      Math.exp(-(z * z) / 2);
  return 0.5 * (1 + erf);
}
