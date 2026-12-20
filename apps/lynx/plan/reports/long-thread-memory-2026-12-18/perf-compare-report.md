# Electron vs Lynx performance — 2026-12-18T14-07-12-941Z-defer-rows

Commit `7a65eabcf` (uncommitted changes) on `HEAD` · Electron 43.8.12 (production web build via `vite preview`) · Lynxtron 0.0.34 (bundle `cae42c0c0598`) · Apple M5 Pro, 18 cores, 64 GB · display 2560×1440@60Hz · 5 runs per metric.

Each cell is **median (min–max, ±half the IQR as % of the median)**. The last column runs a two-sided Mann–Whitney U test on the two sample sets: _within noise_ means the difference is not distinguishable from run-to-run variation at p < 0.05.

| Metric                                              | Electron               | Lynx                       | Lynx vs Electron                          |
| --------------------------------------------------- | ---------------------- | -------------------------- | ----------------------------------------- |
| Idle CPU (% of one core)                            | 2.2 (2.1–2.3, ±4.6%)   | 0.1 (0.1–0.1, ±0%)         | **Lynx better** (-2.1, -95.5%; p=0.012)   |
| Idle memory, 11-message thread (MB)                 | 554 (552–556, ±0.2%)   | 337 (336–347, ±0.3%)       | **Lynx better** (-217, -39.2%; p=0.012)   |
| ↳ graphics and IOSurface (MB)                       | 280 (280–283, ±0.2%)   | 25 (24–34, ±6%)            | **Lynx better** (-255, -91.1%; p=0.012)   |
| ↳ JS heaps (V8, region tag 255) (MB)                | 97 (97–97, ±0%)        | 98 (97–99, ±0%)            | **Lynx worse** (+1, +1%; p=0.047)         |
| ↳ malloc (MB)                                       | 4 (4–4, ±0%)           | 204 (202–207, ±0.5%)       | **Lynx worse** (+200, +5000%; p=0.012)    |
| ↳ everything else (MB)                              | 153 (153–155, ±0.4%)   | 5 (5–5, ±0%)               | **Lynx better** (-148, -96.7%; p=0.012)   |
| ↳ after full GC (MB)                                | 485 (484–486, ±0.1%)   | 301 (299–311, ±0.4%)       | **Lynx better** (-184, -37.9%; p=0.012)   |
| ↳ after full GC, graphics and IOSurface (MB)        | 212 (212–212, ±0%)     | 25 (24–34, ±6%)            | **Lynx better** (-187, -88.2%; p=0.012)   |
| ↳ after full GC, JS heaps (V8, region tag 255) (MB) | 96 (96–97, ±0.5%)      | 61 (60–61, ±0%)            | **Lynx better** (-35, -36.5%; p=0.012)    |
| ↳ after full GC, malloc (MB)                        | 4 (4–4, ±0%)           | 205 (203–207, ±0.5%)       | **Lynx worse** (+201, +5025%; p=0.012)    |
| ↳ after full GC, everything else (MB)               | 154 (153–155, ±0.3%)   | 5 (5–5, ±0%)               | **Lynx better** (-149, -96.8%; p=0.012)   |
| Open long thread: first visual response (ms)        | 80 (71.7–83.8, ±2.5%)  | 62.8 (49.6–104.3, ±8.6%)   | within noise (p=0.144)                    |
| Open long thread: visually complete (ms)            | 171.9 (149–184, ±3.4%) | 633.4 (597.6–687.7, ±2.4%) | **Lynx worse** (+461.5, +268.5%; p=0.012) |
| Memory with the long thread open (MB)               | 481 (476–482, ±0.2%)   | 391 (382–454, ±1.2%)       | **Lynx better** (-90, -18.7%; p=0.012)    |
| ↳ graphics and IOSurface (MB)                       | 218 (211–218, ±0.9%)   | 28 (26–90, ±0%)            | **Lynx better** (-190, -87.2%; p=0.012)   |
| ↳ JS heaps (V8, region tag 255) (MB)                | 85 (84–87, ±0%)        | 118 (116–124, ±0.9%)       | **Lynx worse** (+33, +38.8%; p=0.012)     |
| ↳ malloc (MB)                                       | 4 (4–4, ±0%)           | 230 (229–236, ±1.5%)       | **Lynx worse** (+226, +5650%; p=0.012)    |
| ↳ everything else (MB)                              | 157 (155–159, ±0.7%)   | 5 (5–5, ±0%)               | **Lynx better** (-152, -96.8%; p=0.012)   |
| ↳ after full GC (MB)                                | 480 (475–481, ±0.2%)   | 343 (341–419, ±0.9%)       | **Lynx better** (-137, -28.5%; p=0.012)   |
| ↳ after full GC, graphics and IOSurface (MB)        | 218 (211–218, ±0.9%)   | 28 (26–90, ±0%)            | **Lynx better** (-190, -87.2%; p=0.012)   |
| ↳ after full GC, JS heaps (V8, region tag 255) (MB) | 85 (83–86, ±1.2%)      | 76 (75–82, ±0.7%)          | **Lynx better** (-9, -10.6%; p=0.012)     |
| ↳ after full GC, malloc (MB)                        | 4 (4–4, ±0%)           | 230 (229–237, ±1.5%)       | **Lynx worse** (+226, +5650%; p=0.012)    |
| ↳ after full GC, everything else (MB)               | 157 (155–159, ±0.7%)   | 5 (5–5, ±0%)               | **Lynx better** (-152, -96.8%; p=0.012)   |

