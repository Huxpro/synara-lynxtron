# @synara/lynx

Lynxtron desktop client for Synara. This app lives in the main Synara
workspace so its ReactLynx adapters and the canonical Web compositions change
atomically.

## Architecture

- `src/app` owns the memory-history router and six product surfaces.
- `src/adapters` maps physical-shared Web compositions to Lynx elements.
- `src/components` contains the bounded Native islands: transcript list,
  Markdown, textarea Composer, Sidebar host controller, and Lynx UI primitives.
- `src/platform` contains storage, socket, clipboard, dialog, timer, motion,
  and accessibility announcement ports.
- `src/main` contains the Lynxtron desktop/Web hosts.
- `lynx.config.ts` resolves `@synara-web` and `~` directly to
  `../web/src`; shared model sources resolve to `../../packages/shared`.
  No sibling-repository alias or copied Web JSX is used.

The migration SSOT lives in `plan/`, with Phase 0 spike conclusions in
`spikes/`; screenshots and evidence live under the repository-root `shots/`.
The former `synara-lynx` staging directory was retired on 2026-09-29 after the
files referenced from this tree were moved here. Historical notes under
`docs/` describe the compiler probes and packaging gates that established the
current implementation. See
[`docs/lynxtron-runtime-compatibility.md`](docs/lynxtron-runtime-compatibility.md)
for the current runtime version, vendor-patch inventory, Synara-side
workarounds, and the 0.0.21 regression status.

## Commands

Run from this directory:

```sh
bun run dev
bun run build
bun run test -- <test files>
bun run start
bun run pack
```

Never use `bun test`; it bypasses the configured Rstest command.

### Local backend from source

Run `bun run start:standalone` in `apps/lynx` with the repository's Node version on PATH. This builds the server and desktop client. When `SYNARA_WS_URL` is unset, the Lynxtron main process starts the same `apps/server/dist/index.mjs` that Electron runs, using a separate Node executable. The child listens on loopback with a per-launch token. The first native RPC waits for the child's startup-ready IPC message. Startup failure or unexpected backend exit closes the host. Closing the host releases the server's parent-stdin lease.

The default backend data directory is `synara-lynx-slice/backend` under the Lynx user data directory. Use a dedicated `SYNARA_LYNX_BACKEND_HOME` for isolated runs. Never point it at an installed flavor's data. An explicit `SYNARA_WS_URL` selects an external backend and takes precedence over local ownership. Existing `bun run start` and `bun run dev` keep their external endpoint behavior.

This path targets source builds. It requires Node and the server workspace dependencies. It does not package a Node runtime, implement Electron's browser automation pipe or CUA host, or restart a crashed server.

### Installing both apps side by side

`apps/lynx/scripts/install-local-apps.sh [git-ref]` (default `origin/main`) builds both renderers from one commit and installs them into `/Applications`:

| App                   | Built from                                                                       | Data home                                     |
| --------------------- | -------------------------------------------------------------------------------- | --------------------------------------------- |
| `Synara Canary.app`   | `dist:desktop:artifact --flavor canary`, unsigned; the production updater is off | `~/.synara-canary`                            |
| `Synara Lynxtron.app` | `lynxtron-builder --mac dir`, ad-hoc signed, owned backend                       | `~/.synara-lynxtron` (`SYNARA_LYNXTRON_HOME`) |

The build runs in a dedicated clone, `~/.cache/synara-lynxtron/source` (`SYNARA_LOCAL_APPS_SOURCE`). The Lynxtron app is not self-contained: its `Info.plist` `LSEnvironment` points the owned backend at that clone's `apps/server/dist/index.mjs` and at the Node binary from `SYNARA_LOCAL_APPS_NODE` (default `node` on `PATH`), so keep the clone in place and rerun the script to update. The script refuses to replace an app with another bundle identifier or one that is running. `bun run canary:*` uses the same `~/.synara-canary` data home; do not run both at once.

## Product boundaries

- Web composition, copy, ordering, tokens, and state semantics remain the
  canonical source.
- Native `<list>`, scroll ownership, Markdown rendering, textarea editing,
  platform ports, and host Elements adapters are explicit platform splits.
- Terminal, browser, and PDF remain first-release placeholders/hard islands;
  this app does not imitate unavailable runtimes.
- Lynxtron 0.0.21 still does not expose Lynx content as macOS accessibility
  children, so application accessibility semantics are verified independently
  from the host screen-reader gap.
