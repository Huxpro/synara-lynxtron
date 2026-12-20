// FILE: SettingsGeneralPanel.lynx.tsx
// Purpose: The General settings panel in upstream's sections and copy
//   (`GeneralSettingsView.tsx`: New chats, Power, Time, Getting started), on the Lynx
//   settings elements. The rows upstream moved to its Layout, Chats, and Worktrees pages
//   follow under those titles, because Native has no such pages yet.
// Not rendered: upstream's "Stay awake for remote access", which exists only where the
//   Electron desktop bridge reports it supported.

import { useQuery } from "@tanstack/react-query";
import { serverSettingsQueryOptions } from "@synara-web/lib/serverReactQuery";
import { resolveNewChatDefault } from "@synara-web/appSettings";
import { accountOptions, accountSettings } from "./settingsAccounts.lynx";
import { useEffect, useState } from "@lynx-js/react";
import {
  DEFAULT_KEEP_AWAKE_MODE,
  type KeepAwakeMode,
  type ServerKeepAwakeState,
} from "@synara/contracts";
import {
  SETTINGS_GENERAL_SECTIONS,
  isSettingsGeneralOption,
  type SettingsGeneralKey,
  type SettingsGeneralRowDefinition,
  type SettingsGeneralValues,
} from "@synara-web/components/settings/SettingsGeneralComposition.logic";
import type { SettingsAppearanceValues } from "@synara-web/components/settings/SettingsAppearanceComposition.logic";
import { APP_SETTINGS_STORAGE_KEY } from "@synara-web/appSettingsStorageProjection.logic";
import { keepAwakeStatusLabel, localizedKeepAwakeModeOptions } from "@synara-web/lib/keepAwake";
import { t } from "~/i18n";
import { SettingsAppearanceSegmentedControlElement } from "../adapters/SettingsAppearanceCompositionElements.lynx";
import {
  SettingsGeneralBooleanControlElement,
  SettingsGeneralRootElement,
  SettingsGeneralRowElement,
  SettingsGeneralSectionElement,
  SettingsGeneralSelectControlElement,
} from "../adapters/SettingsGeneralCompositionElements.lynx";
import { Button } from "../components/ui/button";
import { toastManager } from "../components/ui/toast.lynx";
import { setPersistedStorageItem, webStorage } from "../platform/storage";
import {
  DEFAULT_ARCHIVE_DELETES_ORPHANED_WORKTREE,
  readArchiveDeletesOrphanedWorktree,
  writeArchiveDeletesOrphanedWorktree,
} from "./archiveWorktreeSetting.logic";
import { queryClient } from "./queries";
import { writeServerSettings } from "./settingsServerData.lynx";

type TimestampFormat = SettingsAppearanceValues["timestampFormat"];

const TIMESTAMP_FORMATS = ["locale", "12-hour", "24-hour"] as const;

/** Upstream's `TIMESTAMP_FORMAT_LABELS` (GeneralSettingsView.tsx). */
const TIMESTAMP_FORMAT_LABELS = {
  locale: "common:theme_systemDefault",
  "12-hour": "settings:12Hour",
  "24-hour": "settings:timestamp_24hour",
} as const;

const NOT_AVAILABLE = "is not available in the Native app yet";

/** Upstream copy that changed since the shared section table was written. */
function upstreamRowCopy(
  key: SettingsGeneralKey,
): { readonly title: string; readonly description: string } | undefined {
  if (key !== "defaultThreadEnvMode") return undefined;
  return {
    title: t("settings:general_newThreads"),
    description: t("settings:pickTheDefaultWorkspaceModeForNewlyCreatedDraft"),
  };
}

/** Upstream's row (`renderBooleanSettingRow` in routes/_chat.settings.tsx). */
const ARCHIVE_WORKTREE_ROW = {
  title: "Delete worktree on archive",
  description:
    "After Archive's Undo period, remove a clean worktree only if the task has stopped and no other task uses it. Its branch remains available for recovery.",
  resetLabel: "delete worktree on archive",
} as const;

/**
 * An upstream row whose behavior the Native app does not implement yet: Native's transcript
 * follows the reply at the bottom and has no tail anchor (upstream `useChatTurnFollowUps`).
 * The row shows the stored value and cannot be changed here, so the switch never promises
 * a behavior this renderer would not honor.
 */
