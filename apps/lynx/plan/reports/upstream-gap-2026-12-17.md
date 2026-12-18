# Gap to upstream, 2026-12-17: `upstream/main` 1a3c6de30 (v2.4.1+) against the Lynx renderer

Branch `huxcx/lynxtron-upgrade-0.0.34`, merge base `70e935129` (2026-10-10). Measured, not merged. The previous sync is [upstream-sync-2026-10-09.md](upstream-sync-2026-10-09.md); its port queue is still open from row 5 down.

## Size

| Measure                                                 | Previous sync (10-09) |               Now |
| ------------------------------------------------------- | --------------------: | ----------------: |
| Upstream commits to merge                               |                   567 |             1,594 |
| Files changed                                           |                 1,726 |             6,109 |
| Lines added / removed                                   |      250,036 / 40,550 | 758,454 / 208,136 |
| `apps/web/src` files / changed lines                    |         895 / 123,852 |   2,637 / 335,280 |
| Upstream releases crossed                               |                     — |     1.0.1 → 2.4.1 |
| Content conflicts in a dry-run merge (`git merge-tree`) |                     — |                57 |

Conflicts by area: `apps/web` 30, `apps/server` 10, `packages/shared` 6, `packages/contracts` 4, `apps/desktop` 2, root 5 (`package.json`, `bun.lock`, `.gitignore`, `.oxlintrc.json`, `scripts/check-brand-identity.ts`).

Layer report for `apps/web/src` (`node apps/lynx/scripts/upstream-merge-layer-report.mjs 70e935129 upstream/main`; reuse classification from 10-11, rerun `audit:reuse` after the merge):

| Layer                                             | Files |   Lines | Share | Previous share |
| ------------------------------------------------- | ----: | ------: | ----: | -------------: |
| Shared with Lynx (arrives with the merge)         |   349 |  38,296 | 11.4% |          11.3% |
| State/session with a parallel Lynx implementation |     3 |  10,204 |  3.0% |           5.6% |
| Reachable from Lynx through its own counterpart   |   707 |  64,259 | 19.2% |          34.5% |
| Platform-exclusive on Lynx                        |    25 |   1,820 |  0.5% |           1.4% |
| Not reachable from Lynx (web-only or new)         |   767 | 108,337 | 32.3% |           6.2% |
| Tests                                             |   786 | 112,364 | 33.5% |          41.0% |

Reading: the shared share is unchanged at 11%, so the architecture holds. The growth is in files Lynx has never reached (32%, was 6%): upstream added whole products since October. The three parallel implementations are `Sidebar.tsx` (4,609 changed lines), `ChatView.tsx` (3,509) and `wsTransport.ts` (2,086).

## What upstream added, and where Lynx stands

"After merge" means the contracts, shared logic and store events arrive with the merge and only the view is missing. "Blocked" names the missing platform piece.

| Area                 | Upstream since 1.0.1                                                                                                                                                                                                                   | Lynx today                                                       | Size   |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ------ |
| Transcript           | Tool runs folded into summaries, working indicator with the current tool call, tables with Copy, Mermaid diagrams, inline video, generated thumbnails, 20 attachments, private secret-request card, Claude plans through the plan tool | Rows as of October; none of these                                | L      |
| Subagents            | Subagents list, child threads nested in the sidebar and Activity, running agents above the composer, delegated-chat status, OpenCode/Claude/Devin/Antigravity children                                                                 | Absent                                                           | L      |
| Composer             | Follow-up suggestion (Tab), resume an interrupted task, `/goal`, `/design`, prediction reveal, mention a Mate                                                                                                                          | Absent                                                           | M      |
| Shell and sidebar    | `+` after the chat tabs, tab shortcuts 1–9, mark all read, report a bug, empty-chat backdrops, square corners, up to four usage rings                                                                                                  | Rail, panel, tabs ported in October; these absent                | M      |
| Settings             | Navigation grouped by purpose, provider accounts page, default account, Usage analytics, Connectors, Archive search, inactivity timeout, attribution, title length, background compaction                                              | October layout                                                   | L      |
| Providers            | Antigravity, Codex Ultrafast, guided sign-in, continue on another account, resume after usage limits                                                                                                                                   | After merge (server side); pickers need the new options          | M      |
| Code review          | Approve a pull request, edit its title, several pull requests per thread, GitLab issues                                                                                                                                                | Inbox list and detail ported; these absent                       | M      |
| Explorer and editor  | Code OSS engine (language intelligence, debugging, editable diffs), HTML source/preview                                                                                                                                                | Blocked: a browser engine; Lynx keeps its read-only preview      | —      |
| Interface language   | English / Spanish / System                                                                                                                                                                                                             | After merge for shared strings; Lynx-only strings are English    | M      |
| Remote               | Pair computers, remote workspaces, continue on another computer, settings for a connected computer                                                                                                                                     | Absent                                                           | L      |
| Account products     | Alto, profiles, Inbox recaps, Mates, Artifacts, Synara Design                                                                                                                                                                          | Absent                                                           | L each |
| macOS surfaces       | Quick chat (global shortcut, always-on-top mini chat), Notch island                                                                                                                                                                    | Blocked: Lynxtron has no `globalShortcut` (re-checked on 0.0.34) | —      |
| Not for the renderer | Marketing site, analytics receiver, account API, iOS companion, Linux ARM64 packaging                                                                                                                                                  | Not applicable                                                   | —      |

