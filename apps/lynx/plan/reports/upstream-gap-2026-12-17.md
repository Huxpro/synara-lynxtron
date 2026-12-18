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

| Stage | Work                                                                                                                                                                                                                        | Gate specifics                                                                                                                                            |
| ----: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
|     0 | Toolchain: Lynxtron 0.0.34, ReactLynx 0.130 (**done**, [report](lynxtron-upgrade-2026-12-17.md))                                                                                                                            | 24/24 cells, 28/28 increments                                                                                                                             |
|     1 | Merge `upstream/main` under the 10-09 policy (upstream wins in upstream-owned files; fork hooks re-applied in their smallest form). Restate the transport's new members, regenerate the EventRouter, update the router shim | Lynx builds and loads against the 2.4.1 server; J1 and J3–J7 pass on Native. Cells are re-measured, not required to pass: Electron is now a different app |
|     2 | Re-baseline the cells against the 2.4.1 Electron app and list every cell that moved, per surface                                                                                                                            | A table of deltas per cell; named exemptions for upstream redesigns not yet ported                                                                        |
|     3 | Shell and sidebar deltas from stage 2 (`+` after tabs, mark all read, usage rings, nested subagent threads)                                                                                                                 | landing, thread, kanban, pr, automations cells                                                                                                            |
|     4 | Transcript rows: tool-run folding, working indicator, tables, attachments; Mermaid as its code fallback first                                                                                                               | thread cell, the message-formats fixture thread, J1, J2                                                                                                   |
|     5 | Settings navigation and provider accounts                                                                                                                                                                                   | settings cell and increments, J4                                                                                                                          |
|     6 | Subagents: list, child threads, composer strip                                                                                                                                                                              | a new workflow (J8) that runs a real delegated turn                                                                                                       |
|     7 | Code review additions; composer additions                                                                                                                                                                                   | pr cell, J6; J1                                                                                                                                           |
|     8 | Remote, Alto products                                                                                                                                                                                                       | decided per product; each needs an account and a second machine to verify                                                                                 |

Stage 1 is the only stage that cannot be split: the server, contracts and shared packages move together. Everything after it is one surface at a time.

## Risks seen before starting

- **Lockfile.** `bun.lock` conflicts, and this branch just moved the Lynx toolchain. Resolve from upstream's lock, then re-add the Lynx workspace with the pinned bun and confirm the Lynx versions did not drift.
- **Transport.** `wsTransport.ts` changed by 2,086 lines; Lynx replaces the class and restates its members. Last time this was about 190 lines.
- **Contracts.** `ipc.ts`, `orchestration.ts` and `project.ts` conflict; the fork's additions there must survive for the Lynx host.
- **Fixture.** The comparison fixture was built by the October server. Migrations run forward, but the fixture may need rebuilding with real provider turns.
- **Electron reference.** After the merge Electron is the 2.4.1 app. Cell failures in stage 2 are the measurement, not regressions.