const UNPORTED_BOOLEAN_ROWS = [
  {
    settingKey: "anchorSentMessagesToTop",
    defaultValue: true,
    title: "Move sent messages to top",
    description:
      "Move each sent message to the top of the conversation. Turn off to keep it at the bottom and follow replies as they stream.",
  },
] as const;

function readStoredBoolean(key: string, fallback: boolean): boolean {
  try {
    const stored = JSON.parse(webStorage.getItem(APP_SETTINGS_STORAGE_KEY) ?? "{}") as Record<
      string,
      unknown
    >;
    return typeof stored[key] === "boolean" ? (stored[key] as boolean) : fallback;
  } catch {
    return fallback;
  }
}

/**
 * "Delete worktree on archive": stored in the app settings record (merged, so keys this
 * build does not know survive) and honored by `scheduleArchiveWorktreeCleanup`.
 */
function ArchiveWorktreeRow() {
  const [enabled, setEnabled] = useState(() =>
    readArchiveDeletesOrphanedWorktree(webStorage.getItem(APP_SETTINGS_STORAGE_KEY)),
  );
  const change = (next: boolean) => {
    "background only";
    const previous = enabled;
    setEnabled(next);
    void setPersistedStorageItem(
      APP_SETTINGS_STORAGE_KEY,
      writeArchiveDeletesOrphanedWorktree(webStorage.getItem(APP_SETTINGS_STORAGE_KEY), next),
    ).catch(() => {
      setEnabled(previous);
      toastManager.add({
        type: "error",
        title: "Changes could not be saved. Your current values are still shown.",
      });
    });
  };
  return (
    <SettingsGeneralRowElement
      title={ARCHIVE_WORKTREE_ROW.title}
      description={ARCHIVE_WORKTREE_ROW.description}
      resetLabel={ARCHIVE_WORKTREE_ROW.resetLabel}
      changed={enabled !== DEFAULT_ARCHIVE_DELETES_ORPHANED_WORKTREE}
      onReset={() => change(DEFAULT_ARCHIVE_DELETES_ORPHANED_WORKTREE)}
    >
      <SettingsGeneralBooleanControlElement
        checked={enabled}
        ariaLabel={ARCHIVE_WORKTREE_ROW.title}
        onChange={change}
      />
    </SettingsGeneralRowElement>
  );
}

function announceUnavailable(feature: string) {
  "background only";
  toastManager.add({ type: "info", title: `${feature} ${NOT_AVAILABLE}` });
}

function GeneralRow(props: {
  readonly row: SettingsGeneralRowDefinition;
  readonly terminal: boolean;
  readonly values: SettingsGeneralValues;
  readonly defaults: SettingsGeneralValues;
  readonly onChange: <Key extends SettingsGeneralKey>(
    key: Key,
    value: SettingsGeneralValues[Key],
  ) => void;
}) {
  const { row } = props;
  const value = props.values[row.key];
  const defaultValue = props.defaults[row.key];
  const copy = upstreamRowCopy(row.key);
  return (
    <SettingsGeneralRowElement
      terminal={props.terminal}
      title={copy?.title ?? row.title}
      description={copy?.description ?? row.description}
      resetLabel={row.resetLabel}
      changed={value !== defaultValue}
      onReset={() => props.onChange(row.key, defaultValue)}
    >
      {row.kind === "boolean" ? (
        <SettingsGeneralBooleanControlElement
          checked={Boolean(value)}
          ariaLabel={row.ariaLabel}
          onChange={(checked) =>
            props.onChange(row.key, checked as SettingsGeneralValues[typeof row.key])
          }
        />
      ) : (
        <SettingsGeneralSelectControlElement
          settingKey={row.key}
          value={String(value)}
          ariaLabel={row.ariaLabel}
          options={row.options}
          onChange={(next) => {
            if (!isSettingsGeneralOption(row, next)) return;
            props.onChange(row.key, next as SettingsGeneralValues[typeof row.key]);
          }}
        />
      )}
    </SettingsGeneralRowElement>
  );
}

