// FILE: AppRailHelp.lynx.tsx
// Purpose: The rail's Help menu (upstream renders `<SidebarHelpMenu inRail />` in the
//   rail's bottom slot) with the feedback dialog it opens.

import { useRouter } from "@tanstack/react-router";
import { useState } from "@lynx-js/react";

import { SYNARA_DOCS_URL } from "@synara-web/components/SidebarHelpMenu.logic";
import { settingsRouteLocation } from "../../app/settingsRoute.logic";
import { platformWindow } from "../../platform/window";
import { FeedbackDialogLynx } from "./FeedbackDialog.lynx";
import { SidebarHelpMenu } from "./SidebarHelpMenu.lynx";

export function AppRailHelp() {
  const router = useRouter();
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  return (
    <>
      <SidebarHelpMenu
        inRail
        onOpenShortcuts={() => void router.navigate({ to: settingsRouteLocation("shortcuts") })}
        onOpenFeedback={() => setFeedbackOpen(true)}
        onOpenDocs={() => {
          "background only";
          void platformWindow.openExternal(SYNARA_DOCS_URL);
        }}
      />
      <FeedbackDialogLynx open={feedbackOpen} onOpenChange={setFeedbackOpen} />
    </>
  );
}
