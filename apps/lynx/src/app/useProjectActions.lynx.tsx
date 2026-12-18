import { useState, type ReactNode } from "@lynx-js/react";
import type { KeybindingRule, ProjectScript } from "@synara/contracts";
import {
  decodeProjectScriptKeybindingRule,
  keybindingValueForCommand,
} from "@synara-web/lib/projectScriptKeybindings";
import { commandForProjectScript, nextProjectScriptId } from "@synara-web/projectScripts";
import { DEFAULT_THREAD_TERMINAL_ID } from "@synara-web/types";
import { projectScriptRuntimeEnv } from "@synara/shared/projectScripts";

import { ensureNativeApi } from "~/nativeApi";
import {
  addProjectAction,
  deleteProjectAction,
  updateProjectAction,
} from "../logic/projectActionScripts";
import { platformTerminal } from "../platform/terminal";
import { ProjectActionEditor, type ProjectActionEditorValue } from "./ProjectActionEditor.lynx";

export interface ProjectActionsProject {
  readonly id: string;
  readonly cwd: string;
  readonly scripts: readonly ProjectScript[];
}

export interface ProjectActionsThread {
  readonly id: string;
  readonly worktreePath: string | null;
}

export interface ProjectActions {
  readonly busy: boolean;
  /** Set while the editor is closed; the editor shows its own errors. */
  readonly error: string | null;
  readonly editor: ReactNode;
  readonly openAdd: () => void;
  readonly openEdit: (script: ProjectScript) => void;
  readonly run: (script: ProjectScript) => void;
}

/**
 * Drops every binding of one project-script command. Upstream's `reset` edit
 * restores the shipped bindings, which for a project-script command (none
 * shipped) leaves it unassigned.
 */
function resetProjectScriptKeybinding(scriptId: string) {
  "background only";
  return ensureNativeApi().server.editKeybindings({
    edits: [{ type: "reset", command: commandForProjectScript(scriptId) }],
  });
}

function commandId(prefix: string): never {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}` as never;
}

export function useProjectActions(input: {
  readonly project: ProjectActionsProject | null;
  readonly thread: ProjectActionsThread | null | undefined;
  readonly onOpenTerminal: () => void;
}): ProjectActions {
  const { project, thread } = input;
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingScript, setEditingScript] = useState<ProjectScript | null>(null);
  const [editingKeybinding, setEditingKeybinding] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(script: ProjectScript) {
    "background only";
    if (!thread || !project || busy) return;
    setBusy(true);
    setError(null);
    input.onOpenTerminal();
    try {
      await platformTerminal.open({
        threadId: thread.id as never,
        terminalId: DEFAULT_THREAD_TERMINAL_ID,
        cwd: thread.worktreePath ?? project.cwd,
        env: projectScriptRuntimeEnv({
          project,
          worktreePath: thread.worktreePath,
        }),
        cols: 120,
        rows: 30,
      });
      await platformTerminal.write({
        threadId: thread.id as never,
        terminalId: DEFAULT_THREAD_TERMINAL_ID,
        data: `${script.command}\r`,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : `Failed to run ${script.name}.`);
    } finally {
      setBusy(false);
    }
  }

  function openAdd() {
    setError(null);
    setEditingScript(null);
    setEditingKeybinding(null);
    setDialogOpen(true);
  }

  async function openEdit(script: ProjectScript) {
    "background only";
    setError(null);
    setEditingScript(script);
    setEditingKeybinding(null);
    setDialogOpen(true);
    const config = await ensureNativeApi()
      .server.getConfig()
      .catch(() => null);
    setEditingKeybinding(
      config
        ? keybindingValueForCommand(config.keybindings, commandForProjectScript(script.id))
        : null,
    );
  }

  async function save(value: ProjectActionEditorValue) {
    "background only";
    if (!project || busy) return;
    setBusy(true);
    setError(null);
    try {
      const scriptId =
        editingScript?.id ??
        nextProjectScriptId(
          value.name,
          project.scripts.map((script) => script.id),
        );
      const scripts = editingScript
        ? updateProjectAction(project.scripts, scriptId, value)
        : addProjectAction(project.scripts, scriptId, value);
      await ensureNativeApi().orchestration.dispatchCommand({
        type: "project.meta.update",
        commandId: commandId("lynx-project-action"),
        projectId: project.id as never,
        scripts,
      });
      const keybindingRule = decodeProjectScriptKeybindingRule({
        keybinding: value.keybinding,
        command: commandForProjectScript(scriptId),
      });
      if (keybindingRule) {
        await ensureNativeApi().server.upsertKeybinding({
          rule: keybindingRule as KeybindingRule,
        });
      } else {
        await resetProjectScriptKeybinding(scriptId);
      }
      setDialogOpen(false);
      setEditingScript(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not add project action.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    "background only";
    if (!project || !editingScript || busy) return;
    setBusy(true);
    setError(null);
    try {
      await ensureNativeApi().orchestration.dispatchCommand({
        type: "project.meta.update",
        commandId: commandId("lynx-project-action-delete"),
        projectId: project.id as never,
        scripts: deleteProjectAction(project.scripts, editingScript.id),
      });
      await resetProjectScriptKeybinding(editingScript.id);
      setDialogOpen(false);
      setEditingScript(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete project action.");
    } finally {
      setBusy(false);
    }
  }

  const editor = (
    <ProjectActionEditor
      key={`${editingScript?.id ?? "new"}-${dialogOpen ? "open" : "closed"}-${editingKeybinding ?? ""}`}
      busy={busy}
      error={error}
      initialValue={
        editingScript
          ? {
              command: editingScript.command,
              icon: editingScript.icon,
              keybinding: editingKeybinding,
              name: editingScript.name,
              runOnWorktreeCreate: editingScript.runOnWorktreeCreate,
            }
          : undefined
      }
      open={dialogOpen}
      onOpenChange={(open) => {
        setDialogOpen(open);
        if (!open) setEditingScript(null);
      }}
      onDelete={editingScript ? remove : undefined}
      onSave={save}
    />
  );

  return {
    busy,
    error: dialogOpen ? null : error,
    editor,
    openAdd,
    openEdit: (script) => void openEdit(script),
    run: (script) => void run(script),
  };
}
