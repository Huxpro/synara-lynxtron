# Electron vs Lynx benchmark

`bun run perf:compare` launches Electron (production web build) and Lynx on one backend and one data seed, then measures both **from outside the renderers**. It writes `result.json` (every sample, tagged with its run) and `report.md` (medians, spread, exact tests, and how each number is measured) to `.synara-desktop-comparison/perf/results/<run id>/`.

```bash
bun run perf:compare                                    # everything, 10 runs per metric (~50 min)
bun run perf:compare --scenarios scroll --renderers lynx --runs 3   # one scenario, one side
bun run perf:compare --scenarios coldstart --label after-fix --compare-to .synara-desktop-comparison/perf/results/<earlier>/result.json   # describes what moved; not a verdict
node apps/lynx/scripts/perf/report.mjs <result.json> --compare-to <earlier result.json>   # re-render
bun run perf:compare --compare-build <base dist or checkout>,<change dist or checkout> --build-labels base,change   # Lynx build vs Lynx build
```

Scenarios: `size`, `coldstart`, `idle`, `open`, `scroll`, `stream`, `typing`. `open` and `scroll` use a 100-turn thread (`--turns`), `stream` the deterministic provider's 200-line stream (transcript region changes per second and how long the region keeps changing after completion: a reveal animation and content updates are told apart by those two rows together, not by either alone), `typing` 35 key presses into the composer. `--lynx-build <dist or checkout>` runs Lynx from a snapshot of another build (its digest goes in the report) instead of this checkout's `apps/lynx/dist/desktop`. `--renderers lynx` still starts an Electron for the backend but measures and reports only Lynx. `--compare-to` puts an earlier result next to this one to describe what moved; it does not judge an optimisation, because the two batches differ in time and machine state and may differ in build (see Reproducibility below: a same-commit A/A moved several primaries). To attribute a change to a build, use `--compare-build` (below). Keep the default 10 runs for the Lynx-vs-Electron verdicts: the paired test's smallest p is 2/2ⁿ (0.0625 at n = 5, 0.0078 at n = 8, 0.0039 at n = 9, 0.002 at n = 10), and Holm over the 8 primary metrics multiplies the smallest p by 8, so when all 8 primaries are in the family with the same n, fewer than 9 valid pairs cannot call any of them different (a run of fewer scenarios has a smaller family). Fewer runs are for quick iteration only.

Cold start has two Lynx-vs-Electron rows. `visuallyCompleteMs` is end to end from spawn, so Electron's figure includes starting its own backend. `fromBackendReadyMs` uses one definition for both: from max(spawn, backend ready) to the same complete frame. Lynx's backend is already up when it spawns; Electron's becomes ready during its launch. Electron overlaps renderer start with backend start, so the second row favours Electron, and the first row favours Lynx. The first launch on a fresh profile is reported but not compared: Electron's first launch shows a one-time announcement that Lynx does not have. The host Electron that serves Lynx's backend runs off screen.

## Independent cold start

Use `bun run perf:compare --scenarios coldstart --own-backend --runs 10` with a Lynx build that supports standalone startup. Add `--lynx-build <checkout>` to test a snapshot from another checkout. The harness checkout supplies the production server, Electron and web build. Use the repository Node version and record any difference from Electron's embedded Node.

Each timed host launches its own copy of the same server entry with a separate profile cloned from the same seed. There is no background Electron serving Lynx. Round zero creates the profiles. Later rounds alternate launch order and include backend startup in the primary spawn-to-completion measure. The secondary backend timestamp comes from each child's HTTP listen marker. Work can overlap on both sides.

After capture, the harness checks the fresh runtime file against the host's child process, checks the last fixture reply in each measured transcript and checks child exit before proceeding. A failed check aborts the run. The flag is restricted to cold start. Keep these samples separate from the default shared-backend mode and build comparisons.

## What it needs

- macOS with Screen Recording and Accessibility granted to the process that runs it. The run stops at the start if either is missing. On an Owl machine, grant them with Owl's computer use.
- Builds: `bun run --cwd apps/web build`, `cd apps/lynx && SYNARA_WS_URL= bun run build`, `node scripts/comparison-fixture.mjs` (once, needs a Codex login), and one `bun run compare:desktop --exit-after-certify` (server and desktop builds, the Electron launcher app, the staged Lynxtron app). The run lists whatever is missing.
- Xcode command-line tools: `probe/*.swift` is compiled on first use into `.synara-desktop-comparison/perf/bin`.

