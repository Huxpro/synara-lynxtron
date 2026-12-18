import { readFileSync } from "node:fs";

import { describe, expect, it } from "@rstest/core";

import { LYNX_UI_MESSAGES, getFormatLocale, i18n, t, useTranslation } from "./i18n.lynx";
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("Lynx UI message runtime", () => {
  it("reads upstream's English catalog", () => {
    expect(Object.keys(LYNX_UI_MESSAGES).sort()).toEqual([
      "automation",
      "chat",
      "common",
      "computer",
      "git",
      "mates",
      "matesEditor",
      "onboarding",
      "settings",
      "workspace",
    ]);
  });

  it("turns a catalog key into its message and leaves any other string alone", () => {
    expect(t("settings:personal")).toBe("Personal");
    expect(t("Personal")).toBe("Personal");
    expect(t("Note: nothing to do")).toBe("Note: nothing to do");
    expect(t("feat:scope")).toBe("feat:scope");
    expect(t("")).toBe("");
  });

  it("interpolates named values and drops a missing one, as i18next does", () => {
    expect(t("workspace:inThisThread", { value0: "Claude" })).toBe(
      LYNX_UI_MESSAGES.workspace!.inThisThread!.replace("{{value0}}", "Claude"),
    );
    expect(t("workspace:archiveWorktreeKeptDescription", { name: "feature-x" })).toBe(
      "feature-x could not be removed safely. Check its task, Git status, or connection.",
    );
    expect(t("workspace:archiveWorktreeKeptDescription")).toBe(
      " could not be removed safely. Check its task, Git status, or connection.",
    );
  });

  it("selects the English plural form by count", () => {
    expect(t("common:countUnitTask", { count: 1 })).toBe("task");
    expect(t("common:countUnitTask", { count: 0 })).toBe("tasks");
    expect(t("common:countUnitTask", { count: 3 })).toBe("tasks");
    expect(t("chat:pastedTextLines", { count: 2, formattedCount: "2" })).toBe(
      LYNX_UI_MESSAGES.chat!.pastedTextLines_other!.replace("{{formattedCount}}", "2"),
    );
  });

  it("falls back as i18next does for a key the catalog lacks", () => {
    expect(t("settings:noSuchMessage")).toBe("noSuchMessage");
    expect(t("settings:noSuchMessage", { defaultValue: "settings:noSuchMessage" })).toBe(
      "settings:noSuchMessage",
    );
  });

  it("is English, with one stable translation value", () => {
    expect(useTranslation()).toBe(useTranslation());
    expect(useTranslation().t).toBe(t);
    expect(getFormatLocale()).toBe("en");
    expect(i18n.language).toBe("en");
  });

  it("loads without Intl, as on the Lynx main thread", () => {
    const strip = (code: string) => code.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    const port = strip(read("./i18n.lynx.ts"));
    expect(port).not.toContain("Intl");
    expect(port).not.toContain("i18next");
    // The two shared modules it imports must stay loadable there too.
    for (const shared of ["uiLocale.ts", "uiLocalizationResources.ts"]) {
      expect(strip(read(`../../../../packages/shared/src/${shared}`))).not.toContain("Intl");
    }
  });
});
