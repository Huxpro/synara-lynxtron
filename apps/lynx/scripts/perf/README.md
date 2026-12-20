# Electron vs Lynx benchmark

`bun run perf:compare` launches Electron (production web build) and Lynx on one backend and one data seed, then measures both **from outside the renderers**. It writes `result.json` (every sample) and `report.md` (medians, spread, a significance test, and how each number is measured) to `.synara-desktop-comparison/perf/results/<run id>/`.

```bash
bun run perf:compare                                    # everything, 5 runs per metric (~20 min)
bun run perf:compare --scenarios scroll --renderers lynx --runs 3   # one scenario, one side
bun run perf:compare --scenarios coldstart --label after-fix --compare-to .synara-desktop-comparison/perf/results/<earlier>/result.json
node apps/lynx/scripts/perf/report.mjs <result.json> --compare-to <earlier result.json>   # re-render
```

Scenarios: `size`, `coldstart`, `idle`, `open`, `scroll`, `stream`, `typing`. `open` and `scroll` use a 100-turn thread (`--turns`), `stream` the deterministic provider's 200-line stream, `typing` 35 key presses into the composer. `--renderers lynx` still starts an Electron for the backend but measures and reports only Lynx. For before/after numbers on an optimisation, run the same command on both commits and pass `--compare-to`. The comparison uses the same Mann–Whitney test, so a change reads _within noise_ until it is larger than run-to-run variation.

## What it needs

- macOS with Screen Recording and Accessibility granted to the process that runs it. The run stops at the start if either is missing. On an Owl machine, grant them with Owl's computer use.
- Builds: `bun run --cwd apps/web build`, `cd apps/lynx && SYNARA_WS_URL= bun run build`, `node scripts/comparison-fixture.mjs` (once, needs a Codex login), and one `bun run compare:desktop --exit-after-certify` (server and desktop builds, the Electron launcher app, the staged Lynxtron app). The run lists whatever is missing.
- Xcode command-line tools: `probe/*.swift` is compiled on first use into `.synara-desktop-comparison/perf/bin`.

## How it measures

- **Frames**: `probe/main.swift` captures each app's window with ScreenCaptureKit. A frame is delivered when WindowServer composited new content for the window, stamped with its display time. That is the same definition for Chromium and Lynx, and it includes everything up to composition, not only a main thread. Scroll and stream pacing, open-thread and cold-start "visually complete", and typing latency are all computed from these frames (`metrics.mjs`).
- **Input**: wheel, click and key events are posted to the app's pid through SkyLight with the window-local point and window-routing fields, the way Owl's computer use reaches background windows. Both apps get identical, OS-level events: pixel-precise trackpad-style wheel gestures without momentum, and real key events. The windows sit side by side on screen and are never activated.
- **Memory and CPU**: `footprint` over the app's process tree (Electron's backend excluded), and `ps` CPU time.
- **Noise**: each metric is repeated `--runs` times on fresh launches. The report gives median, min–max and IQR, and runs a two-sided Mann–Whitney U test between the two sides. A reference window that changes every display frame (`probe/pacer.swift`) is captured before and after the run to show the capture's own missed frames. Machine load, free memory and other running Synara/Lynxtron instances are recorded per phase. A machine-wide lock (`$TMPDIR/synara-perf-compare.lock`) keeps two benchmark runs from measuring each other.

The Lynx DevTool and Electron's CDP are used only to find element positions before an interaction (the DevTool's DOM agent is disabled again before measuring) and to verify the result after it. They never time anything.

For _why_ a Lynx number is what it is, record a Lynx trace around the same interaction with agent-lynx (`apps/lynx/node_modules/.bin/agent-lynx trace start|end|read-data`, then the `lynx-trace-analysis` skill). The benchmark stays renderer-neutral; the trace is the attribution tool.
