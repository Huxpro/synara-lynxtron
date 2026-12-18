import { useProjectAgentSummaries } from "@synara-web/components/chat/project/useProjectAgentSummaries";
import { useLatestProjectStore } from "@synara-web/latestProjectStore";
import { ensureNativeApi } from "~/nativeApi";
import {
  serverConfigQueryOptions,
  sidebarLocalServersQueryOptions,
} from "@synara-web/lib/serverReactQuery";
import { useProjectRunStore } from "@synara-web/projectRunStore";
import {
  resolveCurrentProjectTargetId,
  resolveLatestProjectTargetIdWithFallback,
  resolveNewThreadTarget,
} from "@synara-web/lib/projectShortcutTargets";
import { useCallback, useEffect, useMemo, useRef, useState } from "@lynx-js/react";
import {
  buildProjectContextMenuItems,
  buildSpaceContextMenuItems,
  buildThreadContextMenuItems,
  type ThreadContextMenuActionId,
} from "@synara/shared/contextMenu";
import {
  ProjectId,
  type OrchestrationSpaceShell,
  type SpaceIconName,
  type SpaceId,
  type ThreadId,
} from "@synara/contracts";
import { useQuery } from "@tanstack/react-query";
import forkSvg from "@synara-central-icons/fork.svg?raw";
import terminalSvg from "@synara-central-icons/console.svg?raw";
import worktreeSvg from "@synara-central-icons/arrow-split-right.svg?raw";

import { SidebarPrimaryNavigation } from "@synara-web/components/SidebarPrimaryNavigation";
import {
  registerThreadContextMenu,
  type ThreadContextMenuOptions,
} from "@synara-web/lib/threadContextMenu";
import { SidebarGlyph } from "@synara-web/components/sidebarGlyphs";
import { splitShortcutLabel } from "@synara-web/keybindings";
import { resolveSidebarPrimarySurface } from "@synara-web/components/SidebarSurface.logic";
import { resolveSidebarSurfacePickerViews } from "@synara-web/components/SidebarSurfacePicker.logic";
import { SidebarProjectDisclosure } from "@synara-web/components/SidebarProjectDisclosure";
import { SidebarProjectSummary } from "@synara-web/components/SidebarProjectSummary";
import { SidebarThreadRowComposition } from "@synara-web/components/SidebarThreadRowComposition";
import { shouldShowSidebarThreadProviderIdentity } from "@synara-web/components/SidebarThreadProviderIdentity";
import { resolveSidebarThreadMetaDescriptors } from "@synara-web/components/SidebarThreadMetaModel.logic";
import { SidebarThreadTrailingCluster } from "@synara-web/components/SidebarThreadTrailingCluster";
import { resolveSidebarStatusPresentation } from "@synara-web/components/SidebarStatus.logic";
import { resolveSidebarProjectsSectionState } from "@synara-web/components/SidebarProjectsState.logic";
import { resolveSidebarThreadRowModel } from "@synara-web/components/SidebarThreadRowModel.logic";
import {
  findDeepestWorkspaceRootMatch,
  resolveProjectStatusIndicator,
  resolveThreadHoverCardMetadata,
} from "@synara-web/components/Sidebar.logic";
import { getFallbackThreadIdAfterDelete } from "@synara-web/components/SidebarThreadSort.logic";
import { sortThreadsForSidebar } from "@synara-web/components/SidebarThreadSort.logic";
import { useSpacesUiStore } from "@synara-web/spacesUiStore";
import { deriveSpaceActivityById, type SpaceActivityTone } from "../../logic/spaceActivity";
import {
  projectRemoveConfirmation,
  deriveProjectThreadArchivePlan,
  projectThreadArchiveConfirmation,
  projectThreadArchiveResultMessage,
  projectThreadDeleteConfirmation,
} from "../../logic/projectThreadArchive";
import { firstLocalServerUrl, localServerMatchesRun } from "@synara/shared/localServers";
import { newCommandId, newSpaceId, newThreadId } from "@synara-web/lib/utils";
import { defaultModelSelectionForProvider } from "../../lib/defaultModelSelection";
import { abbreviateHomePath } from "@synara-web/components/sidebarHoverCardAnchors";
import {
  SIDEBAR_THREAD_PREVIEW_LIMIT,
  SIDEBAR_THREAD_PREVIEW_PAGE_SIZE,
} from "@synara-web/components/SidebarThreadPaging.logic";
import {
  deriveSidebarChatRows,
  resolveSidebarChatListTransition,
  type SidebarChatListAction,
} from "@synara-web/components/SidebarChatRows.logic";
import {
  normalizeSidebarProjectThreadListCwd,
  pruneProjectThreadListPagingForCollapsedProjects,
} from "@synara-web/components/SidebarProjectPaging.logic";
import { deriveSidebarProjectRows } from "@synara-web/components/SidebarProjectRows.logic";
import { SidebarChatsSection } from "@synara-web/components/SidebarChatsSection";
import { SidebarProjectsSection } from "@synara-web/components/SidebarProjectsSection";
import { SidebarStudioSection } from "@synara-web/components/SidebarStudioSection";
import { SidebarPinnedSection } from "@synara-web/components/SidebarPinnedSection";
import { SidebarSurfaceContent } from "@synara-web/components/SidebarSurfaceContent";
import {
  APP_SETTINGS_STORAGE_KEY,
  readSettingsBehaviorProjection,
  readSettingsGeneralProjection,
  writeSidebarSortProjection,
} from "@synara-web/appSettingsStorageProjection.logic";
import {
  type SidebarProjectSortOrderValue,
  type SidebarThreadSortOrderValue,
} from "@synara-web/sidebarSortDefaults";
import { useStore } from "@synara-web/store";
import { dockTerminalThreadId } from "@synara-web/lib/dockTerminalScope";
import { pinActionLabel } from "@synara-web/lib/pin.logic";
import { requestOpenThreadPathInTerminal } from "../../app/threadTerminalIntent.lynx";
import {
  flushTerminalStatePersistence,
  useTerminalStateStore,
} from "@synara-web/terminalStateStore";
import {
  selectPrimaryProjectRunCommand,
  upsertProjectRunCommandScripts,
} from "@synara-web/projectRunTargets";
import { projectScriptRuntimeEnv } from "@synara/shared/projectScripts";
import {
  SidebarChatNewElement,
  SidebarChatSortElement,
  SidebarListSectionHeaderAddProjectElement,
  SidebarListSectionHeaderMarkAllReadElement,
  SidebarListSectionHeaderSortElement,
  SidebarListSectionHeaderToggleProjectsElement,
} from "~/components/SidebarListSectionHeaderElements";
import { SIDEBAR_CHAT_SECTION_DEFAULT_EXPANDED } from "@synara-web/components/SidebarDefaults.logic";
import {
  collectVisibleSidebarThreadIds,
  getNextVisibleSidebarThreadId,
} from "@synara-web/components/SidebarThreadNavigation.logic";
import { queryClient, type ThreadSummary } from "../../app/queries";
import { readThreadHeaderSummaryOnce } from "../../app/threadDetailRead.lynx";
import { withLeasedThreadDetail } from "../../app/threadDetailLease.lynx";
import { useThreadHandoff } from "../../generated/threadHandoff.generated";
import { toastManager } from "../ui/toast.lynx";
import { t } from "~/i18n";
import { useSidebarSnapshot } from "../../app/sidebarSnapshot.lynx";
import { ArchiveIcon, ClockIcon, ChevronDownIcon, GitBranchIcon, PlusIcon } from "../../lib/icons";
import { colorizeLynxSvg } from "../../lib/themedSvg.lynx";
import { useTheme } from "../../adapters/useTheme.lynx";
import { useComposerDraftStore } from "../../adapters/composerDraftStore.lynx";
import { Button } from "../ui/button";
import { useLynxInteractiveState } from "../ui/interactive-state.lynx";
import { lynxNestedInteractiveEventProps } from "../ui/interactive-state.lynx";
import { deriveSidebarSections, resolveNativeSidebarSpaceId } from "./sidebar.logic";
import { SpaceSwitcherLynx } from "./SpaceSwitcher.lynx";
import { SpaceEditorDialogLynx } from "./SpaceEditorDialog.lynx";
import { SpaceProjectPickerDialogLynx } from "./SpaceProjectPickerDialog.lynx";
import { ProjectRenameDialogLynx } from "./ProjectRenameDialog.lynx";
import { ThreadRenameDialogLynx } from "./ThreadRenameDialog.lynx";
import { ProjectRunDialogLynx } from "./ProjectRunDialog.lynx";
import {
  buildNativeSpaceDeleteCommand,
  buildNativeSpaceCreateCommand,
  buildNativeProjectMoveCommand,
  buildNativeSpaceUpdateCommand,
  assignNativeProjectsToSpace,
  archiveNativeProjectThreads,
  createNativeSpaceWithOptionalProjectMove,
  nativeSpaceDeleteConfirmation,
} from "./spaceContextActions.logic";
import { LYNX_PRIMARY_SHORTCUT_LABELS } from "./sidebarShortcuts";
import { webStorage } from "../../platform/storage";
import { clipboard } from "../../platform/clipboard";
import { platformWindow } from "../../platform/window";
import { platformTerminal } from "../../platform/terminal";
import { removeRightDockThreadState } from "../../app/rightDockState.lynx";
import { scheduleArchiveWorktreeCleanup } from "../../app/archiveWorktreeCleanup.lynx";
import {
  buildNativeThreadContextCommand,
  isThreadContextMenuActionId,
  nativeThreadContextConfirmation,
} from "./threadContextActions.logic";
import {
  buildNativeThreadHandoffMenuItems,
  fetchNativeThreadHandoffProviderContext,
  resolveNativeThreadHandoffMenuAction,
  resolveNativeThreadHandoffTargets,
} from "../../app/threadHandoff.lynx";
import { deleteNativeProjectThreads, removeNativeProject } from "./projectDeletion.lynx.logic";
import "./sidebar.css";
import { PullRequestCompareIcon } from "./PullRequestCompareIcon.lynx";
import { SidebarProjectHoverCard, SidebarThreadHoverCard } from "./SidebarHoverCards.lynx";
import { LYNX_SIDEBAR_PRIMARY_ICONS } from "./SidebarPrimaryIcons.lynx";
import { SidebarHoverAction, SidebarNavigationRow } from "./SidebarNavigationRow.lynx";
import { SidebarSurfaceHeader } from "./SidebarSurfaceHeader.lynx";
import { SidebarActivityView } from "./SidebarActivityView.lynx";
import {
  sidebarPendingApprovalColorClass,
  sidebarTrailingClusterStatus,
} from "./sidebarStatusGlyph.logic";
import { useThreadSettledOverrides } from "./useThreadSettledOverrides.lynx";
import {
  collectUnreadActivityThreads,
  hasActivityNeedingAttention,
  markActivityThreadsRead,
  resolveActivityPriorityTier,
} from "@synara-web/components/SidebarActivityView.logic";
import folderClosedSvg from "@synara-central-icons/folder-2.svg?raw";
import folderOpenSvg from "@synara-central-icons/folder-open-front.svg?raw";
import pinSvg from "@synara-central-icons/pin.svg?raw";
import pinFilledSvg from "@synara-central-icons-fill/pin.svg?raw";

