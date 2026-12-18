import type { RightDockPaneKind } from "@synara/shared/rightDock";

import { t } from "~/i18n";

export interface RightDockLauncherEntry {
  readonly kind: RightDockPaneKind;
  readonly label: string;
}

// Empty-dock launchers prioritize the everyday workspace tools. Review only
// appears when the selected diff scope contains changes, Git is gated by
// repository discovery, and Explorer needs a concrete workspace. Context-only
// file and pull-request panes continue to open from their owning surfaces.
// Label keys as upstream's `rightDockPaneMeta.tsx` resolves them: the launcher's own
// key where it has one, the pane's otherwise.
const RIGHT_DOCK_LAUNCHER_ENTRIES: readonly { kind: RightDockPaneKind; labelKey: string }[] = [
  { kind: "diff", labelKey: "chat:review" },
  { kind: "terminal", labelKey: "workspace:viewportPane_terminal" },
  { kind: "browser", labelKey: "computer:browser" },
  { kind: "explorer", labelKey: "workspace:toolCallDetails_filesSection" },
  { kind: "sidechat", labelKey: "chat:sideChats" },
  { kind: "device", labelKey: "computer:iOSSimulator" },
  { kind: "git", labelKey: "git:gitPanel_title" },
];

/** The empty right dock's launcher entries, in order, for what this host can open. */
export function resolveRightDockLauncherEntries(input: {
  hasWorkspace: boolean;
  hasGitRepository: boolean;
  hasReview: boolean;
  /**
   * Simulators need a macOS server with Xcode. Off macOS the entry is hidden
   * outright rather than shown disabled: there is nothing the user could do
   * from this machine to make it work.
   */
  hasDeviceSupport?: boolean;
  /** Renderers that cannot host some pane kinds (e.g. no embedded browser) exclude them. */
  supportedKinds?: ReadonlySet<RightDockPaneKind>;
}): readonly RightDockLauncherEntry[] {
  return RIGHT_DOCK_LAUNCHER_ENTRIES.filter(({ kind }) => {
    if (input.supportedKinds && !input.supportedKinds.has(kind)) return false;
    if (kind === "diff") return input.hasReview;
    if (kind === "git") return input.hasGitRepository;
    if (kind === "explorer") return input.hasWorkspace;
    if (kind === "device") return input.hasDeviceSupport === true;
    return true;
  }).map(({ kind, labelKey }) => ({ kind, label: t(labelKey) }));
}
