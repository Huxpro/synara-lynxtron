import type {
  ProviderKind,
  ProviderModelDescriptor,
  RuntimeMode,
  ServerProviderStatus,
} from "@synara/contracts";
import { useTranslation } from "@synara-web/i18n";
import {
  providerModelSupportsAutoRuntimeMode,
  runtimeModePresentation,
} from "@synara-web/lib/runtimeMode";

import {
  ComposerRuntimeModeOptionElement,
  ComposerRuntimeModePopupElement,
  ComposerRuntimeModeTriggerElement,
} from "../../adapters/ComposerRuntimeModeControlCompositionElements.lynx";
import { Menu, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "../ui/menu.lynx";

/** The thread composer's access-mode menu: upstream's `RuntimeUsageControls` in `BranchToolbar.tsx`. */
export function ComposerRuntimeModeControl(props: {
  readonly hideLabel: boolean;
  readonly runtimeMode: RuntimeMode | undefined;
  readonly provider: ProviderKind | undefined;
  readonly runtimeModel: ProviderModelDescriptor | undefined;
  readonly providerStatus: ServerProviderStatus | null | undefined;
  readonly onRuntimeModeChange: (mode: RuntimeMode) => void;
}) {
  const { t } = useTranslation();
  const { runtimeMode, provider } = props;
  if (!runtimeMode) return null;
  const autoModeAvailable =
    provider !== undefined &&
    providerModelSupportsAutoRuntimeMode(provider, props.runtimeModel, props.providerStatus);
  const modes: readonly RuntimeMode[] = autoModeAvailable
    ? ["approval-required", "auto", "full-access"]
    : ["approval-required", "full-access"];
  return (
    <Menu>
      <MenuTrigger
        render={
          <ComposerRuntimeModeTriggerElement
            hideLabel={props.hideLabel}
            runtimeMode={runtimeMode}
            label={runtimeModePresentation(runtimeMode, provider, t).label}
          />
        }
      />
      <ComposerRuntimeModePopupElement described>
        <MenuRadioGroup
          value={runtimeMode}
          onValueChange={(value) => {
            if (!modes.includes(value as RuntimeMode) || value === runtimeMode) return;
            props.onRuntimeModeChange(value as RuntimeMode);
          }}
        >
          {modes.map((mode) => {
            const presentation = runtimeModePresentation(mode, provider, t);
            return (
              <MenuRadioItem key={mode} value={mode}>
                <ComposerRuntimeModeOptionElement
                  mode={mode}
                  label={presentation.label}
                  description={presentation.description}
                />
              </MenuRadioItem>
            );
          })}
        </MenuRadioGroup>
      </ComposerRuntimeModePopupElement>
    </Menu>
  );
}