## Path

Each stage ends on the same gate: Lynx typecheck, the Lynx rstest suite with no new failures, a certified `compare:desktop` launch, the cell matrix on the cells that stage declares, the workflows it touches, and an empty Native error console. A stage that cannot pass its gate is not merged; its findings go here.

| Stage | Work                                                                                                                                                                                                                                                   | Gate specifics                                                                                                                                            |
| ----: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
|     0 | Toolchain: Lynxtron 0.0.34, ReactLynx 0.130 (**done**, [report](lynxtron-upgrade-2026-12-17.md))                                                                                                                                                       | 24/24 cells, 28/28 increments                                                                                                                             |
|     1 | Merge upstream one release at a time (log below) under the 10-09 policy (upstream wins in upstream-owned files; fork hooks re-applied in their smallest form). Restate the transport's new members, regenerate the EventRouter, update the router shim | Lynx builds and loads against the 2.4.1 server; J1 and J3–J7 pass on Native. Cells are re-measured, not required to pass: Electron is now a different app |
|     2 | Re-baseline the cells against the 2.4.1 Electron app and list every cell that moved, per surface                                                                                                                                                       | A table of deltas per cell; named exemptions for upstream redesigns not yet ported                                                                        |
|     3 | Shell and sidebar deltas from stage 2 (`+` after tabs, mark all read, usage rings, nested subagent threads)                                                                                                                                            | landing, thread, kanban, pr, automations cells                                                                                                            |
|     4 | Transcript rows: tool-run folding, working indicator, tables, attachments; Mermaid as its code fallback first                                                                                                                                          | thread cell, the message-formats fixture thread, J1, J2                                                                                                   |
|     5 | Settings navigation and provider accounts                                                                                                                                                                                                              | settings cell and increments, J4                                                                                                                          |
|     6 | Subagents: list, child threads, composer strip                                                                                                                                                                                                         | a new workflow (J8) that runs a real delegated turn                                                                                                       |
|     7 | Code review additions; composer additions                                                                                                                                                                                                              | pr cell, J6; J1                                                                                                                                           |
|     8 | Remote, Alto products                                                                                                                                                                                                                                  | decided per product; each needs an account and a second machine to verify                                                                                 |

Stage 1 runs one upstream release at a time, not as one merge. A dry run against `upstream/main` conflicts in 57 files; against the next release it conflicts in none or one, and each step is small enough to pass the gate on its own. Everything after stage 1 is one surface at a time.

## Stage 1 log

| Step            | Commits | Conflicts | What Lynx had to change                                                                                                                                                                  | Gate                                                            |
| --------------- | ------: | --------: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| v1.0.2          |     232 |         0 | EventRouter patch accepts the snapshot's third argument; subagent labels never show a provider id; transcript reads `turnHeader` and real turn timing; model picker drops OMP role rows  | typecheck, tests; **does not start on a fork database** (below) |
| v1.0.3 → v1.0.4 |      41 |         1 | Context-window meter is a ring again; the Hub rail item has one glyph; live header reads "Working 12s"; retired-migration repair                                                         | certified launch on the pre-merge fixture; results below        |
| v1.0.4 → v1.0.9 |      91 |  3 + lock | Activity leads with upstream's Priority section and bell rule; send-time handoff uses upstream's exported helpers; route selector keeps subagent children; theme option renamed          | certified launch; results below                                 |
| v1.0.9 → v1.1.0 |      39 | 13 + lock | Upstream's UI is localized (i18next, 3 locales). Lynx gets a port of the message runtime, calls upstream's keys in its mirrors, and translates the settings taxonomy where it renders it | certified launch; results below                                 |