## How it measures

- **Frames**: `probe/main.swift` captures each app's window with ScreenCaptureKit. A frame is delivered when WindowServer composited new content for the window, stamped with its display time. That is the same definition for Chromium and Lynx, and it includes everything up to composition, not only a main thread. Scroll and stream pacing, open-thread and cold-start "visually complete", and typing latency are all computed from these frames (`metrics.mjs`). Scroll pacing counts display slots only while input arrives (first to last posted delta of each swipe), with what comes after kept as a separate tail; scroll latency comes from separate, isolated swipes after the transcript has been still.
- **Input**: wheel, click and key events are posted to the app's pid through SkyLight with the window-local point and window-routing fields, the way Owl's computer use reaches background windows. Both apps get identical, OS-level events: pixel-precise trackpad-style wheel gestures without momentum, and real key events. The windows sit side by side on screen and are never activated.
- **Memory and CPU**: `footprint` over the app's process tree (Electron's backend excluded; three readings 1 s apart, the median kept), and `ps` CPU time. Each memory row also reports, below it, the same footprint after a full GC of every JS heap (Electron's renderer over CDP, both Lynx VMs over the DevTool, then 3 s), and both footprints split by region category (JS heaps, malloc, graphics, other). Lynx's background VM can hold 100+ MB of uncollected garbage for a minute after a long thread opens, so the after-GC row is the one that shows what the app keeps alive. The GC runs only after the plain footprint is taken.
- **Pairing and order**: each session run launches both apps and measures both; which app goes first alternates per run (AB, BA, …), and memory is read at the same delay after each app's own action. Cold-start rounds alternate the same way.
- **Statistics**: Lynx vs Electron is an exact two-sided paired sign-flip test on the per-run differences; `--compare-to` describes per-renderer differences between the two batches with an exact Mann–Whitney U and Holm over the primaries; a significant row reads _observed difference_, never better or worse, since batch and build are confounded, and rows whose definition differs between the two results' harness versions are not tested. Eight primary metrics, set in `report.mjs` (`primaryFor`) before the runs that use them (one exception: open's transcript-region primary was announced before the first harness-2 run but landed in code only after the `9143c7606` batches, whose reports say so), are Holm-corrected and carry the conclusions; every other row is exploratory. _Not shown different_ is not _equal_. Invalid samples (a footprint that could not be read, a scroll run whose swipes did not move the transcript, a typing run whose text did not land in the composer) are dropped and counted in the report.
- **Noise**: each metric is repeated `--runs` times on fresh launches. The report gives median and min–max per side and the per-run difference range. A reference window that changes every display frame (`probe/pacer.swift`) is captured before and after the run to show the capture's own missed frames. Machine load, free memory and other running Synara/Lynxtron instances are recorded per phase. A machine-wide lock (`$TMPDIR/synara-perf-compare.lock`) keeps two benchmark runs from measuring each other; waiters are served first come, first served through tickets in `$TMPDIR/synara-perf-compare.lock.queue/` (`lock.mjs`). Anything else that needs the screen (profiling, a Computer Use pass) should take the same lock: `node apps/lynx/scripts/perf/lock.mjs --hold --label <what>` holds it until SIGINT/SIGTERM, and `node apps/lynx/scripts/perf/lock.mjs` prints the holder and the queue.
- **Same look on both sides**: both apps run the comparison harness's dark theme (default pack) with its one-time announcements acknowledged; left alone, Electron follows the system appearance and Lynx does not. After a thread is opened, both sides click into the composer: the probe's posted mouse moves give Lynx no mouseleave, so the clicked sidebar row stays hovered and its hover card stays over the transcript until a click elsewhere (a real pointer, or the DevTool's `Input.dispatchMouseEvent`, does clear it). Open is judged on the transcript region right of that card.

The Lynx DevTool and Electron's CDP are used only to find element positions before an interaction (the DevTool's DOM agent is disabled again before measuring) and to verify the result after it. They never time anything.

For _why_ a Lynx number is what it is, record a Lynx trace around the same interaction with agent-lynx (`apps/lynx/node_modules/.bin/agent-lynx trace start|end|read-data`, then the `lynx-trace-analysis` skill). The benchmark stays renderer-neutral; the trace is the attribution tool.

## Comparing two Lynx builds (`--compare-build`)

