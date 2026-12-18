// FILE: adapters/connectionClients.lynx.ts
// Purpose: Lynx port of upstream's `apps/web/src/lib/hosts/connectionClients.ts`.
//   Upstream (v1.5.0) owns its transports there: one to the local server (the controller)
//   and, when the window controls another computer, a second one to that computer (the
//   execution). The second path opens a socket to a URL the renderer builds and steers the
//   web router. Lynx controls only the local computer, through the host-owned transport,
//   so both roles are that one transport and no execution context is ever initialized;
//   upstream reads a missing context as "local".
// Layer: Lynx adapter (replaces the upstream module, see `lynxResourceReplacements`)

import { WsTransport } from "./wsTransport.lynx";

let clients: { controller: WsTransport; execution: WsTransport } | undefined;

/**
 * Upstream resets resume cursors and the device/computer caches from this handler when the
 * server instance changes. The Lynx transport does that itself (`adoptCompatibility`).
 */
export function setExecutionGenerationHandler(_handler: () => void): void {}

export function getConnectionClients(): { controller: WsTransport; execution: WsTransport } {
  if (!clients) {
    const local = new WsTransport();
    clients = { controller: local, execution: local };
  }
  return clients;
}

/** Upstream verifies the selected remote computer here; Lynx has none to verify. */
export async function bootstrapExecutionContext(): Promise<void> {}

export async function disposeConnectionClients(): Promise<void> {
  const current = clients;
  clients = undefined;
  await current?.controller.dispose();
}

/** Controller reconnects refetch account state without touching execution stores. */
export function onControllerStateChange(
  listener: Parameters<WsTransport["onStateChange"]>[0],
): () => void {
  return getConnectionClients().controller.onStateChange(listener, { replayCurrent: true });
}
