import type { ThreadId } from "@synara/contracts";
import {
  dispatchThreadRename,
  dispatchThreadTitleRegeneration,
} from "@synara-web/lib/threadRename";
import { t } from "~/i18n";
import { ensureNativeApi } from "~/nativeApi";

import { toastManager } from "../ui/toast.lynx";

// Upstream's slash command handlers (`hooks/useComposerSlashCommands.ts`) for the commands
// Lynx runs without a dialog or picker of their own; same calls, same toasts.

/** Upstream `compactProviderThread`. */
export function runLynxCompactSlashCommand(threadId: string, available: boolean): void {
  "background only";
  if (!available) {
    toastManager.add({
      type: "warning",
      title: t("common:compactIsUnavailable"),
      description: t("common:openAnActiveSupportedServerThreadBeforeCompactingContext"),
    });
    return;
  }
  void ensureNativeApi()
    .provider.compactThread({ threadId: threadId as ThreadId })
    .catch((error: unknown) => {
      toastManager.add({
        type: "error",
        title: t("common:couldNotCompactThread"),
        description:
          error instanceof Error
            ? error.message
            : t("common:anErrorOccurredWhileCompactingContext"),
      });
    });
}

/** Upstream `runFastSlashCommand` toasts after the toggle. */
export function announceLynxFastMode(enabled: boolean): void {
  "background only";
  toastManager.add({
    type: "success",
    title: enabled ? t("common:fastModeEnabled") : t("common:fastModeDisabled"),
  });
}

/** Upstream `runRenameSlashCommand` for a server thread: an exact title, or a regenerated one. */
export async function runLynxRenameSlashCommand(input: {
  readonly threadId: string;
  readonly args: string;
}): Promise<void> {
  "background only";
  try {
    const threadId = input.threadId as ThreadId;
    if (input.args.length > 0) {
      const outcome = await dispatchThreadRename({
        threadId,
        newTitle: input.args,
        unchangedTitles: [],
      });
      if (outcome === "renamed") {
        toastManager.add({ type: "success", title: t("common:threadRenamed") });
      } else if (outcome === "unavailable") {
        toastManager.add({ type: "warning", title: t("common:renameIsUnavailable") });
      } else {
        toastManager.add({ type: "info", title: t("common:threadTitleIsUnchanged") });
      }
      return;
    }
    const outcome = await dispatchThreadTitleRegeneration(threadId);
    if (outcome.status === "renamed") {
      toastManager.add({
        type: "success",
        title: t("common:threadRenamed"),
        description: outcome.title ?? undefined,
      });
    } else if (outcome.status === "no-context") {
      toastManager.add({
        type: "warning",
        title: t("common:nothingToRenameYet"),
        description: t("common:sendAMessageBeforeGeneratingAThreadTitle"),
      });
    } else if (outcome.status === "stale") {
      toastManager.add({
        type: "info",
        title: t("common:newerThreadTitleKept"),
        description: t("common:theGeneratedTitleWasDiscardedBecauseTheTitleChanged"),
      });
    } else if (outcome.status === "unavailable") {
      toastManager.add({ type: "warning", title: t("common:renameIsUnavailable") });
    } else {
      toastManager.add({ type: "info", title: t("common:threadTitleIsUnchanged") });
    }
  } catch (error) {
    toastManager.add({
      type: "error",
      title: t("common:couldNotRenameThread"),
      description:
        error instanceof Error ? error.message : t("common:anErrorOccurredWhileRenamingTheThread"),
    });
  }
}
