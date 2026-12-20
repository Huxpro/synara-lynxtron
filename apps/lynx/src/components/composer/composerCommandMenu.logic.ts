import type { ComposerTrigger } from "@synara-web/composer-logic";
import { replaceTextRange } from "@synara-web/composer-logic";
import {
  ensureLeadingSpaceForReplacement,
  extendReplacementRangeForTrailingSpace,
} from "@synara-web/composerTriggerInsertion";
import { formatComposerMentionToken, skillMentionPrefix } from "@synara-web/lib/composerMentions";
import type { ProviderKind, ProviderSkillReference } from "@synara/contracts";
import { getAgentMentionAutocompleteAliases } from "@synara/contracts";
import { rankProviderDiscoveryItems } from "@synara-web/lib/providerDiscovery";
import {
  BUILT_IN_COMPOSER_SLASH_COMMANDS,
  buildSubagentsPrompt,
  filterComposerSlashCommands,
  type ComposerSlashCommand,
} from "@synara-web/composerSlashCommands";
import type { ComposerCommandItem } from "@synara-web/components/chat/ComposerCommandMenuComposition";

/** Commands Lynx runs; `compact`, `fast` and `rename` are offered only when the thread can use them. */
const LYNX_SLASH_COMMANDS = new Set<ComposerSlashCommand>([
  "clear",
  "compact",
  "model",
  "plan",
  "default",
  "subagents",
  "fast",
  "rename",
]);

export interface LynxSlashCommandAvailability {
  /** Upstream `canOfferCompactCommand`: a started thread whose provider compacts. */
  readonly compact: boolean;
  /** Upstream `supportsFastSlashCommand`: the selected model has fast mode. */
  readonly fast: boolean;
  /** A started thread to rename. */
  readonly rename: boolean;
}

const ALL_LYNX_SLASH_COMMANDS: LynxSlashCommandAvailability = {
  compact: true,
  fast: true,
  rename: true,
};

export function buildLynxSlashCommandItems(
  query: string,
  availability: LynxSlashCommandAvailability = ALL_LYNX_SLASH_COMMANDS,
): ComposerCommandItem[] {
  const commands = BUILT_IN_COMPOSER_SLASH_COMMANDS.filter(
    (command) =>
      LYNX_SLASH_COMMANDS.has(command) &&
      (command === "compact" || command === "fast" || command === "rename"
        ? availability[command]
        : true),
  );
  return filterComposerSlashCommands(query, commands).map((definition) => ({
    id: `slash:${definition.command}`,
    type: "slash-command" as const,
    command: definition.command,
    label: definition.label,
    description: definition.description,
    source: definition.source,
  }));
}

export interface LynxSlashCommandTransition {
  readonly prompt: string;
  readonly interactionMode: "plan" | "default" | null;
  /** Upstream runs these on selection, with the command text removed from the draft. */
  readonly action: "clear" | "compact" | "fast" | "model" | null;
  readonly selectionEnd: number;
  readonly selectionStart: number;
}

export interface LynxThreadMentionTransition {
  readonly mention: Extract<ComposerCommandItem, { type: "thread" }>["mention"];
  readonly prompt: string;
  readonly selectionEnd: number;
  readonly selectionStart: number;
}

export interface LynxSkillTransition {
  readonly prompt: string;
  readonly selectionEnd: number;
  readonly selectionStart: number;
  readonly skill: ProviderSkillReference;
}

export function buildLynxAgentMentionItems(
  provider: ProviderKind,
  query: string,
): ComposerCommandItem[] {
  return rankProviderDiscoveryItems(
    getAgentMentionAutocompleteAliases(provider),
    query,
    ({ alias, displayName }) => [{ value: alias }, { value: displayName }],
  ).map(({ alias, displayName, color }) => ({
    id: `agent:${provider}:${alias}`,
    type: "agent" as const,
    provider,
    alias,
    color,
    label: `@${alias}`,
    description: `${displayName} delegate task to subagent`,
  }));
}

export function resolveLynxAgentMentionSelection(input: {
  readonly item: ComposerCommandItem;
  readonly prompt: string;
  readonly trigger: ComposerTrigger;
}): {
  readonly prompt: string;
  readonly selectionEnd: number;
  readonly selectionStart: number;
} | null {
  if (input.item.type !== "agent" || input.trigger.kind !== "mention") return null;
  const replacement = ensureLeadingSpaceForReplacement(
    input.prompt,
    input.trigger.rangeStart,
    `@${input.item.alias}()`,
  );
  const next = replaceTextRange(
    input.prompt,
    input.trigger.rangeStart,
    input.trigger.rangeEnd,
    replacement,
  );
  const cursor = next.cursor - 1;
  return {
    prompt: next.text,
    selectionStart: cursor,
    selectionEnd: cursor,
  };
}