function TimeFormatRow(props: {
  readonly value: TimestampFormat;
  readonly defaultValue: TimestampFormat;
  readonly onChange: (value: TimestampFormat) => void;
}) {
  return (
    <SettingsGeneralRowElement
      terminal
      title={t("settings:changed_timeFormat")}
      description={t("settings:systemDefaultFollowsYourBrowserOrOSClockPreference")}
      resetLabel={t("settings:timeFormat")}
      changed={props.value !== props.defaultValue}
      onReset={() => props.onChange(props.defaultValue)}
    >
      <SettingsGeneralSelectControlElement
        settingKey="timestampFormat"
        value={props.value}
        ariaLabel={t("settings:timestampFormat")}
        options={TIMESTAMP_FORMATS.map((value) => ({
          value,
          label: t(TIMESTAMP_FORMAT_LABELS[value]),
        }))}
        onChange={(next) => {
          const format = TIMESTAMP_FORMATS.find((value) => value === next);
          if (format) props.onChange(format);
        }}
      />
    </SettingsGeneralRowElement>
  );
}

/**
 * Upstream's `KeepAwakeSettingsSection`: the server's keep-awake push gives the status and the
 * selected mode; a choice is written to the server setting `keepAwakeMode`. Hidden, as upstream
 * hides it, until the server reports keep-awake available on this machine.
 */
