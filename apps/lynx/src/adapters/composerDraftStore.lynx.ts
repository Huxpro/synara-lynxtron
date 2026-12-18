// Lynx facade for the main composer draft domain/actions.
//
// The Web facade wires the complete attachments/model/persistence store. A
// direct main-thread probe exceeded the dev resource ceiling and the clean
// production bundle failed template JSON parsing. Keep the portable prompt
// transition here while the heavier graph remains a background split.

import { create } from "zustand";
import { normalizeModelSelection } from "@synara-web/composerDraftModels";
import {
  MessageId,
  PROVIDER_SEND_TURN_MAX_ATTACHMENTS,
  type ChatAssistantSelectionAttachment,
  type ModelSelection,
  type ProviderInstanceId,
  type ProviderMentionReference,
  type ProviderSkillReference,
  type RuntimeMode,
  type ThreadId,
} from "@synara/contracts";

import { updateComposerDraftPrompt } from "@synara-web/composerDraftPrompt.logic";
import { normalizeAssistantSelectionAttachment } from "@synara-web/lib/assistantSelections";
import {
  filterPromptProviderMentionReferences,
  filterPromptSkillReferences,
  providerMentionReferencesEqual,
  providerSkillReferencesEqual,
} from "@synara-web/lib/composerMentions";
import type { DraftThreadState } from "@synara-web/composerDraftDomain";
import type { PastedTextDraft } from "@synara-web/lib/composerPastedText";
import { normalizeFileCommentSelection, type FileCommentDraft } from "@synara-web/lib/fileComments";
import {
  countInlineTerminalContextPlaceholders,
  ensureInlineTerminalContextPlaceholders,
  normalizeTerminalContextSelection,
  removeInlineTerminalContextPlaceholder,
  type TerminalContextDraft,
} from "@synara-web/lib/terminalContext";
import type { KanbanComposerDraftSnapshot } from "@synara-web/components/kanban/kanban.logic";
import type {
  NativeComposerFileAttachment,
  NativeComposerImageAttachment,
} from "../components/composer/composerAttachments.lynx";
import {
  normalizePendingUserInputDrafts,
  type PendingUserInputRecoveryDraft,
} from "@synara-web/pendingUserInputRecovery";
import { webStorage } from "../platform/storage";

export const LYNX_COMPOSER_STICKY_MODEL_STORAGE_KEY = "synara.lynx.composer-sticky-models:v1";

export function parsePersistedLynxStickyModels(
  raw: string | null,
): Partial<Record<ProviderInstanceId, ModelSelection>> {
  try {
    const value: unknown = JSON.parse(raw ?? "null");
    if (!isStringRecord(value)) return {};
    const result: Partial<Record<ProviderInstanceId, ModelSelection>> = {};
    for (const [key, rawSelection] of Object.entries(value)) {
      const selection = normalizeModelSelection(rawSelection);
      if (selection && key === (selection.instanceId ?? selection.provider))
        result[key] = selection;
    }
    return result;
  } catch {
    return {};
  }
}

export const LYNX_COMPOSER_DRAFT_STORAGE_KEY = "synara.lynx.composer-drafts:v1";

interface LynxComposerDraft {
  readonly pendingUserInputDrafts?: Record<string, PendingUserInputRecoveryDraft>;
  readonly assistantSelections: ReadonlyArray<ChatAssistantSelectionAttachment>;
  readonly files: ReadonlyArray<NativeComposerFileAttachment>;
  readonly images: ReadonlyArray<NativeComposerImageAttachment>;
  readonly nonPersistedImageIds: ReadonlyArray<string>;
  readonly fileComments: ReadonlyArray<FileCommentDraft>;
  readonly mentions: ReadonlyArray<ProviderMentionReference>;
  readonly modelSelection?: ModelSelection;
  readonly modelSelectionByProvider?: Readonly<Record<string, ModelSelection>>;
  readonly runtimeMode?: RuntimeMode;
  readonly interactionMode?: "default" | "plan";
  readonly pastedTexts: ReadonlyArray<PastedTextDraft>;
  readonly terminalContexts: ReadonlyArray<TerminalContextDraft>;
  readonly prompt: string;
  readonly skills: ReadonlyArray<ProviderSkillReference>;
}

/**
 * What a send takes out of the composer: everything the user typed or attached.
 * The model selection and the pre-send modes stay with the draft.
 */
export type LynxComposerDraftContent = Pick<
  LynxComposerDraft,
  | "assistantSelections"
  | "files"
  | "images"
  | "nonPersistedImageIds"
  | "fileComments"
  | "mentions"
  | "pastedTexts"
  | "terminalContexts"
  | "prompt"
  | "skills"
>;

/**
 * Upstream's test for "the user has not started a newer draft" before it puts a failed
 * send back (`retryDraft` in `chat/useChatTurnExecution.ts`).
 */
