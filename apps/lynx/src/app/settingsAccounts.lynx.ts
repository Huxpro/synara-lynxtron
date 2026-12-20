import { PROVIDER_DISPLAY_NAMES, type ServerSettingsView } from "@synara/contracts";
import {
  AppSettingsSchema,
  getProviderInstanceOptions,
  serverSettingsToAppSettings,
  type AppSettings,
} from "@synara-web/appSettings";
import { VISIBLE_PROVIDER_DESCRIPTORS } from "@synara-web/betaFeatures";
import { providerAccountQualifiedLabel } from "@synara-web/lib/providerInstancePresentation";
import { readSettingsGeneralProjection } from "@synara-web/appSettingsStorageProjection.logic";

export function readGeneral(raw: string | null, server?: ServerSettingsView | null) {
  let id: unknown;
  try {
    id = JSON.parse(raw ?? "{}")?.defaultProviderInstanceId;
  } catch {
    id = "";
  }
  return {
    ...readSettingsGeneralProjection(raw, server?.defaultThreadEnvMode),
    defaultProviderInstanceId: typeof id === "string" ? id : "",
  };
}

export function accountSettings(
  server: ServerSettingsView,
  general?: ReturnType<typeof readGeneral>,
): AppSettings {
  return {
    ...AppSettingsSchema.makeUnsafe({}),
    ...serverSettingsToAppSettings(server),
    ...general,
  };
}

export function accountOptions(settings: AppSettings) {
  const enabled = getProviderInstanceOptions(settings).filter((a) => a.enabled);
  return VISIBLE_PROVIDER_DESCRIPTORS.flatMap(({ kind }) => {
    if (settings.disabledProviders.includes(kind)) return [];
    const group = enabled.filter((a) => a.provider === kind);
    const name = PROVIDER_DISPLAY_NAMES[kind];
    return group.map((a) => ({
      value: String(a.instanceId),
      provider: kind,
      label:
        a.isDefault && group.length === 1 ? name : providerAccountQualifiedLabel(name, a.label),
    }));
  });
}

export function accountLaunchConfig(
  provider: keyof ServerSettingsView["providers"],
  server: ServerSettingsView,
) {
  const values = server.providers[provider];
  return Object.fromEntries(
    Object.entries(values).filter(
      ([key, value]) =>
        ["binaryPath", "apiEndpoint", "serverUrl", "experimentalWebSockets", "agentDir"].includes(
          key,
        ) &&
        (value === true || (typeof value === "string" && value.trim() !== "")),
    ),
  );
}