function KeepAwakeSection() {
  const [state, setState] = useState<ServerKeepAwakeState | null>(null);
  const [pendingMode, setPendingMode] = useState<KeepAwakeMode | null>(null);
  useEffect(() => {
    "background only";
    let active = true;
    let unsubscribe: (() => void) | null = null;
    void import(/* webpackMode: "eager" */ "@synara-web/wsNativeApi").then(
      ({ onServerKeepAwakeUpdated }) => {
        if (!active) return;
        unsubscribe = onServerKeepAwakeUpdated((payload) => {
          setState(payload.keepAwake);
          setPendingMode(null);
        });
      },
    );
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);
  if (!state?.available) return null;
  const mode = pendingMode ?? state.mode;
  const select = (next: KeepAwakeMode) => {
    "background only";
    setPendingMode(next);
    void writeServerSettings(queryClient, { keepAwakeMode: next }).catch(() => {
      setPendingMode(null);
      toastManager.add({
        type: "error",
        title: "Changes could not be saved. Your current values are still shown.",
      });
    });
  };
  const title = t("settings:keepAwakeTitle");
  return (
    <SettingsGeneralSectionElement title={t("settings:general_power")}>
      <SettingsGeneralRowElement
        terminal
        title={title}
        description={t("settings:keepAwakeDescription")}
        status={state.error ?? keepAwakeStatusLabel(state, t)}
        resetLabel={t("common:keepComputerAwake2")}
        changed={mode !== DEFAULT_KEEP_AWAKE_MODE}
        onReset={() => select(DEFAULT_KEEP_AWAKE_MODE)}
      >
        <SettingsAppearanceSegmentedControlElement
          value={mode}
          ariaLabel={title}
          options={localizedKeepAwakeModeOptions(t)}
          onChange={(next) => {
            const option = localizedKeepAwakeModeOptions(t).find((item) => item.value === next);
            if (option) select(option.value);
          }}
        />
      </SettingsGeneralRowElement>
    </SettingsGeneralSectionElement>
  );
}

function TourRow(props: {
  readonly terminal?: boolean;
  readonly title: string;
  readonly description: string;
  readonly action: string;
  readonly feature: string;
}) {
  return (
    <SettingsGeneralRowElement
      terminal={props.terminal}
      title={props.title}
      description={props.description}
      resetLabel={props.title.toLowerCase()}
      changed={false}
      onReset={() => {}}
    >
      <Button
        variant="outline"
        className="SettingsGeneralTourButton"
        onClick={() => announceUnavailable(props.feature)}
      >
        {props.action}
      </Button>
    </SettingsGeneralRowElement>
  );
}

export function SettingsGeneralPanel(props: {
  readonly onAccountChange: (
    provider: SettingsGeneralValues["defaultProvider"],
    id: string,
  ) => void;
  readonly values: SettingsGeneralValues & { defaultProviderInstanceId: string };
  readonly defaults: SettingsGeneralValues;
  readonly onChange: <Key extends SettingsGeneralKey>(
    key: Key,
    value: SettingsGeneralValues[Key],
  ) => void;
  readonly timestampFormat: TimestampFormat;
  readonly defaultTimestampFormat: TimestampFormat;
  readonly onTimestampFormatChange: (value: TimestampFormat) => void;
  /** Bumped by "Restore defaults", which also rewrites the rows this panel stores itself. */
  readonly resetRevision?: number;
}) {
  const { data } = useQuery(serverSettingsQueryOptions());
  const settings = data ? accountSettings(data, props.values) : null;
  const options = settings ? accountOptions(settings) : [];
  const selected = settings ? resolveNewChatDefault(settings).defaultProviderInstanceId : null;
  const value =
    selected ?? (props.values.defaultProviderInstanceId ? "" : props.values.defaultProvider);
  const [coreDefaults, ...otherSections] = SETTINGS_GENERAL_SECTIONS;
  const renderRows = (rows: readonly SettingsGeneralRowDefinition[], lastTerminal: boolean) =>
    rows.map((row, rowIndex) =>
      row.key === "defaultProvider" ? (
        <SettingsGeneralRowElement
          key={row.key}
          title={t("settings:general_newChatAccount")}
          description={t("settings:general_newChatAccountDescription")}
          resetLabel={row.resetLabel}
          changed={
            !!props.values.defaultProviderInstanceId ||
            props.values.defaultProvider !== props.defaults.defaultProvider
          }
          onReset={() => props.onAccountChange(props.defaults.defaultProvider, "")}
        >
          <SettingsGeneralSelectControlElement
            settingKey="defaultProvider"
            value={value}
            ariaLabel={t("settings:general_newChatAccount")}
            options={options}
            placeholder={t("settings:general_newChatAccountChoose")}
            onChange={(id) => {
              const option = options.find((o) => o.value === id);
              if (option) props.onAccountChange(option.provider, id);
            }}
          />
        </SettingsGeneralRowElement>
      ) : (
        <GeneralRow
          key={row.key}
          row={row}
          terminal={lastTerminal && rowIndex === rows.length - 1}
          values={props.values}
          defaults={props.defaults}
          onChange={props.onChange}
        />
      ),
    );
  return (
    <SettingsGeneralRootElement>
      <SettingsGeneralSectionElement title={t("settings:general_newChats")}>
        {renderRows(coreDefaults?.rows ?? [], true)}
      </SettingsGeneralSectionElement>
      <KeepAwakeSection />
      <SettingsGeneralSectionElement title={t("settings:general_time")}>
        <TimeFormatRow
          value={props.timestampFormat}
          defaultValue={props.defaultTimestampFormat}
          onChange={props.onTimestampFormatChange}
        />
      </SettingsGeneralSectionElement>
      <SettingsGeneralSectionElement title={t("settings:general_gettingStarted")}>
        <TourRow
          title={t("settings:welcomeTour")}
          description={t("settings:replayTheFirstRunSetupFeatureTourProviderSelection")}
          action={t("settings:openWelcomeTour")}
          feature="The welcome tour"
        />
        <TourRow
          terminal
          title={t("settings:appTour")}
          description={t("settings:appTourDescription")}
          action={t("settings:replayAppTour")}
          feature="The app tour"
        />
      </SettingsGeneralSectionElement>
      {otherSections.map((section) => (
        <SettingsGeneralSectionElement
          key={section.title}
          title={section.title}
          targetId={section.targetId}
        >
          {renderRows(section.rows, true)}
        </SettingsGeneralSectionElement>
      ))}
      <SettingsGeneralSectionElement title={t("settings:nav_chats")}>
        {UNPORTED_BOOLEAN_ROWS.map((row, rowIndex) => (
          <SettingsGeneralRowElement
            key={row.settingKey}
            terminal={rowIndex === UNPORTED_BOOLEAN_ROWS.length - 1}
            title={row.title}
            description={row.description}
            resetLabel={row.title.toLowerCase()}
            changed={false}
            onReset={() => {}}
          >
            <SettingsGeneralBooleanControlElement
              checked={readStoredBoolean(row.settingKey, row.defaultValue)}
              disabled
              ariaLabel={row.title}
              onChange={() => {}}
            />
          </SettingsGeneralRowElement>
        ))}
      </SettingsGeneralSectionElement>
      <SettingsGeneralSectionElement title={t("settings:nav_worktrees")}>
        <ArchiveWorktreeRow key={props.resetRevision ?? 0} />
      </SettingsGeneralSectionElement>
    </SettingsGeneralRootElement>
  );
}