const SEARCH_TRIGGER_ELEMENT_ID = "synara-sidebar-search-trigger";
const ADD_PROJECT_TRIGGER_ELEMENT_ID = "synara-sidebar-add-project-trigger";

interface PersistedSidebarListState {
  readonly expanded: boolean;
  readonly chatExtraPages: number;
  readonly projectExtraPagesByCwd: Readonly<Record<string, number>>;
  readonly expandedProjectCwds: readonly string[];
  readonly pinnedThreadIds: readonly string[];
  readonly pinnedProjectIds: readonly string[];
}

/** Electron's project row glyph: Central folder-open-front / folder-2 at 95% foreground. */
function ProjectFolderGlyph(props: { readonly open: boolean }) {
  const { svgColors } = useTheme();
  return (
    <svg
      className="AppSidebarProjectFolderGlyph"
      content={colorizeLynxSvg(props.open ? folderOpenSvg : folderClosedSvg, svgColors.foreground)}
    />
  );
}

function ProjectRunIndicatorDot() {
  return (
    <view
      className="AppSidebarProjectRunDot"
      accessibility-element={true}
      accessibility-label="Dev server running"
    />
  );
}

export function ProjectPinAction(props: {
  readonly pinned: boolean;
  readonly projectName: string;
  readonly onActivate: () => void;
}) {
  const { svgColors } = useTheme();
  const interaction = useLynxInteractiveState({
    baseClassName: "AppSidebarProjectPin" + (props.pinned ? " AppSidebarProjectPin--pinned" : ""),
    accessibleLabel: pinActionLabel(props.projectName, props.pinned),
    accessibilityValue: props.pinned ? "Pinned" : "Not pinned",
    onActivate: props.onActivate,
  });
  return (
    <view
      className={interaction.className}
      {...lynxNestedInteractiveEventProps(interaction.eventProps)}
    >
      <svg
        className="AppSidebarProjectPinIcon"
        content={colorizeLynxSvg(props.pinned ? pinFilledSvg : pinSvg, svgColors.iconSecondary)}
      />
    </view>
  );
}

function SidebarThreadTrailing({ thread }: { readonly thread: ThreadSummary }) {
  const { resolvedTheme, semanticIconColor } = useTheme();
  const providerShown =
    shouldShowSidebarThreadProviderIdentity(thread.title) && Boolean(thread.provider);
  const descriptors = resolveSidebarThreadMetaDescriptors({
    forkSourceThreadId: thread.forkSourceThreadId,
    sidechatSourceThreadId: thread.sidechatSourceThreadId,
    handoffBadgeLabel: thread.handoffSourceProvider
      ? `${thread.handoffSourceProvider} handoff`
      : null,
    handoffShownInAvatar: providerShown && Boolean(thread.handoffSourceProvider),
  });
  const status =
    thread.status ??
    resolveSidebarStatusPresentation({
      working: thread.live,
      connecting: thread.sessionStatus === "connecting",
    });

  if (descriptors.length === 0 && !status) return null;
  return (
    <SidebarThreadTrailingCluster
      metaContent={
        descriptors.length > 0
          ? descriptors.map((descriptor) => (
              <view
                key={descriptor.id}
                aria-label={descriptor.tooltip}
                className={`AppSidebarThreadMeta AppSidebarThreadMeta--${descriptor.id}`}
              >
                {descriptor.id === "fork" ? (
                  <svg
                    className="AppSidebarThreadMetaIcon"
                    content={colorizeLynxSvg(
                      forkSvg,
                      resolvedTheme === "dark" ? "#6ee7b7" : "#059669",
                    )}
                  />
                ) : descriptor.id === "handoff" ? (
                  <GitBranchIcon size={12} />
                ) : descriptor.id === "worktree" ? (
                  <svg
                    className="AppSidebarThreadMetaIcon"
                    content={colorizeLynxSvg(worktreeSvg, semanticIconColor("secondary"))}
                  />
                ) : (
                  <ClockIcon size={12} />
                )}
              </view>
            ))
          : null
      }
      status={sidebarTrailingClusterStatus(status)}
    />
  );
}

async function readPersistedSidebarListState(): Promise<PersistedSidebarListState> {
  "background only";
  const { hydrateStorage } = await import(/* webpackMode: "eager" */ "../../platform/storage");
  await hydrateStorage();
  const { readSidebarUiState } = await import(
    /* webpackMode: "eager" */ "@synara-web/components/Sidebar.uiState"
  );
  const { readPersistedProjectExpansionState } = await import(
    /* webpackMode: "eager" */ "@synara-web/storePersistence"
  );
  const { usePinnedThreadsStore } = await import(
    /* webpackMode: "eager" */ "@synara-web/pinnedThreadsStore"
  );
  const { usePinnedProjectsStore } = await import(
    /* webpackMode: "eager" */ "@synara-web/pinnedProjectsStore"
  );
  await usePinnedThreadsStore.persist.rehydrate();
  await usePinnedProjectsStore.persist.rehydrate();
  const state = readSidebarUiState();
  return {
    expanded: state.chatSectionExpanded,
    chatExtraPages: state.chatThreadListExtraPages,
    projectExtraPagesByCwd: state.projectThreadListExtraPagesByCwd,
    expandedProjectCwds: readPersistedProjectExpansionState().expandedProjectCwds,
    pinnedThreadIds: usePinnedThreadsStore.getState().pinnedThreadIds,
    pinnedProjectIds: usePinnedProjectsStore.getState().pinnedProjectIds,
  };
}

async function persistSidebarListState(
  state: Pick<PersistedSidebarListState, "expanded" | "chatExtraPages" | "projectExtraPagesByCwd">,
): Promise<void> {
  "background only";
  const { persistSidebarUiState, readSidebarUiState } = await import(
    /* webpackMode: "eager" */ "@synara-web/components/Sidebar.uiState"
  );
  persistSidebarUiState({
    ...readSidebarUiState(),
    chatSectionExpanded: state.expanded,
    chatThreadListExtraPages: state.chatExtraPages,
    projectThreadListExtraPagesByCwd: { ...state.projectExtraPagesByCwd },
  });
}

async function persistProjectDisclosureState(
  projects: ReadonlyArray<{ readonly cwd: string; readonly expanded: boolean }>,
): Promise<void> {
  "background only";
  const { persistProjectExpansionState } = await import(
    /* webpackMode: "eager" */ "@synara-web/storePersistence"
  );
  persistProjectExpansionState(projects);
}

