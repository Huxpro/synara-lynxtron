# Lynx vs Electron on macOS, December 18–19, 2026

Lynx leads on relaunch, both memory readings and the first detected transcript change after a streamed reply. Electron leads on opening a long thread, scroll pacing, scroll onset and typing. The largest remaining delay is **opening the long thread** (+283 ms paired median). The streaming result is sensitive to polling and four slow Electron observations.

## Eight primary outcomes

Medians, lower is better. Read across **within a pair**. The first two columns compare hosts. The next two compare Lynx builds in separate interleaved blocks. The integrated build appears twice because machine state changes between batches. Main cannot launch its own backend.

| Metric                                         | Electron | Integrated Lynx | Lynx main | Integrated Lynx (build pair) | Integrated verdict vs Electron / vs main |
| ---------------------------------------------- | -------: | --------------: | --------: | ---------------------------: | ---------------------------------------- |
| Spawn to visually complete (ms)                |    1,070 |             919 |     1,268 |                          780 | Faster / faster¹                         |
| Idle, 11 messages, after GC (MB)               |      452 |             240 |       340 |                          232 | Lower / lower                            |
| Open 100 turns to settled transcript (ms)      |      272 |             554 |     1,016 |                          590 | Slower / faster                          |
| Long thread open, after GC (MB)                |      444 |             350 |       577 |                          433 | Lower / lower                            |
| Scroll slots without a counted frame per 1,000 |      189 |             320 |       328 |                          315 | Worse / inconclusive                     |
| Scroll input to first changed frame (ms)       |     40.6 |            51.0 |      48.9 |                         51.0 | Slower / inconclusive                    |
| Backend reply to transcript change (ms)        |     11.2 |            6.74 |      11.2 |                         10.5 | Faster / inconclusive                    |
| Typing, median key to changed frame (ms)       |     23.1 |            33.0 |      32.1 |                         32.6 | Slower / inconclusive                    |

¹ Both integrated columns use the **same 189-file build** (SHA-256 `4928435970adb2b94b710bd0432fb14773fae3a10970a14491836d53440bc4d9`). Each host starts a new server in the first pair. Both Lynx builds attach to a warm server in the second. Comparing 1,268 directly to 919 would mix experiments.

All three runs finished without session failures. All host primaries have ten pairs. The build comparison has ten pairs except for open memory (eight pairs because two main footprints were unreadable after GC). Cells use each side's valid samples. Tests use matched runs only.

Exact two-sided sign flips on mean paired differences, Holm across eight primaries per comparison at 5%. We recomputed Holm across independent startup and the seven shared-backend host outcomes. Adjusted p = .0273 for startup, .0176 for scroll onset, .0371 for streaming and .0156 for the other five. For builds, adjusted p = .0156 for startup, idle and open time, .0391 for open memory, .156 for missed slots, .896 for typing and .934 for onset and streaming. Inconclusive leaves room for a difference.

## What changed since [the baseline](https://github.com/Huxpro/synara-lynxtron-archive/issues/100)

- **Startup** moved from an apparent tie with asymmetric backend work to a Lynx lead in eight of ten independent pairs (paired median 141 ms earlier, range 321 ms earlier to 119 ms later). Medians to window were 353 vs 320 ms and to HTTP listen 684 vs 616 ms. Work overlaps, so these exploratory intervals cannot be added. Both hosts started more slowly than in the previous batch (861 vs 769 ms). Only comparisons within a batch support a verdict.
- **Memory** still favors Lynx at idle. The old long-thread deficit reversed in this host sample, even before forced GC (466 vs 375 MB). The same integrated build measured 350 and 433 MB after GC in the two batches. Most of that shift tracks the malloc category (131.5 vs 212 MB), while JS heaps (68 vs 72) and graphics (133.5 vs 134) stayed close. The cause is unknown. Avoid projecting a fixed memory saving from this machine.
- **Scroll pacing** still favors Electron. The old 120 Hz main-thread callbacks with wheel vs touch cannot estimate presented frames. Here both apps receive the same wheel input. An empty slot can reflect unchanged pixels, coalescing or capture loss.
- **Size** remains directionally consistent (runtime bundles 281 vs 62.9 MiB, one reading). Installed size remains unknown. The old open timings included different probes. Typing and streaming had no baseline.