export function isLynxComposerDraftContentEmpty(
  draft: LynxComposerDraftContent | undefined,
): boolean {
  return (
    !draft ||
    (draft.prompt.length === 0 &&
      draft.images.length === 0 &&
      draft.files.length === 0 &&
      draft.assistantSelections.length === 0 &&
      draft.fileComments.length === 0 &&
      draft.terminalContexts.length === 0 &&
      draft.pastedTexts.length === 0)
  );
}

interface LynxComposerDraftStoreState {
  readonly setPendingUserInputDrafts: (
    threadId: string,
    drafts: Record<string, PendingUserInputRecoveryDraft>,
  ) => void;
  readonly draftsByThreadId: Record<string, LynxComposerDraft>;
  /**
   * Upstream's registry of client-side draft threads (a thread the composer
   * shows before the server knows it). Lynx creates the server thread before it
   * routes to it, so the registry is always empty here; the member exists
   * because upstream's session sync (`EventRouter`) reads it to keep draft
   * threads' terminal state alive and to restore the last route. It carries
   * upstream's entry type so that code type-checks.
   */
  readonly draftThreadsByThreadId: Readonly<Record<string, DraftThreadState>>;
  /**
   * Upstream's last picked selection per provider account, which a handoff
   * target defaults to (`resolveThreadHandoffModelSelection`). Lynx offers each
   * provider's default account, whose id is the provider's; the map is persisted and is fed by `setModelSelectionAndSticky`.
   */
  readonly stickyModelSelectionByProvider: Partial<Record<ProviderInstanceId, ModelSelection>>;
  readonly addAssistantSelection: (
    threadId: string,
    selection: ChatAssistantSelectionAttachment,
  ) => void;
  readonly addPastedText: (threadId: string, pastedText: PastedTextDraft) => void;
  readonly addTerminalContext: (threadId: string, context: TerminalContextDraft) => void;
  readonly addFiles: (threadId: string, files: ReadonlyArray<NativeComposerFileAttachment>) => void;
  readonly addImages: (
    threadId: string,
    images: ReadonlyArray<NativeComposerImageAttachment>,
  ) => void;
  readonly addFileComment: (threadId: string, comment: FileCommentDraft) => void;
  readonly clearDraft: (threadId: string) => void;
  /**
   * A send's first step, as upstream clears the composer before it prepares the turn:
   * returns the draft's content and removes it in one update. `null` when there is none.
   */
  readonly takeDraftContent: (threadId: string) => LynxComposerDraftContent | null;
  /**
   * Puts a failed send's content back, unless the user has started a newer draft in the
   * meantime (upstream's rule). Returns whether it was restored.
   */
  readonly restoreDraftContent: (threadId: string, content: LynxComposerDraftContent) => boolean;
  readonly discardDraft: (threadId: string) => void;
  readonly removePastedText: (threadId: string, pastedTextId: string) => void;
  readonly removeTerminalContext: (threadId: string, contextId: string) => void;
  readonly removeFile: (threadId: string, fileId: string) => void;
  readonly removeImage: (threadId: string, imageId: string) => void;
  readonly removeFileComments: (threadId: string) => void;
  readonly removeAssistantSelections: (threadId: string) => void;
  readonly setModelSelection: (threadId: string, modelSelection: ModelSelection) => void;
  /** Upstream's action of the same name: the draft's selection, remembered as the provider's. */
  readonly setModelSelectionAndSticky: (threadId: string, modelSelection: ModelSelection) => void;
  /**
   * Upstream's action of the same name, for a new-thread handoff: the unsent
   * draft follows the conversation. Lynx carries picked files/images and the text side (prompt,
   * mentions, skills, pasted texts, file comments, assistant selections and
   * terminal contexts). Shared host tokens stay alive while any draft or
   * outgoing send still owns them.
   */
  readonly copyTransferableComposerState: (sourceThreadId: string, targetThreadId: string) => void;
  readonly setRuntimeMode: (threadId: string, runtimeMode: RuntimeMode) => void;
  readonly setInteractionMode: (threadId: string, interactionMode: "default" | "plan") => void;
  /** Upstream `leavePlanInteractionMode` (v2.4.0): an approved plan returns the draft to default. */
  readonly leavePlanInteractionMode: (threadId: string) => void;
  readonly setMentions: (
    threadId: string,
    mentions: ReadonlyArray<ProviderMentionReference>,
  ) => void;
  readonly setPrompt: (threadId: string, prompt: string) => void;
  readonly setTerminalContexts: (
    threadId: string,
    contexts: ReadonlyArray<TerminalContextDraft>,
  ) => void;
  readonly setSkills: (threadId: string, skills: ReadonlyArray<ProviderSkillReference>) => void;
}

export function projectLynxKanbanComposerDrafts(
  draftsByThreadId: Readonly<Record<string, LynxComposerDraft>>,
): Readonly<Record<string, KanbanComposerDraftSnapshot>> {
  return Object.fromEntries(
    Object.entries(draftsByThreadId).map(([threadId, draft]) => [
      threadId,
      {
        prompt: draft.prompt,
        hasAttachments:
          draft.files.length > 0 ||
          draft.images.length > 0 ||
          draft.assistantSelections.length > 0 ||
          draft.fileComments.length > 0 ||
          draft.terminalContexts.length > 0 ||
          draft.pastedTexts.length > 0,
        provider: draft.modelSelection?.provider ?? null,
        // The default account of a provider shares the provider's id.
        providerInstanceId: (draft.modelSelection?.provider ??
          null) as KanbanComposerDraftSnapshot["providerInstanceId"],
      },
    ]),
  );
}

function isStringRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Normalizes (trims, validates) the selection, so branding the id is safe. */
function createAssistantSelectionDraft(
  id: string,
  selection: { readonly assistantMessageId: string; readonly text: string },
): ChatAssistantSelectionAttachment | null {
  const normalized = normalizeAssistantSelectionAttachment(selection);
  if (!normalized) return null;
  return {
    type: "assistant-selection",
    id,
    assistantMessageId: MessageId.makeUnsafe(normalized.assistantMessageId),
    text: normalized.text,
  };
}

function parseAssistantSelections(value: unknown): ChatAssistantSelectionAttachment[] {
  if (!Array.isArray(value)) return [];
  const selections: ChatAssistantSelectionAttachment[] = [];
  for (const candidate of value) {
    if (
      !isStringRecord(candidate) ||
      candidate.type !== "assistant-selection" ||
      typeof candidate.id !== "string" ||
      candidate.id.trim().length === 0 ||
      typeof candidate.assistantMessageId !== "string" ||
      typeof candidate.text !== "string"
    ) {
      continue;
    }
    const selection = createAssistantSelectionDraft(candidate.id, {
      assistantMessageId: candidate.assistantMessageId,
      text: candidate.text,
    });
    if (selection) selections.push(selection);
  }
  return selections;
}

function parseFileComments(value: unknown): FileCommentDraft[] {
  if (!Array.isArray(value)) return [];
  const comments: FileCommentDraft[] = [];
  for (const candidate of value) {
    if (
      !isStringRecord(candidate) ||
      typeof candidate.id !== "string" ||
      candidate.id.trim().length === 0 ||
      typeof candidate.path !== "string" ||
      typeof candidate.startLine !== "number" ||
      typeof candidate.endLine !== "number" ||
      typeof candidate.text !== "string"
    ) {
      continue;
    }
    const normalized = normalizeFileCommentSelection({
      path: candidate.path,
      startLine: candidate.startLine,
      endLine: candidate.endLine,
      text: candidate.text,
    });
    if (normalized) comments.push({ id: candidate.id, ...normalized });
  }
  return comments;
}

function parseNativeComposerFiles(value: unknown): NativeComposerFileAttachment[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (candidate): candidate is NativeComposerFileAttachment =>
      isStringRecord(candidate) &&
      candidate.type === "file" &&
      typeof candidate.id === "string" &&
      typeof candidate.token === "string" &&
      typeof candidate.name === "string" &&
      typeof candidate.mimeType === "string" &&
      Number.isSafeInteger(candidate.sizeBytes) &&
      Number(candidate.sizeBytes) >= 0,
  );
}

function parseNativeComposerImages(value: unknown): NativeComposerImageAttachment[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (candidate): candidate is NativeComposerImageAttachment =>
      isStringRecord(candidate) &&
      candidate.type === "image" &&
      typeof candidate.id === "string" &&
      typeof candidate.token === "string" &&
      typeof candidate.name === "string" &&
      typeof candidate.mimeType === "string" &&
      candidate.mimeType.toLowerCase().startsWith("image/") &&
      typeof candidate.previewUrl === "string" &&
      candidate.previewUrl.startsWith("data:image/") &&
      Number.isSafeInteger(candidate.sizeBytes) &&
      Number(candidate.sizeBytes) >= 0,
  );
}