Result at v1.0.4 (Native, dark, 1280×820; the other three configurations not run):

| Check                                                  | Result                                                                                                                                                                                                                                                     |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workspace typecheck                                    | 8/8 tasks                                                                                                                                                                                                                                                  |
| Lynx rstest                                            | 0 failed files, 0 failed tests                                                                                                                                                                                                                             |
| Lynx script tests; harness tests                       | 219 pass, 0 fail; 86 pass                                                                                                                                                                                                                                  |
| Server persistence tests                               | 71 files, 290 tests pass, including the repair's (it fails without the repair call)                                                                                                                                                                        |
| Lint                                                   | 0 errors                                                                                                                                                                                                                                                   |
| `compare:desktop` on the fixture from before the merge | certified; the server logs `remove 135` and starts                                                                                                                                                                                                         |
| Cells                                                  | 5/6: landing, thread, kanban, pr, automations pass. settings fails on one Electron-only row (below)                                                                                                                                                        |
| Increments                                             | 7/7                                                                                                                                                                                                                                                        |
| Native error console                                   | empty                                                                                                                                                                                                                                                      |
| J3, J5                                                 | pass on both renderers                                                                                                                                                                                                                                     |
| J4                                                     | passed in the matrix run; later runs failed after one flaky failure left its setting off (below)                                                                                                                                                           |
| J6                                                     | Electron 5/5. Native fails "open the task and return to the board" in most both-renderer runs, on the tree before the merge too (4 of 5 there, 3 of 5 after)                                                                                               |
| `bun run migrations:check`                             | fails with 22 entries, all of the form "a later release shipped migration N, this tree has no entry" (136–157). The check reads every release tag in the clone, so it stays red until the ladder reaches v2.4.1; any other kind of entry is a real failure |
| Not run                                                | J1, J2, J7; light theme and 1440×900; the browser pair; the full `apps/web` and `apps/server` suites; packaging                                                                                                                                            |

### Gate between rungs

Upstream redesigns a surface more than once between two releases (the composer and the chat top bar both change at v1.0.9 and again later). Porting each intermediate design to Lynx would be work thrown away, so a rung passes when **Lynx did not regress**, not when the two apps match:

- typecheck, lint, Lynx tests, harness tests, the server tests of hand-resolved files;
- a certified `compare:desktop` launch on the fixture from before the merge;
- the Native side of the workflows, and an empty Native error console.

Cell and increment differences, and Electron-side workflow failures, are recorded per rung and settled at the last one, against `upstream/main`. What a rung does port is what the compiler forces (a removed export, a changed signature) and only if it is still in `upstream/main`.

Deltas the cells found:

- **Settings: "Show open threads as tabs in the chat header".** Present in Electron at v1.0.2–v1.0.4, absent from `upstream/main`. Not ported; the cell passes again at the merge that removes it.
- **Thread: turn headers.** Lynx shows upstream's wording ("Worked 20s", "Stopped by you after 16s", live "Working 12s") in its existing disclosure chrome, on turns with folded work. Upstream's new chrome (chevron first, outcome icon, hairline, a header on turns without folded work, the model chip, the end marker) is stage 4. The thread cell does not measure it; add controls for it there first.
- **Background-task groups.** Upstream folds three or more background tasks under one line; Lynx lists them.
- **OMP model issue line** in the model picker: not ported.

Result at v1.0.9 (Native, dark, 1280×820):