## What the build comparison supports

[Build comparison #122](https://github.com/Huxpro/synara-lynxtron-archive/pull/122) estimates the combined change. The deltas below are medians of paired differences. Individual mechanisms have separate evidence and their contributions cannot be added.

| Change                                                                                                   | Evidence                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| #110 prunes first-frame work and #114 overlaps appearance, transport and storage hydration               | Warm-server startup −485 ms. The main-thread script shrank from 3.9 to 0.84 MB in the [memory investigation](https://github.com/Huxpro/synara-lynxtron-archive/blob/54171698970f06ed5b338c78c7b6853364a904e5/apps/lynx/plan/reports/long-thread-memory-2026-12-18.md). Smaller code also reduces fixed memory.                             |
| #116 defers mounting list rows until attachment and unmounts recycled rows                               | Idle −100.5 MB, open −156.5 MB and open time −425 ms across the combined build including #127. Previously about 35k background and 34k main-thread snapshot instances were added despite only ~20 visible rows. #116 alone saved 93 MB on open in its alternating experiment. No detectable scroll gain or regression in the combined run. |
| #118 restores smooth streamed reveal                                                                     | No detectable first reply change vs main. Exploratory transcript changes rose from 10.1 to 19.5/s with post-completion motion of 187 vs 199 ms. The host pair showed 19.1 vs 19.5/s and 149 vs 201 ms. Animation can generate changes between deltas.                                                                                      |
| #123 launches the same Node server from Lynxtron                                                         | Enables independent startup with #124. Its incremental cost cannot be estimated by subtracting the separate warm and independent batches.                                                                                                                                                                                                  |
| [#127](https://github.com/Huxpro/synara-lynxtron-archive/pull/127) mounts only the focused trail preview | In ten paired blocks against #116 alone, open improved in all ten (555 → 495 ms, paired median −70.8 ms, Holm p = .00781). Missed slots (323 → 308 per thousand), onset (51 → 50.5 ms) and open memory (495 → 504 MB) were inconclusive. These are the isolated estimates for #127.                                                        |

### Historical startup diagnostic for the 798 ms build

[The #123 investigation](https://github.com/Huxpro/synara-lynxtron-archive/pull/123) applies only to the earlier `dadc400dc2f7f44e` snapshot. The **919 ms** result above has no equivalent stage breakdown.

In ten cached launches with the same Node 24.22.3, server entry `643977ba62f7` and seed, an empty host without a renderer built a hidden window at 155.5 ms, reached HTTP listen at 467 ms and received the RPC-ready signal at 487 ms. Window creation overlapped server startup. The 311 ms difference from 798 ms measures distance from this control. It cannot establish how much time the app could save.

A separate ten-launch instrumented batch reached RPC readiness at 523.5 ms, delivered the first thread snapshot at 622.5 ms, recorded a change of at least 0.5 percentage points in distance to the final frame at 688 ms and settled at 761.8 ms. The visual change alone cannot identify first text. Differences of cumulative medians give 99 ms to snapshot and 139.3 ms more to settle. Both intervals mix application and runtime work. The 36.5 ms between the control and instrumented RPC marks includes batch effects. The remaining 36.2 ms to the original result is unassigned.

The host acknowledged renderer readiness before server IPC in all ten runs. Forcing child launch before window construction gave 767 vs 759 ms across ten pairs (paired median −12.5 ms, p = .881). The experiment used a temporary adapter combining independent backends with build comparison, which stock #124 disallows. The team discarded the scheduling change. The measurements leave the runtime limit unknown.

## Remaining delays and where to look

- **Open, app and runtime.** The first transcript change was 92.3 vs 115 ms. In separate instrumented #116 trials, removing the entire navigation trail eliminated 100 hidden previews and 1,100 event bindings. The dominant main-thread patch fell from 137 to 22 ms and from 146 to 29 ms on repeat. The synchronous flush inside it fell from 48 to 3 and 54 to 5 ms. Substituting template rows while keeping the trail still cost 138 ms. #127 keeps the ticks and handlers, so the full ablation overstates its saving. Earlier estimates of 214 ms in `updateMainThread` and 175 ms outside JS cannot be added as distinct costs. Native work can run inside the flush, and subsequent waits include scheduling and presentation.
- **Scroll pacing.** At 60 Hz, separate 24-swipe bare-list probes measured 212 missed slots per thousand for text, 226 for prebuilt 185–186-node rows modeled on the app, and 213 for deferred versions of those rows. These diagnostics include onset and differ from the 40-swipe primary in viewport, content and capture region. On eager main, suppressing background patches after settling changed 319 to 309 in two fixed-order 16-gesture passes, each with 12 interior gaps over 25 ms. This disables UI updates and leaves background execution, recycling, event dispatch and presentation active. Substantial gaps persist without patch application. Neither the controls nor the earlier 184 → 131 element reduction isolate native layout or prove a runtime ceiling.
- **Scroll onset and fling.** After 700 ms quiet, the median paired onset difference was +11.8 ms (−7.14 to +12.6 ms). In another deferred-list probe, eight of 16 gestures had no patch or flush start between input and first movement. After the last delta the host comparison showed 39 vs 512 ms of motion. Bare Clay lists enter inertial state and travel ~330 px over ~450 ms without OS momentum events. This tail is excluded from active pacing and cannot explain isolated onset.
- **Typing, runtime and measurement.** A bare textarea without handlers gave 19.7 vs 32.1 ms across eight pairs. Removing keydown handling or deferring input work did not close the gap. This points to the desktop input-to-presentation path. The exact stage is unknown.
- **Streaming.** Four Electron observations were 98–113 ms, the other six below 13 ms. The roughly 4.5 ms difference between medians is smaller than the 20 ms backend polling interval. The detector observes changed pixels and can include unrelated layout. The previous host batch did not resolve a difference, so treat this as a result for this workload only.

### App-side ablations after #127

**Keep full Markdown parsing and the existing height estimates.** After #127, none of the tested changes intended to preserve behavior demonstrated a further significant gain. These results leave the runtime limit unknown.

#### Instrumented diagnostics

Ten rounds used 120 fresh Lynx profiles on the same 100-turn seed. Each round ran the #116 + #127 control (`357001c84`) in positions 1 and 7 and shuffled ten variants across the remaining positions. We subtracted each variant from the mean of that round's two controls and took the median of the ten paired differences. Positive values indicate savings. The variants overlap, so their savings cannot be added.

The control medians were **610.5 ms to open** and **97.5 ms for the largest patch**. Open measures the last change of at least 50 pixels in a fixed transcript region (x 604, y 60, 536 × 590) within 1,450 ms of the click. The largest patch measures the longest `rLynxChange` starting in the first 1,100 ms, including synchronous flush. Instrumentation and omitted content can change the last visible update. Compare these numbers only within this diagnostic.

| Variant                                                  | Open saved (ms) | Largest patch saved (ms) | Holm p, open | Holm p, patch |
| -------------------------------------------------------- | --------------: | -----------------------: | -----------: | ------------: |
| Remove the entire message trail                          |           120.5 |                    68.25 |      0.01953 |       0.01953 |
| Disable generic tick interactions                        |           115.5 |                    52.75 |      0.09375 |       0.01953 |
| Parse only the last six messages                         |              82 |                       -4 |      0.03516 |        0.6328 |
| Remove the collapsed EnvironmentPanel                    |              58 |                    17.25 |       0.4219 |          0.25 |
| Replace the composer and dock with a spacer              |              46 |                      5.5 |       0.2324 |        0.3828 |
| Replace the header and actions with a spacer             |            45.5 |                        7 |       0.8594 |        0.3828 |
| Remove user and assistant footers                        |           40.75 |                     1.75 |       0.8594 |        0.9727 |
| Remove ThreadRightDocks                                  |              38 |                      7.5 |       0.8594 |        0.3828 |
| Disable a subset of message handlers                     |            26.5 |                        1 |       0.8594 |             1 |
| Freeze sidebar parent props, keeping store subscriptions |              18 |                        3 |       0.8594 |             1 |

Two-sided sign-flip tests used Holm correction across ten variants separately for each metric. Control positions were fixed and the experiment was extended after inspecting six rounds, so these results are exploratory.

Only removing navigation and limiting parsing cleared the adjusted 5% threshold for open. Removing the trail loses navigation. Disabling tick interactions changes focus and input. Parsing only six messages falls back to plain text for older messages, removes 53 element appends and changes height estimates used by the scrollbar, jumps and scroll anchoring. The 82 ms cannot be attributed solely to parsing. [Deferring parsing to idle slices in #119](https://github.com/Huxpro/synara-lynxtron-archive/pull/119) also failed to improve open. This closes the parsing experiment.

#### Tick candidate under the #122 benchmark

Across ten swipes, header actions, sidebar and composer had zero component renders. The trail rendered 25 times, triggering 2,500 tick renders. A candidate memoized ticks, stabilized callbacks and skipped five pressed-state bindings per tick while retaining navigation and accessibility attributes. It removed 500 bindings at open and reduced tick renders to 31 and 32 in two repeat passes. Component executions alone do not measure presented frames.

Ten interleaved blocks compared #127 with the candidate at 60 Hz (order seed 2051985124). Here the paired difference is **candidate minus control**, so negative values favor the candidate.

| Primary                  | #127 | Candidate | Paired median difference | Holm p |
| ------------------------ | ---: | --------: | -----------------------: | -----: |
| Transcript complete (ms) |  553 |       526 |                    −16.4 |   .744 |
| Missed slots per 1,000   |  320 |       328 |                    +12.2 |   .744 |
| First movement (ms)      | 49.2 |      49.6 |                     +1.3 |   .744 |
| Open after GC (MB)       |  505 |       506 |                       +1 |   .453 |

All ten blocks completed. None of the four differences were significant. Eleven focused tests passed, but full interaction parity was unverified. The candidate was dropped without a product PR.

### Investigating the earlier 10/35 timeouts

In the superseded build comparison (integrated digest `0d63989f1adf1134`), blocks 0 and 7 both logged `typed=true` and ten unseen keys. One ran integrated second and one first. The entire 35-letter string was present at the end. The old result stored only counts, so the affected letters, arrival times and visual evidence cannot be recovered.

[#126](https://github.com/Huxpro/synara-lynxtron-archive/pull/126) records post times, each 160×24 thumbnail, full-resolution composer pixel changes and display and arrival timestamps. Before #127, both detectors agreed on the first change or its absence in all 4,200 key windows across 120 runs. Every final composer check passed. No live run reproduced ten misses.

| Test                                                                    | Evidence                                                                                                                                                                                                                                                                                                           |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Earlier full comparisons before #127                                    | 40 runs, zero misses. Inter-post intervals ranged from 140.7 to 159.4 ms and the slowest detected change took 85.95 ms. Rescoring those traces under harness 3 left the earlier timing samples unchanged.                                                                                                          |
| Original integrated artifact                                            | 20 fresh stream → typing runs in A/A blocks, then ten full blocks against the original main artifact in the historical session order (seed 29 compensates for #122's round-zero ordering fix). All 30 original integrated runs were clean, including blocks 0 and 7.                                               |
| Late change on main in the full replay                                  | In zero-based block 7, the frame at +138 ms after key 26 still showed 25 letters. Key 27 was posted at +148 ms. Frames at +221 and +237 ms exactly matched the 26- and 27-letter thumbnails from two separate clean runs. The earlier detector assigned key 26's late change to key 27 and accepted this 1/35 run. |
| Fresh stream → typing verification before #127, harness 3 (`49e88ab5e`) | Electron 26.2 vs Lynx 31.6 ms (9 pairs, Holm p = .0234). Electron run 8 had a late first glyph at +173 ms followed by the second at +189 ms, so its timing was excluded. Main 33.6 vs integrated 37.1 ms (10 pairs, Holm p = .16). These two-primary checks are separate from the full comparisons.                |

Harness 3 rejects a latency run after any unseen key, retaining the trace and timeout count. The previous allowance of up to 10% missed windows could admit a misassigned frame. Excluding slow runs can bias the remaining timings downward. A caret blink can also count as a change. Neither issue proves lost input.

**Historical cause unresolved.** As a diagnostic control we replayed the clean original integrated block 7 trace offline. Withholding all 26 frames in the last ten key windows produced 10/35. Keeping their timestamps but holding the 25-letter thumbnail fixed until after the last deadline also produced 10/35. Both controls ended with complete text. These artificial cases show why the old aggregates cannot distinguish capture gaps from delayed visual updates. The new live traces establish a timing attribution bug, without locating the original delay in event delivery, the renderer or composition.

## Measurement record and limits

The eight primary rows come from new locked runs of [the benchmark](../../scripts/perf/README.md) at `49e88ab5e` (#107 → #122 → #124 → #126). The integrated checkout merged main `e431cadef`, #114 `d46c997d6` including #110, #116 `541716989`, #118 `24568e621`, #123 `f5acd49b7` and #127 `357001c84`. The clean local merge `7ffcab588` produced bundle `3e8dc92ff70c`. The harness verified the loaded snapshot and recorded the same tree digest above for all three runs. All used the same seed (100 turns, 200 messages, 150,940 characters). All 1,400 key windows across these two full comparisons had matching thumbnail and full-resolution change times. Every composer held the final text.

| Run (UTC, December 19)          | Inputs and controls                                                                                                                                                                                                                                                                              |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 11:02–11:05 independent startup | `--scenarios coldstart --own-backend`. Alternating order, separate profiles cloned from one seed. Each host launched server entry `643977ba62f7`. The harness checked fresh runtime, parent, entry, final fixture reply and child exit. Electron embedded Node 24.22.1 vs external Node 24.22.3. |
| 11:05–11:48 hosts               | `--scenarios size,idle,open,scroll,stream,typing`. Shared backend, alternating first renderer. The explicit WS URL bypasses #123's standalone startup. Sustained standalone operation remains unmeasured.                                                                                        |
| 11:48–12:44 builds              | `--compare-build` with main snapshot `8335536ed8f0d86e` and the integrated snapshot. Order seed 1060168050. Fresh off-screen Electron backend per build, 4 s warm-up. Sequential pairs, 5/5 order for both measured cold rounds and sessions.                                                    |
| Historical control only         | The earlier main-vs-main A/A flagged zero of eight primaries. Separate-batch A/A flagged five of sixteen, hence the paired design.                                                                                                                                                               |

One shared Apple M5 Pro Mac, 64 GB, 2560×1440 at 60 Hz. Electron 43.8.12 with production web assets via Vite preview and inspector-capable Lynxtron 0.0.34. Unsigned source builds, cached relaunches after profile setup. Fresh install, packaged release, other platforms, high refresh and other thread shapes remain untested.

ScreenCaptureKit display timestamps include WindowServer composition. Background windows received PID-targeted OS input. The host comparison's reference window missed 0/168 and 0/169 slots before and after, which cannot bound loss under load. Completion uses similarity to a later frame (6 s after spawn, 5 s after click). Open excludes the left strip covered by a Lynx hover card. Memory sums process footprints excluding the backend after renderer GC on both Lynx VMs or Chromium's renderer. Electron main is uncollected. The 100-turn thread has 200 messages. The deterministic 200-line stream uses 20 ms RPC polling, so the start timestamp can lag by one poll plus RPC time and unrelated pixels can trigger detection.

## Product scope

The [#109 matrix](https://github.com/Huxpro/synara-lynxtron-archive/pull/109) identified four major gaps, six medium, six minor and a runtime crash. #112 covers access modes, #113 queues follow-ups, #115 adds five slash commands (eight total, picker/dialog commands deferred), and #117 aligns Settings General while provider accounts remain separate. These product PRs were outside the performance build. The matrix is a baseline, with no combined retest here.

## Runtime issue drafts

No upstream issues were filed as part of this report.

1. Drag-selecting text in a list triggered a main-thread SIGBUS in a scroll-stopped callback.
2. Background V8 can hold transient allocations for 60–90 seconds before idle collection.
3. Native malloc retains duplicate bundles, sources, whole fonts and freed dirty startup pages.
4. A bare desktop textarea adds about 12 ms to key presentation relative to Chromium.
5. Clay continues scrolling after wheel end without momentum events or a fling opt-out.
6. The desktop DevTool lacks the Tracing domain needed for timeline attribution.
7. Real list items incur extra work that persists after reducing element count.
8. Startup needs timing markers before the first main.js statement and background-thread entry.
9. Desktop wheel diagnostics need separate timings for hit testing, item callbacks, synchronous tree flushes and presentation.