## Against 2026-12-18T13-51-54-295Z-main-transcript (commit `7a65eabcf`)

| Metric                                                                              | Renderer | Before                     | After                      | Change                        |
| ----------------------------------------------------------------------------------- | -------- | -------------------------- | -------------------------- | ----------------------------- |
| Idle CPU (% of one core)                                                            | electron | 2.2 (2.1–2.5, ±2.3%)       | 2.2 (2.1–2.3, ±4.6%)       | within noise (0; p=1)         |
| Idle CPU (% of one core)                                                            | lynx     | 0.1 (0.1–0.2, ±0%)         | 0.1 (0.1–0.1, ±0%)         | within noise (0; p=0.676)     |
| Idle memory, 11-message thread (MB)                                                 | electron | 552 (487–555, ±0.3%)       | 554 (552–556, ±0.2%)       | within noise (+2; p=0.403)    |
| Idle memory, 11-message thread (MB)                                                 | lynx     | 384 (380–386, ±0.2%)       | 337 (336–347, ±0.3%)       | **better** (-47; p=0.012)     |
| Idle memory, 11-message thread, JS heaps (V8, region tag 255) (MB)                  | electron | 97 (97–97, ±0%)            | 97 (97–97, ±0%)            | within noise (0; p=1)         |
| Idle memory, 11-message thread, JS heaps (V8, region tag 255) (MB)                  | lynx     | 124 (123–125, ±0.8%)       | 98 (97–99, ±0%)            | **better** (-26; p=0.012)     |
| Idle memory, 11-message thread, everything else (MB)                                | electron | 154 (152–155, ±1%)         | 153 (153–155, ±0.4%)       | within noise (-1; p=1)        |
| Idle memory, 11-message thread, everything else (MB)                                | lynx     | 6 (6–6, ±0%)               | 5 (5–5, ±0%)               | **better** (-1; p=0.012)      |
| Idle memory, 11-message thread, malloc (MB)                                         | electron | 4 (4–4, ±0%)               | 4 (4–4, ±0%)               | within noise (0; p=1)         |
| Idle memory, 11-message thread, malloc (MB)                                         | lynx     | 214 (212–216, ±0.3%)       | 204 (202–207, ±0.5%)       | **better** (-10; p=0.012)     |
| Idle memory, 11-message thread, graphics and IOSurface (MB)                         | electron | 280 (212–281, ±0%)         | 280 (280–283, ±0.2%)       | within noise (0; p=0.403)     |
| Idle memory, 11-message thread, graphics and IOSurface (MB)                         | lynx     | 35 (34–35, ±1.5%)          | 25 (24–34, ±6%)            | **better** (-10; p=0.022)     |
| Idle memory, 11-message thread, after full GC (MB)                                  | electron | 485 (483–486, ±0.3%)       | 485 (484–486, ±0.1%)       | within noise (0; p=1)         |
| Idle memory, 11-message thread, after full GC (MB)                                  | lynx     | 346 (346–349, ±0.3%)       | 301 (299–311, ±0.4%)       | **better** (-45; p=0.012)     |
| Idle memory, 11-message thread, after full GC, JS heaps (V8, region tag 255) (MB)   | electron | 97 (96–97, ±0%)            | 96 (96–97, ±0.5%)          | within noise (-1; p=0.347)    |
| Idle memory, 11-message thread, after full GC, JS heaps (V8, region tag 255) (MB)   | lynx     | 87 (87–87, ±0%)            | 61 (60–61, ±0%)            | **better** (-26; p=0.012)     |
| Idle memory, 11-message thread, after full GC, everything else (MB)                 | electron | 154 (152–155, ±1%)         | 154 (153–155, ±0.3%)       | within noise (0; p=0.676)     |
| Idle memory, 11-message thread, after full GC, everything else (MB)                 | lynx     | 6 (6–6, ±0%)               | 5 (5–5, ±0%)               | **better** (-1; p=0.012)      |
| Idle memory, 11-message thread, after full GC, malloc (MB)                          | electron | 4 (4–4, ±0%)               | 4 (4–4, ±0%)               | within noise (0; p=1)         |
| Idle memory, 11-message thread, after full GC, malloc (MB)                          | lynx     | 214 (213–217, ±0.5%)       | 205 (203–207, ±0.5%)       | **better** (-9; p=0.012)      |
| Idle memory, 11-message thread, after full GC, graphics and IOSurface (MB)          | electron | 212 (212–212, ±0%)         | 212 (212–212, ±0%)         | within noise (0; p=1)         |
| Idle memory, 11-message thread, after full GC, graphics and IOSurface (MB)          | lynx     | 35 (34–35, ±1.5%)          | 25 (24–34, ±6%)            | **better** (-10; p=0.022)     |
| Open long thread: first visual response (ms)                                        | electron | 81.7 (73.8–105, ±9.5%)     | 80 (71.7–83.8, ±2.5%)      | within noise (-1.7; p=0.676)  |
| Open long thread: first visual response (ms)                                        | lynx     | 52.2 (45.1–54.2, ±2.9%)    | 62.8 (49.6–104.3, ±8.6%)   | within noise (+10.6; p=0.095) |
| Open long thread: visually complete (ms)                                            | electron | 160.2 (150.1–169.8, ±0.9%) | 171.9 (149–184, ±3.4%)     | within noise (+11.7; p=0.21)  |
| Open long thread: visually complete (ms)                                            | lynx     | 941.7 (912.5–986.9, ±2.6%) | 633.4 (597.6–687.7, ±2.4%) | **better** (-308.3; p=0.012)  |
| Memory with the long thread open (MB)                                               | electron | 481 (477–485, ±0.3%)       | 481 (476–482, ±0.2%)       | within noise (0; p=0.531)     |
| Memory with the long thread open (MB)                                               | lynx     | 552 (550–560, ±0.5%)       | 391 (382–454, ±1.2%)       | **better** (-161; p=0.012)    |
| Memory with the long thread open, everything else (MB)                              | electron | 158 (156–161, ±0.3%)       | 157 (155–159, ±0.7%)       | within noise (-1; p=0.296)    |
| Memory with the long thread open, everything else (MB)                              | lynx     | 6 (6–6, ±0%)               | 5 (5–5, ±0%)               | **better** (-1; p=0.012)      |
| Memory with the long thread open, JS heaps (V8, region tag 255) (MB)                | electron | 85 (85–85, ±0%)            | 85 (84–87, ±0%)            | within noise (0; p=1)         |
| Memory with the long thread open, JS heaps (V8, region tag 255) (MB)                | lynx     | 180 (177–185, ±0.9%)       | 118 (116–124, ±0.9%)       | **better** (-62; p=0.012)     |
| Memory with the long thread open, malloc (MB)                                       | electron | 4 (4–4, ±0%)               | 4 (4–4, ±0%)               | within noise (0; p=1)         |
| Memory with the long thread open, malloc (MB)                                       | lynx     | 289 (285–291, ±0.4%)       | 230 (229–236, ±1.5%)       | **better** (-59; p=0.012)     |
| Memory with the long thread open, graphics and IOSurface (MB)                       | electron | 218 (214–218, ±0.9%)       | 218 (211–218, ±0.9%)       | within noise (0; p=0.917)     |
| Memory with the long thread open, graphics and IOSurface (MB)                       | lynx     | 76 (76–76, ±0%)            | 28 (26–90, ±0%)            | within noise (-48; p=0.144)   |
| Memory with the long thread open, after full GC (MB)                                | electron | 481 (477–483, ±0.2%)       | 480 (475–481, ±0.2%)       | within noise (-1; p=0.347)    |
| Memory with the long thread open, after full GC (MB)                                | lynx     | 498 (493–499, ±0.1%)       | 343 (341–419, ±0.9%)       | **better** (-155; p=0.012)    |
| Memory with the long thread open, after full GC, everything else (MB)               | electron | 158 (156–158, ±0.3%)       | 157 (155–159, ±0.7%)       | within noise (-1; p=0.754)    |
| Memory with the long thread open, after full GC, everything else (MB)               | lynx     | 6 (6–6, ±0%)               | 5 (5–5, ±0%)               | **better** (-1; p=0.012)      |
| Memory with the long thread open, after full GC, JS heaps (V8, region tag 255) (MB) | electron | 85 (84–85, ±0%)            | 85 (83–86, ±1.2%)          | within noise (0; p=0.835)     |
| Memory with the long thread open, after full GC, JS heaps (V8, region tag 255) (MB) | lynx     | 122 (121–122, ±0.4%)       | 76 (75–82, ±0.7%)          | **better** (-46; p=0.012)     |
| Memory with the long thread open, after full GC, malloc (MB)                        | electron | 4 (4–4, ±0%)               | 4 (4–4, ±0%)               | within noise (0; p=1)         |
| Memory with the long thread open, after full GC, malloc (MB)                        | lynx     | 289 (285–292, ±0.4%)       | 230 (229–237, ±1.5%)       | **better** (-59; p=0.012)     |
| Memory with the long thread open, after full GC, graphics and IOSurface (MB)        | electron | 218 (214–218, ±0.9%)       | 218 (211–218, ±0.9%)       | within noise (0; p=0.917)     |
| Memory with the long thread open, after full GC, graphics and IOSurface (MB)        | lynx     | 76 (76–76, ±0%)            | 28 (26–90, ±0%)            | within noise (-48; p=0.144)   |

