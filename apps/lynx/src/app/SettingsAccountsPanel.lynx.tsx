import { providerCliCommandName } from "@synara/shared/providerCliProfiles";
import { useRef, useState } from "@lynx-js/react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import {
  PROVIDER_DISPLAY_NAMES,
  type ProviderKind,
  type ProviderInstanceConfigMap,
} from "@synara/contracts";
import { providerImportedDirectoryConfig } from "@synara/shared/providerInstances";
import {
  getProviderInstanceOptions,
  buildProviderInstanceSettingsPatch,
  removeManageableProviderInstance,
  getManageableProviderInstances,
  appSettingsPatchToServerSettingsPatch,
  type AppSettings,
  type ProviderInstanceOption,
} from "@synara-web/appSettings";
import {
  serverConfigQueryOptions,
  serverSettingsQueryOptions,
  serverAllProviderUsageQueryOptions,
} from "@synara-web/lib/serverReactQuery";
import { VISIBLE_PROVIDER_DESCRIPTORS } from "@synara-web/betaFeatures";
import { FolderOpenIcon, ChevronRightIcon } from "../lib/icons.lynx";
import { deriveProviderUsageLimitDisplay } from "../logic/providerUsageDisplay";
import { AccountSignIn } from "./AccountSignIn.lynx";
import {
  isProviderOnAccountsPage,
  isProviderListedOnAccounts,
} from "@synara-web/lib/providerAccountSummary";
import { providerStatusesByInstance } from "@synara-web/lib/providerAvailability";
import {
  providerAccountStatusSummary,
  providerAccountNeedsSignIn,
} from "@synara-web/lib/providerSetupStatus";
import {
  providerAccountIdentityLabel,
  deriveProviderAccountId,
  validateProviderAccountId,
  PROVIDER_ACCENT_COLOR_SWATCHES,
} from "@synara-web/lib/providerInstancePresentation";
import { t } from "~/i18n";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input.lynx";
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogPanel,
  DialogDescription,
  DialogPopup,
  DialogFooter,
} from "../components/ui/dialog.lynx";
import { OpenAIProviderIcon, hasLynxProviderIcon } from "../components/OpenAIProviderIcon.lynx";
import {
  SettingsGeneralSelectControlElement,
  SettingsGeneralBooleanControlElement,
  SettingsGeneralRootElement,
  SettingsGeneralSectionElement,
} from "../adapters/SettingsGeneralCompositionElements.lynx";
import { ensureNativeApi } from "~/nativeApi";
import { accountLaunchConfig, accountSettings } from "./settingsAccounts.lynx";
import { writeServerSettings, refreshServerProviderStatuses } from "./settingsServerData.lynx";
import { toastManager } from "../components/ui/toast.lynx";
import "./settings-accounts.css";

