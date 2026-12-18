// FILE: AppRail.lynx.tsx
// Purpose: Lynx rendering of upstream's rail layout (components/AppRail.tsx,
//   AppRailMoreMenu.tsx, AppShellTopStrip.tsx): the window-chrome strip, the fixed
//   icon rail and the panel column beside it.
// Layer: Lynx presentation (L4/L5). Item ids, labels, order, visibility and the
//   active item come from upstream's appRail.logic and railShellStore.

import { useRouter, useRouterState } from "@tanstack/react-router";
import kanbanSvg from "@synara-central-icons/columns-3-wide.svg?raw";
import moreSvg from "@synara-central-icons/dot-grid-1x3-horizontal.svg?raw";
import settingsSvg from "@synara-central-icons/settings-gear-4.svg?raw";
import kanbanFillSvg from "@synara-central-icons-fill/columns-3-wide.svg?raw";
import moreFillSvg from "@synara-central-icons-fill/dot-grid-1x3-horizontal.svg?raw";
import settingsFillSvg from "@synara-central-icons-fill/settings-gear-4.svg?raw";
import { useEffect, type ReactNode } from "@lynx-js/react";

import {
  RAIL_ORDERABLE_ITEM_IDS,
  buildRailItemOrder,
  isRailItemAvailable,
  railItemCanHide,
  railItemForPathname,
  railItemShowsPanel,
  type RailItemId,
  type RailOrderableItemId,
} from "@synara-web/appRail.logic";
import { resolvePullRequestReviewBadge } from "@synara-web/components/SidebarActionBadges.logic";
import { useRailShellStore } from "@synara-web/railShellStore";
import { githubInboxReviewBadgeQueryOptions } from "@synara-web/lib/pullRequestReactQuery";
import { useQuery } from "@tanstack/react-query";
import { useGitHubInboxSettings } from "../../app/githubInboxSettings.lynx";
import { useTheme } from "../../adapters/useTheme.lynx";
import { Hugeicon, type HugeiconName } from "../../lib/hugeicons.lynx";
import { colorizeLynxSvg } from "../../lib/themedSvg.lynx";
import { useLynxInteractiveState } from "../ui/interactive-state.lynx";
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuTrigger,
} from "../ui/menu.lynx";
import { toastManager } from "../ui/toast.lynx";
import { AppRailAccount } from "./AppRailAccount.lynx";
import { AppRailHelp } from "./AppRailHelp.lynx";
import { AppRailUsage } from "./AppRailUsage.lynx";
import { useHiddenRailItems } from "./railItemVisibility.lynx";
import { MATES_MARK_SVG } from "../../generated/matesMark.generated";
import "./app-rail.css";

/** Upstream's `APP_RAIL_LABEL_KEYS` (`AppRail.tsx`) for the two panel items, in English. */
const RAIL_PANEL_ITEM_LABELS = { home: "Home", spaces: "Spaces" } as const;

/** Upstream's `sidebarNavDescriptors` labels for the rail's route items. */
const RAIL_ROUTE_ITEM_LABELS = {
  inbox: "Inbox",
  canvas: "Synara Design",
  mates: "Mates",
  kanban: "Kanban",
  tasks: "Tasks",
  pullRequests: "Code review",
  automations: "Automations",
  studio: "Hubs",
} as const;

/** Rail destinations whose upstream surface is not ported: where the Native app goes instead. */
const RAIL_ROUTE_ITEM_PATHS: Partial<Record<RailOrderableItemId, string>> = {
  // Upstream's Tasks surface is a List/Kanban switch; Native has the Kanban board only.
  tasks: "/kanban",
  kanban: "/kanban",
  // Upstream's Code review inbox (app/GitHubInboxPage.lynx.tsx).
  pullRequests: "/pull-requests",
  automations: "/automations",
  studio: "/studio",
};

const NOT_AVAILABLE_SUFFIX = "is not available in the Native app yet";

