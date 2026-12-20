import pauseSvg from "@synara-central-icons-fill/pause.svg?raw";
import type {
  QueuedComposerPause,
  QueuedComposerPauseReason,
} from "@synara-web/lib/queuedComposerPause";
import { t } from "~/i18n";

import { useTheme } from "../../adapters/useTheme.lynx";
import { Hugeicon } from "../../lib/hugeicons.lynx";
import { EllipsisIcon, Trash2 } from "../../lib/icons.lynx";
import { colorizeLynxSvg } from "../../lib/themedSvg.lynx";
import { Button } from "../ui/button.lynx";
import { IconButton } from "../ui/icon-button.lynx";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu.lynx";
import type { LynxQueuedComposerTurn } from "./composerQueue.lynx";
import "./composer-queued-header.css";

// Upstream's copy (`ComposerQueuedHeader.tsx`), which also holds the preview helper below; that
// module renders through the DOM-only ChatMarkdown, so Lynx shows the same line as plain text.
const PAUSE_DETAIL_BY_REASON: Record<QueuedComposerPauseReason, string> = {
  stopped: "Paused after you stopped the turn",
  error: "Paused after an error",
  "usage-limit": "Paused: usage limit",
};

export function compactQueuedComposerPreview(value: string): string {
  const firstLine =
    value
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? "";
  if (firstLine.length === 0) return "Queued follow-up";
  if (/^(?:`{3,}|~{3,})/.test(firstLine)) return "Code block";
  const normalized = firstLine
    .replace(/^#{1,6}\s+/, "")
    .replace(/^>\s?/, "")
    .replace(/^- \[[ xX]\]\s+/, "")
    .replace(/^[-*+]\s+/, "")
    .replace(/^\d+[.)]\s+/, "")
    .trim();
  return normalized.length > 0 ? normalized : "Queued follow-up";
}

export function ComposerQueuedHeader(props: {
  readonly queuedTurns: ReadonlyArray<LynxQueuedComposerTurn>;
  readonly pause: QueuedComposerPause | null;
  readonly steerDisabled: boolean;
  readonly onSteer: (turn: LynxQueuedComposerTurn) => void;
  readonly onRemove: (turn: LynxQueuedComposerTurn) => void;
  readonly onEdit: (turn: LynxQueuedComposerTurn) => void;
  readonly onResume: () => void;
}) {
  const { svgColors } = useTheme();
  if (props.queuedTurns.length === 0) return null;
  const firstTurn = props.queuedTurns[0]!;
  return (
    <view className="ComposerQueuedHeaderLynx">
      {props.pause ? (
        <view
          className="ComposerQueuedRowLynx"
          style={
            props.pause.reason === "stopped"
              ? undefined
              : { backgroundColor: svgColors.statusWarningSurface }
          }
          data-testid="queued-follow-up-paused-notice"
        >
          <view className="ComposerQueuedRowMainLynx">
            <svg
              className="ComposerQueuedIconLynx"
              content={colorizeLynxSvg(pauseSvg, svgColors.mutedForeground)}
            />
            <text className="ComposerQueuedPauseTextLynx">
              <text className="ComposerQueuedPauseTitleLynx">{t("chat:queuePaused")}</text>
              {` · ${PAUSE_DETAIL_BY_REASON[props.pause.reason]}`}
            </text>
          </view>
          <view className="ComposerQueuedActionsLynx">
            <Button
              variant="outline"
              size="chip"
              shape="capsule"
              disabled={props.steerDisabled}
              onClick={() => props.onResume()}
            >
              {t("chat:detail_resume")}
            </Button>
            <Button
              variant="outline"
              size="chip"
              shape="capsule"
              onClick={() => props.onEdit(firstTurn)}
            >
              {t("git:profile_edit")}
            </Button>
          </view>
        </view>
      ) : null}
      {props.queuedTurns.map((turn, index) => (
        <view
          key={turn.id}
          className={`ComposerQueuedRowLynx ComposerQueuedRowLynx--compact${
            index > 0 || props.pause ? " ComposerQueuedRowLynx--divided" : ""
          }`}
          data-testid="queued-follow-up-row"
        >
          <view className="ComposerQueuedRowMainLynx">
            <Hugeicon
              name="SteerIcon"
              className="ComposerQueuedIconLynx"
              color="var(--muted-foreground)"
            />
            <text className="ComposerQueuedPreviewLynx">
              {compactQueuedComposerPreview(turn.previewText)}
            </text>
          </view>
          <view className="ComposerQueuedActionsLynx">
            <Button
              variant="ghost"
              size="chip"
              disabled={props.steerDisabled}
              aria-label={t("chat:queuedActions_steer")}
              onClick={() => props.onSteer(turn)}
            >
              <Hugeicon name="SteerIcon" className="ComposerQueuedChipIconLynx" />
              <text className="LxButton__text">{t("chat:queuedActions_steer")}</text>
            </Button>
            <IconButton
              variant="ghost"
              size="icon-chip"
              label={t("chat:queuedActions_deleteQueued")}
              onClick={() => props.onRemove(turn)}
            >
              <Trash2 size={14} />
            </IconButton>
            <Menu>
              <MenuTrigger
                ariaLabel={t("chat:queuedActions_queuedActions")}
                render={
                  <Button
                    variant="ghost"
                    size="icon-chip"
                    aria-label={t("chat:queuedActions_queuedActions")}
                  />
                }
              >
                <EllipsisIcon size={14} />
              </MenuTrigger>
              <MenuPopup align="end" side="top" sideOffset={6}>
                <MenuItem onClick={() => props.onEdit(turn)}>
                  {t("chat:editQueuedFollowUp")}
                </MenuItem>
              </MenuPopup>
            </Menu>
          </view>
        </view>
      ))}
    </view>
  );
}
