import { useProjectAgentSummaries } from "@synara-web/components/chat/project/useProjectAgentSummaries";
import { nativeProviderHandoffAvailable } from "./threadHandoff.lynx";
import { useState } from "@lynx-js/react";
import { useQuery } from "@tanstack/react-query";
import {
  serverConfigQueryOptions,
  serverSettingsQueryOptions,
} from "@synara-web/lib/serverReactQuery";
import type { ModelSelection, ProjectScript } from "@synara/contracts";
import type { ThreadHandoffTarget } from "@synara-web/lib/threadHandoff";
import type { ThreadHeaderActionState } from "../logic/threadHeaderActions";
import { newCommandId } from "@synara-web/lib/utils";
import { t } from "~/i18n";
import handoffSvg from "@synara-central-icons/arrow-left-right.svg?raw";

import { ensureNativeApi } from "~/nativeApi";
import { PlusIcon, SettingsIcon } from "../lib/icons.lynx";
import { colorizeLynxSvg } from "../lib/themedSvg.lynx";
import { useTheme } from "../adapters/useTheme.lynx";
import { Button } from "../components/ui/button";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "../components/ui/menu.lynx";
import { toastManager } from "../components/ui/toast.lynx";
import { useThreadHandoff } from "../generated/threadHandoff.generated";
import { OpenAIProviderIcon } from "../components/OpenAIProviderIcon.lynx";
import type { ThreadHeaderSummary } from "./queries";
import { withLeasedThreadDetail } from "./threadDetailLease.lynx";
import { resolveNativeThreadHandoffTargets } from "./threadHandoff.lynx";
import { useProjectActions } from "./useProjectActions.lynx";

import "./thread-header-actions.css";

interface HeaderProject {
  readonly id: string;
  readonly cwd: string;
  readonly defaultModelSelection: ModelSelection | null;
  readonly scripts: readonly ProjectScript[];
}

export function ProjectActionAddButton(props: {
  readonly compact: boolean;
  readonly disabled?: boolean;
  readonly onActivate: () => void;
}) {
  return (
    <Button
      className="ThreadHeaderTextAction"
      disabled={props.disabled}
      size="xs"
      variant="chrome-outline"
      aria-label="Add action"
      onClick={props.onActivate}
    >
      <PlusIcon className="ThreadHeaderTextActionIcon" size={16} />
    </Button>
  );
}