function announceUnavailable(feature: string) {
  "background only";
  toastManager.add({ type: "info", title: `${feature} ${NOT_AVAILABLE_SUFFIX}` });
}

/** Lynx pathname → the upstream pathname appRail.logic expects. */
function railPathname(pathname: string): string {
  return pathname.startsWith("/thread/") || pathname.startsWith("/new-thread/") ? "/" : pathname;
}

/** Whether the panel column shows for a Lynx pathname (upstream `railItemShowsPanel`). */
export function railPanelShownForPathname(pathname: string): boolean {
  const item = railItemForPathname(railPathname(pathname));
  // Upstream's Tasks rail item stands for the Kanban route.
  return item === null || railItemShowsPanel(item);
}

/**
 * Upstream's `RAIL_SINGLE_GLYPHS` (components/AppRail.tsx): the `~/lib/icons` name of each
 * rail item's glyph at rest and while active. Only Hubs has a solid active twin.
 */
export const RAIL_HUGEICON_GLYPH_NAMES: Readonly<
  Record<string, { readonly idle: HugeiconName; readonly active: HugeiconName }>
> = {
  home: { idle: "HomeIcon", active: "HomeIcon" },
  inbox: { idle: "InboxIcon", active: "InboxIcon" },
  canvas: { idle: "CanvasIcon", active: "CanvasIcon" },
  pullRequests: { idle: "CodeReviewIcon", active: "CodeReviewIcon" },
  automations: { idle: "ClockIcon", active: "ClockIcon" },
  tasks: { idle: "TasksIcon", active: "TasksIcon" },
  spaces: { idle: "FoldersIcon", active: "FoldersIcon" },
  studio: { idle: "HubIcon", active: "HubIcon" },
};

/**
 * Upstream's `RAIL_ITEM_GLYPH_NAMES` and `RAIL_MORE_GLYPHS`: Central icons, outline at rest
 * and the fill set while active (`railCentralGlyphs`).
 */
export const RAIL_CENTRAL_GLYPH_NAMES = {
  kanban: "columns-3-wide",
  settings: "settings-gear-4",
  more: "dot-grid-1x3-horizontal",
} as const;

const RAIL_CENTRAL_GLYPH_SVG: Readonly<
  Record<keyof typeof RAIL_CENTRAL_GLYPH_NAMES, { readonly idle: string; readonly active: string }>
> = {
  kanban: { idle: kanbanSvg, active: kanbanFillSvg },
  settings: { idle: settingsSvg, active: settingsFillSvg },
  more: { idle: moreSvg, active: moreFillSvg },
};

function RailGlyph(props: { readonly id: RailItemId | "more"; readonly active: boolean }) {
  // appRailButtonClassName: the active item takes `--sidebar-accent-foreground` (the
  // foreground), a resting one the section-label tone.
  const { svgColors } = useTheme();
  const color = props.active ? svgColors.foreground : svgColors.sectionLabelForeground;
  const variant = props.active ? "active" : "idle";
  // Upstream's `MatesMarkIcon`: SynMate's own mark, the same at rest and active.
  if (props.id === "mates")
    return <svg className="AppRailGlyph" content={colorizeLynxSvg(MATES_MARK_SVG, color)} />;
  const hugeicon = RAIL_HUGEICON_GLYPH_NAMES[props.id];
  if (hugeicon) return <Hugeicon className="AppRailGlyph" name={hugeicon[variant]} color={color} />;
  const central = RAIL_CENTRAL_GLYPH_SVG[props.id as keyof typeof RAIL_CENTRAL_GLYPH_SVG];
  return <svg className="AppRailGlyph" content={colorizeLynxSvg(central[variant], color)} />;
}

export function appRailButtonClassName(active: boolean): string {
  return `AppRailButton${active ? " AppRailButton--active" : ""}`;
}