## Noise

The capture's own floor comes from a reference window that changes on every display frame (`probe/pacer.swift`), captured the same way as the apps before and after the run. Missed frames there are the capture's or the machine's, not a renderer's.

| When  | Presented / display frames | Missed per 1000 | p99 (ms) | Max (ms) |
| ----- | -------------------------- | --------------- | -------- | -------- |
| start | 0.998                      | 0               | 18.7     | 19       |
| end   | 0.998                      | 0               | 19.7     | 20.4     |

Before each measured run the harness waits up to 3 minutes for the machine to drop under `--max-busy` (default 60% of all cores busy); a run that went ahead above it is marked ⚠. Other Synara/Lynxtron instances are other sessions' apps on this machine.

| Phase     | Load (1 min) | CPU busy (% of machine) | Memory free | Other Synara/Lynxtron processes |
| --------- | ------------ | ----------------------- | ----------- | ------------------------------- |
| start     | 13.1         | 33.7%                   | 59%         | 0                               |
| session 1 | 13.3         | 22.7%                   | 59%         | 0                               |
| session 2 | 8.9          | 23.5%                   | 58%         | 0                               |
| session 3 | 11.3         | 49.3%                   | 59%         | 0                               |
| session 4 | 11.5         | 21.4%                   | 59%         | 0                               |
| session 5 | 9.6          | 32%                     | 59%         | 0                               |
| end       | 7.3          | 24.7%                   | 59%         | 0                               |

