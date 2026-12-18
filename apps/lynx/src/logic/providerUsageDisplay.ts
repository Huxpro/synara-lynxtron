import type { ServerProviderUsageLimit } from "@synara/contracts";
// Upstream's pace derivation (reserve/deficit and run-out wording, localized there).
import {
  deriveUsagePace,
  type UsagePaceStatus,
  type UsagePaceSummary,
} from "@synara-web/lib/usagePace";

export { deriveUsagePace, type UsagePaceStatus, type UsagePaceSummary };

export type ProviderUsageTone = "healthy" | "warning" | "danger";

export interface ProviderUsageLimitDisplay {
  label: string;
  remainingPercent: number | null;
  leftText: string;
  resetText: string | null;
  pace: UsagePaceSummary | null;
  markerPercent: number | null;
  remainingTone: ProviderUsageTone;
  paceTone: ProviderUsageTone;
}

function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, value));
}

function remainingTone(remainingPercent: number): ProviderUsageTone {
  if (remainingPercent <= 10) return "danger";
  if (remainingPercent <= 25) return "warning";
  return "healthy";
}

function paceTone(status: UsagePaceStatus): ProviderUsageTone {
  switch (status) {
    case "behind":
      return "danger";
    case "on-track":
      return "warning";
    case "ahead":
      return "healthy";
  }
}

function windowDurationMins(limit: ServerProviderUsageLimit): number | undefined {
  if (limit.windowDurationMins !== undefined) {
    return limit.windowDurationMins;
  }
  if (limit.window === "5h") {
    return 300;
  }
  if (limit.window === "Weekly") {
    return 10_080;
  }
  return undefined;
}

function normalizedWindowLabel(limit: ServerProviderUsageLimit): string {
  const durationMins = windowDurationMins(limit);
  if (durationMins === 300) return "5h";
  if (durationMins === 10_080) return "Weekly";
  return limit.window;
}

export function formatProviderUsageResetCountdown(resetsAt: string, nowMs = Date.now()): string {
  const resetMs = Date.parse(resetsAt);
  if (Number.isNaN(resetMs)) {
    return "";
  }
  const diffMs = resetMs - nowMs;
  if (diffMs <= 0) {
    return "Resets soon";
  }
  const totalMinutes = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMinutes / 1_440);
  const hours = Math.floor((totalMinutes % 1_440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) {
    return `Resets in ${days}d ${hours}h`;
  }
  if (hours > 0) {
    return `Resets in ${hours}h ${minutes}m`;
  }
  if (minutes > 0) {
    return `Resets in ${minutes}m`;
  }
  return "Resets soon";
}

export function deriveProviderUsageLimitDisplay(
  limit: ServerProviderUsageLimit,
  nowMs = Date.now(),
): ProviderUsageLimitDisplay {
  const remainingPercent =
    limit.usedPercent === undefined ? null : clampPercent(100 - limit.usedPercent);
  const usageRemainingTone = remainingTone(remainingPercent ?? 100);
  const pace =
    remainingPercent === null
      ? null
      : deriveUsagePace({
          nowMs,
          remainingPercent,
          resetsAt: limit.resetsAt,
          windowDurationMins: windowDurationMins(limit),
        });

  return {
    label: normalizedWindowLabel(limit),
    remainingPercent,
    leftText:
      remainingPercent === null ? "Usage reported" : `${Math.round(remainingPercent)}% left`,
    resetText: limit.resetsAt
      ? formatProviderUsageResetCountdown(limit.resetsAt, nowMs) || null
      : null,
    pace,
    markerPercent: pace ? clampPercent(pace.expectedRemainingPercent) : null,
    remainingTone: usageRemainingTone,
    paceTone: pace ? paceTone(pace.status) : usageRemainingTone,
  };
}
