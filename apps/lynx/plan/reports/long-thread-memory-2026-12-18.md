# Long-thread memory (issue #100, direction 1)

Opening a 100-turn / 200-message thread made Lynx grow by about 300 MB. Two causes, measured with agent-lynx heap snapshots, the V8 sampling heap profiler and `footprint`:

1. **Every row was rendered on both threads.** ReactLynx renders the full subtree of every `<list-item>`; `<list>` only creates native elements lazily. Opening the thread added 35,261 `BackgroundSnapshotInstance`s on the background thread and 34,205 `SnapshotInstance`s on the main thread, while about 20 rows were visible. Fixed here with `<list-item defer={{ unmountRecycled: true }}>` on a `custom-list-name="list-container"` list: a row's components mount when the list attaches the item and unmount when it is recycled, as upstream's LegendList does in Electron.
2. **Background-thread V8 keeps the garbage of opening a thread for 60–90 s.** Opening the thread allocated 140 MB on the background thread, 87 MB of it inside `parseMarkdown` for all 200 messages (`projectThreadTranscriptRows` parses every message so row heights can be estimated). V8 reclaimed it 60–90 s later; a forced GC reclaims 130–160 MB at once. Electron's renderer has 7–9 MB pending at the same moment. Not changed here; see [the runtime issue draft](#upstream-issue-draft) and the open decision below.

## Results

On #107 harness 2 (`5c791afb2`), with `main` and this change run alternately, one build after the other, for 3 rounds (`--runs 2` each, n = 6 per side; Mann–Whitney exact, Holm over the primaries):

|                                                   | Lynx `main` | Lynx this change | Δ, p               | Electron |
| ------------------------------------------------- | ----------- | ---------------- | ------------------ | -------- |
| Open long thread, transcript region complete (ms) | 1100        | **661**          | −438, Holm 0.009   | 270–275  |
| Long thread open, after GC (MB)                   | 576         | **483**          | −93, Holm 0.009    | 440      |
| ↳ JS heaps / malloc after GC (MB)                 | 123 / 292   | 93 / 232         | −30 / −60, p 0.002 | 87 / 4   |
| Idle, 11-message thread, after GC (MB)            | 342         | **302**          | −40, Holm 0.016    | 451      |
| Scroll: display slots without a frame, per 1000   | 342         | 370              | +27, p 0.18        |          |

