import darkBackdropUrl from "../generated/empty-chat-backdrop-dark.png";
import lightBackdropUrl from "../generated/empty-chat-backdrop-light.png";

import {
  resolveEmptyChatBackdropScene,
  resolveEmptyChatBackdropSettings,
} from "./emptyChatBackdrop.logic";
import { readStoredAppSettingsRecord } from "./storedAppSettings.lynx";
import "./empty-chat-backdrop.css";

/**
 * Lynx rendering of upstream's components/chat/EmptyChatBackdrop.tsx ("temple" style). Upstream
 * dithers the scene on a canvas; Lynx shows the same dots baked by
 * scripts/generate-empty-chat-backdrop.mjs, without the click ripples.
 */
export function EmptyChatBackdrop(props: {
  readonly paneHeight: number;
  readonly paneWidth: number;
  readonly resolvedTheme: "dark" | "light";
}) {
  const settings = resolveEmptyChatBackdropSettings(readStoredAppSettingsRecord());
  if (!settings.shown) return null;
  const scene = resolveEmptyChatBackdropScene({
    width: props.paneWidth,
    height: props.paneHeight,
  });
  return (
    <view
      className="EmptyChatBackdrop"
      style={{ opacity: settings.opacity }}
      user-interaction-enabled={false}
      accessibility-element={false}
    >
      <image
        className="EmptyChatBackdropScene"
        src={props.resolvedTheme === "dark" ? darkBackdropUrl : lightBackdropUrl}
        style={{
          width: `${scene.width}px`,
          height: `${scene.height}px`,
          marginLeft: `${-scene.width / 2}px`,
        }}
      />
    </view>
  );
}
