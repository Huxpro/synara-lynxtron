# Native element probe (2026-12-20)

Bare Lynxtron page behind [native-elements-2026-12-20.md](../../plan/reports/native-elements-2026-12-20.md).

```bash
cd apps/lynx/spikes/native-elements
SDKROOT=$(xcrun --show-sdk-path) ../../node_modules/.bin/rspeedy build
PROBE_OUT=/tmp/open.jsonl PROBE_MODE=tree PROBE_ROWS=20 PROBE_REPS=12 ../../node_modules/.bin/lynxtron .
```

Modes: `tree`, `flat`, `single`, `markdown` mount N rows per rep and log the pipeline timing of that update. `inputs` renders the six input tags and logs their layout. Hold the perf lock (`bun scripts/perf/lock.mjs --hold`) while measuring.