export function SettingsAccountsPanel() {
  const client = useQueryClient();
  const { data: server, isError } = useQuery(serverSettingsQueryOptions());
  const { data: config } = useQuery(serverConfigQueryOptions());
  const { data: usage } = useQuery(serverAllProviderUsageQueryOptions());
  const [auth, setAuth] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState<ProviderKind | null>(null);
  const save = useMutation({
    mutationFn: async (patch: Partial<AppSettings>) =>
      writeServerSettings(client, appSettingsPatchToServerSettingsPatch(patch, server)),
    onSuccess: () => {
      setAdding(null);
      setEditing(null);
      void refreshServerProviderStatuses(client).catch(() =>
        toastManager.add({ type: "error", title: t("settings:unableToConnectToTheSynaraServer") }),
      );
    },
    onError: () =>
      toastManager.add({
        type: "error",
        title: "Changes could not be saved. Your current values are still shown.",
      }),
  });
  if (!server)
    return (
      <text className="SharedSettingsGeneralRowStatus">
        {isError ? t("settings:unableToConnectToTheSynaraServer") : t("computer:connecting")}
      </text>
    );
  const settings = accountSettings(server);
  const accounts = getProviderInstanceOptions(settings);
  const statuses = providerStatusesByInstance(config?.providers ?? []);
  const visible = VISIBLE_PROVIDER_DESCRIPTORS.map(({ kind }) => ({ provider: kind })).filter(
    ({ provider }) => isProviderOnAccountsPage(provider, settings.disabledProviders),
  );
  const listed = visible.filter(({ provider }) =>
    isProviderListedOnAccounts(provider, statuses, accounts),
  );
  const missing = visible.filter((c) => !listed.includes(c));
  const ids = new Set([
    ...Object.keys(settings.providerInstances),
    ...accounts.map((a) => String(a.instanceId)),
  ]);
  const edit = accounts.find((a) => a.instanceId === editing);
  const add = (provider: ProviderKind, id: string, name: string, path: string, color?: string) => {
    if (validateProviderAccountId(id, ids)) return;
    save.mutate({
      providerInstances: {
        ...settings.providerInstances,
        [id]: {
          driver: provider,
          displayName: name || id,
          enabled: true,
          ...(color ? { accentColor: color } : {}),
          config: {
            ...accountLaunchConfig(provider, server),
            ...(path ? providerImportedDirectoryConfig(provider, path) : {}),
          },
        },
      } as ProviderInstanceConfigMap,
    });
  };
  const importFolder = async (provider: ProviderKind) => {
    "background only";
    const path = await ensureNativeApi().dialogs.pickFolder();
    if (!path) return;
    const prefix = provider === "claudeAgent" ? "claude" : provider;
    let n = 2;
    while (ids.has(prefix + "_" + n)) n++;
    add(
      provider,
      prefix + "_" + n,
      path.split(/[\\/]/).findLast(Boolean) || PROVIDER_DISPLAY_NAMES[provider],
      path,
    );
  };
  if (edit) {
    const live = statuses.get(edit.instanceId);
    return (
      <AccountEditor
        key={editing}
        account={edit}
        status={providerAccountStatusSummary({ status: live, enabled: edit.enabled }, t).headline}
        cwd={config?.cwd}
        settings={settings}
        busy={save.isPending}
        save={save.mutate}
        close={() => setEditing(null)}
      />
    );
  }
  return (
    <SettingsGeneralRootElement>
      {listed.map(({ provider }) => {
        const group = accounts.filter((a) => a.provider === provider);
        return (
          <view key={provider} className="SharedSettingsGeneralSection">
            <view className="AccountActions">
              <text className="SharedSettingsGeneralSectionTitle AccountGrow">
                {PROVIDER_DISPLAY_NAMES[provider]}
              </text>
              <Button
                size="xs"
                variant="ghost"
                disabled={save.isPending}
                onClick={() =>
                  void importFolder(provider).catch(() =>
                    toastManager.add({
                      type: "error",
                      title: t("settings:directoryImportIsAvailableInTheSynaraDesktopApp"),
                    }),
                  )
                }
              >
                <FolderOpenIcon size={14} />
                <text className="LxButton__text">{t("settings:importDirectory")}</text>
              </Button>
              <Button
                size="xs"
                variant="outline"
                disabled={save.isPending}
                onClick={() => setAdding(provider)}
              >
                {"+ " + t("settings:addAccount")}
              </Button>
            </view>
            <view className="SharedSettingsGeneralCard">
              {group.map((a, i) => {
                const id = String(a.instanceId);
                const live = statuses.get(id);
                const snapshot = usage?.find((u) => (u.instanceId ?? u.provider) === id);
                const limits =
                  (snapshot?.status ?? "ok") === "ok"
                    ? snapshot?.limits.map((limit) => deriveProviderUsageLimitDisplay(limit))
                    : [];
                const status = providerAccountStatusSummary(
                  {
                    status: live,
                    enabled: a.enabled,
                    usageSnapshot: snapshot,
                  },
                  t,
                );
                const identity = providerAccountIdentityLabel(live);
                return (
                  <view
                    key={id}
                    className={
                      "SharedSettingsGeneralRow AccountActions" +
                      (i === group.length - 1 ? " SharedSettingsGeneralRow--terminal" : "")
                    }
                  >
                    {hasLynxProviderIcon(provider) ? (
                      <view className="AccountAvatar">
                        <OpenAIProviderIcon provider={provider} />
                      </view>
                    ) : null}
                    <view className="SharedSettingsGeneralRowCopy" bindtap={() => setEditing(id)}>
                      <view className="AccountActions">
                        {a.accentColor ? (
                          <view className="AccountDot" style={{ backgroundColor: a.accentColor }} />
                        ) : null}
                        <text className="SharedSettingsGeneralRowTitle">{a.label}</text>
                        {a.isDefault && group.length > 1 ? (
                          <text className="AccountNote">
                            {t("settings:reasoningModes_default")}
                          </text>
                        ) : null}
                      </view>
                      <view className="AccountActions">
                        <view
                          className="AccountDot"
                          style={{
                            backgroundColor:
                              status.tone === "ready"
                                ? "#36bf86"
                                : status.tone === "warning"
                                  ? "#fbbf24"
                                  : "var(--muted-foreground)",
                          }}
                        />
                        <text className="AccountNote">{status.headline}</text>
                      </view>
                      {identity || snapshot?.planName ? (
                        <text className="AccountNote">
                          {[identity, snapshot?.planName].filter(Boolean).join(" · ")}
                        </text>
                      ) : null}
                      {limits?.length ? (
                        <text className="AccountNote">
                          {limits
                            .map((l) =>
                              t("settings:accounts_usageSummary", {
                                window: l.label,
                                percent: l.leftText,
                              }),
                            )
                            .join(" · ")}
                        </text>
                      ) : null}
                    </view>
                    {config?.cwd &&
                    providerAccountNeedsSignIn({ status: live, enabled: a.enabled }) ? (
                      <Button variant="outline" size="xs" onClick={() => setAuth(id)}>
                        {t("chat:providerModelPicker_signIn")}
                      </Button>
                    ) : null}
                    <SettingsGeneralBooleanControlElement
                      disabled={save.isPending}
                      checked={a.enabled}
                      ariaLabel={t("workspace:enable", { value0: a.label })}
                      onChange={(enabled) => {
                        const patch = buildProviderInstanceSettingsPatch(settings, id, { enabled });
                        if (patch) save.mutate(patch);
                      }}
                    />
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t("settings:accounts_openAccount", { value0: a.label })}
                      onClick={() => setEditing(id)}
                    >
                      <ChevronRightIcon size={14} />
                    </Button>
                  </view>
                );
              })}
            </view>
          </view>
        );
      })}
      {!visible.length ? (
        <text className="AccountNote">{t("settings:accounts_noProviders")}</text>
      ) : null}
      {missing.length ? (
        <text className="AccountNote">
          {t("settings:accounts_notInstalled", {
            providers: missing.map((c) => PROVIDER_DISPLAY_NAMES[c.provider]).join(", "),
          })}
        </text>
      ) : null}
      <text className="AccountNote">{t("settings:accounts_footnote")}</text>
      {config?.cwd &&
        accounts.map((a) =>
          a.instanceId === auth ? (
            <AccountSignIn
              key={a.instanceId}
              account={a}
              cwd={config.cwd}
              close={() => setAuth(null)}
            />
          ) : null,
        )}
      {adding ? (
        <AddAccount
          provider={adding}
          providers={visible.map(({ provider }) => ({
            value: provider,
            label: PROVIDER_DISPLAY_NAMES[provider],
          }))}
          ids={ids}
          busy={save.isPending}
          add={add}
          close={() => setAdding(null)}
        />
      ) : null}
    </SettingsGeneralRootElement>
  );
}