function AppRailButton(props: {
  readonly id: RailItemId;
  readonly label: string;
  readonly active: boolean;
  /** Upstream SidebarActionBadge: a corner dot, with the count in the accessible name. */
  readonly badge?: { readonly accessibleLabel: string } | null;
  readonly onSelect: () => void;
}) {
  const label = props.badge ? `${props.label} · ${props.badge.accessibleLabel}` : props.label;
  const interaction = useLynxInteractiveState({
    baseClassName: appRailButtonClassName(props.active),
    accessibleLabel: label,
    accessibilityValue: props.active ? "Current page" : undefined,
    onActivate: props.onSelect,
  });
  return (
    <view
      className={interaction.className}
      aria-label={label}
      aria-current={props.active ? "page" : undefined}
      {...interaction.eventProps}
    >
      <RailGlyph id={props.id} active={props.active} />
      {props.badge ? <view className="AppRailBadgeDot" /> : null}
    </view>
  );
}

/**
 * Upstream's AppRailMoreMenu, with the show/hide half of its Customize popover as
 * checkbox rows. Reordering and rail shortcuts are not ported yet.
 */
function AppRailMoreMenu(props: {
  readonly active: boolean;
  readonly onOpenStudio: () => void;
  readonly customizeItems: ReadonlyArray<{
    readonly id: RailOrderableItemId;
    readonly label: string;
    readonly visible: boolean;
  }>;
  readonly onItemVisibleChange: (id: RailOrderableItemId, visible: boolean) => void;
}) {
  return (
    <Menu autoHighlightFirst={false}>
      <MenuTrigger ariaLabel="More" className={appRailButtonClassName(props.active)}>
        <RailGlyph id="more" active={props.active} />
      </MenuTrigger>
      <MenuPopup
        align="start"
        side="right"
        sideOffset={4}
        className="LxComposerPickerMenuPopup AppRailMoreMenu"
      >
        <MenuGroup>
          <MenuItem onClick={props.onOpenStudio}>Hubs</MenuItem>
        </MenuGroup>
        <MenuGroup>
          <MenuGroupLabel>Show in the rail</MenuGroupLabel>
          {props.customizeItems.map((item) => (
            <MenuCheckboxItem
              key={item.id}
              checked={item.visible}
              onCheckedChange={(visible) => props.onItemVisibleChange(item.id, visible)}
            >
              {item.label}
            </MenuCheckboxItem>
          ))}
        </MenuGroup>
        <MenuGroup>
          <MenuGroupLabel>Spaces and projects in the rail</MenuGroupLabel>
          <MenuItem disabled>Rail shortcuts are not available in the Native app yet</MenuItem>
        </MenuGroup>
      </MenuPopup>
    </Menu>
  );
}

