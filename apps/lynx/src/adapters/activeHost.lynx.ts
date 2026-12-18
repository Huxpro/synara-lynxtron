// FILE: adapters/activeHost.lynx.ts
// Purpose: Lynx port of upstream's `apps/web/src/lib/hosts/activeHost.ts`.
//   Upstream (v1.5.0) opens another computer as a workspace frame and steers the web
//   router (`appNavigation.ts`) to enter and leave it. Lynx has no such frames and its own
//   router, and remote connections are not ported: there is never an active host.
// Layer: Lynx adapter (replaces the upstream module, see `lynxResourceReplacements`)

import type { ActiveHost } from "@synara-web/lib/hosts/activeHost";

export type { ActiveHost };

export function readActiveHost(): ActiveHost | null {
  return null;
}

export function readLegacyActiveHost(): ActiveHost | null {
  return null;
}

export async function activateHost(_host: ActiveHost): Promise<void> {
  throw new Error("Remote connections are not available in this app.");
}

/** Upstream returns to the local computer; Lynx is always on it. */
export function deactivateHost(): void {}

export function clearLegacyActiveHost(): void {}