| Check                                                                  | Result                                                                                                                                                                                          |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workspace typecheck; lint                                              | 8/8 tasks; 0 errors                                                                                                                                                                             |
| Lynx rstest; harness tests                                             | 0 failed files; pass                                                                                                                                                                            |
| Server tests (persistence, startup reconciliation, wsRpc, PDF preview) | 77 files, 381 tests pass                                                                                                                                                                        |
| `compare:desktop` launch                                               | certified                                                                                                                                                                                       |
| Native error console                                                   | empty                                                                                                                                                                                           |
| J3, J4, J5 on Native                                                   | pass                                                                                                                                                                                            |
| J6 on Native                                                           | 6/6 with the tap repeat below (1 repeat logged)                                                                                                                                                 |
| J3 on Electron                                                         | fails "recover from a real read failure with Retry" every run: the file text does not come back where the harness looks. Upstream added a native editor in this range; recheck at the last rung |
| Cells                                                                  | kanban, pr, automations pass. landing 42/43, thread 34/45, settings 18/22 differ                                                                                                                |
| Increments                                                             | 4/7; landing-diff-dock, model-menu, add-panel-menu differ                                                                                                                                       |

Deltas at v1.0.9, all upstream redesigns to settle at the last rung:

- **Composer** ("Single-row composer, floating capsules", #1934): the model picker is 30 px narrower, and on a thread it and the context meter sit one row lower with Send above them.
- **Chat top bar** (#1950): "New thread in this workspace" joins the open-thread strip, moving Hand off 36 px.
- **Sidebar**: subagent children are no longer listed (#1926). Lynx's route shell still resolves them.
- **Activity**: Lynx has Priority and "Clear read from Priority"; not ported: the next-chat-needing-attention shortcut, worktree-preparing rows, a hidden child selecting its root row.
- **Settings**: a Beta-only Connectors section exists upstream; Lynx lists it as not ported.

Result at v1.1.0 (Native, dark, 1280×820):

| Check                                             | Result                                                                      |
| ------------------------------------------------- | --------------------------------------------------------------------------- |
| Workspace typecheck; lint; `i18n:check`           | 8/8 tasks; 0 errors; 0 errors                                               |
| Lynx rstest; Lynx script tests; harness tests     | 1818 pass, 0 fail; 219 pass; 143 pass                                       |
| Server tests (persistence, local image route)     | pass, except 4 that depend on where the checkout is (below)                 |
| Web tests of the hand-resolved files              | 18 files pass                                                               |
| `compare:desktop` launch                          | certified after the i18n port; **failed before it** (below)                 |
| Native error console; untranslated keys on Native | empty; none on 13 cells and increments                                      |
| J3, J4, J5, J6 on Native                          | pass                                                                        |
| J3 on Electron                                    | same Retry failure as v1.0.9                                                |
| Cells; increments                                 | same counts as v1.0.9. Settings adds one Electron-only control: Language    |
| `main.lynx.bundle`                                | 7.51 MB → 8.37 MB (the English catalog is 344 KB and loads on both threads) |

What v1.1.0 changed for Lynx:

- **The message runtime is ported, not shared.** Upstream's `i18n/index.ts` is i18next over `Intl`, and `@synara/shared/uiLocale` builds `Intl.Locale` values while it loads. The Lynx main thread has no `Intl` and loads every module: the first build died there with `ReferenceError: Intl is not defined`, then "Snapshot not found" for every element, and the launch was not certified. `src/platform/i18n.lynx.ts` and `i18nLocale.lynx.ts` replace the two upstream modules through `lynxResourceReplacements`. They read upstream's English catalog with the two i18next features it uses (`{{name}}` and `_one`/`_other`). Typecheck, lint and 1,800 tests passed on the broken build; only the launch showed it.
- **The Native app is English only.** The Language setting (System, English, Español, 简体中文 on Beta) is not ported. The stored preference keeps upstream's shape, so a value written by Electron survives.
- **Upstream tables now hold keys, and callers translate.** `settingsNavigation.ts` and `settingsSearchIndex.ts` carry `"settings:personal"` where they carried `"Personal"`. Both are strings, so the compiler says nothing and Lynx would print the key. Fixed where Lynx renders them (the fork's settings projections, the search results). Most other upstream functions take a `translate` argument that defaults to `t` and return messages.
- **Mirrors call upstream's keys** where upstream's statement does (handoff menu and divider, approval actions, provider refresh toast, dock launcher labels, file type label). Mirrors of copy that only tests pin stayed English; their tests now pin upstream's key and that its English message equals the Lynx string.
- **One copy is gone.** `providerUsageDisplay.ts` imports upstream's `deriveUsagePace` instead of mirroring it.
- **Fork hooks kept in upstream files**, each with upstream's translated strings: `ReviewFileTreeSearchHeader`, `TerminalSearch` initial query props, the file preview error and empty states, the preview header's "Partial" label and `actionMenuDefaultOpen`, and the `Intl` guard in `automationForm.ts`. The Components Lab and the dock file pane need them.

Rules this produced:

- **Port what survives.** v1.0.2 windowed thread history to 100 messages and v1.0.4 removed it again; the Lynx control written for it lived for one step. Before porting an upstream change, check that it is still in `upstream/main` (`git grep <symbol> upstream/main -- <file>`). Compile fixes follow each step; ports follow the final shape.
- **The guards work.** `generate-event-router --check`, `upstream-parallel-copies --check` and the rstest suite named every break before anything ran. Each was a real upstream change, none a false alarm.
- **Retired migration.** The fork's base (`70e935129`) is the upstream commit that added migration `[135, "ExternalMcpOptionalConcurrency"]`; upstream reverted it the same day and registers a different migration at 135 from v1.0.4. Every database written by a fork build records the reverted one. Upstream v1.0.2–v1.0.3 refuse it as too new; v1.0.4+ refuse it as a foreign lineage until a per-database consent token is supplied. `apps/server/src/persistence/forkRevertedMigrations.ts` declares the identity to upstream's alias planner (the tracker row is dropped, upstream's idempotent 135 runs) and gives pairings saved with no concurrency limit the widest one, since upstream reads that column as a required integer again. Never merge to v1.0.2 or v1.0.3 as a stopping point.
- **Native drops rail taps sent right after a thread opens.** This was the J6 flake ("open the task and return to the board", 4 of 5 failing before any merge). Route logging showed the rail's handler never ran for the Home and Tasks taps that followed the task thread's push; a tap sent later lands. Cause in the app not found (the rail is not animated; no overlay is mounted). `openKanbanSurface` now repeats a Native Tasks tap the rail did not react to and logs each repeat, so the drop stays visible: 6 of 6 since, 1 repeat. Open question: whether a real pointer can lose a tap the same way.
- **Failed steps say where the app was.** The runner attaches the open thread and the first texts on screen to a failed step (`screen:` in the log and the report).
- **A failed J4 leaves "Stream assistant messages" off**, and every later J4 in that session fails on "Streaming should start enabled". Relaunch after a J4 failure.
- **Launch every rung.** A module that throws while the main thread loads it passes typecheck, lint and every unit test. v1.1.0 is the proof.
- **A string that becomes a key is invisible to the compiler.** `comparison-cells` now reads every string the Native tree shows or announces and fails a cell that contains a bare catalog key (`nativeRawMessageKeys` in the report, "untranslated on Native" in the log). It covers the surfaces the cells open, not the whole app.
- **Server tests and the checkout's location.** Two `localImageRoute` tests need a checkout outside `/tmp` (macOS allowlists it for temporary images), and two `DatabaseLifecycleLock` tests need a temp path with no symlink: run them with `TMPDIR="$(cd "$TMPDIR" && pwd -P)"`. All four pass that way or in the main checkout; upstream's files are unchanged.
- **`apps/desktop/scripts/electron-launcher.test.mjs` is a `node:test` file.** A bare `vitest run` in `apps/desktop` reports it as "No test suite found" while its 19 tests pass.
- **Fixture.** A worktree has no fixture; link `.synara-desktop-comparison/fixture` to the main checkout's. Each launch clones it, so the migrations of the merged server never touch the canonical copy.

## Risks seen before starting

- **Lockfile.** `bun.lock` conflicts, and this branch just moved the Lynx toolchain. Resolve from upstream's lock, then re-add the Lynx workspace with the pinned bun and confirm the Lynx versions did not drift.
- **Transport.** `wsTransport.ts` changed by 2,086 lines; Lynx replaces the class and restates its members. Last time this was about 190 lines.
- **Contracts.** `ipc.ts`, `orchestration.ts` and `project.ts` conflict; the fork's additions there must survive for the Lynx host.
- **Fixture.** The comparison fixture was built by the October server. Migrations run forward, but the fixture may need rebuilding with real provider turns.
- **Electron reference.** After the merge Electron is the 2.4.1 app. Cell failures in stage 2 are the measurement, not regressions.