function AppRail(props: { readonly onHome: () => void }) {
  const router = useRouter();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const activeItem = useRailShellStore((store) => store.activeItem);
  const reconcile = useRailShellStore((store) => store.reconcile);
  const selectPanelItem = useRailShellStore((store) => store.selectPanelItem);
  const selectRouteItem = useRailShellStore((store) => store.selectRouteItem);
  const upstreamPathname = railPathname(pathname);
  // The viewer's open review requests, as upstream's Code review rail badge: it observes
  // the open inbox list, so with the page open the badge costs no extra request.
  const { settings: inboxSettings } = useGitHubInboxSettings();
  const { data: reviewRequests } = useQuery(
    githubInboxReviewBadgeQueryOptions(inboxSettings.githubInboxSort),
  );
  const pullRequestsReviewBadge = resolvePullRequestReviewBadge(reviewRequests);
  useEffect(() => {
    "background only";
    reconcile({
      pathname: upstreamPathname,
      onStudioSurface: pathname === "/studio",
      projectIds: null,
    });
  }, [pathname, reconcile, upstreamPathname]);
  const routeItem = railItemForPathname(upstreamPathname);
  // Upstream `reconcileActiveRailItem`, with Tasks standing for the Kanban board
  // (upstream `railSlotActiveItem`). Read from the route so the first frame is right.
  const slotActive: RailItemId =
    routeItem === "kanban" ? "tasks" : (routeItem ?? (activeItem === "spaces" ? "spaces" : "home"));
  // The user's Customize choice (upstream `hiddenRailItems`); hidden items drop out
  // unless active.
  const { hidden: hiddenItems, setItemVisible } = useHiddenRailItems();
  // Upstream `resolveTasksSurfaceSlot`: Tasks stands in Kanban's slot.
  const itemOrder = RAIL_ORDERABLE_ITEM_IDS.filter((id) => id !== "kanban");
  const availability = {
    studioAvailable: true,
    inboxAvailable: true,
    // Mates (upstream v2.0.0) is not ported; like Synara Design, its rail item says so.
    matesAvailable: true,
  };
  const itemIds = buildRailItemOrder({
    order: itemOrder,
    hidden: new Set(hiddenItems),
    activeItem: slotActive,
    ...availability,
  });
  const itemLabel = (id: RailOrderableItemId): string =>
    id === "home" || id === "spaces" ? RAIL_PANEL_ITEM_LABELS[id] : RAIL_ROUTE_ITEM_LABELS[id];
  // Upstream's `railCustomizeItems`, without the locked Home row.
  const customizeItems = itemOrder
    .filter((id) => isRailItemAvailable(id, availability) && railItemCanHide(id))
    .map((id) => ({ id, label: itemLabel(id), visible: !hiddenItems.includes(id) }));
  const navigate = (to: string) => {
    "background only";
    void router.navigate({ to });
  };
  const selectItem = (id: RailOrderableItemId) => {
    "background only";
    if (id === "home") {
      selectPanelItem("home");
      if (routeItem !== null) props.onHome();
      return;
    }
    if (id === "spaces") {
      // Upstream swaps the panel for the Spaces drill-in; Native keeps its Space switcher
      // at the top of the Home panel.
      announceUnavailable("The Spaces panel");
      return;
    }
    const path = RAIL_ROUTE_ITEM_PATHS[id];
    if (!path) {
      announceUnavailable(RAIL_ROUTE_ITEM_LABELS[id]);
      return;
    }
    selectRouteItem(id);
    navigate(path);
  };
  return (
    <view
      className="AppRail"
      accessibility-element={true}
      accessibility-label="Primary"
      accessibility-trait="none"
    >
      <scroll-view className="AppRailItems" scroll-orientation="vertical">
        <view className="AppRailItemsInner">
          {itemIds.map((id) => (
            <AppRailButton
              key={id}
              id={id}
              label={itemLabel(id)}
              active={slotActive === id}
              badge={id === "pullRequests" ? pullRequestsReviewBadge : null}
              onSelect={() => selectItem(id)}
            />
          ))}
          <AppRailMoreMenu
            active={slotActive === "studio" && !itemIds.includes("studio")}
            onOpenStudio={() => selectItem("studio")}
            customizeItems={customizeItems}
            onItemVisibleChange={setItemVisible}
          />
        </view>
      </scroll-view>
      <view className="AppRailBottom">
        <AppRailUsage onOpenUsageSettings={() => navigate("/settings?section=usage")} />
        <AppRailHelp />
        <AppRailAccount
          onSignIn={() => announceUnavailable("Sign in")}
          onOpenSettings={() => {
            selectRouteItem("settings");
            navigate("/settings");
          }}
        />
      </view>
    </view>
  );
}

/**
 * The shell column left of the route: upstream's top strip over the rail and the panel.
 * The children are the route's panel (threads sidebar, settings navigation) inside its
 * own disclosure, which keeps its width and resize handle.
 */
export function AppRailShell(props: {
  readonly titlebarControls?: ReactNode;
  readonly onHome: () => void;
  readonly children?: ReactNode;
}) {
  return (
    <view className="AppRailShell">
      <view className="AppRailShellTopStrip AppWindowDragRegion">{props.titlebarControls}</view>
      <view className="AppRailShellBody">
        <AppRail onHome={props.onHome} />
        {props.children}
      </view>
    </view>
  );
}