export function Sidebar({
  activeThreadId,
  draftProjectId = null,
  activePath,
  navigate,
  searchOpen,
  onOpenSearch,
  activityViewEnabled = false,
  onActivityViewEnabledChange,
}: {
  readonly activeThreadId: string | null;
  // Project of the new-thread (draft) route, which the web also treats as focused.
  readonly draftProjectId?: string | null;
  readonly activePath: string;
  readonly navigate: (to: string) => void;
  readonly searchOpen: boolean;
  readonly onOpenSearch: (initialQuery?: string, returnFocusElementId?: string) => void;
  readonly activityViewEnabled?: boolean;
  readonly onActivityViewEnabledChange?: (enabled: boolean) => void;
}) {
  const { semanticIconColor } = useTheme();
  useProjectAgentSummaries();
  const sidebarSecondaryIconColor = semanticIconColor("secondary");
  const initialSortSettings = readSettingsGeneralProjection(
    webStorage.getItem(APP_SETTINGS_STORAGE_KEY),
  );
  const { data, error, isPending } = useSidebarSnapshot();
  const serverConfigQuery = useQuery(serverConfigQueryOptions());
  // Upstream's hook, as its sidebar uses it for the thread menu's Handoff rows.
  const { continueThreadHandoff, createThreadHandoff } = useThreadHandoff();
  // Synara-owned dev servers: upstream's registry store, which session sync
  // seeds and keeps current from the dev-server event stream. Detected local
  // servers: upstream's sidebar query, which only polls while a run is active
  // and is invalidated by session sync on every dev-server event.
  const projectRunsByProjectId = useProjectRunStore((state) => state.runsByProjectId);
  const hasRunnableProjects = (data?.projects ?? []).some((project) => project.kind === "project");
  const localServersQuery = useQuery(
    sidebarLocalServersQueryOptions({
      hasActiveProjectRun: Object.keys(projectRunsByProjectId).length > 0,
      hasProjects: hasRunnableProjects,
    }),
  );
  const projectRunServerByProjectId = useMemo(() => {
    const projects = (data?.projects ?? []).filter((project) => project.kind === "project");
    const servers = localServersQuery.data?.servers ?? [];
    const result = new Map<string, (typeof servers)[number]>();
    for (const run of Object.values(projectRunsByProjectId)) {
      const server = servers.find((candidate) => localServerMatchesRun(candidate, run));
      if (server) result.set(run.projectId, server);
    }
    for (const server of servers) {
      if (!server.cwd) continue;
      const project = findDeepestWorkspaceRootMatch(
        projects,
        server.cwd,
        (candidate) => candidate.workspaceRoot,
      );
      if (project && !result.has(project.id)) result.set(project.id, server);
    }
    return result;
  }, [data?.projects, localServersQuery.data?.servers, projectRunsByProjectId]);
  const primarySidebarSurface = resolveSidebarPrimarySurface({
    isOnStudio: activePath === "/studio",
  });
  const chatsSectionVisible = initialSortSettings.showChatsSection;
  const studioSectionVisible = initialSortSettings.showStudioSection;
  const storedActiveSpaceId = useSpacesUiStore((state) => state.activeSpaceId);
  const setActiveSpaceId = useSpacesUiStore((state) => state.setActiveSpaceId);
  const rememberSpaceThread = useSpacesUiStore((state) => state.rememberThread);
  const setLatestProjectId = useLatestProjectStore((state) => state.setLatestProjectId);
  const getLastSpaceThreadId = useSpacesUiStore((state) => state.getLastThreadId);
  const activeSpaceId = resolveNativeSidebarSpaceId({
    activeThreadId,
    projects: data?.projects ?? [],
    spaces: data?.spaces ?? [],
    storedActiveSpaceId,
    threads: data?.threads ?? [],
  });
  useEffect(() => {
    if (!activeThreadId || !data) return;
    const activeThread = data.threads.find((thread) => thread.id === activeThreadId);
    const activeProject = activeThread
      ? data.projects.find((project) => project.id === activeThread.projectId)
      : null;
    if (!activeProject || activeProject.kind !== "project") return;
    setLatestProjectId(ProjectId.makeUnsafe(activeProject.id));
    const routeSpaceId = activeProject.spaceId ?? null;
    rememberSpaceThread(routeSpaceId, activeThreadId as never);
    if (routeSpaceId !== storedActiveSpaceId) setActiveSpaceId(routeSpaceId);
  }, [
    activeThreadId,
    data,
    rememberSpaceThread,
    setActiveSpaceId,
    setLatestProjectId,
    storedActiveSpaceId,
  ]);
  // Like the web sidebar: New thread opens in the focused project, else the latest
  // one used, else this Space's most recently updated project.
  const latestProjectId = useLatestProjectStore((state) => state.latestProjectId);
  const openPrimaryNewThread = () => {
    const spaceProjects = (data?.projects ?? [])
      .filter((project) => (project.spaceId ?? null) === activeSpaceId)
      .map((project) => ({ ...project, id: ProjectId.makeUnsafe(project.id) }));
    const focusedProjectId =
      data?.threads.find((thread) => thread.id === activeThreadId)?.projectId ?? null;
    const target = resolveNewThreadTarget({
      currentProjectId: resolveCurrentProjectTargetId(
        spaceProjects,
        focusedProjectId ? ProjectId.makeUnsafe(focusedProjectId) : null,
      ),
      latestUsableProjectId: resolveLatestProjectTargetIdWithFallback(
        spaceProjects,
        latestProjectId,
      ),
    });
    navigate(target ? `/new-thread/${encodeURIComponent(target.projectId)}` : "/");
  };
  const [persistedPinnedThreadIds, setPersistedPinnedThreadIds] = useState<readonly string[]>([]);
  const [persistedPinnedProjectIds, setPersistedPinnedProjectIds] = useState<readonly string[]>([]);
  const [projectSortOrder, setProjectSortOrder] = useState<SidebarProjectSortOrderValue>(
    initialSortSettings.sidebarProjectSortOrder,
  );
  const [threadSortOrder, setThreadSortOrder] = useState<SidebarThreadSortOrderValue>(
    initialSortSettings.sidebarThreadSortOrder,
  );
  const sections = useMemo(
    () =>
      deriveSidebarSections({
        projects: data?.projects ?? [],
        threads: data?.threads ?? [],
        persistedPinnedThreadIds,
        persistedPinnedProjectIds,
        projectSortOrder,
        threadSortOrder,
        activeSpaceId,
      }),
    [
      data,
      activeSpaceId,
      persistedPinnedProjectIds,
      persistedPinnedThreadIds,
      projectSortOrder,
      threadSortOrder,
    ],
  );
  // Activity view source: the snapshot's full thread summaries outside Studio, the same
  // list Electron's Activity view and header bell read.
  const activityThreads = useMemo(() => {
    const studioProjectIds = new Set(
      (data?.projects ?? [])
        .filter((project) => project.kind === "studio")
        .map((project) => project.id),
    );
    return (data?.kanbanThreads ?? []).filter((thread) => !studioProjectIds.has(thread.projectId));
  }, [data]);
  // Upstream's Projects header sweep: every unread chat, whatever the list shows.
  const unreadActivityThreads = useMemo(
    () => collectUnreadActivityThreads(activityThreads),
    [activityThreads],
  );
  const pinnedThreadIdSet = useMemo(
    () =>
      new Set<ThreadId>([
        ...(data?.threads ?? [])
          .filter((thread) => thread.isPinned === true)
          .map((thread) => thread.id as ThreadId),
        ...(persistedPinnedThreadIds as readonly ThreadId[]),
      ]),
    [data, persistedPinnedThreadIds],
  );
  // The shell sequence session sync has applied: what Electron's settle reconciliation reads.
  const shellSnapshotSequence = useStore((state) => state.shellSnapshotSequence ?? 0);
  const { settledOverrideByThreadId, setThreadSettled } = useThreadSettledOverrides({
    threads: activityThreads,
    snapshotSequence: shellSnapshotSequence,
  });
  // Upstream: the Activity bell's dot follows Priority's tiers (another chat waiting on an
  // answer or with unseen work), read off each row's own status pill.
  const hasUnreadActivity = useMemo(() => {
    const statusByThreadId = new Map(
      (data?.threads ?? []).map((thread) => [thread.id, thread.status ?? null] as const),
    );
    return hasActivityNeedingAttention(
      activityThreads,
      activeThreadId as ThreadId | null,
      (thread) => resolveActivityPriorityTier(statusByThreadId.get(thread.id) ?? null),
    );
  }, [activeThreadId, activityThreads, data]);
  const spaceActivityById = useMemo(
    () =>
      deriveSpaceActivityById({
        projects: data?.projects.filter((project) => project.kind === "project") ?? [],
        threads: data?.threads ?? [],
        resolveTone: (thread): SpaceActivityTone | null => {
          const status =
            thread.status ??
            resolveSidebarStatusPresentation({
              working: thread.live,
              connecting: thread.sessionStatus === "connecting",
            });
          if (!status) return null;
          return status.label === "Working" || status.label === "Connecting"
            ? "running"
            : status.label === "Completed"
              ? "completed"
              : "attention";
        },
      }),
    [data],
  );
  const activeSpace =
    activeSpaceId === null
      ? null
      : (data?.spaces.find((space) => space.id === activeSpaceId) ?? null);
  const ordinaryProjects = data?.projects.filter((project) => project.kind === "project") ?? [];
  const hasProjectsElsewhere = ordinaryProjects.some(
    (project) => (project.spaceId ?? null) !== activeSpaceId,
  );
  const [expandedProjectCwds, setExpandedProjectCwds] = useState<ReadonlySet<string> | null>(null);
  // Match the authoritative Web Sidebar.uiState default; persistence moves with
  // the shared controller boundary rather than inventing a second default here.
  const [chatsExpanded, setChatsExpanded] = useState(SIDEBAR_CHAT_SECTION_DEFAULT_EXPANDED);
  const [chatExtraPages, setChatExtraPages] = useState(0);
  const [projectExtraPagesByCwd, setProjectExtraPagesByCwd] = useState<
    Readonly<Record<string, number>>
  >({});
  const [editingSpace, setEditingSpace] = useState<OrchestrationSpaceShell | null>(null);
  const [spaceEditorMode, setSpaceEditorMode] = useState<"create" | "edit" | null>(null);
  const [projectIdAfterSpaceCreate, setProjectIdAfterSpaceCreate] = useState<ProjectId | null>(
    null,
  );
  const [renameProjectId, setRenameProjectId] = useState<ProjectId | null>(null);
  const [renameThreadId, setRenameThreadId] = useState<string | null>(null);
  const [runProjectState, setRunProjectState] = useState<{
    readonly command: string;
    readonly cwd: string;
    readonly loading: boolean;
    readonly projectId: ProjectId;
  } | null>(null);
  const [spaceProjectPickerTarget, setSpaceProjectPickerTarget] = useState<{
    readonly id: SpaceId;
    readonly name: string;
    readonly icon: SpaceIconName;
  } | null>(null);
  const [spaceActionError, setSpaceActionError] = useState<string | null>(null);
  const persistSidebarSortOrders = useCallback(
    (
      nextProjectSortOrder: SidebarProjectSortOrderValue,
      nextThreadSortOrder: SidebarThreadSortOrderValue,
    ) => {
      "background only";
      setProjectSortOrder(nextProjectSortOrder);
      setThreadSortOrder(nextThreadSortOrder);
      void import(/* webpackMode: "eager" */ "../../platform/storage")
        .then(({ setPersistedStorageItem, webStorage: storage }) =>
          setPersistedStorageItem(
            APP_SETTINGS_STORAGE_KEY,
            writeSidebarSortProjection(storage.getItem(APP_SETTINGS_STORAGE_KEY), {
              sidebarProjectSortOrder: nextProjectSortOrder,
              sidebarThreadSortOrder: nextThreadSortOrder,
            }),
          ),
        )
        .catch(() => {
          // Keep the immediate sort selection. Settings hydration owns
          // durable storage failure and retry presentation.
        });
    },
    [],
  );
  useEffect(() => {
    "background only";
    return () => {
      void import(/* webpackMode: "eager" */ "../../platform/bridge")
        .then(({ bridgeCall }) => bridgeCall("shellSetSearchNavigationEnabled", { enabled: false }))
        .catch(() => {});
    };
  }, []);

  async function openThreadContextMenu(
    thread: ThreadSummary,
    workspaceRoot: string,
    position: { readonly x: number; readonly y: number },
    restoreFocus: () => void,
    // Rows another surface adds to this menu (the open-thread tabs' close rows), as upstream.
    options?: ThreadContextMenuOptions,
  ) {
    "background only";
    const isPinned = thread.isPinned === true || persistedPinnedThreadIds.includes(thread.id);
    const extraItems = options?.extraItems ?? [];
    const { showContextMenu } = await import(
      /* webpackMode: "eager" */ "../../platform/contextMenu"
    );
    const [detail, handoffProviders] = await Promise.all([
      readThreadHeaderSummaryOnce(thread.id),
      fetchNativeThreadHandoffProviderContext().catch(() => null),
    ]);
    const handoffTargets = handoffProviders
      ? resolveNativeThreadHandoffTargets(detail, handoffProviders)
      : [];
    const action = (await showContextMenu(
      buildThreadContextMenuItems({
        isPinned,
        middleItems: buildNativeThreadHandoffMenuItems(handoffTargets),
        copyPathAvailable: workspaceRoot.length > 0,
        openPathInTerminalAvailable: workspaceRoot.length > 0,
        extraItems,
        archiveAvailable: !thread.live,
        deleteAvailable: !thread.live,
      }),
      position,
      { restoreFocus },
    )) as string | null;
    if (!action) return;
    if (extraItems.some((item) => item.id === action)) {
      await options?.onExtraAction?.(action);
      return;
    }
    if (action === "rename") {
      setRenameThreadId(thread.id);
      return;
    }
    if (action === "mark-unread") {
      useStore.getState().markThreadUnread(thread.id as never);
      return;
    }
    const handoffAction = resolveNativeThreadHandoffMenuAction(action, handoffTargets);
    if (handoffAction) {
      const { destination, target } = handoffAction;
      try {
        // The thread may not be open. Upstream's hook takes the store's thread and, for a
        // handoff in place, waits for the server's outcome on it, so its detail is leased
        // for the whole operation (session sync only streams leased threads).
        const nextThreadId = await withLeasedThreadDetail(thread.id, async (storeThread) => {
          if (destination === "this-thread") {
            await continueThreadHandoff(storeThread, target.provider, target.instanceId);
            return null;
          }
          return createThreadHandoff(storeThread, target.provider, target.instanceId);
        });
        // The hook already routed there; this records it as the last opened thread.
        if (nextThreadId) navigate("/thread/" + nextThreadId);
      } catch (cause) {
        const title =
          destination === "this-thread"
            ? "Could not hand off this thread"
            : t("chat:toast_couldNotCreateHandoffThread");
        const description =
          cause instanceof Error
            ? cause.message
            : destination === "this-thread"
              ? "An error occurred while handing off the thread."
              : t("chat:toast_couldNotCreateHandoffThreadDescription");
        toastManager.add({ type: "error", title, description });
        setSpaceActionError(`${title}: ${description}`);
      }
      return;
    }
    if (action === "open-path-in-terminal") {
      requestOpenThreadPathInTerminal({ threadId: thread.id, cwd: workspaceRoot });
      navigate("/thread/" + thread.id);
      return;
    }
    if (!isThreadContextMenuActionId(action)) return;
    await performThreadAction(thread, workspaceRoot, action);
  }

  // Upstream's lib/threadContextMenu: other surfaces open this menu for a thread they show.
  const openThreadContextMenuRef = useRef(openThreadContextMenu);
  openThreadContextMenuRef.current = openThreadContextMenu;
  const threadContextMenuSourceRef = useRef({ threads: data?.threads, sections });
  threadContextMenuSourceRef.current = { threads: data?.threads, sections };
  useEffect(() => {
    "background only";
    return registerThreadContextMenu(async (threadId, position, options) => {
      const source = threadContextMenuSourceRef.current;
      const thread = source.threads?.find((candidate) => candidate.id === threadId);
      if (!thread) return;
      await openThreadContextMenuRef.current(
        thread,
        source.sections.projectGroups.find((group) => group.id === thread.projectId)
          ?.workspaceRoot ?? "",
        position,
        () => {},
        options,
      );
    });
  }, []);

  async function cleanupDeletedThreadState(threadId: import("@synara/contracts").ThreadId) {
    "background only";
    useComposerDraftStore.getState().discardDraft(threadId);
    const terminals = useTerminalStateStore.getState();
    terminals.removeTerminalState(threadId);
    terminals.removeTerminalState(dockTerminalThreadId(threadId));
    removeRightDockThreadState(threadId);
    const { usePinnedThreadsStore } = await import(
      /* webpackMode: "eager" */ "@synara-web/pinnedThreadsStore"
    );
    usePinnedThreadsStore.getState().unpinThread(threadId);
    setPersistedPinnedThreadIds(usePinnedThreadsStore.getState().pinnedThreadIds);
  }

  async function performThreadAction(
    thread: ThreadSummary,
    workspaceRoot: string,
    action: ThreadContextMenuActionId,
  ) {
    "background only";
    const isPinned = thread.isPinned === true || persistedPinnedThreadIds.includes(thread.id);
    if (action === "copy-path" || action === "copy-thread-id") {
      const { clipboard } = await import(/* webpackMode: "eager" */ "../../platform/clipboard");
      await clipboard.writeText(action === "copy-path" ? workspaceRoot : thread.id);
      return;
    }

    const behaviorSettings = readSettingsBehaviorProjection(
      webStorage.getItem(APP_SETTINGS_STORAGE_KEY),
    );
    const confirmation = nativeThreadContextConfirmation(action, thread.title, behaviorSettings);
    if (confirmation) {
      const { dialogs } = await import(/* webpackMode: "eager" */ "../../platform/dialogs");
      if (!(await dialogs.confirm(confirmation))) return;
    }

    if (action === "delete") {
      const deletion = await deleteNativeProjectThreads({
        threads: [thread],
        dispatch: ensureNativeApi().orchestration.dispatchCommand,
        closeTerminalHistory: async (threadId) => {
          await platformTerminal.close({ threadId, deleteHistory: true }).catch(() => undefined);
          await platformTerminal
            .close({
              threadId: dockTerminalThreadId(threadId),
              deleteHistory: true,
            })
            .catch(() => undefined);
        },
        cleanupThreadState: cleanupDeletedThreadState,
      });
      flushTerminalStatePersistence();
      if (deletion.failureCount > 0) {
        setSpaceActionError('Could not delete thread "' + thread.title + '".');
        return;
      }
      if (activeThreadId === thread.id) {
        const fallbackThreadId = getFallbackThreadIdAfterDelete({
          threads: data?.threads ?? [],
          deletedThreadId: thread.id,
          sortOrder: threadSortOrder,
        });
        navigate(fallbackThreadId ? `/thread/${fallbackThreadId}` : "/");
      }
      return;
    }

    const command = buildNativeThreadContextCommand({
      action,
      commandId: `lynx-command-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      isPinned,
      threadId: thread.id,
    });
    if (!command) return;
    const receipt = await ensureNativeApi().orchestration.dispatchCommand(command);
    if (command.type === "thread.archive") {
      scheduleArchiveWorktreeCleanup({ threadId: thread.id, archiveSequence: receipt.sequence });
    }

    if (action === "toggle-pin") {
      const { usePinnedThreadsStore } = await import(
        /* webpackMode: "eager" */ "@synara-web/pinnedThreadsStore"
      );
      if (isPinned) {
        usePinnedThreadsStore.getState().unpinThread(thread.id as never);
      } else {
        usePinnedThreadsStore.getState().pinThread(thread.id as never);
      }
      setPersistedPinnedThreadIds(usePinnedThreadsStore.getState().pinnedThreadIds);
    } else if (activeThreadId === thread.id) {
      const fallbackThreadId = getFallbackThreadIdAfterDelete({
        threads: data?.threads ?? [],
        deletedThreadId: thread.id,
        sortOrder: threadSortOrder,
      });
      navigate(fallbackThreadId ? `/thread/${fallbackThreadId}` : "/");
    }
  }

  async function toggleProjectPinned(project: {
    readonly id: string;
    readonly isPinned?: boolean;
  }) {
    "background only";
    const isPinned = project.isPinned === true || persistedPinnedProjectIds.includes(project.id);
    await ensureNativeApi().orchestration.dispatchCommand({
      type: "project.meta.update",
      commandId: `lynx-command-${Date.now()}-${Math.random().toString(16).slice(2)}` as never,
      projectId: project.id as never,
      isPinned: !isPinned,
    });
    const { usePinnedProjectsStore } = await import(
      /* webpackMode: "eager" */ "@synara-web/pinnedProjectsStore"
    );
    if (isPinned) {
      usePinnedProjectsStore.getState().unpinProject(project.id as never);
    } else {
      usePinnedProjectsStore.getState().pinProject(project.id as never);
    }
    setPersistedPinnedProjectIds(usePinnedProjectsStore.getState().pinnedProjectIds);
  }

  async function openProjectContextMenu(
    project: {
      readonly id: string;
      readonly isPinned?: boolean;
      readonly spaceId?: SpaceId | null;
      readonly workspaceRoot: string;
    },
    position: { readonly x: number; readonly y: number },
    restoreFocus: () => void,
  ) {
    "background only";
    if (!project.workspaceRoot) return;
    setSpaceActionError(null);
    const isPinned = project.isPinned === true || persistedPinnedProjectIds.includes(project.id);
    const projectThreads = (data?.threads ?? []).filter(
      (thread) => thread.projectId === project.id,
    );
    const archivePlan = deriveProjectThreadArchivePlan(projectThreads);
    const projectRun = projectRunsByProjectId[project.id as ProjectId] ?? null;
    const detectedServer = projectRunServerByProjectId.get(project.id) ?? null;
    const projectRunUrl = detectedServer ? firstLocalServerUrl(detectedServer) : null;
    try {
      const { showContextMenu } = await import(
        /* webpackMode: "eager" */ "../../platform/contextMenu"
      );
      const action = await showContextMenu(
        buildProjectContextMenuItems({
          currentSpaceId: project.spaceId ?? null,
          isRunning: projectRun !== null,
          hasOpenServer: projectRunUrl !== null,
          hasArchivableThreads: archivePlan.archivableThreadIds.length > 0,
          hasAnyThreads: projectThreads.length > 0,
          isPinned,
          spaces: (data?.spaces ?? []).map((space) => ({
            id: space.id,
            label: space.name,
          })),
        }),
        position,
        { restoreFocus },
      );
      if (action === "open-in-finder") {
        await platformWindow.showInFolder(project.workspaceRoot);
      } else if (action === "open-in-kanban") {
        navigate(`/kanban/${encodeURIComponent(project.id)}`);
      } else if (action === "copy-path") {
        await clipboard.writeText(project.workspaceRoot);
      } else if (action === "toggle-pin") {
        await toggleProjectPinned(project);
      } else if (action === "rename") {
        setRenameProjectId(project.id as ProjectId);
      } else if (action === "start-dev") {
        const projectSummary = data?.projects.find((candidate) => candidate.id === project.id);
        if (!projectSummary) return;
        const saved = selectPrimaryProjectRunCommand({
          project: {
            cwd: projectSummary.workspaceRoot,
            scripts: [...projectSummary.scripts],
          },
        });
        setRunProjectState({
          command: saved?.command ?? "",
          cwd: saved?.cwd ?? projectSummary.workspaceRoot,
          loading: saved === null,
          projectId: projectSummary.id as ProjectId,
        });
        if (!saved) {
          void ensureNativeApi()
            .projects.discoverScripts({ cwd: projectSummary.workspaceRoot })
            .then((discovered) => {
              const target = selectPrimaryProjectRunCommand({
                project: {
                  cwd: projectSummary.workspaceRoot,
                  scripts: [...projectSummary.scripts],
                },
                discoveredTargets: discovered.targets,
              });
              setRunProjectState((current) =>
                current?.projectId === projectSummary.id
                  ? {
                      ...current,
                      command: target?.command ?? "",
                      cwd: target?.cwd ?? projectSummary.workspaceRoot,
                      loading: false,
                    }
                  : current,
              );
            })
            .catch(() => {
              setRunProjectState((current) =>
                current?.projectId === projectSummary.id ? { ...current, loading: false } : current,
              );
            });
        }
      } else if (action === "stop-dev") {
        const result = await ensureNativeApi().projects.stopDevServer({
          projectId: project.id as ProjectId,
        });
        if (!result.stopped) {
          setSpaceActionError("Unable to stop the dev server.");
        }
        // The registry follows the dev-server event stream; the detected list is asked again.
        await localServersQuery.refetch();
      } else if (action === "open-dev-server") {
        if (projectRunUrl) await platformWindow.openExternal(projectRunUrl);
      } else if (action === "new-space") {
        setEditingSpace(null);
        setProjectIdAfterSpaceCreate(project.id as ProjectId);
        setSpaceEditorMode("create");
      } else if (action === "archive-threads") {
        const confirmed = await import(/* webpackMode: "eager" */ "../../platform/dialogs").then(
          ({ dialogs }) =>
            dialogs.confirm(
              projectThreadArchiveConfirmation({
                projectName:
                  data?.projects.find((candidate) => candidate.id === project.id)?.title ??
                  "Project",
                archivableCount: archivePlan.archivableThreadIds.length,
                runningCount: archivePlan.runningCount,
              }),
            ),
        );
        if (!confirmed) return;
        const result = await archiveNativeProjectThreads({
          dispatch: ensureNativeApi().orchestration.dispatchCommand,
          threadIds:
            archivePlan.archivableThreadIds as readonly import("@synara/contracts").ThreadId[],
        });
        const resultMessage = projectThreadArchiveResultMessage({
          archivedCount: result.archivedCount,
          failureCount: result.failureCount,
          projectName:
            data?.projects.find((candidate) => candidate.id === project.id)?.title ?? "Project",
          runningCount: archivePlan.runningCount,
        });
        if (result.failureCount > 0 && resultMessage) {
          setSpaceActionError(resultMessage);
        }
        const archivedThreadIds = new Set(result.archivedThreadIds);
        if (activeThreadId && archivedThreadIds.has(activeThreadId as never)) {
          const fallbackThreadId = getFallbackThreadIdAfterDelete({
            threads: data?.threads ?? [],
            deletedThreadId: activeThreadId,
            deletedThreadIds: archivedThreadIds,
            sortOrder: threadSortOrder,
          });
          navigate(fallbackThreadId ? `/thread/${fallbackThreadId}` : "/");
        }
      } else if (action === "delete-threads" || action === "delete") {
        const removalThreads =
          action === "delete"
            ? [
                ...projectThreads,
                ...(data?.archivedThreads ?? []).filter(
                  (thread) => thread.projectId === project.id,
                ),
              ]
            : projectThreads;
        const projectName =
          data?.projects.find((candidate) => candidate.id === project.id)?.title ?? "Project";
        const confirmation =
          action === "delete"
            ? projectRemoveConfirmation({
                projectName,
                threadCount: removalThreads.length,
              })
            : projectThreadDeleteConfirmation({
                projectName,
                threadCount: projectThreads.length,
              });
        const confirmed = await import(/* webpackMode: "eager" */ "../../platform/dialogs").then(
          ({ dialogs }) => dialogs.confirm(confirmation),
        );
        if (!confirmed) return;
        const deleteInput = {
          threads: removalThreads,
          dispatch: ensureNativeApi().orchestration.dispatchCommand,
          closeTerminalHistory: async (threadId: ThreadId) => {
            await platformTerminal.close({ threadId, deleteHistory: true }).catch(() => undefined);
            await platformTerminal
              .close({
                threadId: dockTerminalThreadId(threadId),
                deleteHistory: true,
              })
              .catch(() => undefined);
          },
          cleanupThreadState: cleanupDeletedThreadState,
        } as const;
        const deletion =
          action === "delete"
            ? await removeNativeProject({
                ...deleteInput,
                projectId: project.id as ProjectId,
              })
            : {
                ...(await deleteNativeProjectThreads(deleteInput)),
                projectDeleted: false as const,
                projectDeleteError: null,
              };
        flushTerminalStatePersistence();
        if (action === "delete" && deletion.projectDeleted) {
          const { usePinnedProjectsStore } = await import(
            /* webpackMode: "eager" */ "@synara-web/pinnedProjectsStore"
          );
          usePinnedProjectsStore.getState().unpinProject(project.id as never);
          setPersistedPinnedProjectIds(usePinnedProjectsStore.getState().pinnedProjectIds);
        }
        const deletedIds = new Set(deletion.deletedThreadIds);
        if (activeThreadId && deletedIds.has(activeThreadId as never)) {
          const fallbackThreadId = getFallbackThreadIdAfterDelete({
            threads: data?.threads ?? [],
            deletedThreadId: activeThreadId,
            deletedThreadIds: deletedIds,
            sortOrder: threadSortOrder,
          });
          navigate(fallbackThreadId ? `/thread/${fallbackThreadId}` : "/");
        }
        if (deletion.failureCount > 0) {
          const noun = deletion.failureCount === 1 ? "thread" : "threads";
          setSpaceActionError(
            `Could not delete ${deletion.failureCount} ${noun} in "${projectName}".`,
          );
        } else if (action === "delete" && !deletion.projectDeleted) {
          setSpaceActionError(
            deletion.projectDeleteError instanceof Error
              ? deletion.projectDeleteError.message
              : `Could not remove "${projectName}".`,
          );
        }
      } else if (action === "move-to-void" || action?.startsWith("move-to-space:")) {
        const targetSpaceId =
          action === "move-to-void" ? null : (action.slice("move-to-space:".length) as SpaceId);
        const command = buildNativeProjectMoveCommand({
          currentSpaceId: project.spaceId ?? null,
          projectId: project.id as never,
          targetSpaceId,
        });
        if (!command) return;
        await ensureNativeApi().orchestration.dispatchCommand(command);
        setActiveSpaceId(targetSpaceId);
      }
    } catch (cause) {
      setSpaceActionError(cause instanceof Error ? cause.message : "Unable to update the project.");
    }
  }

  async function openSpaceContextMenu(
    space: OrchestrationSpaceShell,
    position: { readonly x: number; readonly y: number },
    restoreFocus: () => void,
  ) {
    "background only";
    setSpaceActionError(null);
    try {
      const { showContextMenu } = await import(
        /* webpackMode: "eager" */ "../../platform/contextMenu"
      );
      const action = await showContextMenu(buildSpaceContextMenuItems(), position, {
        restoreFocus,
      });
      if (action === "edit") {
        setEditingSpace(space);
        setSpaceEditorMode("edit");
        return;
      }
      if (action !== "delete") return;
      const projectCount = (data?.projects ?? []).filter(
        (project) => project.kind === "project" && project.spaceId === space.id,
      ).length;
      const confirmed = await import(/* webpackMode: "eager" */ "../../platform/dialogs").then(
        ({ dialogs }) => dialogs.confirm(nativeSpaceDeleteConfirmation(space.name, projectCount)),
      );
      if (!confirmed) return;
      await ensureNativeApi().orchestration.dispatchCommand(
        buildNativeSpaceDeleteCommand(space.id),
      );
      if (activeSpaceId === space.id) {
        setActiveSpaceId(null);
        navigate("/");
      }
    } catch (cause) {
      setSpaceActionError(cause instanceof Error ? cause.message : "Unable to update the space.");
    }
  }

  async function saveSpaceEdit(value: { readonly name: string; readonly icon: SpaceIconName }) {
    "background only";
    if (spaceEditorMode === "create") {
      const spaceId = newSpaceId();
      const pendingProject = projectIdAfterSpaceCreate
        ? (data?.projects.find((project) => project.id === projectIdAfterSpaceCreate) ?? null)
        : null;
      const result = await createNativeSpaceWithOptionalProjectMove({
        createCommand: buildNativeSpaceCreateCommand({
          icon: value.icon,
          name: value.name,
          spaceId,
        }) as Extract<
          import("@synara/contracts").ClientOrchestrationCommand,
          { type: "space.create" }
        >,
        dispatch: ensureNativeApi().orchestration.dispatchCommand,
        projectId: projectIdAfterSpaceCreate,
        projectSpaceId: pendingProject?.spaceId ?? null,
      });
      if (projectIdAfterSpaceCreate) {
        if (result.moveError) {
          setSpaceActionError(
            `${value.name.trim()} was created, but the project was not moved. ${
              result.moveError instanceof Error
                ? result.moveError.message
                : "Try moving the project again."
            }`,
          );
          return;
        }
        setActiveSpaceId(spaceId);
        navigate("/");
        return;
      }
      setActiveSpaceId(spaceId);
      navigate("/");
      setSpaceProjectPickerTarget({ id: spaceId, name: value.name.trim(), icon: value.icon });
      return;
    }
    if (!editingSpace) return;
    const command = buildNativeSpaceUpdateCommand({
      currentIcon: editingSpace.icon,
      currentName: editingSpace.name,
      nextIcon: value.icon,
      nextName: value.name,
      spaceId: editingSpace.id,
    });
    if (!command) return;
    await ensureNativeApi().orchestration.dispatchCommand(command);
  }

  async function assignProjectsToSpace(projectIds: readonly ProjectId[]) {
    "background only";
    if (!spaceProjectPickerTarget) return [];
    const failedProjectIds = await assignNativeProjectsToSpace({
      dispatch: ensureNativeApi().orchestration.dispatchCommand,
      getSnapshot: ensureNativeApi().orchestration.getShellSnapshot,
      projectIds,
      spaceId: spaceProjectPickerTarget.id,
    });
    return failedProjectIds;
  }

  async function startProjectDevServer(command: string) {
    "background only";
    if (!runProjectState || !data) return;
    const project = data.projects.find((candidate) => candidate.id === runProjectState.projectId);
    if (!project) throw new Error("Project is no longer available.");
    const nextScripts = upsertProjectRunCommandScripts({
      scripts: [...project.scripts],
      command,
    });
    if (nextScripts) {
      await ensureNativeApi()
        .orchestration.dispatchCommand({
          type: "project.meta.update",
          commandId: `lynx-project-run-script-${Date.now()}-${Math.random()
            .toString(16)
            .slice(2)}` as never,
          projectId: project.id as ProjectId,
          scripts: nextScripts,
        })
        .catch(() => undefined);
    }
    // The started run reaches the registry store through the dev-server event stream.
    await ensureNativeApi().projects.runDevServer({
      projectId: project.id as ProjectId,
      command,
      cwd: runProjectState.cwd,
      env: projectScriptRuntimeEnv({
        project: { cwd: project.workspaceRoot },
        worktreePath: null,
      }),
    });
  }

  function threadHoverActions(thread: ThreadSummary) {
    const isPinned = thread.isPinned === true || persistedPinnedThreadIds.includes(thread.id);
    return (
      <>
        <SidebarHoverAction
          label={isPinned ? "Unpin thread" : "Pin thread"}
          onActivate={() => void performThreadAction(thread, "", "toggle-pin")}
        >
          <svg
            className="AppSidebarHoverActionIcon"
            content={colorizeLynxSvg(pinSvg, sidebarSecondaryIconColor)}
          />
        </SidebarHoverAction>
        {!thread.live ? (
          <SidebarHoverAction
            label="Archive thread"
            onActivate={() => void performThreadAction(thread, "", "archive")}
          >
            <ArchiveIcon
              className="AppSidebarHoverActionIcon"
              color={sidebarSecondaryIconColor}
              size={13}
            />
          </SidebarHoverAction>
        ) : null}
      </>
    );
  }

  function threadHoverCard(thread: ThreadSummary) {
    const project = sections.projectGroups.find((group) => group.id === thread.projectId) ?? null;
    const metadata = resolveThreadHoverCardMetadata({
      thread: {
        envMode: thread.envMode ?? "local",
        branch: thread.branch ?? null,
        worktreePath: thread.worktreePath ?? null,
        associatedWorktreePath: thread.associatedWorktreePath ?? null,
        associatedWorktreeBranch: thread.associatedWorktreeBranch ?? null,
      },
      project: project
        ? {
            // Sidebar project groups are always real projects (chats and studio are separate sections).
            kind: "project" as const,
            cwd: project.workspaceRoot,
            folderName: project.workspaceRoot.split(/[\\/]/).filter(Boolean).at(-1) ?? "",
            name: project.title,
          }
        : null,
    });
    return (
      <SidebarThreadHoverCard
        branch={metadata.branch}
        projectName={metadata.projectName}
        sourceProjectName={metadata.sourceProjectName}
        thread={thread}
        worktreeName={metadata.worktreeName}
      />
    );
  }

  async function createProjectTerminalThread(projectId: string) {
    "background only";
    const project = data?.projects.find((candidate) => candidate.id === projectId);
    if (!project) return;
    const threadId = newThreadId();
    const modelSelection =
      project.defaultModelSelection ??
      defaultModelSelectionForProvider(initialSortSettings.defaultProvider);
    await ensureNativeApi().orchestration.dispatchCommand({
      type: "thread.create",
      commandId: newCommandId(),
      threadId,
      projectId: project.id as ProjectId,
      title: "New terminal",
      modelSelection,
      runtimeMode: "full-access",
      interactionMode: "default",
      envMode: initialSortSettings.defaultThreadEnvMode,
      branch: null,
      worktreePath: null,
      createdAt: new Date().toISOString(),
    });
    useTerminalStateStore.getState().openTerminalThreadPage(threadId, { terminalOnly: true });
    navigate(`/thread/${threadId}`);
  }

  useEffect(() => {
    "background only";
    let active = true;
    void readPersistedSidebarListState()
      .then((value) => {
        if (!active) return;
        setChatsExpanded(value.expanded);
        setChatExtraPages(value.chatExtraPages);
        setProjectExtraPagesByCwd(value.projectExtraPagesByCwd);
        setExpandedProjectCwds(
          value.expandedProjectCwds.length > 0 ? new Set(value.expandedProjectCwds) : null,
        );
        setPersistedPinnedThreadIds(value.pinnedThreadIds);
        setPersistedPinnedProjectIds(value.pinnedProjectIds);
      })
      .catch(() => {
        // The initialized Sidebar defaults remain usable when persistence is
        // unavailable.
      });
    return () => {
      active = false;
    };
  }, []);
  const chatRows = useMemo(
    () =>
      deriveSidebarChatRows({
        threads: primarySidebarSurface === "studio" ? sections.studioThreads : sections.chatThreads,
        expanded: chatsExpanded,
        activeThreadId: activeThreadId ?? undefined,
        requestedExtraPages: chatExtraPages,
        previewLimit: SIDEBAR_THREAD_PREVIEW_LIMIT,
        previewPageSize: SIDEBAR_THREAD_PREVIEW_PAGE_SIZE,
      }),
    [
      activeThreadId,
      chatExtraPages,
      chatsExpanded,
      primarySidebarSurface,
      sections.chatThreads,
      sections.studioThreads,
    ],
  );
  const projectRowsById = useMemo(() => {
    const sortedThreadsByProjectId = new Map(
      sections.projectGroups.map((group) => [group.id, group.threads] as const),
    );
    return deriveSidebarProjectRows({
      projects: sections.projectGroups.map((group) => {
        const key = normalizeSidebarProjectThreadListCwd(group.workspaceRoot);
        return {
          id: group.id,
          cwd: group.workspaceRoot,
          expanded: expandedProjectCwds === null || expandedProjectCwds.has(key),
        };
      }),
      sortedThreadsByProjectId,
      pinnedThreadIds: [],
      filterPinnedThreads: (threads) => threads,
      resolveThreadStatus: (thread) =>
        thread.status ??
        resolveSidebarStatusPresentation({
          working: thread.live,
          connecting: thread.sessionStatus === "connecting",
        }),
      resolveProjectStatus: resolveProjectStatusIndicator,
      threadListExtraPagesByProjectCwd: new Map(Object.entries(projectExtraPagesByCwd)),
      normalizeProjectCwd: normalizeSidebarProjectThreadListCwd,
      activeThreadId: activeThreadId ?? undefined,
      previewLimit: SIDEBAR_THREAD_PREVIEW_LIMIT,
      previewPageSize: SIDEBAR_THREAD_PREVIEW_PAGE_SIZE,
    });
  }, [activeThreadId, expandedProjectCwds, projectExtraPagesByCwd, sections.projectGroups]);
  useEffect(() => {
    if (expandedProjectCwds === null) return;
    setProjectExtraPagesByCwd((current) => {
      const currentMap = new Map(Object.entries(current));
      const nextMap = pruneProjectThreadListPagingForCollapsedProjects({
        threadListExtraPagesByProjectCwd: currentMap,
        projects: sections.projectGroups.map((project) => ({
          cwd: project.workspaceRoot,
          expanded: expandedProjectCwds.has(
            normalizeSidebarProjectThreadListCwd(project.workspaceRoot),
          ),
        })),
        normalizeProjectCwd: normalizeSidebarProjectThreadListCwd,
      });
      if (nextMap === currentMap) return current;
      const next = Object.fromEntries(nextMap);
      void persistSidebarListState({
        expanded: chatsExpanded,
        chatExtraPages,
        projectExtraPagesByCwd: next,
      });
      return next;
    });
  }, [chatExtraPages, chatsExpanded, expandedProjectCwds, sections.projectGroups]);
  const visibleThreadIds = useMemo(
    () =>
      collectVisibleSidebarThreadIds({
        pinnedThreadIds: sections.pinnedThreads.map((thread) => thread.id),
        projectVisibleThreadIds: sections.projectGroups.map(
          (group) =>
            projectRowsById.get(group.id)?.visibleEntries.map((entry) => entry.rowId) ?? [],
        ),
        trailingThreadIds: chatRows.visibleEntries.map((entry) => entry.rowId),
      }),
    [chatRows.visibleEntries, projectRowsById, sections.pinnedThreads, sections.projectGroups],
  );
  useEffect(() => {
    "background only";
    let active = true;
    let disposers: Array<() => void> = [];
    void import(/* webpackMode: "eager" */ "../../platform/bridge")
      .then(({ onGlobalEvent }) => {
        if (!active) return;
        disposers = [
          onGlobalEvent("shell:command", (command: string) => {
            if (command === "chat.new") {
              navigate("/");
              return;
            }
            if (command !== "chat.visible.previous" && command !== "chat.visible.next") {
              return;
            }
            const threadId = getNextVisibleSidebarThreadId({
              visibleThreadIds,
              activeThreadId: activeThreadId ?? undefined,
              direction: command === "chat.visible.previous" ? "backward" : "forward",
            });
            if (threadId) navigate(`/thread/${threadId}`);
          }),
        ];
      })
      .catch(() => {
        // Sidebar pointer/tap navigation remains available without shell
        // accelerators.
      });
    return () => {
      active = false;
      for (const dispose of disposers) dispose();
    };
  }, [activeThreadId, navigate, onOpenSearch, visibleThreadIds]);

  function setProjectExtraPages(projectCwd: string, extraPages: number) {
    const key = normalizeSidebarProjectThreadListCwd(projectCwd);
    setProjectExtraPagesByCwd((current) => {
      const next = { ...current };
      if (extraPages > 0) next[key] = extraPages;
      else delete next[key];
      void persistSidebarListState({
        expanded: chatsExpanded,
        chatExtraPages,
        projectExtraPagesByCwd: next,
      });
      return next;
    });
  }

  function persistProjectExpansion(next: ReadonlySet<string>) {
    void persistProjectDisclosureState(
      sections.projectGroups
        .filter((project) => project.workspaceRoot.length > 0)
        .map((project) => ({
          cwd: project.workspaceRoot,
          expanded: next.has(normalizeSidebarProjectThreadListCwd(project.workspaceRoot)),
        })),
    );
  }

  function toggleProject(projectCwd: string) {
    "background only";
    const projectKey = normalizeSidebarProjectThreadListCwd(projectCwd);
    setExpandedProjectCwds((current) => {
      const next =
        current === null
          ? new Set(
              sections.projectGroups
                .map((project) => normalizeSidebarProjectThreadListCwd(project.workspaceRoot))
                .filter(Boolean),
            )
          : new Set(current);
      if (next.has(projectKey)) next.delete(projectKey);
      else next.add(projectKey);
      persistProjectExpansion(next);
      return next;
    });
  }

  // Web handleToggleProjects: collapse every project except the focused one when
  // all are open, else open them all.
  const focusedProjectId =
    data?.threads.find((thread) => thread.id === activeThreadId)?.projectId ?? draftProjectId;
  const allProjectsExpanded =
    sections.projectGroups.length > 0 &&
    sections.projectGroups.every(
      (group) =>
        expandedProjectCwds === null ||
        expandedProjectCwds.has(normalizeSidebarProjectThreadListCwd(group.workspaceRoot)),
    );
  function toggleAllProjects() {
    "background only";
    const next = new Set(
      sections.projectGroups
        .filter((group) => !allProjectsExpanded || group.id === focusedProjectId)
        .map((group) => normalizeSidebarProjectThreadListCwd(group.workspaceRoot))
        .filter(Boolean),
    );
    setExpandedProjectCwds(next);
    persistProjectExpansion(next);
  }

  function applyChatListAction(action: SidebarChatListAction) {
    const next = resolveSidebarChatListTransition({
      expanded: chatsExpanded,
      requestedExtraPages: chatExtraPages,
      effectiveExtraPages: chatRows.effectiveExtraPages,
      action,
    });
    setChatsExpanded(next.expanded);
    setChatExtraPages(next.requestedExtraPages);
    void persistSidebarListState({
      expanded: next.expanded,
      chatExtraPages: next.requestedExtraPages,
      projectExtraPagesByCwd,
    });
  }

  function selectSpace(spaceId: import("@synara/contracts").SpaceId | null) {
    "background only";
    if (spaceId === activeSpaceId) return;
    if (activeThreadId) {
      const activeThread = data?.threads.find((thread) => thread.id === activeThreadId);
      const activeProject = activeThread
        ? data?.projects.find((project) => project.id === activeThread.projectId)
        : null;
      if (activeThread && activeProject?.kind === "project") {
        rememberSpaceThread(activeProject.spaceId ?? null, activeThread.id as never);
      }
    }
    setActiveSpaceId(spaceId);
    const targetThreads = (data?.threads ?? []).filter((thread) => {
      if (thread.archivedAt != null) return false;
      const project = data?.projects.find((candidate) => candidate.id === thread.projectId);
      return project?.kind === "project" && (project.spaceId ?? null) === spaceId;
    });
    const rememberedId = getLastSpaceThreadId(spaceId);
    const target =
      targetThreads.find((thread) => thread.id === rememberedId) ??
      sortThreadsForSidebar(targetThreads, threadSortOrder)[0] ??
      null;
    navigate(target ? `/thread/${target.id}` : "/");
  }

  return (
    <view className="AppSidebar">
      <SidebarSurfaceContent
        surfaceKey={primarySidebarSurface}
        picker={
          <SidebarSurfaceHeader
            views={resolveSidebarSurfacePickerViews(studioSectionVisible)}
            activeView={activePath === "/studio" ? "studio" : "threads"}
            onSelectView={(view) => {
              if (view === "studio") {
                navigate("/studio");
                return;
              }
              navigate("/");
            }}
            searchElementId={SEARCH_TRIGGER_ELEMENT_ID}
            searchOpen={searchOpen}
            onOpenSearch={() => onOpenSearch()}
            activity={
              primarySidebarSurface === "studio"
                ? undefined
                : {
                    active: activityViewEnabled,
                    showUnreadDot: hasUnreadActivity,
                    onToggle: () => onActivityViewEnabledChange?.(!activityViewEnabled),
                  }
            }
          />
        }
        navigation={
          // Upstream's rail owns the route destinations, so the panel keeps "New thread".
          <SidebarPrimaryNavigation
            items={[
              primarySidebarSurface === "studio"
                ? {
                    id: "New studio chat",
                    icon: (
                      <SidebarGlyph icon={LYNX_SIDEBAR_PRIMARY_ICONS.newThread} variant="leading" />
                    ),
                    label: "New studio chat",
                    onActivate: () => navigate("/studio"),
                  }
                : {
                    id: "New thread",
                    icon: (
                      <SidebarGlyph icon={LYNX_SIDEBAR_PRIMARY_ICONS.newThread} variant="leading" />
                    ),
                    label: "New thread",
                    shortcutParts: splitShortcutLabel(LYNX_PRIMARY_SHORTCUT_LABELS.newThread),
                    onActivate: openPrimaryNewThread,
                  },
            ]}
          />
        }
        body={
          activityViewEnabled && primarySidebarSurface !== "studio" ? (
            <SidebarActivityView
              threads={activityThreads}
              projects={data?.projects ?? []}
              activeThreadId={activeThreadId}
              pinnedThreadIdSet={pinnedThreadIdSet}
              settledOverrideByThreadId={settledOverrideByThreadId}
              threadsHydrated={!isPending}
              resolveThreadStatus={(threadId) =>
                data?.threads.find((thread) => thread.id === threadId)?.status ?? null
              }
              renderThreadHoverCard={(threadId) => {
                const thread = data?.threads.find((candidate) => candidate.id === threadId);
                return thread ? threadHoverCard(thread) : null;
              }}
              onOpenThread={(threadId) => navigate(`/thread/${threadId}`)}
              onSetThreadSettled={(threadId, settled) =>
                void setThreadSettled(threadId, settled).catch((cause: unknown) =>
                  setSpaceActionError(
                    cause instanceof Error
                      ? cause.message
                      : settled
                        ? "Unable to mark thread as done"
                        : "Unable to undo done",
                  ),
                )
              }
              onToggleThreadPinned={(threadId) => {
                const thread = data?.threads.find((candidate) => candidate.id === threadId);
                if (thread) void performThreadAction(thread, "", "toggle-pin");
              }}
              onArchiveThread={(threadId) => {
                const thread = data?.threads.find((candidate) => candidate.id === threadId);
                if (thread) void performThreadAction(thread, "", "archive");
              }}
              onMarkThreadRead={(threadId, completedAt) => {
                useStore.getState().markThreadVisited(threadId, completedAt);
              }}
              onThreadContextMenu={(threadId, position, restoreFocus) => {
                const thread = data?.threads.find((candidate) => candidate.id === threadId);
                if (!thread) return;
                void openThreadContextMenu(
                  thread,
                  sections.projectGroups.find((group) => group.id === thread.projectId)
                    ?.workspaceRoot ?? "",
                  position,
                  restoreFocus,
                );
              }}
              onCreateChat={openPrimaryNewThread}
              onAddProject={() => onOpenSearch("~/", ADD_PROJECT_TRIGGER_ELEMENT_ID)}
            />
          ) : (
            <>
              <>
                <SidebarPinnedSection
                  rows={sections.pinnedThreads}
                  renderRow={(thread) => {
                    const rowModel = resolveSidebarThreadRowModel({
                      threadId: thread.id,
                      parentThreadId: thread.parentThreadId,
                      sidechatSourceThreadId: thread.sidechatSourceThreadId,
                      activeThreadId,
                      topLevel: true,
                    });
                    return (
                      <SidebarNavigationRow
                        key={thread.id}
                        threadId={thread.id}
                        active={rowModel.isActive}
                        className={`AppSidebarThread AppSidebarPinnedThread${
                          rowModel.isActive ? " AppSidebarThread--active" : ""
                        }`}
                        actions={threadHoverActions(thread)}
                        hoverCard={threadHoverCard(thread)}
                        label={`Open ${thread.title}`}
                        onActivate={() => navigate(`/thread/${thread.id}`)}
                        onContextMenu={(position, restoreFocus) =>
                          void openThreadContextMenu(
                            thread,
                            sections.projectGroups.find((group) => group.id === thread.projectId)
                              ?.workspaceRoot ?? "",
                            position,
                            restoreFocus,
                          )
                        }
                      >
                        <SidebarThreadRowComposition
                          thread={thread}
                          provider={thread.provider}
                          handoffSourceProvider={thread.handoffSourceProvider}
                          isActive={rowModel.isActive}
                          variant="pinned"
                          subagentIndentPx={rowModel.subagentIndentPx}
                          pendingStatusColorClass={sidebarPendingApprovalColorClass(thread.status)}
                          suffix={<SidebarThreadTrailing thread={thread} />}
                        />
                      </SidebarNavigationRow>
                    );
                  }}
                />
                {primarySidebarSurface === "studio" ? (
                  <SidebarStudioSection
                    hydrated={!isPending}
                    rows={chatRows.visibleEntries}
                    renderRow={({ row: { thread, depth } }) => {
                      const rowModel = resolveSidebarThreadRowModel({
                        threadId: thread.id,
                        parentThreadId: thread.parentThreadId,
                        sidechatSourceThreadId: thread.sidechatSourceThreadId,
                        activeThreadId,
                        topLevel: true,
                      });
                      return (
                        <SidebarNavigationRow
                          key={thread.id}
                          className={`AppSidebarThread AppSidebarChatThread${
                            rowModel.isActive ? " AppSidebarThread--active" : ""
                          }`}
                          actions={threadHoverActions(thread)}
                          hoverCard={threadHoverCard(thread)}
                          label={`Open ${thread.title}`}
                          onActivate={() => navigate(`/thread/${thread.id}`)}
                          onContextMenu={(position, restoreFocus) =>
                            void openThreadContextMenu(
                              thread,
                              sections.projectGroups.find((group) => group.id === thread.projectId)
                                ?.workspaceRoot ?? "",
                              position,
                              restoreFocus,
                            )
                          }
                        >
                          <SidebarThreadRowComposition
                            thread={thread}
                            provider={thread.provider}
                            handoffSourceProvider={thread.handoffSourceProvider}
                            isActive={rowModel.isActive}
                            variant="standard"
                            subagentIndentPx={Math.max(rowModel.subagentIndentPx, depth * 10)}
                            pendingStatusColorClass={sidebarPendingApprovalColorClass(
                              thread.status,
                            )}
                            suffix={<SidebarThreadTrailing thread={thread} />}
                          />
                        </SidebarNavigationRow>
                      );
                    }}
                  />
                ) : (
                  <SidebarProjectsSection
                    prelude={
                      <SpaceSwitcherLynx
                        activeSpaceId={activeSpaceId}
                        activityBySpaceId={spaceActivityById}
                        spaces={data?.spaces ?? []}
                        onSelect={selectSpace}
                        onCreate={() => {
                          setEditingSpace(null);
                          setProjectIdAfterSpaceCreate(null);
                          setSpaceEditorMode("create");
                        }}
                        onContextMenu={(space, position, restoreFocus) =>
                          void openSpaceContextMenu(space, position, restoreFocus)
                        }
                      />
                    }
                    state={resolveSidebarProjectsSectionState({
                      loading: isPending,
                      error: Boolean(error) && data === undefined,
                      projectCount:
                        sections.projectGroups.length === 0 && activeSpace && hasProjectsElsewhere
                          ? 1
                          : sections.projectGroups.length,
                    })}
                    headerActions={
                      <>
                        {sections.projectGroups.length > 0 ? (
                          <SidebarListSectionHeaderToggleProjectsElement
                            allExpanded={allProjectsExpanded}
                            hasFocusedProject={focusedProjectId !== null}
                            onActivate={toggleAllProjects}
                          />
                        ) : null}
                        <SidebarListSectionHeaderMarkAllReadElement
                          disabled={unreadActivityThreads.length === 0}
                          onActivate={() =>
                            markActivityThreadsRead(unreadActivityThreads, (threadId, readAt) =>
                              useStore.getState().markThreadVisited(threadId, readAt),
                            )
                          }
                        />
                        <SidebarListSectionHeaderSortElement
                          projectSortOrder={projectSortOrder}
                          threadSortOrder={threadSortOrder}
                          onProjectSortOrderChange={(value) =>
                            persistSidebarSortOrders(value, threadSortOrder)
                          }
                          onThreadSortOrderChange={(value) =>
                            persistSidebarSortOrders(projectSortOrder, value)
                          }
                        />
                        <SidebarListSectionHeaderAddProjectElement
                          elementId={ADD_PROJECT_TRIGGER_ELEMENT_ID}
                          onActivate={() => onOpenSearch("~/", ADD_PROJECT_TRIGGER_ELEMENT_ID)}
                        />
                      </>
                    }
                    rows={sections.projectGroups}
                    afterList={
                      !isPending &&
                      !error &&
                      sections.projectGroups.length === 0 &&
                      activeSpace &&
                      hasProjectsElsewhere ? (
                        <view className="AppSidebarSpaceEmptyState">
                          <text className="AppSidebarSpaceEmptyTitle">
                            {activeSpace.name} is empty
                          </text>
                          <text className="AppSidebarSpaceEmptyDescription">
                            Move projects here, or right-click a project to file it.
                          </text>
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => setSpaceProjectPickerTarget(activeSpace)}
                          >
                            Move projects here
                          </Button>
                        </view>
                      ) : null
                    }
                    renderRow={(group) => {
                      const projectPagingKey = normalizeSidebarProjectThreadListCwd(
                        group.workspaceRoot,
                      );
                      const isExpanded =
                        expandedProjectCwds === null || expandedProjectCwds.has(projectPagingKey);
                      const projectRows = projectRowsById.get(group.id);
                      const visibleProjectThreadRows = projectRows?.visibleEntries ?? [];
                      const projectPinned =
                        group.isPinned === true || persistedPinnedProjectIds.includes(group.id);
                      const projectRun = projectRunsByProjectId[group.id as ProjectId] ?? null;
                      const projectRunServer = projectRunServerByProjectId.get(group.id) ?? null;
                      const collapsedProjectStatus = isExpanded
                        ? null
                        : (projectRows?.projectStatus ?? null);
                      return (
                        <SidebarProjectDisclosure
                          key={group.id}
                          expanded={isExpanded}
                          header={
                            <SidebarNavigationRow
                              className="AppSidebarProjectHeader"
                              projectId={group.id}
                              expanded={isExpanded}
                              hoverCard={
                                <SidebarProjectHoverCard
                                  chatCount={group.threads.length}
                                  isPinned={projectPinned}
                                  name={group.title}
                                  path={abbreviateHomePath(
                                    group.workspaceRoot,
                                    serverConfigQuery.data?.homeDir ?? null,
                                  )}
                                />
                              }
                              actions={
                                <>
                                  <SidebarHoverAction
                                    label={`Open code review for ${group.title}`}
                                    onActivate={() => navigate("/pull-requests")}
                                  >
                                    <PullRequestCompareIcon
                                      className="AppSidebarHoverActionIcon"
                                      color={sidebarSecondaryIconColor}
                                    />
                                  </SidebarHoverAction>
                                  <SidebarHoverAction
                                    label={`Create new terminal thread in ${group.title}`}
                                    onActivate={() => void createProjectTerminalThread(group.id)}
                                  >
                                    <svg
                                      className="AppSidebarHoverActionIcon"
                                      content={colorizeLynxSvg(
                                        terminalSvg,
                                        sidebarSecondaryIconColor,
                                      )}
                                    />
                                  </SidebarHoverAction>
                                  <SidebarHoverAction
                                    label={`Create new thread in ${group.title}`}
                                    onActivate={() =>
                                      navigate(`/new-thread/${encodeURIComponent(group.id)}`)
                                    }
                                  >
                                    <PlusIcon
                                      className="AppSidebarHoverActionIcon"
                                      color={sidebarSecondaryIconColor}
                                      size={13}
                                    />
                                  </SidebarHoverAction>
                                </>
                              }
                              label={`${isExpanded ? "Collapse" : "Expand"} ${group.title}`}
                              onActivate={() => toggleProject(group.workspaceRoot)}
                              onContextMenu={(position, restoreFocus) =>
                                void openProjectContextMenu(group, position, restoreFocus)
                              }
                            >
                              <ProjectPinAction
                                pinned={projectPinned}
                                projectName={group.title}
                                onActivate={() => void toggleProjectPinned(group)}
                              />
                              <SidebarProjectSummary
                                leadingClassName={
                                  projectPinned ? "AppSidebarProjectFolder--hidden" : undefined
                                }
                                leading={<ProjectFolderGlyph open={isExpanded} />}
                                name={group.title}
                              />
                              {projectRun || projectRunServer || collapsedProjectStatus ? (
                                <SidebarThreadTrailingCluster
                                  metaContent={
                                    projectRun || projectRunServer ? (
                                      <ProjectRunIndicatorDot />
                                    ) : null
                                  }
                                  status={sidebarTrailingClusterStatus(collapsedProjectStatus)}
                                />
                              ) : null}
                            </SidebarNavigationRow>
                          }
                          rows={visibleProjectThreadRows}
                          renderRow={({ thread, depth }) => {
                            const rowModel = resolveSidebarThreadRowModel({
                              threadId: thread.id,
                              parentThreadId: thread.parentThreadId,
                              sidechatSourceThreadId: thread.sidechatSourceThreadId,
                              activeThreadId,
                            });
                            return (
                              <SidebarNavigationRow
                                key={thread.id}
                                threadId={thread.id}
                                active={rowModel.isActive}
                                className={`AppSidebarThread${
                                  rowModel.isActive ? " AppSidebarThread--active" : ""
                                }`}
                                actions={threadHoverActions(thread)}
                                hoverCard={threadHoverCard(thread)}
                                label={`Open ${thread.title}`}
                                onActivate={() => navigate(`/thread/${thread.id}`)}
                                onContextMenu={(position, restoreFocus) =>
                                  void openThreadContextMenu(
                                    thread,
                                    group.workspaceRoot,
                                    position,
                                    restoreFocus,
                                  )
                                }
                              >
                                <SidebarThreadRowComposition
                                  thread={thread}
                                  provider={thread.provider}
                                  handoffSourceProvider={thread.handoffSourceProvider}
                                  isActive={rowModel.isActive}
                                  variant="standard"
                                  subagentIndentPx={Math.max(rowModel.subagentIndentPx, depth * 10)}
                                  pendingStatusColorClass={sidebarPendingApprovalColorClass(
                                    thread.status,
                                  )}
                                  suffix={<SidebarThreadTrailing thread={thread} />}
                                />
                              </SidebarNavigationRow>
                            );
                          }}
                          canShowMore={projectRows?.canShowMoreThreads ?? false}
                          canShowLess={projectRows?.canShowLessThreads ?? false}
                          onShowMore={() =>
                            setProjectExtraPages(
                              group.workspaceRoot,
                              (projectRows?.threadListExtraPages ?? 0) + 1,
                            )
                          }
                          onShowLess={() =>
                            setProjectExtraPages(
                              group.workspaceRoot,
                              Math.max(0, (projectRows?.threadListExtraPages ?? 0) - 1),
                            )
                          }
                        />
                      );
                    }}
                  />
                )}
              </>
            </>
          )
        }
        trailing={
          <SidebarChatsSection
            visible={
              chatsSectionVisible &&
              primarySidebarSurface === "threads" &&
              !activityViewEnabled &&
              !isPending &&
              !error
            }
            expanded={chatsExpanded}
            toolbar={
              <>
                <SidebarChatSortElement
                  threadSortOrder={threadSortOrder}
                  onThreadSortOrderChange={(value) =>
                    persistSidebarSortOrders(projectSortOrder, value)
                  }
                />
                <SidebarChatNewElement onActivate={() => navigate("/")} />
              </>
            }
            rows={chatRows.visibleEntries}
            canShowMore={chatRows.canShowMoreThreads}
            canShowLess={chatRows.canShowLessThreads}
            renderRow={({ row: { thread, depth } }) => {
              const rowModel = resolveSidebarThreadRowModel({
                threadId: thread.id,
                parentThreadId: thread.parentThreadId,
                sidechatSourceThreadId: thread.sidechatSourceThreadId,
                activeThreadId,
                topLevel: true,
              });
              return (
                <SidebarNavigationRow
                  key={thread.id}
                  threadId={thread.id}
                  active={rowModel.isActive}
                  className={`AppSidebarThread AppSidebarChatThread${
                    rowModel.isActive ? " AppSidebarThread--active" : ""
                  }`}
                  actions={threadHoverActions(thread)}
                  hoverCard={threadHoverCard(thread)}
                  label={`Open ${thread.title}`}
                  onActivate={() => navigate(`/thread/${thread.id}`)}
                  onContextMenu={(position, restoreFocus) =>
                    void openThreadContextMenu(
                      thread,
                      sections.projectGroups.find((group) => group.id === thread.projectId)
                        ?.workspaceRoot ?? "",
                      position,
                      restoreFocus,
                    )
                  }
                >
                  <SidebarThreadRowComposition
                    thread={thread}
                    provider={thread.provider}
                    handoffSourceProvider={thread.handoffSourceProvider}
                    isActive={rowModel.isActive}
                    variant="standard"
                    subagentIndentPx={Math.max(rowModel.subagentIndentPx, depth * 10)}
                    pendingStatusColorClass={sidebarPendingApprovalColorClass(thread.status)}
                    suffix={<SidebarThreadTrailing thread={thread} />}
                  />
                </SidebarNavigationRow>
              );
            }}
            onToggle={() => applyChatListAction("toggle")}
            onShowMore={() => applyChatListAction("show_more")}
            onShowLess={() => applyChatListAction("show_less")}
          />
        }
      />
      <SpaceEditorDialogLynx
        mode={spaceEditorMode ?? "edit"}
        open={spaceEditorMode !== null}
        space={editingSpace}
        existingNames={(data?.spaces ?? [])
          .filter((space) => space.id !== editingSpace?.id)
          .map((space) => space.name)}
        onOpenChange={(open) => {
          if (!open) {
            setEditingSpace(null);
            setProjectIdAfterSpaceCreate(null);
            setSpaceEditorMode(null);
          }
        }}
        onSave={saveSpaceEdit}
      />
      <SpaceProjectPickerDialogLynx
        activeSpaceId={activeSpaceId}
        open={spaceProjectPickerTarget !== null}
        projects={data?.projects ?? []}
        spaces={data?.spaces ?? []}
        targetSpace={spaceProjectPickerTarget}
        onOpenChange={(open) => {
          if (!open) setSpaceProjectPickerTarget(null);
        }}
        onSubmit={assignProjectsToSpace}
      />
      <ProjectRenameDialogLynx
        open={renameProjectId !== null}
        project={
          renameProjectId
            ? (data?.projects.find((project) => project.id === renameProjectId) ?? null)
            : null
        }
        onOpenChange={(open) => {
          if (!open) setRenameProjectId(null);
        }}
        onSave={(nextName) => {
          if (!renameProjectId) return;
          const { renameProjectLocally } = useStore.getState();
          renameProjectLocally(renameProjectId, nextName.length > 0 ? nextName : null);
        }}
      />
      <ThreadRenameDialogLynx
        open={renameThreadId !== null}
        thread={
          renameThreadId
            ? (data?.threads.find((thread) => thread.id === renameThreadId) ?? null)
            : null
        }
        onOpenChange={(open) => {
          if (!open) setRenameThreadId(null);
        }}
        onSave={async (title) => {
          "background only";
          if (!renameThreadId) return;
          await ensureNativeApi().orchestration.dispatchCommand({
            type: "thread.meta.update",
            commandId: `lynx-thread-rename-${Date.now()}-${Math.random()
              .toString(16)
              .slice(2)}` as never,
            threadId: renameThreadId as never,
            title,
          });
        }}
      />
      <ProjectRunDialogLynx
        open={runProjectState !== null}
        project={
          runProjectState
            ? (data?.projects.find((project) => project.id === runProjectState.projectId) ?? null)
            : null
        }
        initialCommand={runProjectState?.command ?? ""}
        loading={runProjectState?.loading ?? false}
        onOpenChange={(open) => {
          if (!open) setRunProjectState(null);
        }}
        onRun={startProjectDevServer}
      />
      {spaceActionError ? (
        <text
          className="AppSidebarSpaceActionError"
          accessibility-element
          accessibility-role="alert"
        >
          {spaceActionError}
        </text>
      ) : null}
    </view>
  );
}