export function parsePersistedLynxComposerDrafts(
  raw: string | null,
): Record<string, LynxComposerDraft> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isStringRecord(parsed)) return {};
    const drafts: Record<string, LynxComposerDraft> = {};
    for (const [threadId, candidate] of Object.entries(parsed)) {
      if (!isStringRecord(candidate) || typeof candidate.prompt !== "string") {
        continue;
      }
      const modelSelection =
        isStringRecord(candidate.modelSelection) &&
        typeof candidate.modelSelection.provider === "string" &&
        typeof candidate.modelSelection.model === "string"
          ? (candidate.modelSelection as ModelSelection)
          : undefined;
      const modelSelectionByProvider = isStringRecord(candidate.modelSelectionByProvider)
        ? Object.fromEntries(
            Object.entries(candidate.modelSelectionByProvider).filter(
              (entry): entry is [string, ModelSelection] =>
                isStringRecord(entry[1]) &&
                typeof entry[1].provider === "string" &&
                typeof entry[1].model === "string",
            ),
          )
        : modelSelection
          ? { [modelSelection.provider]: modelSelection }
          : undefined;
      drafts[threadId] = {
        assistantSelections: parseAssistantSelections(candidate.assistantSelections),
        files: parseNativeComposerFiles(candidate.files),
        images: parseNativeComposerImages(candidate.images),
        nonPersistedImageIds: Array.isArray(candidate.nonPersistedImageIds)
          ? candidate.nonPersistedImageIds.filter((id): id is string => typeof id === "string")
          : [],
        fileComments: parseFileComments(candidate.fileComments),
        mentions: Array.isArray(candidate.mentions)
          ? (candidate.mentions as ProviderMentionReference[])
          : [],
        ...(modelSelection ? { modelSelection } : {}),
        ...(modelSelectionByProvider ? { modelSelectionByProvider } : {}),
        ...(candidate.runtimeMode === "full-access" || candidate.runtimeMode === "approval-required"
          ? { runtimeMode: candidate.runtimeMode }
          : {}),
        ...(candidate.interactionMode === "default" || candidate.interactionMode === "plan"
          ? { interactionMode: candidate.interactionMode }
          : {}),
        pastedTexts: Array.isArray(candidate.pastedTexts)
          ? (candidate.pastedTexts as PastedTextDraft[])
          : [],
        terminalContexts: Array.isArray(candidate.terminalContexts)
          ? candidate.terminalContexts.flatMap((entry) => {
              if (
                !isStringRecord(entry) ||
                typeof entry.id !== "string" ||
                typeof entry.threadId !== "string" ||
                typeof entry.createdAt !== "string" ||
                typeof entry.terminalId !== "string" ||
                typeof entry.terminalLabel !== "string" ||
                typeof entry.lineStart !== "number" ||
                typeof entry.lineEnd !== "number"
              )
                return [];
              const terminalId = entry.terminalId.trim();
              const terminalLabel = entry.terminalLabel.trim();
              if (
                !entry.id ||
                !entry.threadId ||
                !entry.createdAt ||
                !terminalId ||
                !terminalLabel
              ) {
                return [];
              }
              const lineStart = Math.max(1, Math.floor(entry.lineStart));
              return [
                {
                  id: entry.id,
                  threadId: entry.threadId as never,
                  createdAt: entry.createdAt,
                  terminalId,
                  terminalLabel,
                  lineStart,
                  lineEnd: Math.max(lineStart, Math.floor(entry.lineEnd)),
                  text: "",
                },
              ];
            })
          : [],
        prompt: candidate.prompt,
        ...(candidate.pendingUserInputDrafts
          ? {
              pendingUserInputDrafts: normalizePendingUserInputDrafts(
                candidate.pendingUserInputDrafts,
              ),
            }
          : {}),
        skills: Array.isArray(candidate.skills)
          ? (candidate.skills as ProviderSkillReference[])
          : [],
      };
    }
    return drafts;
  } catch {
    return {};
  }
}

function emptyDraft(): LynxComposerDraft {
  return {
    assistantSelections: [],
    files: [],
    images: [],
    nonPersistedImageIds: [],
    fileComments: [],
    mentions: [],
    pastedTexts: [],
    terminalContexts: [],
    prompt: "",
    skills: [],
  };
}

function shouldRemoveDraft(draft: LynxComposerDraft): boolean {
  return (
    draft.prompt.length === 0 &&
    draft.assistantSelections.length === 0 &&
    draft.files.length === 0 &&
    draft.images.length === 0 &&
    draft.fileComments.length === 0 &&
    draft.mentions.length === 0 &&
    draft.pastedTexts.length === 0 &&
    draft.terminalContexts.length === 0 &&
    draft.skills.length === 0 &&
    draft.modelSelection === undefined &&
    Object.keys(draft.modelSelectionByProvider ?? {}).length === 0 &&
    draft.runtimeMode === undefined &&
    draft.interactionMode === undefined &&
    Object.keys(draft.pendingUserInputDrafts ?? {}).length === 0
  );
}

function modelSelectionsEqual(left: ModelSelection | undefined, right: ModelSelection): boolean {
  if (!left || left.provider !== right.provider || left.model !== right.model) {
    return false;
  }
  const leftOptions = left.options as Record<string, unknown> | undefined;
  const rightOptions = right.options as Record<string, unknown> | undefined;
  if (leftOptions === rightOptions) return true;
  if (!leftOptions || !rightOptions) return false;
  const keys = new Set([...Object.keys(leftOptions), ...Object.keys(rightOptions)]);
  for (const key of keys) {
    if (leftOptions[key] !== rightOptions[key]) return false;
  }
  return true;
}

