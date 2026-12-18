# Lynxtron 0.0.34 upgrade and re-verification (2026-12-17)

Branch: `huxcx/lynxtron-upgrade-0.0.34`. Machine: macOS arm64. Numbers only, no screenshots.

## Result

The Lynx renderer builds, loads and measures the same on Lynxtron 0.0.34 as on 0.0.28. No retained workaround could be removed: the engine (Lynx SDK 4.5) still has every limitation that was re-tested. Verifying the upgrade exposed five harness defects, all fixed; none was a product regression.

## What changed

| Package                                                 | From             | To                      |
| ------------------------------------------------------- | ---------------- | ----------------------- |
| `@lynx-js/lynxtron`, `-builder`, `-dev-plugins`         | 0.0.28           | 0.0.34                  |
| Lynx SDK reported by the DevTool                        | 4.3              | 4.5                     |
| `@lynx-js/react`                                        | 0.126.2          | 0.130.0                 |
| `preact` (`@lynx-js/internal-preact`)                   | 11.0.0-rc.1      | newer 11.0.0-rc.1 build |
| `@lynx-js/rspeedy`                                      | 0.18.0           | 0.19.4                  |
| `@lynx-js/react-rsbuild-plugin`                         | 0.20.3           | 0.22.8                  |
| `@rsbuild/core` / `@rspack/core`                        | 2.1.5 / 2.1.5    | 2.3.3 / 2.3.7           |
| `@lynx-js/types` / `@lynx-js/type-config`               | 4.3.0 / 4.2.0    | 4.5.0 / 4.5.0           |
| `@lynx-js/web-core` / `@lynx-js/web-elements`           | 0.26.2 / 0.12.12 | 0.30.0 / 0.12.22        |
| `@lynx-js/lynx-ui`                                      | 3.139            | 3.145                   |
| `@rstest/core` / `@rsbuild/plugin-type-check`           | 0.11.4 / 1.5.0   | 0.12.6 / 2.0.0          |
| `agent-lynx` (new devDependency, the DevTool connector) | —                | 0.16.6                  |

- The ReactLynx vendor patch was regenerated against 0.130.0 (the patched code is unchanged upstream).
- Two root overrides that pinned rstest's Rsbuild and the type-check plugin's tapable to the old toolchain were removed.
- `bun.lock` was written by the pinned bun 1.4.2. The 165 direct dependencies of the other workspaces resolve to the same versions as before; only root `preact` changed.
- Lynxtron's JavaScript API did not change: `apis/lynxtron.d.ts` is byte-identical to 0.0.28. Since 0.0.30 the runtime installs from a platform npm package instead of a postinstall download.

## Verification

| Check                                                     | Result                                                                                      |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Lynx typecheck, workspace typecheck                       | Pass (8/8 tasks)                                                                            |
| Lynx rstest suite                                         | 429 files, 1811 tests, 0 failed (same counts as the 0.0.28 baseline run the same day)       |
| Lynx production build, runtime verifier                   | Pass                                                                                        |
| `compare:desktop` certification                           | Both renderers certified on the fixture thread; `Cleanup verified`                          |
| Native cell matrix, dark/light × 1280×820/1440×900        | **24/24 base cells, 28/28 increments**; Native error console empty in all four              |
| J3 Explorer / Diff                                        | Electron 6/6; Native 6/6 in three consecutive runs (after the harness fix below)            |
| J4 Settings, J5 Automations, J6 Kanban / PR               | Pass on both renderers                                                                      |
| J1 new thread and real turns                              | Electron 6/6; Native 4/5 reached: "stop a streaming turn" did not interrupt (the known #35) |
| J7 provider handoff                                       | Native 7/7; Electron fails at "pick a Claude model" (3 attempts), not investigated          |
| J2 long transcript                                        | Not run                                                                                     |
| Browser pair (Web original ↔ Lynx for Web), dark 1280×820 | 6/13 cells before the upgrade, 6/13 after, same cells; Lynx page errors 10 → 0              |
| Browser pair, other three configurations                  | Not run                                                                                     |
| Packaging (`pack`), Windows, Linux                        | Not run                                                                                     |

Browser-pair detail, same machine, pre-upgrade tree in a throwaway worktree at `4f594d2f1`:

| Cell                                                     | 0.0.28 tree              | 0.0.34 tree                                   |
| -------------------------------------------------------- | ------------------------ | --------------------------------------------- |
| landing, settings, pr, automations, +settings-appearance | pass                     | pass                                          |
| thread, +landing-diff-dock                               | not measured (timeouts)  | not measured (same timeouts)                  |
| kanban                                                   | 14/16                    | 14/16                                         |
| +model-menu, +add-panel-menu, +automation-dialog         | fail, same controls      | fail, same controls                           |
| +automation-model-menu                                   | menu ≤2 px, 5/6 controls | menu ≤2 px after the settle fix, 5/6 controls |
| +kanban-new-task                                         | pass                     | pass (one load timeout in three runs)         |

The ten Lynx page errors on the old tree were web-core 0.26.2 logging `cannot find from for selector #synara-menu-trigger-N`; 0.30.0 does not log them.

## Workarounds re-tested on SDK 4.5

The table is in [`docs/lynxtron-runtime-compatibility.md`](../../docs/lynxtron-runtime-compatibility.md#0034-upgrade-2026-12-17). Summary: zero-BigInt loader, URL polyfill, WebSocket/crypto/storage shims, user-data isolation and DevTool port handling are still required; transform-origin is not improved; the ReactLynx patch made no measurable difference on 0.130.0 and is a removal candidate pending the dynamic-event probe; single-line `<input>` and pseudo-classes were not re-tested.

## Harness defects found and fixed

| Defect                                                                                                                                                   | Fix                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Every Native script imported a connector from a skill checkout under one user's home; the skill no longer ships it, so `compare:desktop` could not start | `scripts/lynx-devtool-connector.mjs` loads it from the `agent-lynx` devDependency, through its daemon |
| The browser pair needed a global `turbo` (`spawn turbo ENOENT`, reported as a server timeout)                                                            | The launcher adds the workspace's `node_modules/.bin` to the child's PATH                             |
| Stopping Lynxtron by signal made macOS show a "reopen its windows?" dialog at the next launch                                                            | The launcher passes `-ApplePersistenceIgnoreState YES`                                                |
| J3's Native target `Open src/math.ts` matched a transcript file card (added in #94) instead of the Explorer row; the search step passed vacuously        | Label targets can be scoped by class; J3's rows are scoped to `ExplorerDockEntry`                     |
| `automation-model-menu` tapped its trigger while a Lynx-for-Web dialog was still in its entering pose                                                    | `settledBox` takes a quiet period; the increment waits it out                                         |

## Open

- **Lynx for Web dialog enter.** A dialog holds `opacity: 0; scale(0.98)` for about 380 ms and then jumps to place, before and after the upgrade. Native was not measured. A menu opened inside that window is anchored 5 px off.
- **J7 on Electron** fails at the Claude model row; **J1 Stop on Native** is the known #35.
- **ReactLynx patch removal** needs the host-input probe run on unpatched 0.130.0.
- `apps/lynx/scripts/capture.sh` called the removed skill CLI and nothing current used it; deleted with the v1.0.4 merge (the plan log still names it, as history).
