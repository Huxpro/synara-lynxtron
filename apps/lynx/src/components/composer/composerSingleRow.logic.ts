/** The row's fixed controls and paddings: upstream's pill keeps a 600px editor slot in a 736px column. */
const SINGLE_ROW_CHROME_PX = 136;
/** Upstream `SLOT_FIT_MARGIN_PX`: a line at the edge must not flip the layout on every keystroke. */
const SLOT_FIT_MARGIN_PX = 2;
const WIDE_CHARACTER = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/;

function estimatedLineWidthPx(text: string, fontSizePx: number): number {
  let width = 0;
  for (const character of text) {
    width += fontSizePx * (WIDE_CHARACTER.test(character) ? 1 : 0.6);
  }
  return width;
}

/**
 * Upstream's `useComposerSingleRow`: the thread composer is one pill-shaped row while its
 * draft is a single line that fits beside the row's controls. Lynx cannot measure the
 * line, so its width is estimated on the wide side and the layout leaves the row early.
 */
export function resolveComposerSingleRow(input: {
  readonly eligible: boolean;
  readonly text: string;
  readonly surfaceWidthPx: number;
  readonly chatFontSizePx: number;
}): boolean {
  if (!input.eligible || input.text.includes("\n")) return false;
  const slotWidthPx = input.surfaceWidthPx - SINGLE_ROW_CHROME_PX;
  if (slotWidthPx <= 0) return false;
  return estimatedLineWidthPx(input.text, input.chatFontSizePx) <= slotWidthPx - SLOT_FIT_MARGIN_PX;
}

const CHAT_COLUMN_MAX_WIDTH_PX = 736;
/** The tray's 4px padding and 1px border on each side. */
const TRAY_INSET_PX = 10;

/** The surface's width before it is measured: the chat column (gutters of 20px from 640px, else 12px) less the tray. */
export function resolveComposerSurfaceWidthPx(paneWidthPx: number | null | undefined): number {
  if (!Number.isFinite(paneWidthPx) || (paneWidthPx ?? 0) <= 0) {
    return CHAT_COLUMN_MAX_WIDTH_PX - TRAY_INSET_PX;
  }
  const gutterPx = paneWidthPx! >= 640 ? 40 : 24;
  return Math.min(CHAT_COLUMN_MAX_WIDTH_PX, paneWidthPx! - gutterPx) - TRAY_INSET_PX;
}