export const useComposerDraftStore = create<LynxComposerDraftStoreState>()((set, get) => ({
  setPendingUserInputDrafts: (threadId, pendingUserInputDrafts) =>
    set((state) => {
      const nextDraft = {
        ...(state.draftsByThreadId[threadId] ?? emptyDraft()),
        pendingUserInputDrafts,
      };
      const draftsByThreadId = { ...state.draftsByThreadId };
      if (shouldRemoveDraft(nextDraft)) delete draftsByThreadId[threadId];
      else draftsByThreadId[threadId] = nextDraft;
      return { draftsByThreadId };
    }),
  draftsByThreadId: {},
  draftThreadsByThreadId: {},
  stickyModelSelectionByProvider: {},
  takeDraftContent: (threadId) => {
    const current = get().draftsByThreadId[threadId];
    if (!current) return null;
    const content: LynxComposerDraftContent = {
      assistantSelections: current.assistantSelections,
      files: current.files,
      images: current.images,
      nonPersistedImageIds: current.nonPersistedImageIds,
      fileComments: current.fileComments,
      mentions: current.mentions,
      pastedTexts: current.pastedTexts,
      terminalContexts: current.terminalContexts,
      prompt: current.prompt,
      skills: current.skills,
    };
    get().clearDraft(threadId);
    return content;
  },
  restoreDraftContent: (threadId, content) => {
    let restored = false;
    set((state) => {
      const current = state.draftsByThreadId[threadId];
      if (!isLynxComposerDraftContentEmpty(current)) return state;
      restored = true;
      const nextDraft: LynxComposerDraft = { ...(current ?? emptyDraft()), ...content };
      const draftsByThreadId = { ...state.draftsByThreadId };
      if (shouldRemoveDraft(nextDraft)) delete draftsByThreadId[threadId];
      else draftsByThreadId[threadId] = nextDraft;
      return { draftsByThreadId };
    });
    return restored;
  },
  setModelSelectionAndSticky: (threadId, modelSelection) => {
    get().setModelSelection(threadId, modelSelection);
    const stickyKey = (modelSelection.instanceId ?? modelSelection.provider) as ProviderInstanceId;
    set((state) => ({
      stickyModelSelectionByProvider: {
        ...state.stickyModelSelectionByProvider,
        [stickyKey]: modelSelection,
      },
    }));
  },
  copyTransferableComposerState: (sourceThreadId, targetThreadId) => {
    if (sourceThreadId.length === 0 || targetThreadId.length === 0) return;
    set((state) => {
      const sourceDraft = state.draftsByThreadId[sourceThreadId];
      if (!sourceDraft) return state;
      const nextDraft: LynxComposerDraft = {
        ...(state.draftsByThreadId[targetThreadId] ?? emptyDraft()),
        prompt: sourceDraft.prompt,
        files: [...sourceDraft.files],
        images: [...sourceDraft.images],
        nonPersistedImageIds: [...sourceDraft.nonPersistedImageIds],
        assistantSelections: [...sourceDraft.assistantSelections],
        fileComments: [...sourceDraft.fileComments],
        mentions: [...sourceDraft.mentions],
        pastedTexts: [...sourceDraft.pastedTexts],
        skills: [...sourceDraft.skills],
        terminalContexts: sourceDraft.terminalContexts.map((context) => ({
          ...context,
          threadId: targetThreadId as ThreadId,
        })),
      };
      const draftsByThreadId = { ...state.draftsByThreadId };
      if (shouldRemoveDraft(nextDraft)) delete draftsByThreadId[targetThreadId];
      else draftsByThreadId[targetThreadId] = nextDraft;
      return { draftsByThreadId };
    });
  },
  addAssistantSelection: (threadId, selection) =>
    set((state) => {
      const current = state.draftsByThreadId[threadId] ?? emptyDraft();
      const normalized = createAssistantSelectionDraft(selection.id, selection);
      if (
        !normalized ||
        current.files.length + current.images.length + current.assistantSelections.length >=
          PROVIDER_SEND_TURN_MAX_ATTACHMENTS
      ) {
        return state;
      }
      if (
        current.assistantSelections.some(
          (entry) =>
            entry.assistantMessageId === normalized.assistantMessageId &&
            entry.text === normalized.text,
        )
      ) {
        return state;
      }
      return {
        draftsByThreadId: {
          ...state.draftsByThreadId,
          [threadId]: {
            ...current,
            assistantSelections: [...current.assistantSelections, normalized],
          },
        },
      };
    }),
  addFiles: (threadId, files) =>
    set((state) => {
      if (files.length === 0) return state;
      const current = state.draftsByThreadId[threadId] ?? emptyDraft();
      const existingTokens = new Set(current.files.map((file) => file.token));
      const incoming: NativeComposerFileAttachment[] = [];
      for (const file of files) {
        if (existingTokens.has(file.token)) continue;
        existingTokens.add(file.token);
        incoming.push(file);
      }
      if (incoming.length === 0) return state;
      return {
        draftsByThreadId: {
          ...state.draftsByThreadId,
          [threadId]: { ...current, files: [...current.files, ...incoming] },
        },
      };
    }),
  addImages: (threadId, images) =>
    set((state) => {
      if (images.length === 0) return state;
      const current = state.draftsByThreadId[threadId] ?? emptyDraft();
      let retainedImages = [...current.images];
      const existingTokens = new Set(retainedImages.map((image) => image.token));
      const incoming: NativeComposerImageAttachment[] = [];
      for (const image of images) {
        if (existingTokens.has(image.token)) continue;
        if (image.appSnapCaptureId) {
          const previous = retainedImages.find(
            (entry) => entry.appSnapCaptureId === image.appSnapCaptureId,
          );
          if (previous) {
            existingTokens.delete(previous.token);
            retainedImages = retainedImages.filter((entry) => entry !== previous);
          }
        }
        existingTokens.add(image.token);
        incoming.push(image);
      }
      if (incoming.length === 0) return state;
      return {
        draftsByThreadId: {
          ...state.draftsByThreadId,
          [threadId]: {
            ...current,
            images: [...retainedImages, ...incoming],
            nonPersistedImageIds: [
              ...new Set([...current.nonPersistedImageIds, ...incoming.map((image) => image.id)]),
            ],
          },
        },
      };
    }),
  addFileComment: (threadId, comment) =>
    set((state) => {
      const normalized = normalizeFileCommentSelection(comment);
      if (!normalized) return state;
      const current = state.draftsByThreadId[threadId] ?? emptyDraft();
      if (
        current.fileComments.some(
          (entry) =>
            entry.path === normalized.path &&
            entry.startLine === normalized.startLine &&
            entry.endLine === normalized.endLine &&
            entry.text === normalized.text,
        )
      ) {
        return state;
      }
      return {
        draftsByThreadId: {
          ...state.draftsByThreadId,
          [threadId]: {
            ...current,
            fileComments: [...current.fileComments, { id: comment.id, ...normalized }],
          },
        },
      };
    }),
  addPastedText: (threadId, pastedText) =>
    set((state) => {
      const current = state.draftsByThreadId[threadId] ?? emptyDraft();
      if (current.pastedTexts.some((entry) => entry.id === pastedText.id)) {
        return state;
      }
      return {
        draftsByThreadId: {
          ...state.draftsByThreadId,
          [threadId]: {
            ...current,
            pastedTexts: [...current.pastedTexts, pastedText],
          },
        },
      };
    }),
  addTerminalContext: (threadId, context) =>
    set((state) => {
      const normalized = normalizeTerminalContextSelection(context);
      if (!normalized) return state;
      const current = state.draftsByThreadId[threadId] ?? emptyDraft();
      if (current.terminalContexts.some((entry) => entry.id === context.id)) {
        return state;
      }
      const terminalContexts = [
        ...current.terminalContexts,
        { ...context, ...normalized, threadId: threadId as never },
      ];
      return {
        draftsByThreadId: {
          ...state.draftsByThreadId,
          [threadId]: {
            ...current,
            prompt: ensureInlineTerminalContextPlaceholders(
              current.prompt,
              terminalContexts.length,
            ),
            terminalContexts,
          },
        },
      };
    }),
  clearDraft: (threadId) =>
    set((state) => {
      const current = state.draftsByThreadId[threadId];
      if (!current) return state;
      const draftsByThreadId = { ...state.draftsByThreadId };
      if (current.modelSelection || Object.keys(current.pendingUserInputDrafts ?? {}).length > 0) {
        draftsByThreadId[threadId] = {
          ...(current.pendingUserInputDrafts
            ? { pendingUserInputDrafts: current.pendingUserInputDrafts }
            : {}),
          assistantSelections: [],
          files: [],
          images: [],
          nonPersistedImageIds: [],
          fileComments: [],
          mentions: [],
          modelSelection: current.modelSelection,
          modelSelectionByProvider: current.modelSelectionByProvider,
          runtimeMode: current.runtimeMode,
          interactionMode: current.interactionMode,
          pastedTexts: [],
          terminalContexts: [],
          prompt: "",
          skills: [],
        };
      } else {
        delete draftsByThreadId[threadId];
      }
      return { draftsByThreadId };
    }),
  discardDraft: (threadId) =>
    set((state) => {
      if (!state.draftsByThreadId[threadId]) return state;
      const draftsByThreadId = { ...state.draftsByThreadId };
      delete draftsByThreadId[threadId];
      return { draftsByThreadId };
    }),
  removePastedText: (threadId, pastedTextId) =>
    set((state) => {
      const current = state.draftsByThreadId[threadId];
      if (!current) return state;
      const pastedTexts = current.pastedTexts.filter((entry) => entry.id !== pastedTextId);
      if (pastedTexts.length === current.pastedTexts.length) return state;
      const nextDraft = { ...current, pastedTexts };
      const draftsByThreadId = { ...state.draftsByThreadId };
      if (shouldRemoveDraft(nextDraft)) {
        delete draftsByThreadId[threadId];
      } else {
        draftsByThreadId[threadId] = nextDraft;
      }
      return { draftsByThreadId };
    }),
  removeTerminalContext: (threadId, contextId) =>
    set((state) => {
      const current = state.draftsByThreadId[threadId];
      if (!current) return state;
      const index = current.terminalContexts.findIndex((entry) => entry.id === contextId);
      if (index < 0) return state;
      const terminalContexts = current.terminalContexts.filter((entry) => entry.id !== contextId);
      const { prompt } = removeInlineTerminalContextPlaceholder(current.prompt, index);
      const nextDraft = { ...current, prompt, terminalContexts };
      const draftsByThreadId = { ...state.draftsByThreadId };
      if (shouldRemoveDraft(nextDraft)) delete draftsByThreadId[threadId];
      else draftsByThreadId[threadId] = nextDraft;
      return { draftsByThreadId };
    }),
  removeFile: (threadId, fileId) =>
    set((state) => {
      const current = state.draftsByThreadId[threadId];
      if (!current) return state;
      const files = current.files.filter((file) => file.id !== fileId);
      if (files.length === current.files.length) return state;
      const nextDraft = { ...current, files };
      const draftsByThreadId = { ...state.draftsByThreadId };
      if (shouldRemoveDraft(nextDraft)) {
        delete draftsByThreadId[threadId];
      } else {
        draftsByThreadId[threadId] = nextDraft;
      }
      return { draftsByThreadId };
    }),
  removeImage: (threadId, imageId) =>
    set((state) => {
      const current = state.draftsByThreadId[threadId];
      if (!current) return state;
      const images = current.images.filter((image) => image.id !== imageId);
      if (images.length === current.images.length) return state;
      const nextDraft = {
        ...current,
        images,
        nonPersistedImageIds: current.nonPersistedImageIds.filter((id) => id !== imageId),
      };
      const draftsByThreadId = { ...state.draftsByThreadId };
      if (shouldRemoveDraft(nextDraft)) {
        delete draftsByThreadId[threadId];
      } else {
        draftsByThreadId[threadId] = nextDraft;
      }
      return { draftsByThreadId };
    }),
  removeFileComments: (threadId) =>
    set((state) => {
      const current = state.draftsByThreadId[threadId];
      if (!current || current.fileComments.length === 0) return state;
      const nextDraft = { ...current, fileComments: [] };
      const draftsByThreadId = { ...state.draftsByThreadId };
      if (shouldRemoveDraft(nextDraft)) {
        delete draftsByThreadId[threadId];
      } else {
        draftsByThreadId[threadId] = nextDraft;
      }
      return { draftsByThreadId };
    }),
  removeAssistantSelections: (threadId) =>
    set((state) => {
      const current = state.draftsByThreadId[threadId];
      if (!current || current.assistantSelections.length === 0) return state;
      const nextDraft = { ...current, assistantSelections: [] };
      const draftsByThreadId = { ...state.draftsByThreadId };
      if (shouldRemoveDraft(nextDraft)) {
        delete draftsByThreadId[threadId];
      } else {
        draftsByThreadId[threadId] = nextDraft;
      }
      return { draftsByThreadId };
    }),
  setModelSelection: (threadId, modelSelection) =>
    set((state) => {
      const current = state.draftsByThreadId[threadId] ?? emptyDraft();
      const remembered = current.modelSelectionByProvider?.[modelSelection.provider];
      if (
        modelSelectionsEqual(current.modelSelection, modelSelection) &&
        modelSelectionsEqual(remembered, modelSelection)
      ) {
        return state;
      }
      return {
        draftsByThreadId: {
          ...state.draftsByThreadId,
          [threadId]: {
            ...current,
            modelSelection,
            modelSelectionByProvider: {
              ...current.modelSelectionByProvider,
              [modelSelection.provider]: modelSelection,
            },
          },
        },
      };
    }),
  setRuntimeMode: (threadId, runtimeMode) =>
    set((state) => {
      const current = state.draftsByThreadId[threadId] ?? emptyDraft();
      if (current.runtimeMode === runtimeMode) return state;
      return {
        draftsByThreadId: {
          ...state.draftsByThreadId,
          [threadId]: { ...current, runtimeMode },
        },
      };
    }),
  setInteractionMode: (threadId, interactionMode) =>
    set((state) => {
      const current = state.draftsByThreadId[threadId] ?? emptyDraft();
      if (current.interactionMode === interactionMode) return state;
      return {
        draftsByThreadId: {
          ...state.draftsByThreadId,
          [threadId]: { ...current, interactionMode },
        },
      };
    }),
  leavePlanInteractionMode: (threadId) => {
    if (get().draftsByThreadId[threadId]?.interactionMode === "plan") {
      get().setInteractionMode(threadId, "default");
    }
  },
  setMentions: (threadId, mentions) =>
    set((state) => {
      const current = state.draftsByThreadId[threadId] ?? emptyDraft();
      if (providerMentionReferencesEqual(current.mentions, mentions)) {
        return state;
      }
      const nextDraft = { ...current, mentions: [...mentions] };
      const draftsByThreadId = { ...state.draftsByThreadId };
      if (shouldRemoveDraft(nextDraft)) {
        delete draftsByThreadId[threadId];
      } else {
        draftsByThreadId[threadId] = nextDraft;
      }
      return { draftsByThreadId };
    }),
  setPrompt: (threadId, prompt) =>
    set((state) => {
      const draftsByThreadId = updateComposerDraftPrompt({
        draftsByThreadId: state.draftsByThreadId,
        threadId,
        prompt,
        createEmptyDraft: emptyDraft,
        shouldRemoveDraft,
      });
      const nextDraft = draftsByThreadId[threadId];
      if (!nextDraft) return { draftsByThreadId };
      const mentions = filterPromptProviderMentionReferences(prompt, nextDraft.mentions);
      const skills = filterPromptSkillReferences(
        prompt,
        nextDraft.skills,
        nextDraft.modelSelection?.provider ?? "codex",
      );
      const terminalContexts = nextDraft.terminalContexts.slice(
        0,
        countInlineTerminalContextPlaceholders(prompt),
      );
      if (
        providerMentionReferencesEqual(nextDraft.mentions, mentions) &&
        providerSkillReferencesEqual(nextDraft.skills, skills) &&
        terminalContexts.length === nextDraft.terminalContexts.length
      ) {
        return { draftsByThreadId };
      }
      return {
        draftsByThreadId: {
          ...draftsByThreadId,
          [threadId]: { ...nextDraft, mentions, skills, terminalContexts },
        },
      };
    }),
  setSkills: (threadId, skills) =>
    set((state) => {
      const current = state.draftsByThreadId[threadId] ?? emptyDraft();
      if (providerSkillReferencesEqual(current.skills, skills)) return state;
      const nextDraft = { ...current, skills: [...skills] };
      const draftsByThreadId = { ...state.draftsByThreadId };
      if (shouldRemoveDraft(nextDraft)) {
        delete draftsByThreadId[threadId];
      } else {
        draftsByThreadId[threadId] = nextDraft;
      }
      return { draftsByThreadId };
    }),
  setTerminalContexts: (threadId, contexts) =>
    set((state) => {
      const current = state.draftsByThreadId[threadId] ?? emptyDraft();
      const normalizedContexts = contexts.flatMap((context) => {
        const normalized = normalizeTerminalContextSelection(context);
        return normalized ? [{ ...context, ...normalized }] : [];
      });
      if (
        current.terminalContexts.length === normalizedContexts.length &&
        current.terminalContexts.every(
          (context, index) => context.id === normalizedContexts[index]?.id,
        )
      ) {
        return state;
      }
      const nextDraft = {
        ...current,
        prompt: ensureInlineTerminalContextPlaceholders(current.prompt, normalizedContexts.length),
        terminalContexts: normalizedContexts,
      };
      const draftsByThreadId = { ...state.draftsByThreadId };
      if (shouldRemoveDraft(nextDraft)) delete draftsByThreadId[threadId];
      else draftsByThreadId[threadId] = nextDraft;
      return { draftsByThreadId };
    }),
}));

