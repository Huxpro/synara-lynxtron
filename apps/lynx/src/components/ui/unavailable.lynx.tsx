import { createContext, useContext, type ReactNode } from "@lynx-js/react";

import { toastManager } from "./toast.lynx";

export const LYNX_UNAVAILABLE_ACCESSIBILITY_VALUE = "Not available in the Native app yet";

/** Marks the control for tests and the harness; the dimming is `LYNX_UNAVAILABLE_STYLE`. */
export const LYNX_UNAVAILABLE_CLASS_NAME = "ui-unavailable";

// Inline, because a stylesheet rule would lose to each control's own `opacity` (hover, rest).
export const LYNX_UNAVAILABLE_STYLE = "opacity: var(--control-disabled-opacity);";

const LynxUnavailableContext = createContext<string | null>(null);

export function lynxUnavailableMessage(feature: string): string {
  return `${feature} is not available in the Native app yet`;
}

export function announceLynxUnavailable(feature: string) {
  "background only";
  toastManager.add({ type: "info", title: lynxUnavailableMessage(feature) });
}

/**
 * Marks the controls inside as a feature Electron has and the Native app does not yet:
 * they render dimmed and a tap says so instead of acting. `feature: null` is a no-op, so a
 * call site can pass a condition; drop the wrapper once the feature is ported.
 */
export function LynxUnavailable(props: {
  readonly feature: string | null;
  readonly children?: ReactNode;
}) {
  const parent = useContext(LynxUnavailableContext);
  return (
    <LynxUnavailableContext.Provider value={parent ?? props.feature}>
      {props.children}
    </LynxUnavailableContext.Provider>
  );
}

export function useLynxUnavailableFeature(): string | null {
  return useContext(LynxUnavailableContext);
}
