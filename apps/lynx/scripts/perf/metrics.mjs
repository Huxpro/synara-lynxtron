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

export function typingTrace(posts, frames) {
  const keys = posts.map((post, i) => {
    const until = posts[i + 1] ?? post + 150;
    const change = firstChange(frames, post, { tolerance: 0, threshold: 4 });
    const shown = change !== null && change < until ? change : null;
    const pixelChange =
      frames.find((f) => f.t >= post && f.t < until && f.changedPx > 0)?.t ?? null;
    return { post, until, shown, pixelChange };
  });
  return {
    keys,
    frames: frames.map(({ t, arrived, changedPx, thumb }) => ({ t, arrived, changedPx, thumb })),
  };
}

export function typingMetrics({ text, typed, keys }) {
  const keysTimedOut = keys.filter(({ shown }) => shown === null).length;
  // After a timeout the next change can still be the previous glyph.
  const valid = typed && keys.length === text.length && keysTimedOut === 0;
  return {
    typed,
    keys: keys.length,
    keysTimedOut,
    keyToFrameMs: valid ? keys.map(({ post, shown }) => shown - post) : [],
  };
}

/**
 * Frame pacing over the periods in which input was moving content (`windows`, from the first to the
 * last event that carried a delta). Each window is cut into display slots; a slot with no presented
 * frame is missed. Gaps include the stretch from the window start to its first frame and from its last
 * frame to the window end, so a renderer that stalls at a window's edge is not excused, and a window
 * with no frame at all counts every slot as missed.
 */
export function pacing(frames, windows, vsyncMs) {
  const times = frames.map((f) => f.t).sort((a, b) => a - b);
  const gaps = [];
  let slots = 0;
  let presented = 0;
  for (const { start, end } of windows) {
    const windowSlots = Math.max(1, Math.round((end - start) / vsyncMs));
    const inside = times.filter((t) => t >= start && t <= end);
    slots += windowSlots;
    presented += Math.min(windowSlots, inside.length);
    const edges = [start, ...inside, end];
    for (let i = 1; i < edges.length; i += 1) gaps.push(edges[i] - edges[i - 1]);
  }
  const sorted = [...gaps].sort((a, b) => a - b);
  const at = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  return {
    slots,
    presented,
    presentedShare: presented / Math.max(1, slots),
    missedSlots: slots - presented,
    missedPer1000: ((slots - presented) / Math.max(1, slots)) * 1000,
    p95Ms: at(0.95),
    p99Ms: at(0.99),
    maxMs: sorted.at(-1),
    over50Ms: gaps.filter((v) => v > 50).length,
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
    median,
    min: sorted[0],
    max: sorted.at(-1),
    p25: quantile(0.25),
    p75: quantile(0.75),
    iqr,
    noisePct: median ? (iqr / Math.abs(median)) * 100 : null,
    samples: list,
  };
}

/**
 * Exact tests, so small N is not over-stated. Paired (same run index on both sides, as in one session
 * or one alternating cold-start round): two-sided sign-flip permutation on the mean difference; with
 * n pairs the smallest attainable p is 2 / 2^n (0.0625 at n = 5, 0.0078 at n = 8). Unpaired (two
 * benchmark runs): exact two-sided Mann–Whitney U.
 */
export function compare(a, b, { paired = false } = {}) {
  const x = (a?.samples ?? []).filter(Number.isFinite);
  const y = (b?.samples ?? []).filter(Number.isFinite);
  if (x.length < 2 || y.length < 2)
    return { verdict: "too few samples", n: Math.min(x.length, y.length) };
  const delta = b.median - a.median;
  const deltaPct = a.median ? ((b.median - a.median) / Math.abs(a.median)) * 100 : null;
  let p;
  let test;
  if (paired && x.length === y.length) {
    const d = y.map((v, i) => v - x[i]);
    const observed = Math.abs(d.reduce((s, v) => s + v, 0));
    let extreme = 0;
    const total = 2 ** d.length;
    for (let mask = 0; mask < total; mask += 1) {
      let sum = 0;
      for (let i = 0; i < d.length; i += 1) sum += mask & (1 << i) ? -d[i] : d[i];
      if (Math.abs(sum) >= observed - 1e-9) extreme += 1;
    }
    p = extreme / total;
    test = "paired sign-flip";
    const sorted = [...d].sort((m, n) => m - n);
    return {
      delta,
      deltaPct,
      p,
      test,
      n: d.length,
      diffMin: sorted[0],
      diffMax: sorted.at(-1),
      ...verdictOf(p),
    };
  }
  p = exactMannWhitney(x, y);
  test = "Mann–Whitney (exact)";
  return { delta, deltaPct, p, test, n: Math.min(x.length, y.length), ...verdictOf(p) };
}

const verdictOf = (p) => ({ verdict: p < 0.05 ? "different" : "not shown different" });

function exactMannWhitney(x, y) {
  const all = [...x.map((v) => [v, 0]), ...y.map((v) => [v, 1])].sort((p, q) => p[0] - q[0]);
  const ranks = new Array(all.length);
  for (let i = 0; i < all.length; ) {
    let j = i;
    while (j + 1 < all.length && all[j + 1][0] === all[i][0]) j += 1;
    for (let k = i; k <= j; k += 1) ranks[k] = (i + j) / 2 + 1;
    i = j + 1;
  }
  const observed = all.reduce((s, item, i) => (item[1] === 0 ? s + ranks[i] : s), 0);
  const mean = (x.length * (all.length + 1)) / 2;
  // Enumerate every assignment of the (tied) ranks to the first group.
  let extreme = 0;
  let total = 0;
  const choose = (start, left, sum) => {
    if (left === 0) {
      total += 1;
      if (Math.abs(sum - mean) >= Math.abs(observed - mean) - 1e-9) extreme += 1;
      return;
    }
    for (let i = start; i <= ranks.length - left; i += 1) choose(i + 1, left - 1, sum + ranks[i]);
  };
  choose(0, x.length, 0);
  return extreme / total;
}

/** Holm–Bonferroni over a family of p-values; returns adjusted p in the input order. */
export function holm(ps) {
  const order = ps.map((p, i) => [p, i]).sort((a, b) => a[0] - b[0]);
  const adjusted = new Array(ps.length);
  let running = 0;
  order.forEach(([p, i], rank) => {
    running = Math.max(running, Math.min(1, p * (ps.length - rank)));
    adjusted[i] = running;
  });
  return adjusted;
}

/** Deterministic PRNG (mulberry32), so the block orders are reproducible from the recorded seed. */
export function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** n block orders, half AB and half BA (the odd one out by coin), in random sequence. */
export function balancedOrders(n, [a, b], random) {
  const flags = Array.from({ length: n }, (_, i) =>
    i < Math.floor(n / 2) ? true : i < 2 * Math.floor(n / 2) ? false : random() < 0.5,
  );
  for (let i = flags.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [flags[i], flags[j]] = [flags[j], flags[i]];
  }
  return flags.map((ab) => (ab ? [a, b] : [b, a]));
}
