// FILE: app/ProviderHandoffDivider.lynx.tsx
// Purpose: Lynx rendering of upstream's `chat/ProviderHandoffDivider.tsx` and the
//   `ProviderHandoffDetails` block of `chat/TimelineWorkEntryRow.tsx`: the transcript
//   boundary where a thread was handed to another provider in place, which opens on
//   the transferred context (or, for a failed handoff, the start error).
//   Upstream writes both as DOM markup; the data (`ProviderHandoffInfo` from
//   `workLog`, `resolveThreadModelSummary`) is upstream's, imported.
// Layer: Lynx transcript UI

import { useState } from "@lynx-js/react";
import type { ModelSelection } from "@synara/contracts";
import { t, useTranslation } from "~/i18n";
import { PROVIDER_DESCRIPTORS } from "@synara/shared/providerMetadata";
import {
  formatThreadModelSummaryLabel,
  resolveThreadModelSummary,
} from "@synara-web/lib/threadModelSummary";
import type { ProviderHandoffInfo } from "@synara-web/workLog";
import fastModeSvg from "@synara-central-icons-fill/zap.svg?raw";

import { useLynxInteractiveState } from "../adapters/useLynxInteractiveState";
import { useTheme } from "../adapters/useTheme.lynx";
import { OpenAIProviderIcon } from "../components/OpenAIProviderIcon.lynx";
import { ArrowRightIcon, CircleAlertIcon } from "../lib/icons.lynx";
import { Hugeicon } from "../lib/hugeicons.lynx";
import { colorizeLynxSvg } from "../lib/themedSvg.lynx";
import { disclosureContentClassName, useLynxDisclosurePresence } from "../platform/motion.lynx";

import type { FastModeNotice } from "@synara-web/lib/fastModeState";
import "./provider-handoff-divider.css";

/**
 * `providerModelLabel` of upstream's `TimelineWorkEntryRow.tsx` (file-local there;
 * `plan/upstream-parallel-copies.json` fails the build when upstream changes it).
 */
export function providerModelLabel(
  selection: ModelSelection,
  fastModeNotice: FastModeNotice | null | undefined,
  translate: typeof t,
): string {
  const displayName =
    PROVIDER_DESCRIPTORS.find((descriptor) => descriptor.kind === selection.provider)
      ?.displayName ?? selection.provider;
  const summary = resolveThreadModelSummary(selection, undefined, translate);
  const modelLabel = summary
    ? translate("common:symbol6", {
        value0: formatThreadModelSummaryLabel(summary),
        value1: summary.fastMode
          ? ` · ${fastModeNotice?.label ?? translate("chat:traitsPicker_fast")}`
          : "",
      })
    : selection.model;
  return translate("common:symbol9", { value0: displayName, value1: modelLabel });
}

/** What assistive tech reads for one side: upstream's button text, in its reading order. */
function endpointAccessibleText(
  selection: ModelSelection,
  fastModeNotice?: FastModeNotice | null,
): string {
  const summary = resolveThreadModelSummary(selection, undefined, t);
  return [
    summary?.modelLabel ?? selection.model,
    // Upstream's `FastModeBadgeIcon`: a notice means fast mode was requested but is not serving.
    summary?.fastMode ? (fastModeNotice?.label ?? "Fast mode") : null,
    summary?.statusLabel ?? null,
  ]
    .filter((part): part is string => part !== null)
    .join(" ");
}

export function resolveProviderHandoffDividerLabel(info: ProviderHandoffInfo): string {
  return [
    info.status === "failed" ? t("chat:handoffFailed") : t("chat:contextHandoff"),
    endpointAccessibleText(info.sourceModelSelection, info.sourceFastModeNotice),
    endpointAccessibleText(info.targetModelSelection, info.targetFastModeNotice),
  ].join(" ");
}

// Same reading order as the composer's model trigger: provider glyph, model name,
// fast-mode bolt, then the effort label.
function HandoffEndpoint(props: {
  readonly selection: ModelSelection;
  /** Set when both ends share a provider: the account is what changed. */
  readonly accountLabel?: string | undefined;
  readonly fastModeNotice?: FastModeNotice | null | undefined;
  readonly tone: "muted" | "target" | "failed";
  readonly struck?: boolean;
}) {
  const { semanticIconColor } = useTheme();
  const { t } = useTranslation();
  const summary = resolveThreadModelSummary(props.selection, undefined, t);
  return (
    <view
      className={`ProviderHandoffEndpoint ProviderHandoffEndpoint--${props.tone}${
        props.struck ? " ProviderHandoffEndpoint--struck" : ""
      }`}
    >
      <OpenAIProviderIcon provider={props.selection.provider} />
      {props.accountLabel ? (
        <text className="ProviderHandoffEndpointAccount">{props.accountLabel}</text>
      ) : null}
      <text className="ProviderHandoffEndpointModel" text-maxline="1">
        {summary?.modelLabel ?? props.selection.model}
      </text>
      {summary?.fastMode ? (
        <svg
          className={`ProviderHandoffEndpointFast${
            props.fastModeNotice ? " ProviderHandoffEndpointFast--notice" : ""
          }`}
          content={colorizeLynxSvg(
            fastModeSvg,
            semanticIconColor(props.fastModeNotice ? "tertiary" : "secondary"),
          )}
        />
      ) : null}
      {summary?.statusLabel ? (
        <text className="ProviderHandoffEndpointStatus">{summary.statusLabel}</text>
      ) : null}
    </view>
  );
}

