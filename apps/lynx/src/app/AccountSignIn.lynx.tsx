import { useEffect, useState } from "@lynx-js/react";
import { useQueryClient } from "@tanstack/react-query";
import { PROVIDER_AUTHENTICATION } from "@synara/shared/providerCliProfiles";
import type { ProviderInstanceOption } from "@synara-web/appSettings";
import {
  parseProviderSignInOutput,
  readProviderSignInCode,
  stripTerminalControl,
} from "@synara-web/lib/providerSignInOutput";
import { randomUUID } from "@synara-web/lib/utils";
import { serverQueryKeys } from "@synara-web/lib/serverReactQuery";
import { t } from "~/i18n";
import { ensureNativeApi } from "~/nativeApi";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input.lynx";
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogPanel,
  DialogPopup,
  DialogFooter,
} from "../components/ui/dialog.lynx";
import { toastManager } from "../components/ui/toast.lynx";
import { refreshServerProviderStatuses } from "./settingsServerData.lynx";

export function AccountSignIn({
  account,
  cwd,
  close,
}: {
  account: ProviderInstanceOption;
  cwd: string;
  close: () => void;
}) {
  const client = useQueryClient();
  const { provider, instanceId } = account;
  const [session] = useState(() => ({
    threadId: "provider-auth-" + randomUUID(),
    terminalId: "sign-in",
  }));
  const [output, setOutput] = useState("");
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState("");
  const [ended, setEnded] = useState(false);
  const [connected, setConnected] = useState(false);
  const interactive = PROVIDER_AUTHENTICATION[provider].flow === "interactive";
  const { url, asksForCode } = parseProviderSignInOutput(output, provider);
  useEffect(() => {
    "background only";
    const { terminal } = ensureNativeApi();
    let active = true;
    const refresh = async () => {
      const config = await refreshServerProviderStatuses(client);
      if (active)
        setConnected(
          config.providers.some(
            (p) =>
              (p.instanceId ?? p.provider) === instanceId &&
              p.available &&
              p.authStatus === "authenticated",
          ),
        );
    };
    const failed = () => {
      if (active) setProblem(t("settings:unableToStartSignIn"));
    };
    const onExit = () => {
      setEnded(true);
      void refresh().catch(failed);
    };
    const unsubscribe = terminal.onEvent((event) => {
      if (event.threadId !== session.threadId || event.terminalId !== session.terminalId) return;
      if (event.type === "output") {
        setOutput((prev) => (prev + event.data).slice(-16384));
        if (event.byteLength)
          void terminal.ackOutput({ ...session, bytes: event.byteLength }).catch(failed);
      } else if (event.type === "exited") onExit();
      else if (event.type === "error") failed();
    });
    const opened = terminal
      .open({
        ...session,
        cwd,
        providerAuthInstanceId: instanceId,
        streamOutput: true,
        cols: 100,
        rows: 24,
      })
      .then((snapshot) => {
        if (!active) return;
        setOutput((prev) => prev || snapshot.history);
        if (snapshot.status === "exited") onExit();
        if (snapshot.status === "error") failed();
      })
      .catch(failed);
    return () => {
      active = false;
      unsubscribe();
      void opened
        .then(() => terminal.close({ ...session, deleteHistory: true }))
        .catch(() =>
          toastManager.add({ type: "error", title: t("settings:signInFlow_unableToClose") }),
        )
        .then(() => {
          void client.invalidateQueries({ queryKey: serverQueryKeys.settings() });
          void client.invalidateQueries({ queryKey: serverQueryKeys.allProviderUsage() });
          void refresh().catch(() => undefined);
        });
    };
  }, [session, cwd, instanceId, client]);
  const send = (data: string) => {
    "background only";
    void ensureNativeApi()
      .terminal.write({ ...session, data })
      .catch(() => setProblem(t("settings:signInFlow_unableToSend")));
  };
  const title = connected
    ? t("settings:signInFlow_titleConnected", { provider: account.label })
    : ended
      ? t("settings:signInFlow_titleEnded")
      : interactive
        ? t("settings:signInFlow_titleInteractive", { provider: account.label })
        : t("settings:signInFlow_titleBrowser", { provider: account.label });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <view className="AccountFields">
            {problem ? <text className="AccountNote">{problem}</text> : null}
            {interactive ? (
              <text className="AccountNote">{stripTerminalControl(output).slice(-520)}</text>
            ) : null}
            {!ended && url ? (
              <Button
                variant="outline"
                onClick={() => {
                  void ensureNativeApi()
                    .shell.openExternal(url)
                    .catch(() => setProblem(t("settings:unableToStartSignIn")));
                }}
              >
                {t("settings:signInFlow_openAgain")}
              </Button>
            ) : null}
            {!ended && interactive ? (
              <view className="AccountActions">
                {["↑", "↓", "Enter"].map((key, i) => (
                  <Button
                    key={key}
                    size="xs"
                    variant="outline"
                    onClick={() => send(["\x1b[A", "\x1b[B", "\r"][i]!)}
                  >
                    {key}
                  </Button>
                ))}
              </view>
            ) : null}
            {!ended && (asksForCode || interactive) ? (
              <>
                <Input
                  value={code}
                  placeholder={t("settings:signInFlow_codePlaceholder")}
                  onChange={(e) => setCode(e.target.value)}
                />
                <Button
                  onClick={() => {
                    const value = readProviderSignInCode(provider, code);
                    if (value) {
                      send(value + "\r");
                      setCode("");
                      setProblem("");
                    } else setProblem(t("settings:signInFlow_codeRejected"));
                  }}
                >
                  Enter
                </Button>
              </>
            ) : null}
          </view>
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            {t("common:form_cancel")}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