`--compare-build A,B` takes two Lynx builds (an `apps/lynx/dist/desktop`, or a checkout that has one) and measures only Lynx, build against build, with everything else fixed:

- **Same artifact for the whole run.** Each build is copied to `.synara-desktop-comparison/perf/builds/<label>-<digest>` before anything starts; the digest is sha256 over every file's relative path and bytes. The report lists source, commit, digest and snapshot of both, and says when both are the same artifact (an A/A).
- **Same everything else.** One Lynxtron runtime (this checkout's staged app), one seed, the same scenarios, warm-up and placement. Each build-run gets its own backend (a fresh off-screen Electron from this checkout, cloned from the seed, 4 s warm-up) and a fresh Lynx profile. A change in the runtime or backend is therefore not measured.
- **Blocks.** A block runs both builds back to back. Its order is drawn per block: half the blocks AB, half BA, shuffled by a seeded PRNG (`--order-seed`, random when omitted; the seed and every order are in the result and the report). Cold start draws its own orders: the measured rounds 1..n are balanced the same way, and round 0 (fresh profile, not compared) gets a coin flip. Samples pair by block, and the test is the same exact paired sign-flip with Holm over the same 8 primaries, reading `<B> better/worse` against `<A>`.
- **Not simultaneous.** The two builds never run at once, so idle CPU and memory are read a minute or so apart instead of together; the balanced order spreads that drift over both.

Two builds with the same digest are refused unless `--aa` is given (and `--aa` with different digests is refused), and every Lynx launch is checked to be running its own snapshot, so rebuilding into a directory the harness does not load cannot silently compare a build with itself. Validate on the machine first: give the same build twice (`--compare-build D,D --build-labels a1,a2 --aa`). A primary called different there is noise, and the comparison is not to be trusted until such an A/A comes out clean.

## Reproducibility

Same-commit A/A, harness 2 (commit `9143c7606`, same bundle, web build and seed), two 10-run batches about an hour apart on 2026-12-18, compared with `--compare-to`. Holm over the 8 primaries per renderer flagged 5 of 16 rows; corrected over all 16, 3 remain.

| Primary                                    | Renderer | Batch A | Batch B | Holm p (per renderer) |
| ------------------------------------------ | -------- | ------- | ------- | --------------------- |
| Cold start, visually complete              | Electron | 1299 ms | 1092 ms | 0.0084                |
| Idle memory after GC                       | Lynx     | 329 MB  | 343 MB  | 0.0039                |
| Memory with the long thread open, after GC | Lynx     | 516 MB  | 572 MB  | 0.00009               |
| Scroll slots without a counted frame       | Lynx     | 343 ‰   | 332 ‰   | 0.041                 |
| Typing key to frame                        | Lynx     | 35.5 ms | 31.8 ms | 0.041                 |

Lynx's memory step is malloc (open 232 → 289 MB, idle +19.5 MB), tight within each batch; the machine had 43–52% memory free in both, and the cause is not known. Electron's cold start tracks machine load (median CPU busy 49.5% in A, 25.1% in B), a correlation only. The within-batch Lynx-vs-Electron direction agreed on every primary both batches decided. A drift of this size is not a fixed noise threshold either; interleave base and change instead.

## Inspect a typing run

Each typing run writes `typing-<side>-<zero-based run>.json` alongside the report. For each letter of the fixed workload, `keys` records the post timestamp, exclusive deadline (`until`), first thumbnail change (`shown`) and first full-resolution change (`pixelChange`). Times are epoch milliseconds. A missing change is null. Match these times to `frames[].t` for the display timestamp, `arrived` for delivery and `thumb` for base64 row-major grayscale bytes at the recorded dimensions. The frame sequence includes the baseline and the tail after typing stops.

Harness 3 keeps the same detector. It uses any thumbnail pixel moving by more than four gray levels relative to the last pre-key frame. The diagnostic pixel count compares adjacent frames inside the same composer ROI at a threshold of 24. Neither detector identifies a specific glyph. Check the final composer match (`typed`) separately. Keep the traces local like other capture artifacts.

Harness 3 requires a detected change in every key window and a complete final composer string before reporting latency. Earlier versions tolerated up to 10% unseen keys. A late glyph can appear in the next window and be counted against the wrong key. Runs with missing changes keep their timeout counts and traces but supply no latency sample. Read those counts alongside latency because excluding slow runs can bias it downward. Cross-version comparisons skip the affected latency tests.
