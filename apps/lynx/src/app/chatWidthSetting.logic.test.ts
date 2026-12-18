import { readFileSync } from "node:fs";

import { describe, expect, it } from "@rstest/core";
import { t } from "~/i18n";

import {
  CHAT_WIDTH_OPTIONS,
  readChatWidthSetting,
  resolveChatWidthVariables,
  writeChatWidthSetting,
} from "./chatWidthSetting.logic";

describe("Chat width setting", () => {
  it("defaults to standard and ignores values upstream does not know", () => {
    expect(readChatWidthSetting(null)).toBe("standard");
    expect(readChatWidthSetting('{"chatWidth":"huge"}')).toBe("standard");
    expect(readChatWidthSetting('{"chatWidth":"wide"}')).toBe("wide");
  });

  it("writes only its key and keeps every key it does not know", () => {
    const raw = JSON.stringify({ uiDensity: "compact", someFutureSetting: [1], chatWidth: "wide" });
    expect(JSON.parse(writeChatWidthSetting(raw, "full"))).toEqual({
      uiDensity: "compact",
      someFutureSetting: [1],
      chatWidth: "full",
    });
  });

  it("gives the root upstream's column width in pixels", () => {
    expect(resolveChatWidthVariables("standard")).toEqual({ "--app-chat-max-width": "736px" });
    expect(resolveChatWidthVariables("wide")).toEqual({ "--app-chat-max-width": "1152px" });
    expect(resolveChatWidthVariables("full")).toEqual({ "--app-chat-max-width": "100%" });
  });

  it("offers upstream's options and the column reads the variable", () => {
    const upstream = readFileSync(
      // Upstream split the settings route into one view per section in v1.5.4.
      new URL(
        "../../../web/src/components/settings/views/AppearanceSettingsView.tsx",
        import.meta.url,
      ),
      "utf8",
    );
    // Upstream labels them by message key (since v1.1.0); the English messages are ours.
    const labelKeys = { standard: "chat:standard", wide: "settings:wide", full: "settings:full" };
    for (const option of CHAT_WIDTH_OPTIONS) {
      const key = labelKeys[option.value];
      expect(upstream).toContain(`value: "${option.value}",\n    label: "${key}",`);
      expect(t(key)).toBe(option.label);
    }
    for (const file of [
      "../adapters/composer-column-frame-surface-elements.css",
      "../adapters/centered-empty-landing-elements.css",
      "./empty-thread-context-tray.css",
    ]) {
      expect(readFileSync(new URL(file, import.meta.url), "utf8")).toContain(
        "max-width: var(--app-chat-max-width, 736px);",
      );
    }
  });
});
