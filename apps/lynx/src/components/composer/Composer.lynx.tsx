import {
  useCoordinatorThreadIds,
  useProjectAgentSummariesStore,
} from "@synara-web/components/chat/project/useProjectAgentSummaries";
import { retainComposerAttachmentSend } from "./composerAttachmentOwnership.lynx";
import type { ComposerRecoveryActions } from "../../app/TranscriptCardActions.lynx";
import { getThreadFromState } from "@synara-web/threadDerivation";
import {
  canResumeTurn,
  RESUME_TURN_COMMAND_TYPE,
} from "../../generated/transcriptCardActions.generated";
import type { TurnId } from "@synara/contracts";
import {
  useEffect,
  useInitData,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "@lynx-js/react";
import type { ReactNode } from "react";
import { pendingRequestInstanceKey } from "@synara/shared/threadSummary";
import { useStore } from "@synara-web/store";
import { createThreadSelector } from "@synara-web/storeSelectors";
import { useChatPendingInteractions } from "../../generated/pendingInteractions.generated";
import { PendingApprovalPanel } from "./PendingApprovalPanel.lynx";
import { PendingUserInputPanel } from "./PendingUserInputPanel.lynx";
import { serverConfigQueryOptions } from "@synara-web/lib/serverReactQuery";
import { projectSearchEntriesQueryOptions } from "@synara-web/lib/projectReactQuery";
import {
  providerComposerCapabilitiesQueryOptions,
  providerModelsQueryOptions,
  providerSkillsQueryOptions,
  supportsThreadCompaction,
} from "@synara-web/lib/providerDiscoveryReactQuery";
import { parseFastSlashCommandAction } from "@synara-web/composerSlashCommands";
import { t } from "~/i18n";
import { useNavigate } from "../../adapters/reactRouter.lynx";
import {
  announceLynxFastMode,
  runLynxCompactSlashCommand,
  runLynxRenameSlashCommand,
} from "./composerSlashActions.lynx";
import { getRectByRef } from "@lynx-js/lynx-ui";
import type { NodesRef } from "@lynx-js/types";
import { useQuery } from "@tanstack/react-query";
import { PROVIDER_DISPLAY_NAMES } from "@synara/contracts";
import type {
  ChatAssistantSelectionAttachment,
  ModelSelection,
  ProviderKind,
  ProviderMentionReference,
  ProviderSkillReference,
  ServerProviderStatus,
  OrchestrationThreadActivity,
  RuntimeMode,
} from "@synara/contracts";
import agentMentionSvg from "@synara-central-icons/robot.svg?raw";
import skillSvg from "@synara-central-icons/building-blocks.svg?raw";
import terminalSvg from "@synara-central-icons/console.svg?raw";
import {
  resolveChatComposerPlaceholder,
  resolveEmptyComposerEditorMinHeightPx,
  resolveSessionPhase,
} from "../../logic/composerPlaceholder";
import { DEFAULT_CHAT_FONT_SIZE_PX, normalizeChatFontSizePx } from "@synara-web/chatFontSize";

import {
  useComposerDraftStore,
  type LynxComposerDraftContent,
} from "../../adapters/composerDraftStore.lynx";
import { toastManager } from "../ui/toast.lynx";
import { useComposerProviderHandoff } from "./useComposerProviderHandoff.lynx";
import { deriveQueuedComposerPause } from "@synara-web/lib/queuedComposerPause";
import { ComposerQueuedHeader } from "./ComposerQueuedHeader.lynx";
import {
  buildLynxQueuedPreviewText,
  readLynxFollowUpBehavior,
  useLynxComposerQueue,
  useLynxComposerQueueStore,
  type LynxQueuedComposerTurn,
} from "./composerQueue.lynx";
import { resolveNativeComposerMaxLines } from "./composerNativeLines.logic";
import { useTheme } from "../../adapters/useTheme.lynx";
import { ClockIcon, ExternalLinkIcon } from "../../lib/icons.lynx";
import { colorizeLynxSvg } from "../../lib/themedSvg.lynx";
import { dialogs } from "../../platform/dialogs";
import { bridgeCall, onGlobalEvent } from "../../platform/bridge";
import {
  claimComposerInputFocus,
  subscribeTerminalInputFocusOwner,
} from "../../platform/inputFocusOwnership.lynx";
import { clipboard as clipboardPort } from "../../platform/clipboard";
import { sleepOnHost } from "../../platform/timer";
import { resolveNativeAssistantDeliveryMode } from "../../app/queries";
import { useSidebarSnapshot } from "../../app/sidebarSnapshot.lynx";
import {
  splitPromptIntoComposerSegments,
  type ComposerPromptSegment,
} from "@synara-web/composer-editor-mentions";
import { detectComposerTrigger, type ComposerTrigger } from "@synara-web/composer-logic";
import {
  ComposerCommandMenuComposition,
  type ComposerCommandItem,
} from "@synara-web/components/chat/ComposerCommandMenuComposition";
import { buildWorkspacePathComposerItems } from "@synara-web/components/chat/ComposerPathMentionItems";
import { buildThreadMentionComposerItems } from "@synara-web/components/chat/ComposerThreadMentionItems";
import { ComposerExtrasMenuComposition } from "@synara-web/components/chat/ComposerExtrasMenuComposition";
import { getComposerTraitSelection } from "@synara-web/components/chat/composerTraits";
import {
  buildSkillSearchFields,
  providerSkillDisplayName,
  rankProviderDiscoveryItems,
} from "@synara-web/lib/providerDiscovery";
import { resolveRuntimeModelDescriptor } from "@synara-web/components/chat/runtimeModelCapabilities";
import {
  accessModeModelSelectionToPersist,
  autoWaitsForProviderHandoff,
  persistModelSelectionBeforeRuntimeMode,
} from "@synara-web/components/ChatView.logic";
import { providerSupportsAutoRuntimeMode } from "@synara-web/lib/runtimeMode";
import { findProviderStatus } from "@synara-web/lib/providerAvailability";
import { ComposerRuntimeModeControl } from "./ComposerRuntimeModeControl.lynx";
import {
  COMPOSER_FOOTER_MAX_TIER,
  composerFooterPlanForTier,
  resolveNextComposerFooterTier,
  shouldUseCompactComposerFooter,
  type ComposerFooterTierStep,
} from "@synara-web/components/composerFooterLayout";
import {
  deriveCumulativeCostUsd,
  deriveContextWindowMeterDisplay,
  deriveLatestContextWindowState,
} from "@synara-web/lib/contextWindow";
import { ComposerContextWindowMeterElement } from "../../adapters/ComposerInputCompositionElements.lynx";
import { ComposerReferenceAttachmentsComposition } from "@synara-web/components/chat/ComposerReferenceAttachmentsComposition";
import {
  ComposerEditorRegionComposition,
  ComposerFooterContentComposition,
  ComposerFooterRowComposition,
  ComposerInputSurfaceComposition,
  ComposerPrimaryActionComposition,
} from "@synara-web/components/chat/ComposerInputComposition";
import { ComposerLifecycleStatus } from "@synara-web/components/chat/ComposerLifecycleStatus";
import {
  ComposerFooterMeasureContext,
  ComposerRowClusterElement,
  ComposerStatusRowElement,
  type ComposerFooterMeasure,
} from "../../adapters/ComposerInputCompositionElements.lynx";
import { resolveComposerSingleRow, resolveComposerSurfaceWidthPx } from "./composerSingleRow.logic";
import {
  formatComposerSkillChipLabel,
  formatComposerSlashCommandChipLabel,
  resolveAgentChipColor,
} from "@synara-web/components/composerInlineChip.logic";
import { buildModelSelection, buildNextProviderOptions } from "@synara-web/providerModelOptions";
import { isProviderKind } from "@synara-web/providerOrdering";
import {
  appendPastedTextToEditablePrompt,
  createPastedTextDraft,
  type PastedTextDraft,
} from "@synara-web/lib/composerPastedText";
import type { FileCommentDraft } from "@synara-web/lib/fileComments";
import type { TerminalContextDraft } from "@synara-web/lib/terminalContext";
import { ensureNativeApi } from "~/nativeApi";
import {
  buildComposerInteractionModeSetCommand,
  buildComposerSendText,
  buildComposerRuntimeModeSetCommand,
  buildComposerTurnInterruptCommand,
  buildComposerTurnStartCommand,
  isConnectingComposerSession,
  isRunningComposerSession,
  resolveComposerSubmission,
  dispatchComposerTurnAfterStaging,
  runComposerOutgoingSend,
} from "./composerDispatch.logic";
import {
  hasActiveComposerSend,
  runComposerSendOnce,
  subscribeComposerSends,
} from "@synara-web/lib/composerSendOwnership";
import { resolveComposerInputTransition } from "./composerPastedTextInput.logic";
import {
  cutComposerNativeEditorSelection,
  normalizeComposerNativeEditorSnapshot,
  selectAllComposerNativeEditor,
  type ComposerNativeEditorSnapshot,
} from "./composerNativeEditor.logic";
import {
  consumeComposerNativeValueAck,
  type ComposerNativeValueAck,
} from "./composerNativeValueAck.logic";
import {
  createComposerEditorHistory,
  pushComposerEditorHistory,
  redoComposerEditorHistory,
  undoComposerEditorHistory,
  type ComposerEditorHistorySnapshot,
} from "./composerEditorHistory.logic";
import {
  applyNativeComposerDisplayEdit,
  createNativeComposerDraftProjection,
  displayOffsetForCanonicalOffset,
  nativeComposerEditorNeedsSync,
  type NativeComposerDisplayToken,
} from "./composerDraftProjection.logic";
import {
  releasePickedComposerFile,
  resolvePickedComposerFiles,
  stageNativeComposerFiles,
  type NativeComposerFileAttachment,
  type NativeComposerImageAttachment,
} from "./composerAttachments.lynx";
import { ComposerModelPicker } from "./ComposerModelPicker.lynx";
import { ComposerVoiceButton, ComposerVoiceRecorderBar } from "./ComposerVoiceControls.lynx";
import { useNativeComposerVoice } from "./useNativeComposerVoice.lynx";
import { ExpandedImageOverlay, type NativeExpandedImagePreview } from "./ExpandedImageOverlay.lynx";
import { FileEntryIcon } from "../FileEntryIcon.lynx";
import { Button } from "../ui/button";
import { hostKeyHandler } from "../ui/keyEvent.lynx";
import {
  buildLynxAgentMentionItems,
  buildLynxSlashCommandItems,
  resolveLynxAgentMentionSelection,
  resolveLynxPathMentionSelection,
  resolveLynxSkillSelection,
  resolveLynxSlashCommandSelection,
  resolveLynxThreadMentionSelection,
} from "./composerCommandMenu.logic";
import {
  findComposerMenuActiveItem,
  nudgeComposerMenuActiveItemId,
  resolveComposerMenuActiveItemId,
} from "./composerMenuNavigation.logic";

import "./composer.css";
import "./composer-tray.css";
import { NativeTextField } from "../ui/native-text-field.lynx";

type ComposerTokenSegment = Exclude<ComposerPromptSegment, { readonly type: "text" }>;
const EMPTY_ASSISTANT_SELECTIONS: ReadonlyArray<ChatAssistantSelectionAttachment> = [];
const EMPTY_MENTIONS: ReadonlyArray<Extract<ComposerCommandItem, { type: "thread" }>["mention"]> =
  [];
const EMPTY_PASTED_TEXTS: ReadonlyArray<PastedTextDraft> = [];
const EMPTY_FILES: ReadonlyArray<NativeComposerFileAttachment> = [];
const EMPTY_IMAGES: ReadonlyArray<NativeComposerImageAttachment> = [];
const EMPTY_NON_PERSISTED_IMAGE_IDS: ReadonlyArray<string> = [];
const EMPTY_FILE_COMMENTS: ReadonlyArray<FileCommentDraft> = [];
const EMPTY_SKILLS: ReadonlyArray<ProviderSkillReference> = [];
const EMPTY_TERMINAL_CONTEXTS: ReadonlyArray<TerminalContextDraft> = [];
const EMPTY_COMMAND_ITEMS: ReadonlyArray<ComposerCommandItem> = [];
// Match the web composer's "@" path search (ChatView COMPOSER_PATH_QUERY_DEBOUNCE_MS, limit 80).
const COMPOSER_PATH_QUERY_DEBOUNCE_MS = 120;
const COMPOSER_PATH_QUERY_LIMIT = 80;
interface ComposerEditorHistoryContext {
  readonly mentions: ReadonlyArray<ProviderMentionReference>;
  readonly pastedTexts: ReadonlyArray<PastedTextDraft>;
  readonly skills: ReadonlyArray<ProviderSkillReference>;
  readonly terminalContexts: ReadonlyArray<TerminalContextDraft>;
}
function segmentLabel(segment: ComposerTokenSegment): string {
  if (segment.type === "mention") return segment.path.split(/[\\/]/).pop() || segment.path;
  if (segment.type === "skill") return formatComposerSkillChipLabel(segment.name);
  if (segment.type === "slash-command") {
    return formatComposerSlashCommandChipLabel(segment.command);
  }
  if (segment.type === "agent-mention") return `@${segment.alias}`;
  if (segment.type === "terminal-context") {
    return segment.context?.terminalLabel ?? "Terminal context";
  }
  return segment.url;
}

function ComposerTokenIcon(props: {
  readonly kind: ComposerTokenSegment["type"] | NativeComposerDisplayToken["kind"];
  readonly pathValue?: string;
  readonly color?: string;
}) {
  const { semanticIconColor } = useTheme();
  if (props.kind === "mention") {
    return <FileEntryIcon className="ComposerChipIcon" pathValue={props.pathValue ?? ""} />;
  }
  if (props.kind === "slash-command") {
    return <ClockIcon className="ComposerChipIcon" color="var(--info-foreground)" size={12} />;
  }
  if (props.kind === "link") {
    return (
      <ExternalLinkIcon className="ComposerChipIcon" color="var(--info-foreground)" size={12} />
    );
  }
  const content =
    props.kind === "skill"
      ? skillSvg
      : props.kind === "agent-mention"
        ? agentMentionSvg
        : terminalSvg;
  return (
    <svg
      className="ComposerChipIcon"
      content={colorizeLynxSvg(
        content,
        props.color ??
          (props.kind === "terminal-context"
            ? semanticIconColor("primary")
            : "var(--info-foreground)"),
      )}
    />
  );
}

function ComposerChip({ segment }: { readonly segment: ComposerTokenSegment }) {
  const agentColor =
    segment.type === "agent-mention" ? resolveAgentChipColor(segment.color) : undefined;
  return (
    <view
      className={`ComposerChip ComposerChip--${segment.type}`}
      style={
        agentColor
          ? {
              backgroundColor: agentColor.bg,
              color: agentColor.text,
            }
          : undefined
      }
    >
      <ComposerTokenIcon
        kind={segment.type}
        pathValue={segment.type === "mention" ? segment.path : undefined}
        color={agentColor?.text}
      />
      <text
        className="ComposerChipLabel"
        style={agentColor ? { color: agentColor.text } : undefined}
      >
        {segmentLabel(segment)}
      </text>
    </view>
  );
}

function ComposerProjectionChip({
  fontSizePx,
  token,
}: {
  readonly fontSizePx: number;
  readonly token: NativeComposerDisplayToken;
}) {
  return (
    <view className={`ComposerChip ComposerChip--${token.kind}`}>
      <ComposerTokenIcon
        kind={token.kind}
        pathValue={
          token.kind === "mention" && token.key.startsWith("mention:")
            ? token.key.slice("mention:".length)
            : undefined
        }
      />
      <text className="ComposerChipLabel" style={{ fontSize: `${fontSizePx}px` }}>
        {token.label}
      </text>
    </view>
  );
}

function ComposerProjectedVisualContent({
  fontSizePx,
  projection,
}: {
  readonly fontSizePx: number;
  readonly projection: ReturnType<typeof createNativeComposerDraftProjection>;
}) {
  return (
    <view className="ComposerProjectedVisualContent" aria-hidden="true">
      {projection.plainSegments.map((plain, index) => (
        <view className="ComposerProjectedVisualSegment" key={`plain:${index}`}>
          {plain ? (
            <text className="ComposerProjectedVisualText" style={{ fontSize: `${fontSizePx}px` }}>
              {plain}
            </text>
          ) : null}
          {projection.displayTokens[index] ? (
            <ComposerProjectionChip
              fontSizePx={fontSizePx}
              token={projection.displayTokens[index]!}
            />
          ) : null}
        </view>
      ))}
    </view>
  );
}

interface ComposerProps {
  readonly onRecoveryActions?: (actions: ComposerRecoveryActions | null) => void;
  readonly availableWidth?: number | null;
  readonly chatFontSizePx?: number;
  readonly activeTurnId: string | null;
  readonly interactionMode: "default" | "plan" | undefined;
  readonly modelSelection: ModelSelection | undefined;
  readonly runtimeMode: RuntimeMode | undefined;
  readonly sessionStatus: string | null;
  readonly threadId: string;
  readonly draftId?: string;
  readonly workspaceRoot?: string | null;
  readonly emptyLanding?: boolean;
  /** Upstream's empty-landing controls: the row inside the tray above the surface. */
  readonly shellStart?: ReactNode;
  /**
   * Upstream's `boundProvider`: the provider a started thread runs on. The model picker
   * still offers every provider; sending with another one hands the thread off first.
   */
  readonly boundProvider?: ProviderKind | null;
  /** "Add providers" in the model picker: Settings → Providers. */
  readonly onOpenProviderSettings?: () => void;
  /** Electron's thread composer placeholder (resolveChatComposerPlaceholder). */
  readonly placeholder?: string;
  readonly voiceInputEnabled?: boolean;
  readonly providerStatuses?: readonly ServerProviderStatus[];
  readonly pendingUserInputCount?: number;
  readonly activities?: readonly OrchestrationThreadActivity[];
  readonly onBeforeSend?: (input: {
    readonly interactionMode: "default" | "plan";
    readonly modelSelection: ModelSelection;
    readonly runtimeMode: RuntimeMode;
    readonly text: string;
  }) => Promise<void>;
  readonly onProviderStatusesChange?: (statuses: readonly ServerProviderStatus[]) => void;
  readonly onSetInteractionMode?: (interactionMode: "default" | "plan") => void | Promise<void>;
  readonly onSetRuntimeMode?: (runtimeMode: RuntimeMode) => void | Promise<void>;
  readonly onSendSucceeded?: () => void | Promise<void>;
}

function createComposerDispatchId(kind: "command" | "message"): string {
  "background only";
  return `lynx-${kind}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/** The footer row's horizontal padding (`--app-density-composer-footer-padding[-end]`). */
const COMPOSER_FOOTER_ROW_PADDING_PX = 14;
/** The least space the row keeps between its two clusters (`.ComposerFooterRowLynx--compact`). */
const COMPOSER_FOOTER_CLUSTER_GAP_PX = 6;
/** Tier 4 (leading controls below the input) is not ported; the model name is the last to go. */
const COMPOSER_FOOTER_LAST_PORTED_TIER = COMPOSER_FOOTER_MAX_TIER - 1;
/** Upstream hides the access-mode label by container query: `@max-[480px]:sr-only`. */
const COMPOSER_RUNTIME_LABEL_MIN_FOOTER_WIDTH_PX = 480;
/** How long a queued turn waits for the previous one to show up as a new turn. */
const QUEUED_TURN_START_HOLD_MS = 15_000;

/** Tailwind `leading-relaxed`, the composer editor's line box in upstream. */
const COMPOSER_EDITOR_LINE_HEIGHT_RATIO = 1.625;
/** `COMPOSER_EDITOR_LINE_HEIGHT_PX` of `@synara/shared/composerPlaceholder`. */
const SHARED_EMPTY_EDITOR_LINE_HEIGHT_PX = 19.5;

export function Composer({
  onRecoveryActions,
  availableWidth = null,
  chatFontSizePx = DEFAULT_CHAT_FONT_SIZE_PX,
  activeTurnId,
  interactionMode,
  modelSelection,
  runtimeMode,
  sessionStatus,
  threadId,
  draftId,
  workspaceRoot,
  emptyLanding = false,
  shellStart,
  boundProvider,
  onOpenProviderSettings,
  placeholder: placeholderProp,
  voiceInputEnabled = false,
  providerStatuses,
  pendingUserInputCount = 0,
  activities = [],
  onBeforeSend,
  onProviderStatusesChange,
  onSetInteractionMode,
  onSetRuntimeMode,
  onSendSucceeded,
}: ComposerProps) {
  const compactFooter = shouldUseCompactComposerFooter(availableWidth);
  // Upstream's measured footer tiers: the footer renders a tier, the clusters report their
  // widths, and the tier steps down while they do not fit (context meter, then the effort
  // label, then the model name). The last tier, moving the leading controls below the
  // input, is not ported.
  const [footerTier, setFooterTier] = useState<ComposerFooterTierStep>({
    tier: 0,
    demotionWidths: [],
  });
  const [footerRowWidth, setFooterRowWidth] = useState(0);
  const footerPlan = composerFooterPlanForTier(footerTier.tier, true);
  const footerWidthsRef = useRef({ row: 0, leading: 0, actions: 0 });
  const footerMeasure = useMemo<ComposerFooterMeasure>(
    () => ({
      onWidth: (part, width) => {
        "background only";
        const widths = footerWidthsRef.current;
        if (widths[part] === width) return;
        widths[part] = width;
        if (part === "row") setFooterRowWidth(width);
        if (widths.row <= 0 || widths.actions <= 0) return;
        const contentWidth = widths.leading + widths.actions + COMPOSER_FOOTER_CLUSTER_GAP_PX;
        setFooterTier((current) => {
          const next = resolveNextComposerFooterTier({
            currentTier: current.tier,
            clientWidth: widths.row,
            isOverflowing:
              current.tier < COMPOSER_FOOTER_LAST_PORTED_TIER &&
              contentWidth > widths.row - COMPOSER_FOOTER_ROW_PADDING_PX,
            demotionWidths: current.demotionWidths,
          });
          return next.tier === current.tier ? current : next;
        });
      },
    }),
    [],
  );
  // Electron reads the latest usage epoch, which a completed compaction clears.
  const contextWindow = useMemo(
    () => deriveLatestContextWindowState(activities).snapshot,
    [activities],
  );
  const contextWindowDisplay = useMemo(
    () => (contextWindow === null ? null : deriveContextWindowMeterDisplay(contextWindow)),
    [contextWindow],
  );
  const cumulativeCostUsd = useMemo(() => deriveCumulativeCostUsd(activities), [activities]);
  const normalizedChatFontSizePx = normalizeChatFontSizePx(chatFontSizePx);
  // Hosts with more context (approvals, question options, subagents) pass their own.
  const basePlaceholder =
    placeholderProp ??
    resolveChatComposerPlaceholder({
      approvalPending: false,
      pendingQuestion: !emptyLanding && pendingUserInputCount > 0 ? { freeform: false } : null,
      planFollowUp: false,
      subagent: false,
      phase: emptyLanding ? "ready" : resolveSessionPhase(sessionStatus),
    });
  // Upstream's editor is `text-chat leading-relaxed`: a 1.625 line box. The shared helper
  // still returns whole lines of its older 19.5px line, so only its line count is used.
  const editorLineHeightPx = normalizedChatFontSizePx * COMPOSER_EDITOR_LINE_HEIGHT_RATIO;
  const initData = useInitData() as {
    readonly initialComposerModelProvider?: unknown;
  };
  const initialModelMenuProvider =
    typeof initData.initialComposerModelProvider === "string" &&
    isProviderKind(initData.initialComposerModelProvider)
      ? initData.initialComposerModelProvider
      : null;
  const { resolvedTheme, svgColors } = useTheme();
  const textareaRef = useRef<React.ElementRef<"textarea">>(null);
  const editorRegionRef = useRef<NodesRef>(null);
  const nativeFocusRequestPendingRef = useRef(false);
  const brandedThreadId = (draftId ?? threadId) as never;
  const storedDraft = useComposerDraftStore(
    (state) => state.draftsByThreadId[brandedThreadId]?.prompt ?? "",
  );
  const [composerTrigger, setComposerTrigger] = useState<ComposerTrigger | null>(null);
  const [composerHighlightedItemId, setComposerHighlightedItemId] = useState<string | null>(null);
  const [, setPendingCursor] = useState(0);
  const pendingPromptRef = useRef(storedDraft);
  const activeThread = useStore(useMemo(() => createThreadSelector(threadId as never), [threadId]));
  const pending = useChatPendingInteractions({
    threadId: threadId as never,
    activeThread,
    runtimeMode: runtimeMode ?? "approval-required",
    promptRef: pendingPromptRef,
    setPrompt: (value) => useComposerDraftStore.getState().setPrompt(brandedThreadId, value),
    setComposerCursor: setPendingCursor,
    setComposerTrigger,
    setComposerHighlightedItemId,
  });
  const approvalPending = pending.activePendingApproval !== null;
  const pendingProgress = pending.activePendingProgress;
  const draft = approvalPending ? "" : pendingProgress ? pendingProgress.customAnswer : storedDraft;
  const placeholder =
    approvalPending || pendingProgress
      ? resolveChatComposerPlaceholder({
          approvalPending,
          pendingQuestion: pendingProgress
            ? { freeform: pendingProgress.activeQuestion?.options.length === 0 }
            : null,
          planFollowUp: false,
          subagent: false,
          phase: "ready",
        })
      : basePlaceholder;
  const emptyEditorMinHeightPx =
    (resolveEmptyComposerEditorMinHeightPx({
      availableWidthPx: availableWidth,
      chatFontSizePx: normalizedChatFontSizePx,
      placeholder,
    }) /
      SHARED_EMPTY_EDITOR_LINE_HEIGHT_PX) *
    editorLineHeightPx;
  const assistantSelections = useComposerDraftStore(
    (state) =>
      state.draftsByThreadId[brandedThreadId]?.assistantSelections ?? EMPTY_ASSISTANT_SELECTIONS,
  );
  const pastedTexts = useComposerDraftStore(
    (state) => state.draftsByThreadId[brandedThreadId]?.pastedTexts ?? EMPTY_PASTED_TEXTS,
  );
  const files = useComposerDraftStore(
    (state) => state.draftsByThreadId[brandedThreadId]?.files ?? EMPTY_FILES,
  );
  const images = useComposerDraftStore(
    (state) => state.draftsByThreadId[brandedThreadId]?.images ?? EMPTY_IMAGES,
  );
  const nonPersistedImageIds = useComposerDraftStore(
    (state) =>
      state.draftsByThreadId[brandedThreadId]?.nonPersistedImageIds ??
      EMPTY_NON_PERSISTED_IMAGE_IDS,
  );
  const nonPersistedImageIdSet = useMemo(
    () => new Set(nonPersistedImageIds),
    [nonPersistedImageIds],
  );
  const fileComments = useComposerDraftStore(
    (state) => state.draftsByThreadId[brandedThreadId]?.fileComments ?? EMPTY_FILE_COMMENTS,
  );
  const mentions = useComposerDraftStore(
    (state) => state.draftsByThreadId[brandedThreadId]?.mentions ?? EMPTY_MENTIONS,
  );
  const skills = useComposerDraftStore(
    (state) => state.draftsByThreadId[brandedThreadId]?.skills ?? EMPTY_SKILLS,
  );
  const terminalContexts = useComposerDraftStore(
    (state) => state.draftsByThreadId[brandedThreadId]?.terminalContexts ?? EMPTY_TERMINAL_CONTEXTS,
  );
  const draftProjection = useMemo(
    () =>
      createNativeComposerDraftProjection({
        canonicalText: draft,
        mentions: pendingProgress || approvalPending ? EMPTY_MENTIONS : mentions,
        skills: pendingProgress || approvalPending ? EMPTY_SKILLS : skills,
        terminalContexts:
          pendingProgress || approvalPending ? EMPTY_TERMINAL_CONTEXTS : terminalContexts,
      }),
    [draft, mentions, skills, terminalContexts, pendingProgress, approvalPending],
  );
  const nativeEditorMaxLines = resolveNativeComposerMaxLines({
    availableWidthPx: availableWidth,
    chatFontSizePx: normalizedChatFontSizePx,
    text: draftProjection.displayText,
  });
  const draftModelSelection = useComposerDraftStore(
    (state) => state.draftsByThreadId[brandedThreadId]?.modelSelection,
  );
  const draftModelSelectionByProvider = useComposerDraftStore(
    (state) => state.draftsByThreadId[brandedThreadId]?.modelSelectionByProvider,
  );
  const addPastedText = useComposerDraftStore((state) => state.addPastedText);
  const addFiles = useComposerDraftStore((state) => state.addFiles);
  const addImages = useComposerDraftStore((state) => state.addImages);
  const removePastedText = useComposerDraftStore((state) => state.removePastedText);
  const removeFile = useComposerDraftStore((state) => state.removeFile);
  const removeImage = useComposerDraftStore((state) => state.removeImage);
  const removeFileComments = useComposerDraftStore((state) => state.removeFileComments);
  const removeAssistantSelections = useComposerDraftStore(
    (state) => state.removeAssistantSelections,
  );
  const setStoredPrompt = useComposerDraftStore((state) => state.setPrompt);
  const setPrompt = (key: string, value: string) => {
    "background only";
    if (pendingProgress?.activeQuestion && key === brandedThreadId) {
      pending.onChangeActivePendingUserInputCustomAnswer(
        pendingProgress.activeQuestion.id,
        value,
        value.length,
        value.length,
        true,
      );
    } else if (!approvalPending) setStoredPrompt(key, value);
  };
  const setModelSelection = useComposerDraftStore((state) => state.setModelSelection);
  const setMentions = useComposerDraftStore((state) => state.setMentions);
  const setSkills = useComposerDraftStore((state) => state.setSkills);
  const setTerminalContexts = useComposerDraftStore((state) => state.setTerminalContexts);
  const [focused, setFocused] = useState(false);
  const [nativeEditorFocusEpoch, setNativeEditorFocusEpoch] = useState(0);
  const [sendStartedHere, setIsSending] = useState(false);
  // A send outlives the composer that started it (upstream's send ownership, by thread):
  // a composer mounted while one is still running shows it and cannot start another.
  const sendActiveForThread = useSyncExternalStore(
    subscribeComposerSends,
    () => hasActiveComposerSend(threadId as never),
    () => false,
  );
  const isSending = sendStartedHere || sendActiveForThread;
  const sendInFlightRef = useRef(false);
  const [isStopping, setIsStopping] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const planProviderHandoffForSend = useComposerProviderHandoff({ threadId });
  const queue = useLynxComposerQueue(threadId);
  const [failedQueuedTurnId, setFailedQueuedTurnId] = useState<string | null>(null);
  const [queueTick, setQueueTick] = useState(0);
  // Upstream's `isQueuedComposerAwaitingTurnStart`: after a queued turn is accepted, the next
  // one waits until the thread reports a newer turn, so two never start back to back.
  const queuedDispatchHoldRef = useRef<{ latestTurnId: string | null; until: number } | null>(null);
  const queuePause = useMemo(() => {
    if (emptyLanding) return null;
    const turnPause = deriveQueuedComposerPause({
      latestTurn: activeThread?.latestTurn,
      activities: activeThread?.activities ?? [],
      threadError: activeThread?.error,
      queuedTurnCount: queue.turns.length,
      stoppedTurnId: queue.stoppedTurnId,
      resumedTurnId: queue.resumedTurnId,
      usageLimitRecovery: activeThread?.usageLimitRecovery,
    });
    if (turnPause) return turnPause;
    return failedQueuedTurnId !== null && queue.turns[0]?.id === failedQueuedTurnId
      ? { reason: "error" as const, turnId: failedQueuedTurnId }
      : null;
  }, [
    emptyLanding,
    activeThread?.latestTurn,
    activeThread?.activities,
    activeThread?.error,
    activeThread?.usageLimitRecovery,
    queue,
    failedQueuedTurnId,
  ]);
  const [expandedImage, setExpandedImage] = useState<NativeExpandedImagePreview | null>(null);
  const [modelCatalogProvider, setModelCatalogProvider] = useState<ProviderKind | null>(
    initialModelMenuProvider,
  );
  const pendingNativeValueRef = useRef<ComposerNativeValueAck | null>(null);
  const nativeSelectionRef = useRef({
    selectionStart: draftProjection.displayText.length,
    selectionEnd: draftProjection.displayText.length,
  });
  const nativeEditorSnapshotRef = useRef<ComposerNativeEditorSnapshot>({
    value: draftProjection.displayText,
    selectionStart: draftProjection.displayText.length,
    selectionEnd: draftProjection.displayText.length,
    isComposing: false,
  });
  const draftProjectionRef = useRef(draftProjection);
  const appliedDisplayProjectionRef = useRef<string | null>(null);
  draftProjectionRef.current = draftProjection;
  const editorHistoryRef = useRef(createComposerEditorHistory<ComposerEditorHistoryContext>());
  const compositionHistorySnapshotRef =
    useRef<ComposerEditorHistorySnapshot<ComposerEditorHistoryContext> | null>(null);
  useEffect(() => {
    "background only";
    const prompt = useComposerDraftStore.getState().draftsByThreadId[brandedThreadId]?.prompt ?? "";
    const current = useComposerDraftStore.getState().draftsByThreadId[brandedThreadId];
    const projection = createNativeComposerDraftProjection({
      canonicalText: prompt,
      mentions: current?.mentions ?? EMPTY_MENTIONS,
      skills: current?.skills ?? EMPTY_SKILLS,
      terminalContexts: current?.terminalContexts ?? EMPTY_TERMINAL_CONTEXTS,
    });
    const selection = {
      selectionStart: projection.displayText.length,
      selectionEnd: projection.displayText.length,
    };
    draftProjectionRef.current = projection;
    appliedDisplayProjectionRef.current = null;
    nativeSelectionRef.current = selection;
    nativeEditorSnapshotRef.current = {
      value: projection.displayText,
      ...selection,
      isComposing: false,
    };
    editorHistoryRef.current = createComposerEditorHistory<ComposerEditorHistoryContext>();
    compositionHistorySnapshotRef.current = null;
  }, [brandedThreadId]);
  const coordinatorThreadIds = useCoordinatorThreadIds();
  const projectAgentSummariesLoaded = useProjectAgentSummariesStore((state) => state.loaded);
  const activeModelSelection = draftModelSelection ?? modelSelection;
  const activeProvider = activeModelSelection?.provider as ProviderKind | undefined;
  const discoveryProvider = modelCatalogProvider ?? activeProvider;
  const { data: mentionSnapshot } = useSidebarSnapshot();
  const {
    data: runtimeModelCatalog,
    isFetching: runtimeModelsFetching,
    isPending: runtimeModelsPending,
  } = useQuery(
    // Upstream's catalog query (and key): one discovery at a time, the picker's first.
    providerModelsQueryOptions({
      // Disabled without a provider; the placeholder only completes the key.
      provider: discoveryProvider ?? "codex",
      cwd: workspaceRoot ?? null,
      enabled: Boolean(discoveryProvider),
      priority: "foreground",
    }),
  );
  const { data: serverConfig } = useQuery({ ...serverConfigQueryOptions(), retry: false });
  const voice = useNativeComposerVoice({
    enabled: voiceInputEnabled,
    draftKey: brandedThreadId,
    threadId,
    provider: activeProvider,
    providerStatuses: providerStatuses ?? serverConfig?.providers ?? [],
    workspaceRoot,
    pendingUserInputCount: pending.pendingUserInputs.length,
    readPrompt: (draftKey) =>
      useComposerDraftStore.getState().draftsByThreadId[draftKey]?.prompt ?? "",
    onTranscript: (draftKey, nextPrompt) => {
      setPrompt(draftKey, nextPrompt);
      setNativeValue(nextPrompt);
    },
    onActionStart: () => setSendError(null),
    onSettled: () => restoreNativeFocus(),
    onProviderStatusesChange,
  });
  const isVoiceRecording = voice.isRecording;
  const isVoiceTranscribing = voice.isTranscribing;
  const voiceDurationMs = voice.durationMs;
  const voiceWaveformLevels = voice.waveformLevels;
  const showVoiceNotesControl = voice.showVoiceNotesControl;
  useEffect(() => {
    if (serverConfig) {
      onProviderStatusesChange?.(serverConfig.providers);
    }
  }, [onProviderStatusesChange, serverConfig]);
  // Upstream's skill query (and key), so Settings skill toggles refresh it.
  const providerSkillsQuery = useQuery(
    providerSkillsQueryOptions({
      // Disabled without a provider; the placeholder only completes the key.
      provider: activeProvider ?? "codex",
      cwd: workspaceRoot ?? null,
      threadId,
      enabled:
        (composerTrigger?.kind === "skill" || composerTrigger?.kind === "slash-command") &&
        Boolean(activeProvider),
    }),
  );
  const providerSkillsCatalog = providerSkillsQuery.data;
  // Upstream answers with an empty placeholder while the first read is out.
  const providerSkillsPending =
    providerSkillsQuery.isPending ||
    (providerSkillsQuery.isPlaceholderData && providerSkillsQuery.isFetching);
  const activeRuntimeModel = useMemo(
    () =>
      activeModelSelection
        ? resolveRuntimeModelDescriptor({
            provider: activeModelSelection.provider,
            model: activeModelSelection.model,
            runtimeModels:
              discoveryProvider === activeModelSelection.provider
                ? runtimeModelCatalog?.models
                : null,
          })
        : undefined,
    [activeModelSelection, discoveryProvider, runtimeModelCatalog?.models],
  );
  const activeProviderStatus = useMemo(
    () =>
      activeProvider
        ? findProviderStatus(
            providerStatuses ?? serverConfig?.providers ?? [],
            activeProvider,
            activeModelSelection?.instanceId,
          )
        : null,
    [activeModelSelection?.instanceId, activeProvider, providerStatuses, serverConfig?.providers],
  );
  // Upstream's useChatRuntimeModes: only known lack of Auto support falls back, not missing discovery data.
  useEffect(() => {
    if (
      runtimeMode === "auto" &&
      activeProvider &&
      (!providerSupportsAutoRuntimeMode(activeProvider) ||
        activeProviderStatus?.supportsAutoRuntimeMode === false ||
        (activeProvider === "claudeAgent" && activeRuntimeModel?.supportsAutoMode === false))
    ) {
      void setRuntimeMode("approval-required");
    }
  }, [activeProvider, activeProviderStatus, activeRuntimeModel, runtimeMode]);
  const activeTraitSelection = useMemo(
    () =>
      activeModelSelection
        ? getComposerTraitSelection(
            activeModelSelection.provider,
            activeModelSelection.model,
            draft,
            activeModelSelection.options,
            activeRuntimeModel,
          )
        : null,
    [activeModelSelection, activeRuntimeModel, draft],
  );
  const supportsFastMode = Boolean(
    activeTraitSelection &&
    (activeTraitSelection.fastModeDescriptor !== null ||
      activeTraitSelection.caps.supportsFastMode),
  );
  const navigate = useNavigate();
  const composerCapabilitiesQuery = useQuery({
    ...providerComposerCapabilitiesQueryOptions(
      activeProvider ?? "codex",
      activeModelSelection?.instanceId ?? null,
    ),
    enabled: composerTrigger?.kind === "slash-command" && Boolean(activeProvider),
  });
  const threadStarted = !emptyLanding && activeThread != null;
  const slashCommandAvailability = useMemo(
    () => ({
      compact:
        threadStarted &&
        supportsThreadCompaction(composerCapabilitiesQuery.data) &&
        activeThread?.session != null &&
        activeThread.session.status !== "closed",
      fast: supportsFastMode,
      rename: threadStarted,
    }),
    [threadStarted, composerCapabilitiesQuery.data, activeThread?.session, supportsFastMode],
  );
  const mentionProjects = useMemo(
    () =>
      (mentionSnapshot?.projects ?? []).map((project) => ({
        id: project.id,
        kind: project.kind,
        name: project.title,
      })),
    [mentionSnapshot],
  );
  const mentionThreads = useMemo(
    () =>
      (mentionSnapshot?.threads ?? []).flatMap((thread) =>
        thread.provider
          ? [
              {
                id: thread.id,
                projectId: thread.projectId,
                title: thread.title,
                provider: thread.provider,
                createdAt: thread.createdAt ?? thread.updatedAt,
                archivedAt: null,
                latestUserMessageAt: thread.latestUserMessageAt ?? null,
              },
            ]
          : [],
      ),
    [mentionSnapshot],
  );
  const segments = useMemo(() => splitPromptIntoComposerSegments(draft), [draft]);
  const auxiliaryTokens = segments.filter(
    (segment): segment is ComposerTokenSegment =>
      segment.type !== "text" && segment.type !== "mention" && segment.type !== "skill",
  );
  const slashCommandItems = useMemo(
    () =>
      composerTrigger?.kind === "slash-command"
        ? buildLynxSlashCommandItems(composerTrigger.query, slashCommandAvailability)
        : [],
    [composerTrigger, slashCommandAvailability],
  );
  const threadMentionItems = useMemo(
    () =>
      composerTrigger?.kind === "mention"
        ? buildThreadMentionComposerItems({
            currentThreadId: threadId,
            projects: mentionProjects,
            query: composerTrigger.query,
            threads: mentionThreads,
          })
        : [],
    [composerTrigger, mentionProjects, mentionThreads, threadId],
  );
  // Workspace "@" path search, debounced like the web composer.
  const mentionQuery = composerTrigger?.kind === "mention" ? composerTrigger.query : "";
  const [debouncedMentionQuery, setDebouncedMentionQuery] = useState(mentionQuery);
  useEffect(() => {
    "background only";
    const timer = setTimeout(
      () => setDebouncedMentionQuery(mentionQuery),
      COMPOSER_PATH_QUERY_DEBOUNCE_MS,
    );
    return () => clearTimeout(timer);
  }, [mentionQuery]);
  const effectiveMentionQuery = mentionQuery.length > 0 ? debouncedMentionQuery : "";
  const { data: workspaceEntriesResult } = useQuery(
    projectSearchEntriesQueryOptions({
      cwd: workspaceRoot ?? null,
      query: effectiveMentionQuery,
      limit: COMPOSER_PATH_QUERY_LIMIT,
      enabled: composerTrigger?.kind === "mention",
      staleTime: 15_000,
    }),
  );
  const pathMentionItems = useMemo(
    () =>
      composerTrigger?.kind === "mention" && effectiveMentionQuery.length > 0
        ? buildWorkspacePathComposerItems(workspaceEntriesResult?.entries ?? [])
        : [],
    [composerTrigger?.kind, effectiveMentionQuery, workspaceEntriesResult],
  );
  const agentMentionItems = useMemo(
    () =>
      composerTrigger?.kind === "mention" && activeProvider
        ? buildLynxAgentMentionItems(activeProvider, composerTrigger.query)
        : [],
    [activeProvider, composerTrigger],
  );
  const skillItems = useMemo<ComposerCommandItem[]>(() => {
    if (composerTrigger?.kind !== "skill" && composerTrigger?.kind !== "slash-command") return [];
    return rankProviderDiscoveryItems(
      providerSkillsCatalog?.skills ?? [],
      composerTrigger.query,
      buildSkillSearchFields,
    ).map((skill) => ({
      id: `skill:${skill.path}`,
      type: "skill" as const,
      skill,
      label: providerSkillDisplayName(skill),
      description: skill.description ?? skill.path,
    }));
  }, [composerTrigger, providerSkillsCatalog?.skills]);
  const composerMenuItems =
    composerTrigger?.kind === "slash-command"
      ? [...slashCommandItems, ...skillItems]
      : composerTrigger?.kind === "skill"
        ? skillItems
        : composerTrigger?.kind === "mention"
          ? [...threadMentionItems, ...pathMentionItems, ...agentMentionItems]
          : EMPTY_COMMAND_ITEMS;
  const activeComposerMenuItemId = resolveComposerMenuActiveItemId({
    activeItemId: composerHighlightedItemId,
    items: composerMenuItems,
  });
  useEffect(() => {
    "background only";
    setComposerHighlightedItemId((current) =>
      resolveComposerMenuActiveItemId({
        activeItemId: current,
        items: composerMenuItems,
      }),
    );
  }, [composerMenuItems]);

  function setNativeValue(
    canonicalValue: string,
    selectionStart = canonicalValue.length,
    selectionEnd = selectionStart,
    triggerAfterAck: ComposerTrigger | null = null,
  ) {
    "background only";
    const current = useComposerDraftStore.getState().draftsByThreadId[brandedThreadId];
    const projection = createNativeComposerDraftProjection({
      canonicalText: canonicalValue,
      mentions: current?.mentions ?? EMPTY_MENTIONS,
      skills: current?.skills ?? EMPTY_SKILLS,
      terminalContexts: current?.terminalContexts ?? EMPTY_TERMINAL_CONTEXTS,
    });
    draftProjectionRef.current = projection;
    const safeCanonicalSelectionStart = Math.max(
      0,
      Math.min(canonicalValue.length, selectionStart),
    );
    const safeCanonicalSelectionEnd = Math.max(
      safeCanonicalSelectionStart,
      Math.min(canonicalValue.length, selectionEnd),
    );
    const nextSelection = {
      selectionStart: displayOffsetForCanonicalOffset({
        projection,
        canonicalOffset: safeCanonicalSelectionStart,
      }),
      selectionEnd: displayOffsetForCanonicalOffset({
        projection,
        canonicalOffset: safeCanonicalSelectionEnd,
      }),
    };
    pendingNativeValueRef.current = {
      value: projection.displayText,
      triggerAfterAck,
    };
    appliedDisplayProjectionRef.current = projection.displayText;
    nativeSelectionRef.current = nextSelection;
    nativeEditorSnapshotRef.current = {
      value: projection.displayText,
      ...nextSelection,
      isComposing: false,
    };
    textareaRef.current
      ?.invoke({ method: "setValue", params: { value: projection.displayText } })
      .exec();
    textareaRef.current?.invoke({ method: "focus" }).exec();
    textareaRef.current?.invoke({ method: "setSelectionRange", params: nextSelection }).exec();
  }

  function restoreNativeFocus() {
    "background only";
    claimComposerInputFocus();
    if (nativeFocusRequestPendingRef.current) return;
    nativeFocusRequestPendingRef.current = true;
    const focusComposer = () => {
      const textarea = textareaRef.current;
      if (!textarea) {
        nativeFocusRequestPendingRef.current = false;
        return;
      }
      const restoreSelection = () => {
        textarea
          .invoke({
            method: "setSelectionRange",
            params: nativeSelectionRef.current,
            success: () => {
              nativeFocusRequestPendingRef.current = false;
            },
            fail: () => {
              nativeFocusRequestPendingRef.current = false;
            },
          })
          .exec();
      };
      textarea
        .invoke({
          method: "focus",
          success: restoreSelection,
          fail: () => {
            setTimeout(() => {
              textarea
                .invoke({
                  method: "focus",
                  success: restoreSelection,
                  fail: () => {
                    nativeFocusRequestPendingRef.current = false;
                  },
                })
                .exec();
            }, 0);
          },
        })
        .exec();
    };
    void bridgeCall("shellReleaseTerminalInputFocus").then(focusComposer, focusComposer);
  }

  function claimComposerInputOwnership() {
    "background only";
    claimComposerInputFocus();
    void bridgeCall("shellClaimComposerInputFocus", {
      owner: brandedThreadId,
    }).catch(() => undefined);
  }

  function releaseComposerInputOwnership() {
    "background only";
    void bridgeCall("shellSetComposerInputFocused", {
      enabled: false,
      owner: brandedThreadId,
    }).catch(() => undefined);
  }

  useEffect(() => {
    "background only";
    return subscribeTerminalInputFocusOwner((owner) => {
      if (owner === null) return;
      releaseComposerInputOwnership();
      nativeFocusRequestPendingRef.current = false;
      setFocused(false);
      setNativeEditorFocusEpoch((current) => current + 1);
    });
  }, []);
  useEffect(() => {
    "background only";
    return releaseComposerInputOwnership;
  }, [brandedThreadId]);
  useEffect(() => {
    "background only";
    const publishBounds = () => {
      void getRectByRef(editorRegionRef, true)
        .then((rect) =>
          bridgeCall("shellSetComposerInputBounds", {
            x: rect.left,
            y: rect.top,
            width: rect.width,
            height: rect.height,
          }),
        )
        .catch(() => undefined);
    };
    const timers = [0, 80, 240].map((delay) => setTimeout(publishBounds, delay));
    const dispose = onGlobalEvent("viewport:resize", publishBounds);
    return () => {
      for (const timer of timers) clearTimeout(timer);
      dispose();
    };
  }, []);

  useEffect(() => {
    "background only";
    if (
      !nativeComposerEditorNeedsSync({
        appliedDisplayText: appliedDisplayProjectionRef.current,
        nativeValue: nativeEditorSnapshotRef.current.value,
        displayText: draftProjection.displayText,
      })
    ) {
      return;
    }
    const selection = {
      selectionStart: draftProjection.displayText.length,
      selectionEnd: draftProjection.displayText.length,
    };
    draftProjectionRef.current = draftProjection;
    nativeSelectionRef.current = selection;
    nativeEditorSnapshotRef.current = {
      value: draftProjection.displayText,
      ...selection,
      isComposing: false,
    };
    pendingNativeValueRef.current = {
      value: draftProjection.displayText,
      triggerAfterAck: null,
    };
    appliedDisplayProjectionRef.current = draftProjection.displayText;
    textareaRef.current
      ?.invoke({
        method: "setValue",
        params: { value: draftProjection.displayText },
      })
      .exec();
    textareaRef.current?.invoke({ method: "setSelectionRange", params: selection }).exec();
  }, [draftProjection]);

  async function readNativeEditorSnapshot(
    fallbackPrompt: string,
  ): Promise<ComposerNativeEditorSnapshot> {
    "background only";
    const fallbackProjection =
      draftProjectionRef.current.canonicalText === fallbackPrompt
        ? draftProjectionRef.current
        : createNativeComposerDraftProjection({
            canonicalText: fallbackPrompt,
            mentions,
            skills,
            terminalContexts,
          });
    const trackedSnapshot = nativeEditorSnapshotRef.current;
    const fallback: ComposerNativeEditorSnapshot =
      trackedSnapshot.value === fallbackProjection.displayText
        ? trackedSnapshot
        : {
            value: fallbackProjection.displayText,
            isComposing: false,
            ...nativeSelectionRef.current,
          };
    const textarea = textareaRef.current;
    if (!textarea) return fallback;
    const nativeSnapshot = new Promise<typeof fallback>((resolve) => {
      textarea
        .invoke({
          method: "getValue",
          success: (result) => {
            "background only";
            if (!result || typeof (result as { value?: unknown }).value !== "string") {
              resolve(fallback);
              return;
            }
            resolve(normalizeComposerNativeEditorSnapshot(result) ?? fallback);
          },
          fail: () => {
            "background only";
            resolve(fallback);
          },
        })
        .exec();
    });
    return Promise.race([nativeSnapshot, sleepOnHost(500).then(() => fallback)]);
  }

  function captureEditorHistorySnapshot(
    editor: ComposerNativeEditorSnapshot = nativeEditorSnapshotRef.current,
  ): ComposerEditorHistorySnapshot<ComposerEditorHistoryContext> {
    "background only";
    const current = useComposerDraftStore.getState().draftsByThreadId[brandedThreadId];
    const edit = applyNativeComposerDisplayEdit({
      projection: draftProjectionRef.current,
      displayText: editor.value,
      displaySelectionStart: editor.selectionStart,
      displaySelectionEnd: editor.selectionEnd,
    });
    return {
      value: edit.canonicalText,
      selectionStart: edit.canonicalSelectionStart,
      selectionEnd: edit.canonicalSelectionEnd,
      context: {
        mentions: [...edit.mentions],
        pastedTexts: [...(current?.pastedTexts ?? EMPTY_PASTED_TEXTS)],
        skills: [...edit.skills],
        terminalContexts: [...edit.terminalContexts],
      },
    };
  }

  function recordEditorHistory(
    editor: ComposerNativeEditorSnapshot = nativeEditorSnapshotRef.current,
  ) {
    "background only";
    editorHistoryRef.current = pushComposerEditorHistory({
      state: editorHistoryRef.current,
      snapshot: captureEditorHistorySnapshot(editor),
    });
  }

  function restoreEditorHistorySnapshot(
    snapshot: ComposerEditorHistorySnapshot<ComposerEditorHistoryContext>,
  ) {
    "background only";
    const current = useComposerDraftStore.getState().draftsByThreadId[brandedThreadId];
    for (const pastedText of current?.pastedTexts ?? EMPTY_PASTED_TEXTS) {
      removePastedText(brandedThreadId, pastedText.id);
    }
    for (const pastedText of snapshot.context.pastedTexts) {
      addPastedText(brandedThreadId, pastedText);
    }
    setMentions(brandedThreadId, snapshot.context.mentions);
    setSkills(brandedThreadId, snapshot.context.skills);
    setTerminalContexts(brandedThreadId, snapshot.context.terminalContexts);
    setPrompt(brandedThreadId, snapshot.value);
    const nextTrigger = detectComposerTrigger(snapshot.value, snapshot.selectionStart);
    setNativeValue(snapshot.value, snapshot.selectionStart, snapshot.selectionEnd, nextTrigger);
    setComposerTrigger(nextTrigger);
    setSendError(null);
  }

  function activateEditorHistory(direction: "undo" | "redo") {
    "background only";
    if (!focused) return;
    const current = captureEditorHistorySnapshot();
    const transition =
      direction === "undo"
        ? undoComposerEditorHistory({
            state: editorHistoryRef.current,
            current,
          })
        : redoComposerEditorHistory({
            state: editorHistoryRef.current,
            current,
          });
    editorHistoryRef.current = transition.state;
    if (transition.snapshot) restoreEditorHistorySnapshot(transition.snapshot);
  }

  async function selectAllNativeEditorText() {
    "background only";
    if (!focused) return;
    // Read the store directly: this runs from a global-event listener closure.
    const editor = await readNativeEditorSnapshot(
      useComposerDraftStore.getState().draftsByThreadId[brandedThreadId]?.prompt ?? "",
    );
    const selected = selectAllComposerNativeEditor(editor);
    nativeSelectionRef.current = {
      selectionStart: selected.selectionStart,
      selectionEnd: selected.selectionEnd,
    };
    nativeEditorSnapshotRef.current = selected;
    textareaRef.current
      ?.invoke({
        method: "select",
      })
      .exec();
  }

  async function copyOrCutNativeEditorText(cut: boolean) {
    "background only";
    if (!focused) return;
    const editor = nativeEditorSnapshotRef.current;
    const projected = applyNativeComposerDisplayEdit({
      projection: draftProjectionRef.current,
      displayText: editor.value,
      displaySelectionStart: editor.selectionStart,
      displaySelectionEnd: editor.selectionEnd,
    });
    const selectedText = projected.canonicalText.slice(
      projected.canonicalSelectionStart,
      projected.canonicalSelectionEnd,
    );
    if (!selectedText) return;
    try {
      await clipboardPort.writeText(selectedText);
    } catch {
      setSendError("Unable to write the selected text to the clipboard.");
      restoreNativeFocus();
      return;
    }
    if (!cut) {
      restoreNativeFocus();
      return;
    }
    recordEditorHistory(editor);
    const next = cutComposerNativeEditorSelection(editor);
    const edit = applyNativeComposerDisplayEdit({
      projection: draftProjectionRef.current,
      displayText: next.value,
      displaySelectionStart: next.selectionStart,
      displaySelectionEnd: next.selectionEnd,
    });
    setPrompt(brandedThreadId, edit.canonicalText);
    setMentions(brandedThreadId, edit.mentions);
    setSkills(brandedThreadId, edit.skills);
    setTerminalContexts(brandedThreadId, edit.terminalContexts);
    const nextTrigger = detectComposerTrigger(edit.canonicalText, edit.canonicalSelectionStart);
    setNativeValue(
      edit.canonicalText,
      edit.canonicalSelectionStart,
      edit.canonicalSelectionEnd,
      nextTrigger,
    );
    setComposerTrigger(nextTrigger);
  }

  function selectSlashCommand(item: ComposerCommandItem) {
    "background only";
    if (!composerTrigger) return;
    const currentPrompt =
      useComposerDraftStore.getState().draftsByThreadId[brandedThreadId]?.prompt ?? "";
    const transition = resolveLynxSlashCommandSelection({
      item,
      prompt: currentPrompt,
      trigger: composerTrigger,
    });
    if (!transition) return;
    recordEditorHistory();
    setPrompt(brandedThreadId, transition.prompt);
    setNativeValue(transition.prompt, transition.selectionStart, transition.selectionEnd);
    setComposerTrigger(null);
    if (transition.interactionMode) {
      void setPlanMode(transition.interactionMode === "plan");
    }
    runSlashCommandAction(transition.action);
  }

  /** Whether the typed command was handled; anything else is sent as text, as upstream does. */
  function runTypedSlashCommand(command: string, args: string): boolean {
    "background only";
    if (command === "rename" && slashCommandAvailability.rename) {
      void runLynxRenameSlashCommand({ threadId, args: args.trim() });
      return true;
    }
    if (command === "fast" && slashCommandAvailability.fast && activeTraitSelection) {
      const action = parseFastSlashCommandAction(`/fast ${args}`.trim());
      if (action === null || action === "invalid" || action === "status") {
        toastManager.add({
          type: action === "status" ? "info" : "warning",
          title:
            action === "status"
              ? activeTraitSelection.fastModeEnabled
                ? t("common:fastModeIsOn")
                : t("common:fastModeIsOff")
              : t("common:invalidFastCommand"),
          ...(action === "status"
            ? {}
            : { description: t("common:useFastFastOnFastOffOrFastStatus") }),
        });
        return true;
      }
      const enabled =
        action === "on" ? true : action === "off" ? false : !activeTraitSelection.fastModeEnabled;
      if (enabled !== activeTraitSelection.fastModeEnabled) toggleFastMode();
      announceLynxFastMode(enabled);
      return true;
    }
    if (
      args.trim().length === 0 &&
      (command === "clear" || command === "compact" || command === "model") &&
      (command !== "compact" || !emptyLanding)
    ) {
      runSlashCommandAction(command);
      return true;
    }
    return false;
  }

  function runSlashCommandAction(action: "clear" | "compact" | "fast" | "model" | null) {
    "background only";
    if (action === "clear") {
      // Upstream starts a new thread in the project; Lynx's New thread is the landing.
      void navigate({ to: "/" });
    } else if (action === "compact") {
      runLynxCompactSlashCommand(threadId, slashCommandAvailability.compact);
    } else if (action === "fast") {
      if (!activeTraitSelection) return;
      const enabled = !activeTraitSelection.fastModeEnabled;
      toggleFastMode();
      announceLynxFastMode(enabled);
    } else if (action === "model") {
      setRecoveryModelOpenRequest((value) => value + 1);
    }
  }

  function selectThreadMention(item: ComposerCommandItem) {
    "background only";
    if (!composerTrigger) return;
    const currentPrompt =
      useComposerDraftStore.getState().draftsByThreadId[brandedThreadId]?.prompt ?? "";
    const transition = resolveLynxThreadMentionSelection({
      item,
      prompt: currentPrompt,
      trigger: composerTrigger,
    });
    if (!transition) return;
    recordEditorHistory();
    const nextMentions = [
      ...mentions.filter((mention) => mention.name !== transition.mention.name),
      transition.mention,
    ];
    setPrompt(brandedThreadId, transition.prompt);
    setMentions(brandedThreadId, nextMentions);
    setNativeValue(transition.prompt, transition.selectionStart, transition.selectionEnd);
    setComposerTrigger(null);
  }

  function selectPathMention(item: ComposerCommandItem) {
    "background only";
    if (!composerTrigger) return;
    const currentPrompt =
      useComposerDraftStore.getState().draftsByThreadId[brandedThreadId]?.prompt ?? "";
    const transition = resolveLynxPathMentionSelection({
      item,
      prompt: currentPrompt,
      trigger: composerTrigger,
    });
    if (!transition) return;
    recordEditorHistory();
    setPrompt(brandedThreadId, transition.prompt);
    setNativeValue(transition.prompt, transition.selectionStart, transition.selectionEnd);
    setComposerTrigger(null);
  }

  function selectAgentMention(item: ComposerCommandItem) {
    "background only";
    if (!composerTrigger) return;
    const currentPrompt =
      useComposerDraftStore.getState().draftsByThreadId[brandedThreadId]?.prompt ?? "";
    const transition = resolveLynxAgentMentionSelection({
      item,
      prompt: currentPrompt,
      trigger: composerTrigger,
    });
    if (!transition) return;
    recordEditorHistory();
    setPrompt(brandedThreadId, transition.prompt);
    setNativeValue(transition.prompt, transition.selectionStart, transition.selectionEnd);
    setComposerTrigger(null);
  }

  function selectSkill(item: ComposerCommandItem) {
    "background only";
    if (!composerTrigger || !activeProvider) return;
    const currentPrompt =
      useComposerDraftStore.getState().draftsByThreadId[brandedThreadId]?.prompt ?? "";
    const transition = resolveLynxSkillSelection({
      item,
      prompt: currentPrompt,
      provider: activeProvider,
      trigger: composerTrigger,
    });
    if (!transition) return;
    recordEditorHistory();
    const nextSkills = skills.some(
      (skill) => skill.name === transition.skill.name && skill.path === transition.skill.path,
    )
      ? skills
      : [...skills, transition.skill];
    setPrompt(brandedThreadId, transition.prompt);
    setSkills(brandedThreadId, nextSkills);
    setNativeValue(transition.prompt, transition.selectionStart, transition.selectionEnd);
    setComposerTrigger(null);
  }

  function handleComposerMenuKey(event: {
    readonly key: string;
    readonly shiftKey?: boolean;
    preventDefault: () => void;
    stopPropagation: () => void;
  }) {
    "background only";
    if (
      composerMenuItems.length === 0 &&
      event.key === "Enter" &&
      event.shiftKey !== true &&
      !nativeEditorSnapshotRef.current.isComposing
    ) {
      event.preventDefault();
      event.stopPropagation();
      void activatePrimaryAction();
      return;
    }
    if (composerMenuItems.length === 0) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      setComposerHighlightedItemId((current) =>
        nudgeComposerMenuActiveItemId({
          activeItemId: current,
          direction: event.key === "ArrowDown" ? "next" : "previous",
          items: composerMenuItems,
        }),
      );
      return;
    }
    if (event.key !== "Enter" && event.key !== "Tab") {
      return;
    }
    const item = findComposerMenuActiveItem({
      activeItemId: composerHighlightedItemId,
      items: composerMenuItems,
    });
    if (!item) return;
    event.preventDefault();
    event.stopPropagation();
    if (item.type === "skill") {
      selectSkill(item);
    } else if (composerTrigger?.kind === "slash-command") {
      selectSlashCommand(item);
    } else if (item.type === "agent") {
      selectAgentMention(item);
    } else if (composerTrigger?.kind === "mention") {
      selectThreadMention(item);
    }
  }

  function removePastedTextFromDraft(pastedTextId: string) {
    "background only";
    recordEditorHistory();
    removePastedText(brandedThreadId, pastedTextId);
  }

  async function pickNativeComposerFiles() {
    "background only";
    setSendError(null);
    try {
      const picked = await dialogs.pickFiles();
      const resolved = await resolvePickedComposerFiles({
        existingAttachmentCount: files.length + images.length + assistantSelections.length,
        files: picked.files,
      });
      await Promise.all(resolved.rejectedTokens.map((token) => releasePickedComposerFile(token)));
      if (resolved.files.length > 0) {
        addFiles(brandedThreadId, resolved.files);
      }
      if (resolved.images.length > 0) {
        addImages(brandedThreadId, resolved.images);
      }
      const error = resolved.error ?? picked.errors[picked.errors.length - 1] ?? null;
      if (error) setSendError(error);
    } catch (error) {
      setSendError(`Unable to add files: ${String(error)}`);
    } finally {
      restoreNativeFocus();
    }
  }

  async function pasteNativeClipboardText(text: string) {
    "background only";
    if (!focused || !text) return;
    const nativeEditor = nativeEditorSnapshotRef.current;
    if (nativeEditor.isComposing) {
      setSendError("Finish the current text composition before pasting.");
      return;
    }
    recordEditorHistory(nativeEditor);
    const nextDisplay = `${nativeEditor.value.slice(
      0,
      nativeEditor.selectionStart,
    )}${text}${nativeEditor.value.slice(nativeEditor.selectionEnd)}`;
    const nextDisplaySelection = nativeEditor.selectionStart + text.length;
    const projected = applyNativeComposerDisplayEdit({
      projection: draftProjectionRef.current,
      displayText: nextDisplay,
      displaySelectionStart: nextDisplaySelection,
      displaySelectionEnd: nextDisplaySelection,
    });
    const transition = resolveComposerInputTransition({
      previousPrompt: draft,
      nextPrompt: projected.canonicalText,
      selectionStart: projected.canonicalSelectionStart,
      selectionEnd: projected.canonicalSelectionEnd,
      isComposing: false,
    });
    setPrompt(brandedThreadId, transition.prompt);
    setMentions(brandedThreadId, projected.mentions);
    setSkills(brandedThreadId, projected.skills);
    setTerminalContexts(brandedThreadId, projected.terminalContexts);
    if (transition.kind === "collapsed-paste") {
      addPastedText(
        brandedThreadId,
        createPastedTextDraft({
          id: `lynx-paste-${Date.now()}-${Math.random().toString(16).slice(2)}`,
          createdAt: new Date().toISOString(),
          text: transition.pastedText,
        }),
      );
    }
    const nextTrigger = detectComposerTrigger(transition.prompt, transition.selectionStart);
    setNativeValue(
      transition.prompt,
      transition.selectionStart,
      transition.selectionEnd,
      nextTrigger,
    );
    setComposerTrigger(nextTrigger);
    setSendError(null);
  }

  useEffect(() => {
    "background only";
    const disposePaste = onGlobalEvent(
      "composer:paste-text",
      (payload: { readonly text?: unknown } | string) => {
        const text =
          typeof payload === "string"
            ? payload
            : typeof payload?.text === "string"
              ? payload.text
              : "";
        if (text) void pasteNativeClipboardText(text);
      },
    );
    const disposeUndo = onGlobalEvent("composer:undo", () => {
      activateEditorHistory("undo");
    });
    const disposeRedo = onGlobalEvent("composer:redo", () => {
      activateEditorHistory("redo");
    });
    const disposeSelectAll = onGlobalEvent("composer:select-all", () => {
      void selectAllNativeEditorText();
    });
    const disposeCopy = onGlobalEvent("composer:copy", () => {
      void copyOrCutNativeEditorText(false);
    });
    const disposeCut = onGlobalEvent("composer:cut", () => {
      void copyOrCutNativeEditorText(true);
    });
    const disposeShellCommand = onGlobalEvent("shell:command", (command: string) => {
      if (command === "composer.focus.toggle") restoreNativeFocus();
    });
    return () => {
      disposePaste();
      disposeUndo();
      disposeRedo();
      disposeSelectAll();
      disposeCopy();
      disposeCut();
      disposeShellCommand();
    };
  }, [focused, brandedThreadId, draft]);

  function removeNativeComposerFile(fileId: string) {
    "background only";
    const file = files.find((entry) => entry.id === fileId);
    if (!file) return;
    removeFile(brandedThreadId, fileId);
    void releasePickedComposerFile(file.token);
    restoreNativeFocus();
  }

  function removeNativeComposerImage(imageId: string) {
    "background only";
    const image = images.find((entry) => entry.id === imageId);
    if (!image) return;
    removeImage(brandedThreadId, imageId);
    if (image.appSnapCaptureId) {
      void import(/* webpackMode: "eager" */ "../../platform/appSnap").then(({ appSnap }) =>
        appSnap.acknowledgeCapture(image.appSnapCaptureId!),
      );
    }
    void releasePickedComposerFile(image.token);
    setExpandedImage(null);
    restoreNativeFocus();
  }

  function navigateExpandedImage(direction: -1 | 1) {
    "background only";
    setExpandedImage((current) => {
      if (!current || current.images.length <= 1) return current;
      return {
        ...current,
        index: (current.index + direction + current.images.length) % current.images.length,
      };
    });
  }

  function showPastedTextInField(pastedTextId: string) {
    "background only";
    const pastedText = pastedTexts.find((entry) => entry.id === pastedTextId);
    if (!pastedText) return;
    recordEditorHistory();
    const nextPrompt = appendPastedTextToEditablePrompt(draft, pastedText.text);
    setPrompt(brandedThreadId, nextPrompt);
    removePastedText(brandedThreadId, pastedTextId);
    setNativeValue(nextPrompt);
  }

  function toggleFastMode() {
    "background only";
    if (!activeModelSelection || !activeTraitSelection || !supportsFastMode) {
      return;
    }
    const nextOptions = buildNextProviderOptions(
      activeModelSelection.provider,
      activeModelSelection.options,
      { fastMode: !activeTraitSelection.fastModeEnabled },
    );
    setModelSelection(
      brandedThreadId,
      buildModelSelection(activeModelSelection.provider, activeModelSelection.model, nextOptions),
    );
  }

  const [recoveryModelOpenRequest, setRecoveryModelOpenRequest] = useState(0);
  const recoveryActionsRef = useRef<ComposerRecoveryActions | null>(null);
  recoveryActionsRef.current = {
    continueFailedTurn: () => resumeFailedTurn(),
    openModelPicker: () => {
      "background only";
      setRecoveryModelOpenRequest((value) => value + 1);
    },
  };
  useEffect(() => {
    "background only";
    onRecoveryActions?.({
      continueFailedTurn: async (turnId) => {
        await recoveryActionsRef.current?.continueFailedTurn(turnId);
      },
      openModelPicker: () => recoveryActionsRef.current?.openModelPicker(),
    });
    return () => onRecoveryActions?.(null);
  }, [threadId, onRecoveryActions]);

  // Upstream's Continue task (`onResumeTurn` in useChatTurnFollowUps.ts): the server
  // continues the failed turn and no chat message is added. Not ported: upstream first
  // saves a model picked since the failure; here that model applies from the next message.
  async function resumeFailedTurn() {
    "background only";
    const current = getThreadFromState(useStore.getState(), threadId as never);
    if (
      !canResumeTurn(current, true, true, sendInFlightRef) ||
      hasActiveComposerSend(threadId as never)
    )
      return;
    sendInFlightRef.current = true;
    setIsSending(true);
    setSendError(null);
    try {
      await ensureNativeApi().orchestration.dispatchCommand({
        type: RESUME_TURN_COMMAND_TYPE,
        commandId: createComposerDispatchId("command") as never,
        threadId: threadId as never,
        createdAt: new Date().toISOString() as never,
      });
    } catch (error) {
      console.error("[slice] failed to resume turn", error);
      setSendError("Could not resume task.");
    } finally {
      sendInFlightRef.current = false;
      setIsSending(false);
    }
  }

  async function activatePrimaryAction() {
    "background only";
    if (approvalPending) return;
    if (pendingProgress?.activeQuestion) {
      const editor = await readNativeEditorSnapshot(draft);
      if (!editor || editor.isComposing || pending.activePendingIsResponding) return;
      pending.onChangeActivePendingUserInputCustomAnswer(
        pendingProgress.activeQuestion.id,
        editor.value,
        editor.selectionStart,
        editor.selectionStart,
        true,
      );
      pending.onAdvanceActivePendingUserInput();
      return;
    }
    const nativeEditor = await readNativeEditorSnapshot(draft);
    // Upstream's footer shows Send instead of Stop while a running thread's composer has content.
    const composerHasContent =
      (nativeEditor?.value.trim().length ?? 0) > 0 ||
      pastedTexts.length > 0 ||
      files.length > 0 ||
      images.length > 0;
    if (isRunningComposerSession(sessionStatus) && (emptyLanding || !composerHasContent)) {
      setSendError(null);
      if (activeTurnId) useLynxComposerQueueStore.getState().pauseAfterStop(threadId, activeTurnId);
      setIsStopping(true);
      try {
        await ensureNativeApi().orchestration.dispatchCommand(
          buildComposerTurnInterruptCommand({
            activeTurnId,
            commandId: createComposerDispatchId("command"),
            createdAt: new Date().toISOString(),
            threadId,
          }),
        );
      } catch (error) {
        console.error("[slice] failed to interrupt turn", error);
        setSendError("Unable to stop the current response.");
      } finally {
        setIsStopping(false);
      }
      return;
    }

    if (!nativeEditor) {
      setSendError("Unable to read the current draft. Try again.");
      return;
    }
    if (nativeEditor.isComposing) {
      setSendError("Finish the current text composition before sending.");
      return;
    }
    nativeSelectionRef.current = {
      selectionStart: nativeEditor.selectionStart,
      selectionEnd: nativeEditor.selectionEnd,
    };
    nativeEditorSnapshotRef.current = nativeEditor;
    const projectedEditor = applyNativeComposerDisplayEdit({
      projection: draftProjectionRef.current,
      displayText: nativeEditor.value,
      displaySelectionStart: nativeEditor.selectionStart,
      displaySelectionEnd: nativeEditor.selectionEnd,
    });
    if (projectedEditor.canonicalText !== draft) {
      setPrompt(brandedThreadId, projectedEditor.canonicalText);
      setMentions(brandedThreadId, projectedEditor.mentions);
      setSkills(brandedThreadId, projectedEditor.skills);
      setTerminalContexts(brandedThreadId, projectedEditor.terminalContexts);
    }
    const text = buildComposerSendText({
      prompt: projectedEditor.canonicalText,
      pastedTexts,
      fileComments,
      terminalContexts: projectedEditor.terminalContexts,
    });
    if (
      (!text && files.length === 0 && images.length === 0 && fileComments.length === 0) ||
      sendInFlightRef.current ||
      // An attempt started by an earlier mount of this composer is still running.
      hasActiveComposerSend(threadId as never) ||
      !activeModelSelection ||
      !runtimeMode ||
      !interactionMode
    ) {
      return;
    }
    const followUp = resolveComposerSubmission({
      text,
      promptOnly:
        files.length === 0 &&
        images.length === 0 &&
        assistantSelections.length === 0 &&
        pastedTexts.length === 0 &&
        fileComments.length === 0 &&
        projectedEditor.terminalContexts.length === 0 &&
        projectedEditor.mentions.length === 0,
      sessionStatus,
      emptyLanding,
      runTypedSlashCommand,
      readFollowUpBehavior: readLynxFollowUpBehavior,
    });
    if (followUp === "handled") {
      useComposerDraftStore.getState().takeDraftContent(brandedThreadId);
      setNativeValue("");
      setComposerTrigger(null);
      return;
    }
    if (followUp === "queue") {
      const content = useComposerDraftStore.getState().takeDraftContent(brandedThreadId);
      if (!content) return;
      setNativeValue("");
      setComposerTrigger(null);
      setSendError(null);
      useLynxComposerQueueStore.getState().enqueue(threadId, {
        id: createComposerDispatchId("message"),
        createdAt: new Date().toISOString(),
        previewText: buildLynxQueuedPreviewText(content),
        content,
        modelSelection: activeModelSelection,
        runtimeMode,
        interactionMode,
      });
      return;
    }
    const draftStore = useComposerDraftStore.getState();
    await dispatchOutgoingTurn({
      // The outgoing draft leaves the composer before anything asynchronous, as
      // upstream's does: what the user types while a handoff waits is a new draft.
      take: () => {
        const outgoing = draftStore.takeDraftContent(brandedThreadId);
        if (outgoing) {
          setNativeValue("");
          setComposerTrigger(null);
        }
        return outgoing;
      },
      // By thread id in the draft store, so it also reaches a composer that was
      // remounted while the attempt ran; the editor follows the store.
      restore: (outgoing) => draftStore.restoreDraftContent(brandedThreadId, outgoing),
      modelSelection: activeModelSelection,
      runtimeMode,
      interactionMode,
      ...(followUp === "steer"
        ? { dispatchMode: "steer", expectedActiveTurnId: activeTurnId }
        : {}),
    });
  }

  /**
   * One turn start from the composer or from the queue (upstream's `onSend` with a
   * `queuedTurn`). Resolves whether the server accepted it.
   */
  async function dispatchOutgoingTurn(source: {
    readonly take: () => LynxComposerDraftContent | null;
    readonly restore: (outgoing: LynxComposerDraftContent) => boolean;
    readonly modelSelection: ModelSelection;
    readonly runtimeMode: RuntimeMode;
    readonly interactionMode: "default" | "plan";
    readonly dispatchMode?: "queue" | "steer";
    readonly expectedActiveTurnId?: string | null;
  }): Promise<boolean> {
    "background only";
    const { modelSelection: outgoingModelSelection, runtimeMode: outgoingRuntimeMode } = source;
    const outgoingInteractionMode = source.interactionMode;
    // Upstream's in-thread handoff on send: refused up front while the thread is busy.
    const providerHandoff = planProviderHandoffForSend(outgoingModelSelection);
    if (providerHandoff.refusal) {
      toastManager.add({ type: "error", ...providerHandoff.refusal });
      setSendError(`${providerHandoff.refusal.title}. ${providerHandoff.refusal.description}`);
      return false;
    }

    sendInFlightRef.current = true;
    setIsSending(true);
    setSendError(null);
    let sent = false;
    let providerHandoffError: string | null = null;
    let draftRestored = false;
    let outgoingPickedTokens: string[] = [];
    let releaseOutgoingLease: (() => void) | undefined;
    try {
      // Upstream's send ownership (lib/composerSendOwnership): the sidebar reads it to show
      // "Preparing worktree" on a worktree thread whose first send is still in flight.
      await runComposerSendOnce(threadId as never, async () => {
        await runComposerOutgoingSend<LynxComposerDraftContent>({
          take: () => {
            const outgoing = source.take();
            if (outgoing) {
              outgoingPickedTokens = [...outgoing.images, ...outgoing.files].map(
                (file) => file.token,
              );
              releaseOutgoingLease = retainComposerAttachmentSend(outgoingPickedTokens);
            }
            return outgoing;
          },
          send: async (outgoing) => {
            const outgoingText =
              buildComposerSendText({
                prompt: outgoing.prompt,
                pastedTexts: outgoing.pastedTexts,
                fileComments: outgoing.fileComments,
                terminalContexts: outgoing.terminalContexts,
              }) || "Review the attachment.";
            const outgoingFiles = [...outgoing.images, ...outgoing.files];
            await onBeforeSend?.({
              interactionMode: outgoingInteractionMode,
              modelSelection: outgoingModelSelection,
              runtimeMode: outgoingRuntimeMode,
              text: outgoingText,
            });
            const assistantDeliveryMode = await resolveNativeAssistantDeliveryMode();
            // Staged before the handoff, as upstream awaits attachments first: a file that
            // cannot be uploaded must not leave the thread on another provider.
            await dispatchComposerTurnAfterStaging({
              stage: () => stageNativeComposerFiles({ files: outgoingFiles, threadId }),
              // A failed handoff stops the send here, before it reaches the wrong provider.
              handOff: () =>
                providerHandoff.handOff().catch((error: unknown) => {
                  providerHandoffError =
                    error instanceof Error ? error.message : "Could not hand off this thread.";
                  throw error;
                }),
              dispatch: (attachments) =>
                ensureNativeApi().orchestration.dispatchCommand(
                  buildComposerTurnStartCommand({
                    assistantDeliveryMode,
                    attachments: [...attachments, ...outgoing.assistantSelections],
                    commandId: createComposerDispatchId("command"),
                    // After the handoff row when there was one.
                    createdAt: providerHandoff.resolveCreatedAt(),
                    interactionMode: outgoingInteractionMode,
                    messageId: createComposerDispatchId("message"),
                    modelSelection: outgoingModelSelection as never,
                    runtimeMode: outgoingRuntimeMode,
                    text: outgoingText,
                    threadId,
                    mentions: outgoing.mentions,
                    skills: outgoing.skills,
                    ...(source.dispatchMode ? { dispatchMode: source.dispatchMode } : {}),
                    ...(source.expectedActiveTurnId
                      ? { expectedActiveTurnId: source.expectedActiveTurnId }
                      : {}),
                  }),
                ),
            });
            await Promise.all(outgoingFiles.map((file) => releasePickedComposerFile(file.token)));
          },
          restore: (outgoing) => {
            draftRestored = source.restore(outgoing);
            return draftRestored;
          },
          // The user started a newer draft: the failed one's picked files have no owner left.
          discard: (outgoing) =>
            Promise.all(
              [...outgoing.images, ...outgoing.files].map((file) =>
                releasePickedComposerFile(file.token),
              ),
            ).then(() => undefined),
          onSucceeded: onSendSucceeded,
        });
        sent = true;
        return true;
      });
    } catch (error) {
      console.error("[slice] failed to send composer turn", error);
      const description =
        providerHandoffError ??
        (draftRestored
          ? "Unable to send. Your draft is still here."
          : "Unable to send your previous message.");
      setSendError(description);
      toastManager.add({ type: "error", title: "Unable to send message", description });
    } finally {
      releaseOutgoingLease?.();
      await Promise.all(outgoingPickedTokens.map((token) => releasePickedComposerFile(token)));
      sendInFlightRef.current = false;
      setIsSending(false);
    }
    return sent;
  }

  async function dispatchQueuedTurn(
    turn: LynxQueuedComposerTurn,
    dispatchMode: "queue" | "steer",
  ): Promise<void> {
    "background only";
    if (sendInFlightRef.current || hasActiveComposerSend(threadId as never)) return;
    const queueStore = useLynxComposerQueueStore.getState();
    queuedDispatchHoldRef.current = {
      latestTurnId: activeThread?.latestTurn?.turnId ?? null,
      until: Date.now() + QUEUED_TURN_START_HOLD_MS,
    };
    const sent = await dispatchOutgoingTurn({
      take: () => queueStore.remove(threadId, turn.id)?.content ?? null,
      restore: (content) => {
        queueStore.insert(threadId, { ...turn, content }, 0);
        return true;
      },
      modelSelection: turn.modelSelection,
      runtimeMode: turn.runtimeMode,
      interactionMode: turn.interactionMode,
      dispatchMode,
      ...(dispatchMode === "steer" && isRunningComposerSession(sessionStatus)
        ? { expectedActiveTurnId: activeTurnId }
        : {}),
    });
    if (!sent) {
      queuedDispatchHoldRef.current = null;
      setFailedQueuedTurnId(turn.id);
    }
    setQueueTick((tick) => tick + 1);
  }

  function removeQueuedTurn(turn: LynxQueuedComposerTurn) {
    "background only";
    const removed = useLynxComposerQueueStore.getState().remove(threadId, turn.id);
    if (!removed) return;
    void Promise.all(
      [...removed.content.images, ...removed.content.files].map((file) =>
        releasePickedComposerFile(file.token),
      ),
    );
  }

  // Upstream's `onEditQueuedComposerTurn`: the queued turn replaces the composer's draft.
  function editQueuedTurn(turn: LynxQueuedComposerTurn) {
    "background only";
    const removed = useLynxComposerQueueStore.getState().remove(threadId, turn.id);
    if (!removed) return;
    const draftStore = useComposerDraftStore.getState();
    draftStore.takeDraftContent(brandedThreadId);
    draftStore.restoreDraftContent(brandedThreadId, removed.content);
    draftStore.setModelSelection(brandedThreadId, removed.modelSelection);
    setNativeValue(removed.content.prompt);
    restoreNativeFocus();
  }

  function resumeQueuedTurns() {
    "background only";
    setFailedQueuedTurnId(null);
    if (queuePause) useLynxComposerQueueStore.getState().resume(threadId, queuePause.turnId);
  }

  async function setPlanMode(enabled: boolean) {
    "background only";
    setSendError(null);
    try {
      const nextInteractionMode = enabled ? "plan" : "default";
      if (onSetInteractionMode) {
        await onSetInteractionMode(nextInteractionMode);
        return;
      }
      await ensureNativeApi().orchestration.dispatchCommand(
        buildComposerInteractionModeSetCommand({
          commandId: createComposerDispatchId("command"),
          createdAt: new Date().toISOString(),
          interactionMode: nextInteractionMode,
          threadId,
        }),
      );
    } catch (error) {
      console.error("[slice] failed to update composer interaction mode", error);
      setSendError("Unable to update plan mode.");
    }
  }

  async function setRuntimeMode(nextRuntimeMode: RuntimeMode) {
    "background only";
    setSendError(null);
    try {
      if (onSetRuntimeMode) {
        await onSetRuntimeMode(nextRuntimeMode);
        return;
      }
      const api = ensureNativeApi();
      const persistRuntimeMode = (mode: RuntimeMode) =>
        api.orchestration.dispatchCommand(
          buildComposerRuntimeModeSetCommand({
            commandId: createComposerDispatchId("command"),
            createdAt: new Date().toISOString(),
            runtimeMode: mode,
            threadId,
          }),
        );
      const serverThread = getThreadFromState(useStore.getState(), threadId as never);
      if (!serverThread || !activeModelSelection) {
        await persistRuntimeMode(nextRuntimeMode);
        return;
      }
      // Upstream's useChatRuntimeModes: Auto is checked against the thread's provider, so it may
      // need the composer's model persisted first, or the provider handoff that happens on Send.
      const selectedModelSelection = activeModelSelection;
      if (
        nextRuntimeMode === "auto" &&
        autoWaitsForProviderHandoff({ thread: serverThread, selectedModelSelection })
      ) {
        setSendError(
          `Send a message to switch to ${
            PROVIDER_DISPLAY_NAMES[selectedModelSelection.provider]
          } first, then choose this access mode.`,
        );
        return;
      }
      const accessModeModelSelection =
        nextRuntimeMode === "auto"
          ? accessModeModelSelectionToPersist({ thread: serverThread, selectedModelSelection })
          : undefined;
      await persistModelSelectionBeforeRuntimeMode({
        currentModelSelection: serverThread.modelSelection,
        ...(accessModeModelSelection ? { nextModelSelection: accessModeModelSelection } : {}),
        currentRuntimeMode: serverThread.runtimeMode,
        nextRuntimeMode,
        persistModelSelection: (nextModelSelection: ModelSelection) =>
          api.orchestration.dispatchCommand({
            type: "thread.meta.update",
            commandId: createComposerDispatchId("command") as never,
            threadId: threadId as never,
            modelSelection: nextModelSelection,
          }),
        persistRuntimeMode,
      });
    } catch (error) {
      console.error("[slice] failed to update composer runtime mode", error);
      setSendError("Unable to update permissions.");
    }
  }

  const startVoiceRecording = voice.start;
  const cancelVoiceRecording = voice.cancel;
  const submitVoiceRecording = voice.submit;

  // Upstream's queued auto-dispatch (`useChatQueuedTurns`): the next queued turn starts once
  // the thread is idle with nothing waiting on the user.
  const nextQueuedTurn = queue.turns[0];
  const latestTurnId = activeThread?.latestTurn?.turnId ?? null;
  const latestTurnRunning = activeThread?.latestTurn?.state === "running";
  const queueBlockedByThread =
    activeThread?.usageLimitRecovery != null || activeThread?.claudeCacheReview != null;
  useEffect(() => {
    "background only";
    if (
      emptyLanding ||
      !nextQueuedTurn ||
      queuePause ||
      approvalPending ||
      pendingProgress ||
      isSending ||
      queueBlockedByThread ||
      latestTurnRunning ||
      isRunningComposerSession(sessionStatus) ||
      isConnectingComposerSession(sessionStatus)
    ) {
      return;
    }
    const hold = queuedDispatchHoldRef.current;
    if (hold && hold.latestTurnId === latestTurnId && Date.now() < hold.until) {
      const timer = setTimeout(() => setQueueTick((tick) => tick + 1), hold.until - Date.now());
      return () => clearTimeout(timer);
    }
    queuedDispatchHoldRef.current = null;
    void dispatchQueuedTurn(nextQueuedTurn, "queue");
  }, [
    emptyLanding,
    nextQueuedTurn,
    queuePause,
    approvalPending,
    pendingProgress,
    isSending,
    queueBlockedByThread,
    latestTurnRunning,
    latestTurnId,
    sessionStatus,
    queueTick,
  ]);

  const isRunning = isRunningComposerSession(sessionStatus);
  const isConnecting = isConnectingComposerSession(sessionStatus);
  const sendDisabled =
    isSending ||
    isConnecting ||
    (draft.trim().length === 0 &&
      pastedTexts.length === 0 &&
      files.length === 0 &&
      images.length === 0) ||
    !activeModelSelection ||
    !runtimeMode ||
    !interactionMode;
  const composerHasDraftContent =
    draft.trim().length > 0 || pastedTexts.length > 0 || files.length > 0 || images.length > 0;
  // Upstream `showStop`: a running thread with a draft shows Send, which queues it.
  const showStop = isRunning && (emptyLanding || !composerHasDraftContent);

  // Upstream `composerStatusBelow`: a thread's access, model and context controls sit in the
  // tray under the surface; the empty landing keeps them in the surface's footer.
  const statusBelow = !emptyLanding;
  const singleRow = resolveComposerSingleRow({
    eligible:
      statusBelow &&
      !approvalPending &&
      !pendingProgress &&
      !isVoiceRecording &&
      !isVoiceTranscribing &&
      !sendError &&
      auxiliaryTokens.length === 0 &&
      assistantSelections.length === 0 &&
      fileComments.length === 0 &&
      pastedTexts.length === 0 &&
      files.length === 0 &&
      images.length === 0,
    text: draftProjection.displayText,
    surfaceWidthPx:
      footerRowWidth > 0 ? footerRowWidth : resolveComposerSurfaceWidthPx(availableWidth),
    chatFontSizePx: normalizedChatFontSizePx,
  });
  const editorMinHeightPx = singleRow ? editorLineHeightPx : emptyEditorMinHeightPx;

  const extrasControl = (
    <ComposerExtrasMenuComposition
      interactionMode={interactionMode ?? "default"}
      supportsFastMode={supportsFastMode}
      fastModeEnabled={activeTraitSelection?.fastModeEnabled ?? false}
      imageAttachmentsAvailable={true}
      onPickAttachments={() => {
        "background only";
        void pickNativeComposerFiles();
      }}
      onAddPhotos={() => {
        "background only";
        void pickNativeComposerFiles();
      }}
      onToggleFastMode={toggleFastMode}
      onSetPlanMode={(enabled) => {
        "background only";
        void setPlanMode(enabled);
      }}
    />
  );
  const runtimeControl =
    !isVoiceRecording && !isVoiceTranscribing ? (
      <ComposerRuntimeModeControl
        hideLabel={
          footerRowWidth > 0
            ? footerRowWidth <= COMPOSER_RUNTIME_LABEL_MIN_FOOTER_WIDTH_PX
            : compactFooter
        }
        runtimeMode={runtimeMode}
        provider={activeProvider}
        runtimeModel={activeRuntimeModel}
        providerStatus={activeProviderStatus}
        onRuntimeModeChange={(nextRuntimeMode) => {
          "background only";
          void setRuntimeMode(nextRuntimeMode);
        }}
      />
    ) : null;
  const sendErrorText = sendError ? <text className="ComposerSendError">{sendError}</text> : null;
  const contextMeter =
    !isVoiceRecording &&
    !isVoiceTranscribing &&
    footerPlan.showContextMeter &&
    contextWindow &&
    contextWindowDisplay ? (
      <ComposerContextWindowMeterElement
        display={contextWindowDisplay}
        usage={contextWindow}
        cumulativeCostUsd={cumulativeCostUsd}
      />
    ) : null;
  const voiceRecorder =
    isVoiceRecording || isVoiceTranscribing ? (
      <ComposerVoiceRecorderBar
        durationLabel={`${Math.floor(voiceDurationMs / 60000)}:${Math.floor(
          (voiceDurationMs % 60000) / 1000,
        )
          .toString()
          .padStart(2, "0")}`}
        waveformLevels={voiceWaveformLevels}
        transcribing={isVoiceTranscribing}
        onCancel={() => {
          if (isVoiceRecording) {
            void submitVoiceRecording();
            return;
          }
          cancelVoiceRecording();
        }}
        onSubmit={() => void submitVoiceRecording()}
      />
    ) : null;
  const modelPicker =
    !isVoiceRecording && !isVoiceTranscribing && activeModelSelection ? (
      <ComposerModelPicker
        openRequest={recoveryModelOpenRequest}
        modelSelection={activeModelSelection as never}
        // Wait for the shared coordinator summary before allowing a provider switch.
        lockedProvider={
          !projectAgentSummariesLoaded || coordinatorThreadIds.has(threadId)
            ? activeModelSelection.provider
            : null
        }
        catalogProvider={discoveryProvider ?? activeModelSelection.provider}
        rememberedSelectionFor={(provider) =>
          draftModelSelectionByProvider?.[provider] as ModelSelection | undefined
        }
        initialOpen={Boolean(initialModelMenuProvider)}
        runtimeModels={runtimeModelCatalog?.models ?? []}
        modelsLoading={runtimeModelsPending || (runtimeModelsFetching && !runtimeModelCatalog)}
        providers={providerStatuses ?? serverConfig?.providers ?? []}
        onCatalogProviderChange={(provider) => {
          "background only";
          setModelCatalogProvider(provider);
        }}
        onModelSelectionChange={(nextModelSelection) => {
          "background only";
          // Upstream's pick also becomes the provider's sticky selection, which
          // a later handoff to that provider defaults to.
          useComposerDraftStore
            .getState()
            .setModelSelectionAndSticky(brandedThreadId, nextModelSelection);
          setModelCatalogProvider(null);
        }}
        onOpenProviderSettings={onOpenProviderSettings}
      />
    ) : null;
  const voiceButton =
    !isVoiceRecording && !isVoiceTranscribing && showVoiceNotesControl ? (
      <ComposerVoiceButton
        disabled={isSending || isConnecting || !workspaceRoot}
        onActivate={() => void startVoiceRecording()}
      />
    ) : null;
  const primaryControl = pendingProgress ? (
    <Button
      variant="default"
      size="sm"
      className="ComposerPendingSubmitLynx"
      aria-label={
        pending.activePendingIsResponding
          ? "Submitting..."
          : pendingProgress.isLastQuestion
            ? "Submit answers"
            : "Next question"
      }
      disabled={
        pending.activePendingIsResponding ||
        (pendingProgress.isLastQuestion
          ? !pending.activePendingResolvedAnswers
          : !pendingProgress.canAdvance)
      }
      onClick={() => {
        "background only";
        void activatePrimaryAction();
      }}
    >
      {pending.activePendingIsResponding
        ? "Submitting..."
        : pendingProgress.isLastQuestion
          ? "Submit answers"
          : "Next question"}
    </Button>
  ) : !isVoiceRecording && !isVoiceTranscribing ? (
    <ComposerPrimaryActionComposition
      mode={showStop ? "stop" : isSending || isConnecting ? "sending" : "send"}
      accessibleLabel={isConnecting ? "Connecting" : undefined}
      disabled={!showStop && sendDisabled}
      onActivate={() => {
        "background only";
        void activatePrimaryAction();
      }}
    />
  ) : null;

  return (
    <>
      {pending.activePendingApproval ? (
        <PendingApprovalPanel
          approval={pending.activePendingApproval}
          pendingCount={pending.pendingApprovals.length}
          responding={pending.respondingRequestKeys.includes(
            pendingRequestInstanceKey(
              pending.activePendingApproval.requestId,
              pending.activePendingApproval.lifecycleGeneration,
            ),
          )}
          onRespond={async (decision, generation) => {
            "background only";
            const approval = pending.activePendingApproval;
            if (!approval) return;
            try {
              await pending.onRespondToApproval(
                approval.requestId,
                decision,
                generation,
                approval.requestKind,
              );
            } catch (error) {
              toastManager.add({
                type: "error",
                title: "Unable to submit approval",
                description: String(error),
              });
              throw error;
            }
          }}
        />
      ) : pending.activePendingUserInput ? (
        <PendingUserInputPanel
          questions={pending.activePendingUserInput.questions}
          submissionVersion={pending.userInputSubmissionVersion}
          isResponding={pending.activePendingIsResponding}
          answers={pending.activePendingDraftAnswers}
          questionIndex={pending.activePendingQuestionIndex}
          onToggleOption={pending.onToggleActivePendingUserInputOption}
          onAdvance={pending.onAdvanceActivePendingUserInput}
          onPrevious={pending.onPreviousActivePendingUserInputQuestion}
          onCancel={pending.onCancelActivePendingUserInput}
        />
      ) : null}
      {!emptyLanding && !pending.activePendingApproval && !pending.activePendingUserInput ? (
        <ComposerQueuedHeader
          queuedTurns={queue.turns}
          pause={queuePause}
          steerDisabled={isSending}
          onSteer={(turn) => {
            "background only";
            void dispatchQueuedTurn(turn, "steer");
          }}
          onRemove={removeQueuedTurn}
          onEdit={editQueuedTurn}
          onResume={resumeQueuedTurns}
        />
      ) : null}
      <ComposerInputSurfaceComposition
        focused={focused}
        layout={singleRow ? "row" : "block"}
        shellStart={shellStart}
        shellEnd={
          statusBelow && !approvalPending ? (
            <ComposerFooterMeasureContext.Provider value={footerMeasure}>
              <ComposerStatusRowElement>
                <ComposerFooterContentComposition
                  compact={compactFooter}
                  leading={runtimeControl}
                  actions={
                    <>
                      {modelPicker}
                      {contextMeter}
                    </>
                  }
                />
              </ComposerStatusRowElement>
            </ComposerFooterMeasureContext.Provider>
          ) : null
        }
      >
        {singleRow ? (
          <ComposerRowClusterElement key="row-leading" side="leading">
            {extrasControl}
          </ComposerRowClusterElement>
        ) : null}
        <ComposerEditorRegionComposition key="editor">
          {!pendingProgress && !approvalPending && composerTrigger?.kind === "slash-command" ? (
            <ComposerCommandMenuComposition
              items={composerMenuItems}
              resolvedTheme={resolvedTheme}
              isLoading={providerSkillsPending}
              triggerKind="slash-command"
              activeItemId={activeComposerMenuItemId}
              onHighlightedItemChange={setComposerHighlightedItemId}
              onSelect={(item) => {
                "background only";
                if (item.type === "skill") selectSkill(item);
                else selectSlashCommand(item);
              }}
            />
          ) : !pendingProgress && !approvalPending && composerTrigger?.kind === "skill" ? (
            <ComposerCommandMenuComposition
              items={skillItems}
              resolvedTheme={resolvedTheme}
              isLoading={providerSkillsPending}
              triggerKind="skill"
              activeItemId={activeComposerMenuItemId}
              onHighlightedItemChange={setComposerHighlightedItemId}
              onSelect={(item) => {
                "background only";
                selectSkill(item);
              }}
            />
          ) : !pendingProgress && !approvalPending && composerTrigger?.kind === "mention" ? (
            <ComposerCommandMenuComposition
              items={composerMenuItems}
              resolvedTheme={resolvedTheme}
              isLoading={false}
              triggerKind="mention"
              activeItemId={activeComposerMenuItemId}
              onHighlightedItemChange={setComposerHighlightedItemId}
              onSelect={(item) => {
                "background only";
                if (item.type === "agent") selectAgentMention(item);
                else if (item.type === "path") selectPathMention(item);
                else selectThreadMention(item);
              }}
            />
          ) : null}
          {!pendingProgress && !approvalPending ? (
            <ComposerReferenceAttachmentsComposition
              assistantSelections={assistantSelections}
              fileComments={fileComments}
              pastedTexts={pastedTexts}
              files={files}
              images={images}
              nonPersistedImageIdSet={nonPersistedImageIdSet}
              onExpandImage={setExpandedImage}
              onRemoveAssistantSelections={() => removeAssistantSelections(brandedThreadId)}
              onRemoveFileComments={() => removeFileComments(brandedThreadId)}
              onRemovePastedText={(pastedTextId) => {
                "background only";
                removePastedTextFromDraft(pastedTextId);
              }}
              onShowPastedTextInField={(pastedTextId) => {
                "background only";
                showPastedTextInField(pastedTextId);
              }}
              onRemoveFile={removeNativeComposerFile}
              onRemoveImage={removeNativeComposerImage}
            />
          ) : null}
          <ExpandedImageOverlay
            expandedImage={expandedImage}
            onClose={() => {
              "background only";
              setExpandedImage(null);
              restoreNativeFocus();
            }}
            onNavigate={navigateExpandedImage}
          />
          {!pendingProgress && !approvalPending && auxiliaryTokens.length > 0 ? (
            <scroll-view className="ComposerTokenPreview" scroll-orientation="horizontal">
              <view className="ComposerTokenRow">
                {auxiliaryTokens.map((segment, index) => (
                  <ComposerChip
                    key={`${segment.type}:${segmentLabel(segment)}:${index}`}
                    segment={segment}
                  />
                ))}
              </view>
            </scroll-view>
          ) : null}
          <view
            ref={editorRegionRef}
            className={`ComposerProjectedEditorFlow${
              draftProjection.displayText.length === 0 ? " ComposerProjectedEditorFlow--empty" : ""
            }`}
            style={
              {
                "--type-composer-editor-size": `${normalizedChatFontSizePx}px`,
                "--composer-empty-editor-height": `${editorMinHeightPx}px`,
                // Lynx drops custom properties set through `style`, so the empty editor's
                // height (upstream `min-h-[2lh]`) is also set directly.
                ...(draftProjection.displayText.length === 0
                  ? { minHeight: `${editorMinHeightPx}px` }
                  : {}),
              } as Record<string, string>
            }
            capture-bindtap={restoreNativeFocus}
            bindtap={restoreNativeFocus}
          >
            {draftProjection.displayTokens.length > 0 ? (
              <ComposerProjectedVisualContent
                fontSizePx={normalizedChatFontSizePx}
                projection={draftProjection}
              />
            ) : null}
            <NativeTextField
              key={nativeEditorFocusEpoch}
              ref={textareaRef}
              nativeClassName="ComposerTextareaNative"
              className={`ComposerTextarea${
                draftProjection.displayTokens.length > 0 ? " ComposerTextarea--projected" : ""
              }${draftProjection.displayText.length === 0 ? " ComposerTextarea--empty" : ""}`}
              style={{
                fontSize: `${normalizedChatFontSizePx}px`,
                ...(singleRow ? { height: `${editorLineHeightPx}px` } : {}),
              }}
              aria-label="Message composer"
              accessibility-element={true}
              accessibility-label="Message composer"
              focusable={true}
              disabled={approvalPending || pending.activePendingIsResponding}
              default-value={draftProjection.displayText}
              placeholder={placeholder}
              maxlength={8000}
              maxlines={singleRow ? 1 : nativeEditorMaxLines}
              enable-scroll-bar={true}
              confirm-type="send"
              bindconfirm={() => {
                "background only";
                if (
                  composerMenuItems.length === 0 &&
                  !nativeEditorSnapshotRef.current.isComposing
                ) {
                  void activatePrimaryAction();
                }
              }}
              catchkeydown={hostKeyHandler(handleComposerMenuKey)}
              bindfocus={() => {
                "background only";
                claimComposerInputOwnership();
                setFocused(true);
              }}
              bindblur={() => {
                "background only";
                releaseComposerInputOwnership();
                setFocused(false);
              }}
              bindselection={(event) => {
                "background only";
                nativeSelectionRef.current = {
                  selectionStart: event.detail.selectionStart,
                  selectionEnd: event.detail.selectionEnd,
                };
                nativeEditorSnapshotRef.current = {
                  ...nativeEditorSnapshotRef.current,
                  selectionStart: event.detail.selectionStart,
                  selectionEnd: event.detail.selectionEnd,
                };
              }}
              bindinput={(event) => {
                "background only";
                const previousNativeEditor = nativeEditorSnapshotRef.current;
                nativeEditorSnapshotRef.current = {
                  value: event.detail.value,
                  selectionStart: event.detail.selectionStart,
                  selectionEnd: event.detail.selectionEnd,
                  isComposing: event.detail.isComposing ?? false,
                };
                // The editor already shows what was typed. Recording it as applied
                // keeps the draft sync effect from writing the same text back: that
                // echo moved the caret to the end on every keystroke and, when the
                // next key landed first, replaced it with the older text.
                appliedDisplayProjectionRef.current = event.detail.value;
                if (pendingNativeValueRef.current !== null) {
                  const pendingNativeValue = pendingNativeValueRef.current;
                  pendingNativeValueRef.current = null;
                  const nativeValueAck = consumeComposerNativeValueAck({
                    eventValue: event.detail.value,
                    pending: pendingNativeValue,
                  });
                  if (nativeValueAck.matched) {
                    setComposerTrigger(nativeValueAck.triggerAfterAck);
                    return;
                  }
                }
                if (pendingProgress?.activeQuestion) {
                  pending.onChangeActivePendingUserInputCustomAnswer(
                    pendingProgress.activeQuestion.id,
                    event.detail.value,
                    event.detail.selectionStart,
                    event.detail.selectionStart,
                    true,
                  );
                  return;
                }
                if (approvalPending) return;
                if (event.detail.isComposing) {
                  compositionHistorySnapshotRef.current ??=
                    captureEditorHistorySnapshot(previousNativeEditor);
                } else if (compositionHistorySnapshotRef.current) {
                  editorHistoryRef.current = pushComposerEditorHistory({
                    state: editorHistoryRef.current,
                    snapshot: compositionHistorySnapshotRef.current,
                  });
                  compositionHistorySnapshotRef.current = null;
                } else {
                  recordEditorHistory(previousNativeEditor);
                }
                nativeSelectionRef.current = {
                  selectionStart: event.detail.selectionStart,
                  selectionEnd: event.detail.selectionEnd,
                };
                const currentPrompt =
                  useComposerDraftStore.getState().draftsByThreadId[brandedThreadId]?.prompt ?? "";
                const projected = applyNativeComposerDisplayEdit({
                  projection: draftProjectionRef.current,
                  displayText: event.detail.value,
                  displaySelectionStart: event.detail.selectionStart,
                  displaySelectionEnd: event.detail.selectionEnd,
                });
                const transition = resolveComposerInputTransition({
                  previousPrompt: currentPrompt,
                  nextPrompt: projected.canonicalText,
                  selectionStart: projected.canonicalSelectionStart,
                  selectionEnd: projected.canonicalSelectionEnd,
                  isComposing: event.detail.isComposing,
                });
                setPrompt(brandedThreadId, transition.prompt);
                setMentions(brandedThreadId, projected.mentions);
                setSkills(brandedThreadId, projected.skills);
                setTerminalContexts(brandedThreadId, projected.terminalContexts);
                if (transition.kind === "collapsed-paste") {
                  addPastedText(
                    brandedThreadId,
                    createPastedTextDraft({
                      id: `lynx-paste-${Date.now()}-${Math.random().toString(16).slice(2)}`,
                      createdAt: new Date().toISOString(),
                      text: transition.pastedText,
                    }),
                  );
                  setNativeValue(
                    transition.prompt,
                    transition.selectionStart,
                    transition.selectionEnd,
                  );
                  setComposerTrigger(null);
                  return;
                }
                setComposerTrigger(
                  event.detail.isComposing
                    ? null
                    : detectComposerTrigger(transition.prompt, transition.selectionStart),
                );
              }}
            />
          </view>
        </ComposerEditorRegionComposition>
        {singleRow ? (
          <ComposerRowClusterElement key="row-actions" side="actions">
            {voiceButton}
            {primaryControl}
          </ComposerRowClusterElement>
        ) : null}
        {approvalPending || singleRow ? null : statusBelow ? (
          <ComposerFooterRowComposition key="footer">
            <ComposerFooterContentComposition
              voiceBusy={isVoiceRecording || isVoiceTranscribing}
              leading={
                <>
                  {extrasControl}
                  {sendErrorText}
                </>
              }
              actions={
                <>
                  {voiceRecorder}
                  {voiceButton}
                  {primaryControl}
                </>
              }
            />
          </ComposerFooterRowComposition>
        ) : (
          <ComposerFooterMeasureContext.Provider key="footer" value={footerMeasure}>
            <ComposerFooterRowComposition compact={compactFooter}>
              <ComposerFooterContentComposition
                compact={compactFooter}
                voiceBusy={isVoiceRecording || isVoiceTranscribing}
                leading={
                  <>
                    {extrasControl}
                    {runtimeControl}
                    {sendErrorText}
                  </>
                }
                actions={
                  <>
                    {contextMeter}
                    {voiceRecorder}
                    {modelPicker}
                    {voiceButton}
                    {primaryControl}
                  </>
                }
              />
            </ComposerFooterRowComposition>
          </ComposerFooterMeasureContext.Provider>
        )}
        <ComposerLifecycleStatus
          operation={sendError ? "error" : isStopping ? "stopping" : isSending ? "sending" : "idle"}
          sessionStatus={sessionStatus}
          errorMessage={sendError}
        />
      </ComposerInputSurfaceComposition>
    </>
  );
}