export function resolveLynxSkillSelection(input: {
  readonly item: ComposerCommandItem;
  readonly prompt: string;
  readonly provider: ProviderKind;
  readonly trigger: ComposerTrigger;
}): LynxSkillTransition | null {
  if (
    input.item.type !== "skill" ||
    (input.trigger.kind !== "skill" && input.trigger.kind !== "slash-command")
  )
    return null;
  const replacement = ensureLeadingSpaceForReplacement(
    input.prompt,
    input.trigger.rangeStart,
    `${skillMentionPrefix(input.provider)}${input.item.skill.name} `,
  );
  const replacementRangeEnd = extendReplacementRangeForTrailingSpace(
    input.prompt,
    input.trigger.rangeEnd,
    replacement,
  );
  const next = replaceTextRange(
    input.prompt,
    input.trigger.rangeStart,
    replacementRangeEnd,
    replacement,
  );
  return {
    prompt: next.text,
    selectionStart: next.cursor,
    selectionEnd: next.cursor,
    skill: {
      name: input.item.skill.name,
      path: input.item.skill.path,
    },
  };
}

export function resolveLynxSlashCommandSelection(input: {
  readonly item: ComposerCommandItem;
  readonly prompt: string;
  readonly trigger: ComposerTrigger;
}): LynxSlashCommandTransition | null {
  if (input.item.type !== "slash-command") return null;
  const command = input.item.command;

  if (
    command === "plan" ||
    command === "default" ||
    command === "clear" ||
    command === "compact" ||
    command === "fast" ||
    command === "model"
  ) {
    const replacement = replaceTextRange(
      input.prompt,
      input.trigger.rangeStart,
      input.trigger.rangeEnd,
      "",
    );
    return {
      prompt: replacement.text,
      interactionMode: command === "plan" || command === "default" ? command : null,
      action: command === "plan" || command === "default" ? null : command,
      selectionStart: replacement.cursor,
      selectionEnd: replacement.cursor,
    };
  }

  // Upstream leaves `/rename ` in the draft for the title, which the send then applies.
  if (command === "rename") {
    const replacement = "/rename ";
    const next = replaceTextRange(
      input.prompt,
      input.trigger.rangeStart,
      extendReplacementRangeForTrailingSpace(input.prompt, input.trigger.rangeEnd, replacement),
      replacement,
    );
    return {
      prompt: next.text,
      interactionMode: null,
      action: null,
      selectionStart: next.cursor,
      selectionEnd: next.cursor,
    };
  }

  if (input.item.command === "subagents") {
    const replacement = replaceTextRange(
      input.prompt,
      input.trigger.rangeStart,
      input.trigger.rangeEnd,
      buildSubagentsPrompt(""),
    );
    return {
      prompt: replacement.text,
      interactionMode: null,
      action: null,
      selectionStart: replacement.cursor,
      selectionEnd: replacement.cursor,
    };
  }

  return null;
}

export function resolveLynxThreadMentionSelection(input: {
  readonly item: ComposerCommandItem;
  readonly prompt: string;
  readonly trigger: ComposerTrigger;
}): LynxThreadMentionTransition | null {
  if (input.item.type !== "thread" || input.trigger.kind !== "mention") {
    return null;
  }
  return {
    mention: input.item.mention,
    ...replaceTriggerWithToken(
      input.prompt,
      input.trigger,
      `${formatComposerMentionToken(input.item.mention.name)} `,
    ),
  };
}

/** Same replacement the web composer applies for a selected "@" path entry. */
export function resolveLynxPathMentionSelection(input: {
  readonly item: ComposerCommandItem;
  readonly prompt: string;
  readonly trigger: ComposerTrigger;
}): {
  readonly prompt: string;
  readonly selectionEnd: number;
  readonly selectionStart: number;
} | null {
  if (input.item.type !== "path" || input.trigger.kind !== "mention") return null;
  return replaceTriggerWithToken(
    input.prompt,
    input.trigger,
    `${formatComposerMentionToken(input.item.path)} `,
  );
}

function replaceTriggerWithToken(prompt: string, trigger: ComposerTrigger, token: string) {
  const replacement = ensureLeadingSpaceForReplacement(prompt, trigger.rangeStart, token);
  const replacementRangeEnd = extendReplacementRangeForTrailingSpace(
    prompt,
    trigger.rangeEnd,
    replacement,
  );
  const next = replaceTextRange(prompt, trigger.rangeStart, replacementRangeEnd, replacement);
  return { prompt: next.text, selectionStart: next.cursor, selectionEnd: next.cursor };
}
