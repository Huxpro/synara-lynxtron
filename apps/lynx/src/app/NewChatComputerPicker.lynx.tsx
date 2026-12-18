import macbookSvg from "@synara-central-icons/macbook.svg?raw";
import { useQuery } from "@tanstack/react-query";

import { serverEnvironmentQueryOptions } from "@synara-web/lib/serverReactQuery";
import { useTheme } from "../adapters/useTheme.lynx";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../components/ui/menu.lynx";
import { CheckIcon } from "../lib/icons.lynx";
import { colorizeLynxSvg } from "../lib/themedSvg.lynx";
import "./new-chat-computer-picker.css";

const LOCAL_COMPUTER_LABEL = "This computer";

/**
 * Upstream's `NewChatComputerPicker` (components/hosts/ComputerPicker.tsx) for the one computer
 * the Lynx renderer can run on. Pairing other computers is not ported, so the list holds only
 * this one and "Connect a computer…" reports that.
 */
export function NewChatComputerPicker(props: { readonly onConnect: () => void }) {
  const { semanticIconColor } = useTheme();
  const { data: environment } = useQuery(serverEnvironmentQueryOptions());
  if (environment?.capabilities.remoteConnections !== true) return null;
  return (
    <Menu autoHighlightFirst={false}>
      <MenuTrigger
        ariaLabel={`Run on: ${LOCAL_COMPUTER_LABEL}`}
        className="ComposerProjectPickerTriggerLynx NewChatComputerTrigger"
      >
        <view className="ComposerProjectPickerTriggerContentLynx">
          <svg
            className="ComposerProjectPickerTriggerIconLynx"
            content={colorizeLynxSvg(macbookSvg, semanticIconColor("primary"))}
          />
          <text className="ComposerProjectPickerTriggerLabelLynx">{LOCAL_COMPUTER_LABEL}</text>
        </view>
      </MenuTrigger>
      <MenuPopup
        align="start"
        side="bottom"
        sideOffset={4}
        className="LxComposerPickerMenuPopup NewChatComputerMenu"
      >
        <text className="NewChatComputerCaption">Run on</text>
        <MenuItem className="NewChatComputerItem" onClick={() => {}}>
          <view className="NewChatComputerRow">
            <view className="NewChatComputerCopy">
              <text className="NewChatComputerLabel">{LOCAL_COMPUTER_LABEL}</text>
              <text className="NewChatComputerDetail">{environment.label}</text>
            </view>
            <CheckIcon color={semanticIconColor("primary")} size={14} />
          </view>
        </MenuItem>
        <MenuSeparator className="NewChatComputerSeparator" />
        <MenuItem className="NewChatComputerConnect" onClick={props.onConnect}>
          <text className="NewChatComputerLabel">Connect a computer…</text>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}
