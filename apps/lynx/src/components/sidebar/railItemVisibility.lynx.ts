// FILE: railItemVisibility.lynx.ts
// Purpose: Which rail items the user hides, as upstream's Customize stores it
//   (`hiddenRailItems` in app settings, default `DEFAULT_HIDDEN_RAIL_ITEMS`).
// Why: since upstream v2.3.0 the default rail hides Spaces, Tasks, Code review, Automations
//   and Hubs. Native must read the same setting and let the user change it, or those
//   pages lose their only entry point.

import { useCallback, useEffect, useState } from "@lynx-js/react";
import {
  DEFAULT_HIDDEN_RAIL_ITEMS,
  normalizeHiddenRailItems,
  type RailOrderableItemId,
} from "@synara-web/appRail.logic";
import { resolveTasksSurfaceSlot } from "@synara-web/sidebarNavOrdering";

import {
  mergeStoredAppSettings,
  readStoredAppSettingsRecord,
} from "../../app/storedAppSettings.lynx";

/**
 * The hidden items, with Tasks standing in Kanban's slot (Native shows the Tasks item
 * only), exactly as upstream's Sidebar resolves the setting before using it.
 */
export function readHiddenRailItems(): RailOrderableItemId[] {
  const stored = readStoredAppSettingsRecord().hiddenRailItems;
  const hidden = Array.isArray(stored)
    ? normalizeHiddenRailItems(stored.filter((entry): entry is string => typeof entry === "string"))
    : [...DEFAULT_HIDDEN_RAIL_ITEMS];
  return resolveTasksSurfaceSlot(hidden, true);
}

const listeners = new Set<() => void>();

/** Upstream's `handleRailItemVisibleChange`. */
export function writeRailItemVisible(id: RailOrderableItemId, visible: boolean): void {
  "background only";
  const hidden = readHiddenRailItems().filter((entry) => entry !== id);
  mergeStoredAppSettings({ hiddenRailItems: visible ? hidden : [...hidden, id] });
  for (const listener of listeners) listener();
}

export function useHiddenRailItems(): {
  readonly hidden: readonly RailOrderableItemId[];
  readonly setItemVisible: (id: RailOrderableItemId, visible: boolean) => void;
} {
  const [hidden, setHidden] = useState(readHiddenRailItems);
  useEffect(() => {
    "background only";
    const refresh = () => setHidden(readHiddenRailItems());
    listeners.add(refresh);
    // Storage may have finished loading between the first render and this effect.
    refresh();
    return () => {
      listeners.delete(refresh);
    };
  }, []);
  const setItemVisible = useCallback((id: RailOrderableItemId, visible: boolean) => {
    "background only";
    writeRailItemVisible(id, visible);
  }, []);
  return { hidden, setItemVisible };
}