export function ThreadHeaderActions(props: {
  readonly actionState: Pick<ThreadHeaderActionState, "showHandoff" | "showProjectActions">;
  readonly onNavigateToThread: (threadId: string) => void;
  readonly onOpenTerminal: () => void;
  readonly project: HeaderProject | null;
  readonly thread: ThreadHeaderSummary | undefined;
  /** Kept for callers; Electron's header actions are icon-only at every width. */
  readonly compact: boolean;
}) {
  const { semanticIconColor } = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useProjectAgentSummaries();
  const thread = props.thread;
  const project = props.project;
  const projectActions = useProjectActions({
    project,
    thread,
    onOpenTerminal: props.onOpenTerminal,
  });
  // Upstream's config and settings queries; session sync invalidates both, so
  // the hand-off targets follow a provider being enabled, disabled or going down.
  const serverConfig = useQuery(serverConfigQueryOptions());
  const serverSettings = useQuery(serverSettingsQueryOptions());
  const handoffTargets = resolveNativeThreadHandoffTargets(thread, {
    providerSettings: serverSettings.data?.providers ?? null,
    providerStatuses: serverConfig.data?.providers ?? [],
  });
  const handoffAllowed = handoffTargets.length > 0;
  // Upstream's hook: `continueThreadHandoff` keeps the thread and switches who runs its
  // next turn; `createThreadHandoff` opens a new thread with the imported transcript.
  const { continueThreadHandoff, createThreadHandoff } = useThreadHandoff();

  async function handOff(target: ThreadHandoffTarget, destination: "this-thread" | "new-thread") {
    "background only";
    if (!thread || !project || busy || !handoffAllowed) return;
    setBusy(true);
    setError(null);
    try {
      // The hook takes the store's thread, as upstream's header passes `activeThread`, and
      // waits on it for a handoff in place. The header's thread is the routed one, which
      // the thread page already leases; holding a lease here as well keeps the wait fed if
      // the user leaves the thread before the target provider has started.
      const nextThreadId = await withLeasedThreadDetail(thread.id, async (storeThread) => {
        if (destination === "this-thread") {
          await continueThreadHandoff(storeThread, target.provider, target.instanceId);
          return null;
        }
        return createThreadHandoff(storeThread, target.provider, target.instanceId);
      });
      // The hook already routed there; this records it as the last opened thread.
      if (nextThreadId) props.onNavigateToThread(nextThreadId);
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
      // Lynx has no toast surface yet; the header's inline error line shows it.
      setError(`${title}: ${description}`);
    } finally {
      setBusy(false);
    }
  }

  // Upstream's rule: the header offers actions only once the project has some;
  // adding the first one lives in the Environment panel's Actions section.
  const showProjectActionMenu =
    props.actionState.showProjectActions && (project?.scripts.length ?? 0) > 0;

  return (
    <>
      {props.actionState.showHandoff && (!thread || nativeProviderHandoffAvailable(thread.id)) ? (
        <Menu>
          <MenuTrigger
            ariaLabel="Hand off thread"
            disabled={!project || busy || !handoffAllowed || handoffTargets.length === 0}
            render={
              <Button
                className="ThreadHeaderTextAction"
                disabled={!project || busy || !handoffAllowed || handoffTargets.length === 0}
                size="xs"
                variant="chrome"
              />
            }
          >
            <svg
              className="ThreadHeaderTextActionIcon"
              content={colorizeLynxSvg(handoffSvg, semanticIconColor("primary"))}
            />
          </MenuTrigger>
          <MenuPopup
            align="end"
            className="LxComposerPickerMenuPopup LxPickerMenuPopup ThreadHeaderActionMenu ThreadHeaderHandoffMenu"
            side="bottom"
            sideOffset={4}
          >
            <MenuGroup className="ThreadHeaderHandoffGroup--this-thread">
              <MenuGroupLabel>{t("chat:continueInThisThread")}</MenuGroupLabel>
              {handoffTargets.map((target) => (
                <MenuItem
                  key={target.instanceId}
                  onClick={() => void handOff(target, "this-thread")}
                >
                  <OpenAIProviderIcon provider={target.provider} />
                  <text className="ThreadHeaderHandoffItemLabel">{target.label}</text>
                </MenuItem>
              ))}
            </MenuGroup>
            <MenuSeparator />
            <MenuGroup className="ThreadHeaderHandoffGroup--new-thread">
              <MenuGroupLabel>{t("chat:continueInANewThread")}</MenuGroupLabel>
              {handoffTargets.map((target) => (
                <MenuItem
                  key={target.instanceId}
                  onClick={() => void handOff(target, "new-thread")}
                >
                  <OpenAIProviderIcon provider={target.provider} />
                  <text className="ThreadHeaderHandoffItemLabel">{target.label}</text>
                </MenuItem>
              ))}
            </MenuGroup>
          </MenuPopup>
        </Menu>
      ) : null}
      {showProjectActionMenu ? (
        <Menu>
          <MenuTrigger
            ariaLabel="Add action"
            disabled={!project || projectActions.busy}
            render={
              <Button
                className="ThreadHeaderTextAction"
                disabled={!project || projectActions.busy}
                size="xs"
                variant="chrome-outline"
              />
            }
          >
            <PlusIcon className="ThreadHeaderTextActionIcon" size={16} />
          </MenuTrigger>
          <MenuPopup align="end" className="ThreadHeaderActionMenu" side="bottom" sideOffset={6}>
            {project?.scripts.map((script) => (
              <MenuItem
                key={script.id}
                onClick={() => projectActions.run(script)}
                trailing={
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={`Edit ${script.name}`}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      projectActions.openEdit(script);
                    }}
                  >
                    <SettingsIcon size={14} color="var(--color-icon-secondary)" />
                  </Button>
                }
              >
                <text>{script.name}</text>
              </MenuItem>
            ))}
            <MenuItem onClick={projectActions.openAdd}>
              <PlusIcon size={14} color="var(--color-icon-secondary)" />
              <text>Add action</text>
            </MenuItem>
          </MenuPopup>
        </Menu>
      ) : null}
      {props.actionState.showHandoff || showProjectActionMenu ? (
        <view className="ThreadHeaderActionDivider" />
      ) : null}
      {projectActions.editor}
      {(error ?? projectActions.error) ? (
        <text className="ThreadHeaderActionInlineError">{error ?? projectActions.error}</text>
      ) : null}
    </>
  );
}