export function ProviderHandoffDetails(props: { readonly info: ProviderHandoffInfo }) {
  const { t } = useTranslation();
  const { info } = props;
  const failed = info.status === "failed";
  const rows: ReadonlyArray<readonly [string, string]> = [
    [t("chat:from"), providerModelLabel(info.sourceModelSelection, info.sourceFastModeNotice, t)],
    [t("chat:to"), providerModelLabel(info.targetModelSelection, info.targetFastModeNotice, t)],
    failed
      ? [t("chat:providerUsage_error"), info.failureDetail ?? t("chat:theSessionDidNotStart")]
      : [
          "Context",
          info.contextText ? `${info.contextText.length.toLocaleString()} characters` : "None",
        ],
  ];
  return (
    <view className="ProviderHandoffDetails">
      <view className="ProviderHandoffDetailsCard">
        {rows.map(([term, value]) => (
          <view key={term} className="ProviderHandoffDetailsRow">
            <text className="ProviderHandoffDetailsTerm">{term}</text>
            <text className="ProviderHandoffDetailsValue">{value}</text>
          </view>
        ))}
      </view>
      {!failed && info.contextText ? (
        <view className="ProviderHandoffContextSection">
          <text className="ProviderHandoffContextTitle">Transferred context</text>
          <scroll-view className="ProviderHandoffContext" scroll-orientation="vertical">
            <text className="ProviderHandoffContextText">{info.contextText}</text>
          </scroll-view>
          <text className="ProviderHandoffContextNote">
            Sent ahead of your next message so the new model can continue this thread.
          </text>
        </view>
      ) : null}
    </view>
  );
}

export function ProviderHandoffDivider(props: { readonly info: ProviderHandoffInfo }) {
  const { info } = props;
  const [open, setOpen] = useState(false);
  const present = useLynxDisclosurePresence(open);
  const failed = info.status === "failed";
  const source = info.sourceModelSelection;
  const target = info.targetModelSelection;
  // Upstream (v1.6.8): a handoff between two accounts of one provider names the accounts.
  // Lynx has no account list (provider accounts are not ported), so it shows upstream's
  // fallback, the account's instance id.
  const switchesAccount =
    source.provider === target.provider &&
    (source.instanceId ?? source.provider) !== (target.instanceId ?? target.provider);
  const accountLabelFor = (selection: ModelSelection) =>
    switchesAccount ? (selection.instanceId ?? selection.provider) : undefined;
  const interaction = useLynxInteractiveState({
    baseClassName: `ProviderHandoffDividerButton${
      failed ? " ProviderHandoffDividerButton--failed" : ""
    }`,
    accessibleLabel: resolveProviderHandoffDividerLabel(info),
    accessibilityValue: open ? "Expanded" : "Collapsed",
    onActivate: () => setOpen((value) => !value),
  });
  return (
    <view className="ProviderHandoffDivider">
      <view className="ProviderHandoffDividerLine">
        <view className="ProviderHandoffDividerRule" />
        <view className={interaction.className} aria-expanded={open} {...interaction.eventProps}>
          {failed ? (
            <CircleAlertIcon
              className="ProviderHandoffDividerIcon"
              color="var(--destructive)"
              size={14}
            />
          ) : (
            <Hugeicon
              className="ProviderHandoffDividerIcon"
              color="var(--muted-foreground)"
              name="HandoffIcon"
              size={14}
            />
          )}
          <text className="ProviderHandoffDividerTitle">
            {failed ? t("chat:handoffFailed") : t("chat:contextHandoff")}
          </text>
          <HandoffEndpoint
            selection={source}
            accountLabel={accountLabelFor(source)}
            fastModeNotice={info.sourceFastModeNotice}
            tone={failed ? "failed" : "muted"}
          />
          <ArrowRightIcon
            className="ProviderHandoffDividerArrow"
            color={failed ? "var(--destructive)" : "var(--muted-foreground)"}
            size={12}
          />
          <HandoffEndpoint
            selection={target}
            accountLabel={accountLabelFor(target)}
            fastModeNotice={info.targetFastModeNotice}
            struck={failed}
            tone={failed ? "failed" : "target"}
          />
        </view>
        <view className="ProviderHandoffDividerRule" />
      </view>
      {present ? (
        <view className={disclosureContentClassName(open, "ProviderHandoffDividerPanel")}>
          <ProviderHandoffDetails info={info} />
        </view>
      ) : null}
    </view>
  );
}
