// FILE: pin.logic.ts
// Purpose: Platform-neutral copy policy for pin and unpin affordances.

import { t } from "~/i18n";

/** Accessible verb for a pin toggle: "Pin <target>" when unpinned, "Unpin <target>" when pinned. */
export function pinActionLabel(target: string, pinned: boolean): string {
  return t("chat:symbol7", {
    value0: pinned ? t("chat:pinned_unpin") : t("common:pin"),
    value1: target,
  });
}