## How each metric is measured

| Metric                                       | How                                                                                                                                                                                                                                                                  | Known bias                                                                                                       |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Idle CPU (% of one core)                     | `ps` CPU time of the process tree over 10 s of idle, divided by wall time.                                                                                                                                                                                           | 10 s window; scheduler noise on a shared machine shows in the spread.                                            |
| Idle memory, 11-message thread (MB)          | `footprint` phys_footprint summed over the app's process tree, 20 s after both windows settled.                                                                                                                                                                      | Electron is 4 processes (main, renderer, GPU, utility), backend excluded; Lynx is 1 process.                     |
| Open long thread: first visual response (ms) | OS click on the sidebar row (pid-targeted mouse down) to the first frame that changes ≥0.2% of the window.                                                                                                                                                           | A hover or press highlight counts as a response.                                                                 |
| Open long thread: visually complete (ms)     | Click to the first frame after which the window stays within 1% of its state 5 s later.                                                                                                                                                                              | Late layout shifts (code highlighting, measured row heights) extend it, as they should.                          |
| Memory with the long thread open (MB)        | `footprint` 8 s after the long thread opened.                                                                                                                                                                                                                        | As idle memory.                                                                                                  |
| Memory rows marked ↳ after full GC           | Right after the plain footprint: HeapProfiler.collectGarbage on every JS heap (Electron's renderer over CDP; both Lynx VMs, background and main thread, over the DevTool), 3 s, then footprint again. Reads as memory the app keeps alive, not V8's pending garbage. | Forcing GC is an intervention; it runs only after the plain footprint is taken, so it never changes that number. |
| Memory rows marked ↳ by category             | Dirty bytes of footprint's region categories for the process tree, grouped.                                                                                                                                                                                          | Only regions of 1 MB or more are counted, so categories do not add up to the total.                              |

Common to every scenario: both apps run side by side on screen (1280×820 each, never activated), on one backend started by the Electron instance, with data cloned from one seed (the comparison fixture plus a 100-turn thread, 200 messages, 150940 characters). Frames are ScreenCaptureKit window captures (`probe/main.swift`): a frame exists when WindowServer composited new content for the window, stamped with its display time. Input is posted to each app's pid through SkyLight with the window-local point, the way Owl's computer use reaches background windows; both apps get identical events. The Lynx DevTool and Electron's CDP are used only to find element positions before an interaction and to verify the result after it, never to time anything.