function ColorPicker({
  value,
  change,
}: {
  value: string | undefined;
  change: (v: string | undefined) => void;
}) {
  return (
    <view className="AccountActions">
      <text className="AccountNote">{t("settings:accentColor")}</text>
      {PROVIDER_ACCENT_COLOR_SWATCHES.map((c) => (
        <view
          key={c}
          className="AccountSwatch"
          style={{
            backgroundColor: c,
            borderColor: value === c ? "var(--foreground)" : "transparent",
          }}
          bindtap={() => change(value === c ? undefined : c)}
        />
      ))}
    </view>
  );
}

function AddAccount(props: {
  provider: ProviderKind;
  providers: { value: ProviderKind; label: string }[];
  ids: Set<string>;
  busy: boolean;
  close: () => void;
  add: (provider: ProviderKind, id: string, name: string, path: string, color?: string) => void;
}) {
  const [provider, setProvider] = useState(props.provider);
  const [name, setName] = useState("");
  const editingId = useRef(false);
  const [override, setOverride] = useState<string | null>(null);
  const [color, setColor] = useState<string>();
  const [path, setPath] = useState("");
  const id = override ?? deriveProviderAccountId(provider, name);
  const error = validateProviderAccountId(id, props.ids);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.close();
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{t("settings:addAccount")}</DialogTitle>
          <DialogDescription>{t("settings:eachAccountSignsInOnItsOwnAndGets")}</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <view className="AccountFields">
            <text className="AccountNote">{t("workspace:models_customModelProvider")}</text>
            <SettingsGeneralSelectControlElement
              settingKey="defaultProvider"
              options={props.providers}
              ariaLabel={t("workspace:models_customModelProvider")}
              value={provider}
              onChange={(v) => {
                const next = props.providers.find((p) => p.value === v);
                if (next) {
                  setProvider(next.value);
                  setOverride(null);
                  setPath("");
                }
              }}
            />
            <text className="AccountNote">{t("chat:pinned_renamePlaceholder")}</text>
            <Input
              value={name}
              placeholder={t("settings:eGWork")}
              onChange={(e) => setName(e.target.value)}
            />
            <text className="AccountNote">{t("settings:accountID")}</text>
            <Input
              nativeInput
              placeholder={deriveProviderAccountId(provider, "Work")}
              onFocus={() => {
                editingId.current = true;
              }}
              onBlur={() => {
                editingId.current = false;
              }}
              value={id}
              onChange={(e) => {
                if (editingId.current) setOverride(e.target.value);
              }}
            />
            <text className="AccountNote">
              {error && id ? error : t("settings:routingKeyUsedByThreadsAndSessionsLettersDigits")}
            </text>
            <ColorPicker value={color} change={setColor} />
            <text className="AccountNote">
              {provider === "codex"
                ? t("settings:providers_codexHomePath")
                : provider === "claudeAgent"
                  ? t("settings:claudeConfigDirectory")
                  : t("settings:importDirectory")}
            </text>
            <Input
              nativeInput
              maxLength={4096}
              placeholder={
                provider === "codex"
                  ? "~/.codex-work"
                  : provider === "claudeAgent"
                    ? "~/.claude-work"
                    : ""
              }
              value={path}
              onChange={(e) => setPath(e.target.value)}
            />
            {provider === "codex" ? (
              <text className="AccountNote">
                {t("settings:leaveBlankAndSynaraKeepsThisAccountSSign")}
              </text>
            ) : null}
          </view>
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={props.close}>
            {t("common:form_cancel")}
          </Button>
          <Button
            disabled={!!error || props.busy}
            onClick={() => props.add(provider, id.trim(), name.trim(), path.trim(), color)}
          >
            {t("settings:addAccount")}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

function AccountEditor(props: {
  account: ProviderInstanceOption;
  status: string;
  cwd: string | undefined;
  settings: AppSettings;
  busy: boolean;
  save: (patch: Partial<AppSettings>) => void;
  close: () => void;
}) {
  const { account: a, settings } = props;
  const [name, setName] = useState(a.label);
  const [signing, setSigning] = useState(false);
  const [changes, setChanges] = useState<Record<string, string>>({});
  const [color, setColor] = useState(a.accentColor);
  const manageable = getManageableProviderInstances(settings, a.provider).find(
    (m) => m.instanceId === a.instanceId,
  );
  const raw = manageable?.instance.config;
  const config =
    raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const command = providerCliCommandName({
    provider: a.provider,
    instanceId: a.instanceId,
    config,
  });
  const fields =
    a.provider === "codex"
      ? ([
          ["homePath", t("settings:providers_codexHomePath")],
          ["shadowHomePath", t("settings:shadowAuthHome")],
        ] as const)
      : a.provider === "claudeAgent"
        ? ([["configDir", t("settings:claudeConfigDirectory")]] as const)
        : a.provider === "omp" || a.provider === "pi"
          ? ([["agentDir", "Agent directory"]] as const)
          : ([["profileDir", t("settings:profileDirectory")]] as const);
  return (
    <SettingsGeneralRootElement>
      <view className="AccountActions">
        <Button size="xs" variant="ghost" onClick={props.close}>
          {"‹ " + t("settings:accounts_back")}
        </Button>
      </view>
      <view className="AccountActions">
        <view className="AccountAvatar">
          <OpenAIProviderIcon provider={a.provider} />
        </view>
        <view className="AccountGrow">
          <text className="SharedSettingsGeneralRowTitle">{a.label}</text>
          <text className="AccountNote">{props.status}</text>
        </view>
        {props.cwd && a.enabled ? (
          <Button size="xs" variant="outline" onClick={() => setSigning(true)}>
            {t("chat:providerModelPicker_signIn")}
          </Button>
        ) : null}
        {props.cwd && signing ? (
          <AccountSignIn account={a} cwd={props.cwd} close={() => setSigning(false)} />
        ) : null}
        {!a.isDefault && manageable ? (
          <Button
            variant="destructive-outline"
            size="xs"
            disabled={props.busy}
            onClick={() => props.save(removeManageableProviderInstance(settings, a.instanceId))}
          >
            {t("workspace:edit_remove")}
          </Button>
        ) : null}
      </view>
      <SettingsGeneralSectionElement title={t("settings:identity")}>
        <view className="AccountFields" style={{ padding: "12px" }}>
          <text className="AccountNote">{t("common:edit_displayName")}</text>
          <Input nativeInput value={name} onChange={(e) => setName(e.target.value)} />
          <ColorPicker value={color} change={setColor} />
          {manageable ? (
            <>
              <text className="SharedSettingsGeneralRowTitle">{t("settings:runtime")}</text>
              <text className="AccountNote">{t("settings:terminalCommand")}</text>
              <text className="SharedSettingsGeneralRowTitle">{command}</text>
              {fields.map(([key, label]) => (
                <view className="AccountFields" key={key}>
                  <text className="AccountNote">{label}</text>
                  <Input
                    nativeInput
                    maxLength={4096}
                    value={changes[key] ?? (typeof config[key] === "string" ? config[key] : "")}
                    onChange={(e) => setChanges({ ...changes, [key]: e.target.value })}
                  />
                </view>
              ))}
            </>
          ) : null}
          <Button
            disabled={props.busy}
            onClick={() => {
              const patch = buildProviderInstanceSettingsPatch(
                settings,
                a.instanceId,
                {
                  ...(name.trim() !== a.label ? { displayName: name.trim() } : {}),
                  accentColor: color ?? null,
                  ...(Object.keys(changes).length ? { config: changes } : {}),
                },
                manageable?.legacyCodexAccountId,
              );
              if (patch) props.save(patch);
            }}
          >
            {t("computer:form_save")}
          </Button>
        </view>
      </SettingsGeneralSectionElement>
    </SettingsGeneralRootElement>
  );
}
