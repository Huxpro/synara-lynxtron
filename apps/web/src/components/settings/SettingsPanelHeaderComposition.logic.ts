// FILE: SettingsPanelHeaderComposition.logic.ts
// Purpose: Host-neutral projection of canonical settings panel title and description.

import { t } from "~/i18n";

import type { SettingsSectionId } from "../../settingsNavigation";
import { SETTINGS_NAV_ITEMS } from "../../settingsNavigation";

export function resolveSettingsPanelHeader(section: SettingsSectionId): {
  readonly title: string;
  readonly description: string;
} {
  const item = SETTINGS_NAV_ITEMS.find((candidate) => candidate.id === section);
  return {
    // Upstream keeps message keys in the taxonomy; callers translate at render time.
    title: t(item?.label ?? "settings:nav_general"),
    description: t(
      item?.description ?? "settings:chooseDefaultsForNewChatsNavigationAndTheEnvironment",
    ),
  };
}
