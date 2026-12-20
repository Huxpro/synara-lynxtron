import { describe, expect, it } from "@rstest/core";

import {
  buildLynxAgentMentionItems,
  buildLynxSlashCommandItems,
  resolveLynxAgentMentionSelection,
  resolveLynxPathMentionSelection,
  resolveLynxSkillSelection,
  resolveLynxSlashCommandSelection,
  resolveLynxThreadMentionSelection,
} from "./composerCommandMenu.logic";
import { buildWorkspacePathComposerItems } from "@synara-web/components/chat/ComposerPathMentionItems";

const TRIGGER = {
  kind: "slash-command",
  query: "pl",
  rangeStart: 6,
  rangeEnd: 9,
} as const;

describe("Lynx composer command menu bridge", () => {
  it("reuses provider agent aliases for mention autocomplete and insertion", () => {
    const items = buildLynxAgentMentionItems("codex", "mini");
    expect(items[0]).toMatchObject({
      type: "agent",
      alias: "mini",
      label: "@mini",
    });
    expect(
      resolveLynxAgentMentionSelection({
        item: items[0]!,
        prompt: "@min",
        trigger: {
          kind: "mention",
          query: "min",
          rangeStart: 0,
          rangeEnd: 4,
        },
      }),
    ).toEqual({
      prompt: "@mini()",
      selectionStart: 6,
      selectionEnd: 6,
    });
  });

  it("offers only commands backed by real Lynx actions", () => {
    expect(buildLynxSlashCommandItems("").map((item) => item.id)).toEqual([
      "slash:clear",
      "slash:compact",
      "slash:model",
      "slash:plan",
      "slash:default",
      "slash:subagents",
      "slash:fast",
      "slash:rename",
    ]);
    expect(buildLynxSlashCommandItems("pl").map((item) => item.id)).toEqual(["slash:plan"]);
  });

  it("hides compact, fast and rename where the thread cannot use them", () => {
    expect(
      buildLynxSlashCommandItems("", { compact: false, fast: false, rename: false }).map(
        (item) => item.id,
      ),
    ).toEqual(["slash:clear", "slash:model", "slash:plan", "slash:default", "slash:subagents"]);
  });

  it("runs clear, compact, fast and model on selection with the command text removed", () => {
    for (const command of ["clear", "compact", "fast", "model"] as const) {
      const item = buildLynxSlashCommandItems(command).find(
        (entry) => entry.id === `slash:${command}`,
      );
      expect(
        resolveLynxSlashCommandSelection({
          item: item!,
          prompt: "hello /pl world",
          trigger: TRIGGER,
        }),
      ).toEqual({
        prompt: "hello  world",
        interactionMode: null,
        action: command,
        selectionStart: 6,
        selectionEnd: 6,
      });
    }
  });

  it("leaves /rename in the draft for the title", () => {
    const [rename] = buildLynxSlashCommandItems("rename");
    const transition = resolveLynxSlashCommandSelection({
      item: rename!,
      prompt: "/ren",
      trigger: { kind: "slash-command", query: "ren", rangeStart: 0, rangeEnd: 4 },
    });
    expect(transition).toMatchObject({ prompt: "/rename ", action: null, selectionStart: 8 });
  });

  it("clears the active trigger and requests the real interaction mode", () => {
    const [plan] = buildLynxSlashCommandItems("plan");
    expect(
      resolveLynxSlashCommandSelection({
        item: plan!,
        prompt: "hello /pl world",
        trigger: TRIGGER,
      }),
    ).toEqual({
      prompt: "hello  world",
      interactionMode: "plan",
      action: null,
      selectionStart: 6,
      selectionEnd: 6,
    });
  });

  it("uses the canonical subagent prompt instead of a fake menu-only token", () => {
    const [subagents] = buildLynxSlashCommandItems("sub");
    const transition = resolveLynxSlashCommandSelection({
      item: subagents!,
      prompt: "/sub",
      trigger: {
        kind: "slash-command",
        query: "sub",
        rangeStart: 0,
        rangeEnd: 4,
      },
    });
    expect(transition?.interactionMode).toBeNull();
    expect(transition?.prompt).toContain("Run subagents for different tasks.");
    expect(transition?.selectionStart).toBe(transition?.prompt.length);
    expect(transition?.selectionEnd).toBe(transition?.prompt.length);
  });

  it("atomically replaces a thread trigger and returns its structured reference", () => {
    expect(
      resolveLynxThreadMentionSelection({
        item: {
          id: "thread:thread-2",
          type: "thread",
          threadId: "thread-2",
          provider: "codex",
          mention: {
            name: "Release prep",
            path: "thread://thread-2",
          },
          label: "Release prep",
          description: "Synara",
        },
        prompt: "Compare @rel next",
        trigger: {
          kind: "mention",
          query: "rel",
          rangeStart: 8,
          rangeEnd: 12,
        },
      }),
    ).toEqual({
      mention: {
        name: "Release prep",
        path: "thread://thread-2",
      },
      prompt: 'Compare @\"Release prep\" next',
      selectionStart: 24,
      selectionEnd: 24,
    });
  });

  it("replaces an @ trigger with the workspace path token, as the web composer does", () => {
    const [item] = buildWorkspacePathComposerItems([
      { path: "src/math.ts", kind: "file", parentPath: "src" },
    ]);
    expect(item).toMatchObject({ label: "math.ts", description: "src" });
    expect(
      resolveLynxPathMentionSelection({
        item: item!,
        prompt: "Check @math now",
        trigger: { kind: "mention", query: "math", rangeStart: 6, rangeEnd: 11 },
      }),
    ).toEqual({ prompt: "Check @src/math.ts now", selectionStart: 19, selectionEnd: 19 });
    expect(
      resolveLynxPathMentionSelection({
        item: item!,
        prompt: "/pl",
        trigger: TRIGGER,
      }),
    ).toBeNull();
  });

  it("inserts the canonical provider skill token and returns its reference", () => {
    expect(
      resolveLynxSkillSelection({
        item: {
          id: "skill:/workspace/.codex/skills/review/SKILL.md",
          type: "skill",
          skill: {
            name: "review",
            description: "Review the current change",
            path: "/workspace/.codex/skills/review/SKILL.md",
            scope: "codex",
            enabled: true,
          },
          label: "review",
          description: "Review the current change",
        },
        prompt: "Use $rev next",
        provider: "codex",
        trigger: {
          kind: "skill",
          query: "rev",
          rangeStart: 4,
          rangeEnd: 8,
        },
      }),
    ).toEqual({
      prompt: "Use /review next",
      selectionStart: 12,
      selectionEnd: 12,
      skill: {
        name: "review",
        path: "/workspace/.codex/skills/review/SKILL.md",
      },
    });
  });

  it("selects provider skills from the shared slash-command lane", () => {
    expect(
      resolveLynxSkillSelection({
        item: {
          id: "skill:/workspace/.codex/skills/polish/SKILL.md",
          type: "skill",
          skill: {
            name: "polish",
            description: "Polish the current change",
            path: "/workspace/.codex/skills/polish/SKILL.md",
            scope: "codex",
            enabled: true,
          },
          label: "polish",
          description: "Polish the current change",
        },
        prompt: "/pol",
        provider: "codex",
        trigger: {
          kind: "slash-command",
          query: "pol",
          rangeStart: 0,
          rangeEnd: 4,
        },
      }),
    ).toEqual({
      prompt: "/polish ",
      selectionStart: 8,
      selectionEnd: 8,
      skill: {
        name: "polish",
        path: "/workspace/.codex/skills/polish/SKILL.md",
      },
    });
  });
});
