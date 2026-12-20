import settingsSvg from "@synara-central-icons/settings-gear-4.svg?raw";
import userSvg from "@synara-central-icons/user.svg?raw";

import { useTheme } from "../../adapters/useTheme.lynx";
import { colorizeLynxSvg } from "../../lib/themedSvg.lynx";
import { Menu, MenuGroup, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu.lynx";
import "./app-rail-account.css";
import "./sidebar-help-menu.css";

/**
 * Upstream's signed-out `AccountFooterControl` (components/account/AccountFooterControl.tsx):
 * the rail's last button, whose menu holds Sign in and Settings. Synara accounts are not
 * ported, so the Lynx renderer is always in local mode.
 */
export function AppRailAccount(props: {
  readonly onSignIn: () => void;
  readonly onOpenSettings: () => void;
}) {
  const { semanticIconColor } = useTheme();
  return (
    <Menu autoHighlightFirst={false}>
      <MenuTrigger ariaLabel="Sign in" className="AppRailButton">
        <svg
          className="AppRailGlyph"
          content={colorizeLynxSvg(userSvg, semanticIconColor("secondary"))}
        />
      </MenuTrigger>
      <MenuPopup
        align="end"
        side="right"
        sideOffset={4}
        className="LxComposerPickerMenuPopup SidebarHelpMenu AppRailAccountMenu"
      >
        <MenuGroup>
          <view className="AppRailAccountIntro">
            <text className="AppRailAccountTitle">You’re in local mode</text>
            <text className="AppRailAccountDescription">
              Sign in to sync your profile and workspace across devices.
            </text>
          </view>
          <view className="AppRailAccountAction">
            <MenuItem className="AppRailAccountSignIn" onClick={props.onSignIn}>
              <text className="AppRailAccountSignInText">Sign in</text>
            </MenuItem>
          </view>
        </MenuGroup>
        <MenuSeparator className="SidebarHelpMenuSeparator" />
        <MenuGroup>
          <MenuItem className="SidebarHelpMenuItem" onClick={props.onOpenSettings}>
            <view className="SidebarHelpMenuRow">
              <svg
                className="SidebarHelpMenuIcon"
                content={colorizeLynxSvg(settingsSvg, semanticIconColor("secondary"))}
              />
              <text className="SidebarHelpMenuText">Settings</text>
            </view>
          </MenuItem>
        </MenuGroup>
      </MenuPopup>
    </Menu>
  );
}