With the long thread open Lynx stays about 43 MB above Electron after GC, nearly all native `malloc`. Run as two separate batches an hour apart (n = 10), scroll misses were 333 → 379 (Holm p = 0.0004); the scroll cost is followed up separately. Lynx memory can step by about 50 MB between batches with no code change (#107's A/A run), which is why these numbers come from alternating builds.

The harness 1 table below is superseded: its "below Electron" result does not reproduce on harness 2, and the two harnesses are not comparable.

Harness 1: `bun run perf:compare --scenarios idle,open --runs 5` from #107's harness (commit `7a65eabcf`), `main` against this change, one machine, same backend and fixture. Medians of 5 runs; every Lynx change below is significant (Mann–Whitney p = 0.012) unless marked. MB is physical footprint; Lynx is one process, Electron is four. "After GC" is the same footprint after `HeapProfiler.collectGarbage` on every JS heap. Full report: [perf-compare-report.md](long-thread-memory-2026-12-18/perf-compare-report.md).

|                                              | Lynx `main` | Lynx this change | Electron |
| -------------------------------------------- | ----------- | ---------------- | -------- |
| Long thread open (MB)                        | 552         | **391**          | 481      |
| Long thread open, after GC (MB)              | 498         | **343**          | 480      |
| ↳ JS heaps at open / after GC (MB)           | 180 / 122   | 118 / 76         | 85 / 85  |
| ↳ malloc at open (MB)                        | 289         | 230              | 4        |
| ↳ graphics at open (MB)                      | 76          | 28 (p = 0.144)   | 218      |
| Idle, 11-message thread (MB)                 | 384         | 337              | 554      |
| Idle, after GC (MB)                          | 346         | 301              | 485      |
| Open long thread: visually complete (ms)     | 942         | 633              | 172      |
| Open long thread: first visual response (ms) | 52          | 63 (p = 0.095)   | 80       |

On harness 1, Lynx with the long thread open read 90 MB below Electron (137 MB after GC); harness 2 does not reproduce that.

Earlier investigation runs with `apps/lynx/scripts/perf/runtime.mjs` (3 runs each, ranges) agree: long thread open 648–682 → 552–632 MB, after GC 493–521 → 413–454 MB, idle 387–400 → 346–361 MB.

Heap snapshots, idle → long thread open (seeded before Lynx starts, one run each):

|                                        | `main`   | this change |
| -------------------------------------- | -------- | ----------- |
| Background JS live delta               | +32.7 MB | +4.8 MB     |
| Main-thread JS live delta              | +10.4 MB | +0.45 MB    |
| Background snapshot instances at open  | 35,261   | 1,455       |
| Main-thread snapshot instances at open | 34,205   | 1,238       |

Scrolling, from the `runtime.mjs` runs (10 swipes up, 10 down at 60 Hz; rAF-based, which overcounts drops — a retest on #107's frame capture is pending):

|                               | Lynx `main` | Lynx this change | Electron  |
| ----------------------------- | ----------- | ---------------- | --------- |
| Mean frame rate               | 59.6–59.8   | 57.0–59.2        | 58.1–60   |
| Longest frame                 | 47–51 ms    | 49–61 ms         | 18–149 ms |
| Dropped frames (of about 500) | 3–4         | 8–28             | 0–21      |

A row that enters the viewport now renders on the background thread first, so scrolling drops a few more frames. `preload-buffer-count={2}` (with `list-type="single"`) was tried and rejected: idle went back to 389–401 MB and the longest frame rose to 64–78 ms.

The +300 MB in #100 mixes two things: the thread was seeded while Lynx was running (V8 garbage from 100 streamed turns), and the open itself. Seeded before Lynx starts, the open alone was +112 MB on `main` (397 → 509) and +77 MB with this change (342 → 419).

## Verified on Native

Through agent-lynx and Owl Computer Use, in the background: the long thread opens at its tail; a fast wheel scroll to rows 82–97 shows rows rendered without blank items; the jump-to-latest button returns to the tail; the message trail jumps to message 2 (never rendered before); a new turn arriving while pinned is followed. Lynx unit tests: 1834/1834.

Web keeps eager rows: web-core's `x-list` inserts an item only when `componentAtIndex` returns synchronously, and a deferred item returns a promise.

## Open decision

Parsing Markdown only for mounted rows would remove most of the 140 MB churn on open, but row height estimates would fall back to the line-count estimate for rows never shown, so scroll positions in long threads would be less stable. Decided (50515-1): keep the up-front parse. Moving the parse to idle slices did not change open time, so it is not on the open's critical path, and the garbage it leaves is the runtime's to collect.

## Native malloc attribution

Electron reports 4 MB of malloc because Chromium allocates through PartitionAlloc, which `footprint` counts under other categories, so Lynx's malloc has no Electron counterpart to subtract. The table below is one Lynx process on this change, launched with `MallocStackLogging=lite`, read after two full GCs. Its idle total (203 MiB of dirty malloc) matches the harness's 198 MiB measured without stack logging. Block sizes and counts are exact (`heap`, `vmmap`). The framework is stripped, so stack frames resolve to the nearest exported symbol, and the per-subsystem split of native objects is approximate.

| MiB of dirty malloc                                                                                                       | idle      | long thread open | Δ         | Grows with                                                    |
| ------------------------------------------------------------------------------------------------------------------------- | --------- | ---------------- | --------- | ------------------------------------------------------------- |
| `main.lynx.bundle` held 4 times (4 × 8.8 MiB): two blocks from the file read, two from `LynxResourceLoader::LoadResource` | 35.3      | 35.3             | 0         | bundle size                                                   |
| JS sources extracted from the bundle: `background.js` (4.1) and `main-thread.js` (3.7)                                    | 7.9       | 7.9              | 0         | bundle size                                                   |
| PrimJS main-thread heap (`lepus` allocator, 553k blocks of ~80 B)                                                         | 43.6      | 44.6             | +1.0      | main-thread code size                                         |
| `SFNS.ttf` copied whole into one malloc block                                                                             | 0         | 7.5              | +7.5      | each font face loaded                                         |
| Native objects (element, layout, text, Clay, skity)                                                                       | 26.3      | 49.9             | +23.6     | content shown: elements +7, Clay +6, text layout +6, skity +2 |
| Other (ColorSync 6.4, fml task queues, skity recording, system frameworks)                                                | 24.0      | 31.0             | +7.0      | mostly fixed                                                  |
| Freed but still dirty (fragmentation) after the 608 MiB startup peak                                                      | 65.5      | 71.0             | +5.5      | startup peak                                                  |
| **Total**                                                                                                                 | **202.6** | **247.2**        | **+44.6** |                                                               |

- Varies with usage: the +45 MiB when the long thread opens, of which about 24 MiB is native objects for the rows on screen. This change already cut the open's malloc delta from +81 to +34 MiB on the harness by deferring offscreen rows.
- Scales with the app's code, not with usage: 87 MiB (bundle copies, extracted sources, and the PrimJS heap). The main-thread script is 3.9 MB minified because ReactLynx compiles everything the screens import for the main thread as well. That is 26.5 MB before minification: `effect` 4.7 MB, `packages/shared` 2.5 MB, `packages/contracts` 1.7 MB, and store, RPC and test code. Each MB of minified main-thread code costs about 11 MiB of PrimJS heap, plus 1 MiB of extracted source and 4 MiB of bundle copies.
- Lynxtron fixed cost: the four bundle copies, the retained sources, the whole-file font copy, and the 65 MiB of freed pages. These are in the upstream draft below.

### After #110 and #114

The main-thread pruning in #110 already removed most of the code-size cost. Same method, one sample on #114 (d46c997d6):

|                                | This change | #114      |
| ------------------------------ | ----------- | --------- |
| `main-thread.js`, minified     | 3.9 MB      | 0.84 MB   |
| `main.lynx.bundle`             | 9.24 MB     | 6.16 MB   |
| PrimJS heap, idle              | 43.6 MiB    | 4.9 MiB   |
| Dirty malloc, idle             | 202.6 MiB   | 134.2 MiB |
| Dirty malloc, long thread open | 247.2 MiB   | 206.7 MiB |

- The remaining main-thread code is snapshot definitions (1.58 MB unminified), `effect` (1.45 MB), and the ReactLynx runtime (0.41 MB). `effect` arrives only through `appSettingsStorageProjection` → `providerMetadata` → the Schema definitions in `contracts/model.ts`. Stubbing `providerMetadata` for the main thread removes `effect` entirely but saves only 93 KB of minified code (about 1 MiB of heap). Decided (50515-6): not worth a main-thread alias to maintain.
- Lazy-loading six secondary routes (tried in #110's session) cut the bundle from 6.16 to 5.30 MB. Startup did not improve; it got slower. Memory would drop by only 3–4 MiB. Not pursued.
- On #114, opening the long thread grows the PrimJS heap from 4.9 to 29.5 MiB, which this change does not do (+1 MiB). It is probably main-thread snapshot instances or garbage the single sample cannot tell apart from them. Either way it does not depend on code size.
- On #114, `SFNS.ttf` is held three times (3 × 7.5 MiB), versus once here.

## Upstream issue draft

**Lynxtron: background-thread V8 keeps transient garbage for 60–90 s (no timely idle GC / memory reducer)**

- Lynxtron 0.0.34, ReactLynx 0.130, macOS 27.2, Apple silicon.
- A burst of short-lived allocations on the background thread (here 140 MB while opening a long list) leaves V8's regions (VM tag 255, `App-Specific Tag 16` in `footprint`) at their peak: 112 MB for at least 60 s, then 63 MB between 60 and 90 s. `HeapProfiler.collectGarbage` over the DevTool reclaims the same memory immediately, so it is garbage, not live data.
- In Chromium the same app logic leaves 7–9 MB pending in the renderer, which receives idle-time GC and memory-reducer tasks.
- Expected: the background-thread isolate's platform runs V8's delayed and idle tasks (memory reducer) promptly when the thread is idle, and forwards system memory-pressure notifications (`Isolate::MemoryPressureNotification`).
- Also missing: `Memory.getAllMemoryUsage` is not implemented in this runtime (`'Memory.getAllMemoryUsage' wasn't found`), so the agent-lynx memory breakdown by elements, views and runtimes is unavailable on Lynxtron.

**Lynxtron: native malloc holds the template bundle four times, whole font files, and freed startup pages**

- Same setup as above; `MallocStackLogging=lite`, `heap -addresses all`, and `malloc_history <pid> <address>` on one window that loads a 9.24 MB `main.lynx.bundle` with `loadFile`.
- The bundle is resident four times in malloc (4 blocks of exactly 9,240,576 bytes): two through the file read path, two through `LynxResourceLoader::LoadResource`. Its background and main-thread JS sources stay resident after compilation (blocks the size of `background.js` and `main-thread.js`). Together that is 43 MiB for a 9 MB bundle.
- System fonts are read whole into malloc: one 7,880,704-byte block, the size of `/System/Library/Fonts/SFNS.ttf`, appears when that face is first used. CoreText would map the file instead.
- After startup (608 MiB footprint peak), 65 MiB of malloc pages are free but dirty (33% of malloc), and they stay until the system is under memory pressure.
- Expected: one shared copy of the template, sources released once compiled, fonts mapped rather than copied, and `malloc_zone_pressure_relief` (or equivalent) once the first screen is up.

## Reproduce

With #107's harness (`apps/lynx/scripts/perf/README.md` there lists the builds it needs):

```bash
bun run perf:compare --scenarios idle,open --runs 5
bun run perf:compare --scenarios idle,open --runs 5 --label this-change --compare-to .synara-desktop-comparison/perf/results/<main run>/result.json
```
