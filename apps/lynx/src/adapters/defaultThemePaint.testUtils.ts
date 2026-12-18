// The colours Lynx components paint with under the default light theme, read from
// upstream's theme derivation. Tests that check a generated SVG's paint compare
// against these, so a palette change upstream (v2.3.0 gave the grays a cool tone)
// moves the expectation with it.
import {
  DEFAULT_THEME_STATE,
  buildResolvedThemeTokens,
  resolveThemePack,
} from "@synara-web/theme/theme.logic";

const tokens = buildResolvedThemeTokens(resolveThemePack(DEFAULT_THEME_STATE, "light"), "light");

/** `semanticIconColor("secondary")` of `useTheme` when no theme was chosen. */
export const DEFAULT_LIGHT_ICON_SECONDARY: string = tokens.derived.iconSecondary;
