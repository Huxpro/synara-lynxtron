import type { ComposerOrderedEffortLadder } from "@synara-web/components/chat/composerTraits";
import { t } from "~/i18n";

/** Upstream `MIN_BAR_HEIGHT_PERCENT` of the 10px bar box. */
const MIN_BAR_HEIGHT_PX = 4;
const MAX_BAR_HEIGHT_PX = 10;

/**
 * Lynx rendering of upstream's components/chat/ComposerEffortBars.tsx: one rising bar per
 * reasoning level after the model trigger; a tap on a bar sets that level.
 */
export function ComposerEffortBars(props: {
  readonly ladder: ComposerOrderedEffortLadder;
  readonly disabled?: boolean | undefined;
  readonly onSetIndex: (index: number) => void;
}) {
  const { levels, index } = props.ladder;
  const lastIndex = levels.length - 1;
  return (
    <view
      className={`ComposerEffortBarsLynx${props.disabled ? " ComposerEffortBarsLynx--disabled" : ""}`}
      accessibility-element={true}
      accessibility-label={t("chat:reasoningEffort")}
      accessibility-value={levels[index]?.label ?? ""}
      accessibility-trait="none"
    >
      {levels.map((level, levelIndex) => (
        <view
          key={level.value}
          className="ComposerEffortBarsLevelLynx"
          bindtap={() => {
            "background only";
            if (!props.disabled && levelIndex !== index) props.onSetIndex(levelIndex);
          }}
        >
          <view
            className={`ComposerEffortBarLynx${
              levelIndex > index ? " ComposerEffortBarLynx--unfilled" : ""
            }`}
            style={{
              height: `${
                MIN_BAR_HEIGHT_PX +
                ((MAX_BAR_HEIGHT_PX - MIN_BAR_HEIGHT_PX) * levelIndex) / lastIndex
              }px`,
            }}
          />
        </view>
      ))}
    </view>
  );
}
