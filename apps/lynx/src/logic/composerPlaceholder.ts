import { t } from "~/i18n";

export type ChatComposerSessionPhase = "disconnected" | "connecting" | "running" | "ready";

/**
 * A thread session's phase from its status. Accepts both the web store's legacy statuses
 * (`closed`, `connecting`) and the raw orchestration ones they map from (`idle` and
 * `stopped` → closed, `starting` → connecting); no session reads as disconnected.
 */
export function resolveSessionPhase(status: string | null | undefined): ChatComposerSessionPhase {
  if (!status || status === "closed" || status === "idle" || status === "stopped") {
    return "disconnected";
  }
  if (status === "connecting" || status === "starting") return "connecting";
  if (status === "running") return "running";
  return "ready";
}

/** The thread composer's placeholder, in upstream's order: the most specific pending interaction first. */
export function resolveChatComposerPlaceholder(input: {
  readonly approvalPending: boolean;
  /** The active pending question, if any; `freeform` when it offers no options. */
  readonly pendingQuestion: { readonly freeform: boolean } | null;
  readonly planFollowUp: boolean;
  readonly subagent: boolean;
  readonly phase: ChatComposerSessionPhase;
}): string {
  if (input.approvalPending) return t("chat:placeholder_resolveApproval");
  if (input.pendingQuestion) {
    return input.pendingQuestion.freeform
      ? t("chat:placeholder_typeAnswer")
      : t("chat:orTypeYourOwnAnswer");
  }
  if (input.planFollowUp) return t("chat:placeholder_refinePlan");
  if (input.subagent) return t("chat:messageThisSubagent");
  if (input.phase === "running") return t("chat:placeholder_followUp");
  return t("chat:doAnythingInSynara");
}

const COMPOSER_EDITOR_HORIZONTAL_CHROME_PX = 68;
const COMPOSER_EDITOR_LINE_HEIGHT_PX = 19.5;

export function resolveEmptyComposerEditorMinHeightPx(input: {
  readonly availableWidthPx: number | null | undefined;
  readonly chatFontSizePx: number;
  readonly placeholder?: string;
}): number {
  const placeholder = input.placeholder ?? t("chat:doAnythingInSynara");
  const availableWidthPx =
    Number.isFinite(input.availableWidthPx) && (input.availableWidthPx ?? 0) > 0
      ? input.availableWidthPx!
      : 736;
  const textWidthPx = Math.max(1, availableWidthPx - COMPOSER_EDITOR_HORIZONTAL_CHROME_PX);
  const estimatedCharacterWidthPx = Math.max(1, input.chatFontSizePx * 0.5);
  const lineCount = Math.min(
    6,
    Math.max(2, Math.ceil((placeholder.length * estimatedCharacterWidthPx) / textWidthPx)),
  );
  return lineCount * COMPOSER_EDITOR_LINE_HEIGHT_PX;
}
