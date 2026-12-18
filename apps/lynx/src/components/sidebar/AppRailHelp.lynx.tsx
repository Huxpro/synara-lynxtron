// FILE: AppRailHelp.lynx.tsx
// Purpose: The rail's "Report a bug" button and Help menu (upstream renders both in the
//   rail's bottom slot) with the feedback dialog they open through upstream's store.

import { useRouter } from "@tanstack/react-router";
import bugSvg from "@synara-central-icons/bug.svg?raw";

import { SYNARA_DOCS_URL } from "@synara-web/components/SidebarHelpMenu.logic";
import { useFeedbackDialogStore } from "@synara-web/feedbackDialogStore";
import { t } from "~/i18n";
import { useTheme } from "../../adapters/useTheme.lynx";
import { colorizeLynxSvg } from "../../lib/themedSvg.lynx";
import { settingsRouteLocation } from "../../app/settingsRoute.logic";
import { platformWindow } from "../../platform/window";
import { useLynxInteractiveState } from "../ui/interactive-state.lynx";
import { FeedbackDialogLynx } from "./FeedbackDialog.lynx";
import { SidebarHelpMenu } from "./SidebarHelpMenu.lynx";

/** Upstream's rail button that opens the feedback dialog on the bug category. */
function AppRailBugReport(props: { readonly onOpen: () => void }) {
  const { semanticIconColor } = useTheme();
  const label = t("workspace:reportABug");
  const interaction = useLynxInteractiveState({
    baseClassName: "AppRailButton",
    accessibleLabel: label,
    onActivate: props.onOpen,
  });
  return (
    <view className={interaction.className} aria-label={label} {...interaction.eventProps}>
      <svg
        className="AppRailGlyph"
        content={colorizeLynxSvg(bugSvg, semanticIconColor("secondary"))}
      />
    </view>
  );
}

export function AppRailHelp() {
  const router = useRouter();
  const feedbackOpen = useFeedbackDialogStore((state) => state.isOpen);
  const initialCategory = useFeedbackDialogStore((state) => state.initialCategory);
  const openFeedback = useFeedbackDialogStore((state) => state.openDialog);
  const openBugReport = useFeedbackDialogStore((state) => state.openBugReport);
  const setFeedbackOpen = useFeedbackDialogStore((state) => state.setOpen);
  return (
    <>
      <AppRailBugReport onOpen={openBugReport} />
      <SidebarHelpMenu
        inRail
        onOpenShortcuts={() => void router.navigate({ to: settingsRouteLocation("shortcuts") })}
        onOpenFeedback={openFeedback}
        onOpenDocs={() => {
          "background only";
          void platformWindow.openExternal(SYNARA_DOCS_URL);
        }}
      />
      <FeedbackDialogLynx
        open={feedbackOpen}
        onOpenChange={setFeedbackOpen}
        initialCategory={initialCategory}
      />
    </>
  );
}
