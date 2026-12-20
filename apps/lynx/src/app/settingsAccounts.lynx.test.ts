import { describe, expect, it } from "@rstest/core";
import {
  DEFAULT_SERVER_SETTINGS_VIEW as server,
  type ProviderInstanceConfigMap,
} from "@synara/contracts";
import {
  resolveNewChatDefault,
  buildProviderInstanceSettingsPatch,
  removeManageableProviderInstance,
  newChatDefaultInstanceIdFor,
} from "@synara-web/appSettings";
import { writeSettingsGeneralProjection } from "@synara-web/appSettingsStorageProjection.logic";
import {
  readGeneral,
  accountOptions,
  accountSettings,
  accountLaunchConfig,
} from "./settingsAccounts.lynx";

describe("Settings accounts", () => {
  const instance = "codex_work";
  const general = readGeneral(
    JSON.stringify({ defaultProvider: "codex", defaultProviderInstanceId: instance }),
  );
  const settings = accountSettings(
    {
      ...server,
      providerInstances: {
        [instance]: {
          driver: "codex",
          displayName: "Work",
          enabled: true,
          config: { homePath: "/fixture/work" },
        },
      } as ProviderInstanceConfigMap,
    },
    general,
  );
  it("keeps the account across General saves and respects project overrides", () => {
    expect(
      readGeneral(writeSettingsGeneralProjection(null, general)).defaultProviderInstanceId,
    ).toBe(instance);
    expect(accountOptions(settings)).toContainEqual({
      value: instance,
      label: "Codex · Work",
      provider: "codex",
    });
    const selected = resolveNewChatDefault(settings);
    expect(newChatDefaultInstanceIdFor(selected, "codex", null)).toBe(instance);
    expect(newChatDefaultInstanceIdFor(selected, "codex", "codex")).toBeNull();
  });
  it("omits disabled or removed accounts and never resolves dangling IDs", () => {
    for (const patch of [
      buildProviderInstanceSettingsPatch(settings, instance, { enabled: false }),
      removeManageableProviderInstance(settings, instance),
    ]) {
      const next = { ...settings, ...patch };
      expect(accountOptions(next).some((a) => a.value === instance)).toBe(false);
      expect(resolveNewChatDefault(next).defaultProviderInstanceId).toBeNull();
    }
  });
  it("keeps provider-specific launch options and excludes sign-in state", () => {
    const config = accountLaunchConfig("codex", {
      ...server,
      providers: {
        ...server.providers,
        codex: { ...server.providers.codex, homePath: "/private", binaryPath: "codex-cli" },
      },
    });
    expect(config).toEqual({ binaryPath: "codex-cli" });
    expect(readGeneral("invalid").defaultProviderInstanceId).toBe("");
  });
});