// Upstream's session sync promotes a draft thread once the server reports it
// (`markPromotedDraftThreads`) and drops the draft once that thread has started
// (`finalizePromotedDraftThreads`). With no client-side draft threads on Lynx
// (see `draftThreadsByThreadId`) there is nothing to promote; the composer
// clears its own prompt draft when it sends. Same signatures as upstream so the
// generated `EventRouter` runs unchanged.
export function markPromotedDraftThreads(_serverThreadIds: ReadonlySet<ThreadId>): void {}

export function finalizePromotedDraftThreads(_serverThreadIds: ReadonlySet<ThreadId>): void {}

let draftStoreHydrated = false;

export async function hydrateLynxComposerDraftStore(): Promise<void> {
  if (draftStoreHydrated) return;
  const { hydrateStorage } = await import(/* webpackMode: "eager" */ "../platform/storage");
  await hydrateStorage();
  const draftsByThreadId = parsePersistedLynxComposerDrafts(
    webStorage.getItem(LYNX_COMPOSER_DRAFT_STORAGE_KEY),
  );
  useComposerDraftStore.setState({
    draftsByThreadId,
    stickyModelSelectionByProvider: parsePersistedLynxStickyModels(
      webStorage.getItem(LYNX_COMPOSER_STICKY_MODEL_STORAGE_KEY),
    ),
  });
  draftStoreHydrated = true;
}

useComposerDraftStore.subscribe((state, previousState) => {
  if (state.stickyModelSelectionByProvider !== previousState.stickyModelSelectionByProvider) {
    webStorage.setItem(
      LYNX_COMPOSER_STICKY_MODEL_STORAGE_KEY,
      JSON.stringify(state.stickyModelSelectionByProvider),
    );
  }
  if (state.draftsByThreadId === previousState.draftsByThreadId) return;
  const persistedDrafts = Object.fromEntries(
    Object.entries(state.draftsByThreadId).map(([threadId, draft]) => [
      threadId,
      {
        ...draft,
        terminalContexts: draft.terminalContexts.map(({ text: _text, ...context }) => context),
      },
    ]),
  );
  webStorage.setItem(LYNX_COMPOSER_DRAFT_STORAGE_KEY, JSON.stringify(persistedDrafts));
});

// Upstream's pending-question hook reads the same hydrated facade as the editor.
const EMPTY_THREAD_DRAFT = emptyDraft();
export function useComposerThreadDraft(threadId: ThreadId): LynxComposerDraft {
  return useComposerDraftStore((state) => state.draftsByThreadId[threadId] ?? EMPTY_THREAD_DRAFT);
}
