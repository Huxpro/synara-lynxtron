import { readFileSync } from "node:fs";

import { describe, expect, it } from "@rstest/core";

import { LYNX_UI_MESSAGES, getFormatLocale, i18n, t, useTranslation } from "./i18n.lynx";
import {
  AVAILABLE_LANGUAGE_PREFERENCES,
  normalizeLanguagePreference,
  readLanguagePreference,
  resolveLanguagePreference,
  resolveLocale,
} from "./i18nLocale.lynx";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("Lynx UI message runtime", () => {
  it("reads every namespace of upstream's English catalog", () => {
    const resources = read("../../../../packages/shared/src/uiLocalizationResources.ts");
    const english = /en: \{([\s\S]*?)\}/.exec(resources)?.[1] ?? "";
    const namespaces = Array.from(english.matchAll(/(\w+): \w+,/g), ([, name]) => name).sort();
    expect(namespaces.length).toBeGreaterThan(0);
    expect(Object.keys(LYNX_UI_MESSAGES).sort()).toEqual(namespaces);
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
    expect(resolveLocale("zh-CN", ["zh-CN"])).toBe("en");
  });

  it("keeps the stored preference's shape and shows unavailable ones as System", () => {
    expect(normalizeLanguagePreference("zh-CN")).toBe("zh-CN");
    expect(normalizeLanguagePreference("klingon")).toBe("system");
    expect(resolveLanguagePreference("zh-CN")).toBe("system");
    expect(resolveLanguagePreference("en")).toBe("en");
    expect(AVAILABLE_LANGUAGE_PREFERENCES).toEqual(["system", "en"]);
    expect(readLanguagePreference({ getItem: () => JSON.stringify({ language: "es" }) })).toBe(
      "es",
    );
    expect(readLanguagePreference({ getItem: () => "not json" })).toBe("system");
  });

  it("loads without Intl, as on the Lynx main thread", () => {
    for (const file of ["./i18n.lynx.ts", "./i18nLocale.lynx.ts"]) {
      const code = read(file)
        .replace(/\/\/.*$/gm, "")
        .replace(/\/\*[\s\S]*?\*\//g, "");
      expect(code).not.toContain("Intl");
      expect(code).not.toContain("@synara/shared/uiLocale");
      expect(code).not.toContain("i18next");
    }
  });
});
