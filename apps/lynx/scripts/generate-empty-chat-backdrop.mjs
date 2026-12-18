// Bakes upstream's landing backdrop (apps/web/src/components/chat/EmptyChatBackdrop.tsx, the
// "temple" style) into one static dot image per theme. Upstream dithers the scene on a
// <canvas> at runtime; Lynx has no canvas, so the same levels, Bayer dither and stray-dot
// cleanup run here. The scene is 1600×900 CSS px anchored bottom-centre, which is what
// upstream draws for any pane up to that size.
//
// Not baked: the click ripples and the "gradient" style. Terms upstream derives from the pane
// size use REFERENCE_PANE.
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const here = dirname(fileURLToPath(import.meta.url));
const SCENE_PATH = resolve(here, "../../web/public/chat/empty-chat-scene.jpg");
const OUT_DIR = resolve(here, "../src/generated");

const CELL_PX = 2;
const SCENE_WIDTH_PX = 1600;
const SCENE_HEIGHT_PX = 900;
const REFERENCE_PANE = { width: 1000, height: 800 };
const DEVICE_SCALE = 2;
const SHARPEN_RADIUS_CELLS = 4;
const LIGHT_INK_SOFTEN = 0.28;
const LIGHT_SKY_MASK_END = 0.42;
const GROUND_DIM = { x: 0.55, y: 0.6, rx: 0.16, ry: 0.07, amount: 0.18 };
const STRAY_RADIUS_CELLS = 2;
// Upstream thins the dots to QUIET_FLOOR inside the box around its quiet elements. The box of
// the composer's control row includes a hidden 1px child at the window origin, so as measured
// in Electron it reaches from the pane's top-left to the row's right and bottom edges: 359px
// right of the pane's centre and 123px above its bottom.
const QUIET_FLOOR = 0.6;
const QUIET_PADDING_PX = 12;
const QUIET_FEATHER_PX = 72;
const QUIET_RIGHT_OF_CENTRE_PX = 359;
const QUIET_ABOVE_BOTTOM_PX = 123;
const DEFAULT_ACCENT = "#0169cc";
const SCENE_LEVELS = {
  dark: {
    low: 0.14,
    high: 0.9,
    max: 0.85,
    fadeFrom: 0,
    fade: 0.12,
    thinFrom: 1,
    thinTo: 1,
    dot: 0.8,
    invert: false,
    blur: 0.6,
    sharpen: 0,
    sharpenFrom: 0,
    sharpenTo: 0,
    thinRight: 0,
  },
  light: {
    low: 0.6,
    high: 0.8,
    max: 1,
    fadeFrom: 0,
    fade: 0.12,
    thinFrom: 0.7,
    thinTo: 0.7,
    dot: 1,
    invert: true,
    blur: 0.3,
    sharpen: 1.6,
    sharpenFrom: 0.24,
    sharpenTo: 0.36,
    thinRight: 0.45,
  },
};
const BAYER_8 = Uint8Array.from(
  [
    0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60,
    28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47,
    7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
  ],
  (value) => Math.round(((value + 0.5) / 64) * 255),
);

function smoothstep(edge0, edge1, value) {
  if (edge0 === edge1) return value < edge0 ? 0 : 1;
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function quietFactor(sceneX, sceneY) {
  const dx = Math.max(
    0,
    sceneX - (SCENE_WIDTH_PX / 2 + QUIET_RIGHT_OF_CENTRE_PX + QUIET_PADDING_PX),
  );
  const dy = Math.max(0, sceneY - (SCENE_HEIGHT_PX - QUIET_ABOVE_BOTTOM_PX + QUIET_PADDING_PX));
  return QUIET_FLOOR + (1 - QUIET_FLOOR) * smoothstep(0, QUIET_FEATHER_PX, Math.hypot(dx, dy));
}

function luminanceAt(pixels, base) {
  return (0.2126 * pixels[base] + 0.7152 * pixels[base + 1] + 0.0722 * pixels[base + 2]) / 255;
}

async function blurredScene(cols, rows, blurCells) {
  return sharp(SCENE_PATH)
    .resize(cols, rows, { fit: "fill" })
    .removeAlpha()
    .blur(Math.max(0.3, blurCells))
    .raw()
    .toBuffer();
}

async function buildDensity(theme) {
  const levels = SCENE_LEVELS[theme];
  const cols = SCENE_WIDTH_PX / CELL_PX;
  const rows = SCENE_HEIGHT_PX / CELL_PX;
  const pixels = await blurredScene(cols, rows, levels.blur);
  const wide = levels.sharpen > 0 ? await blurredScene(cols, rows, SHARPEN_RADIUS_CELLS) : null;
  const { width, height } = REFERENCE_PANE;
  const paneLeft = (SCENE_WIDTH_PX - width) / 2;
  const paneTop = SCENE_HEIGHT_PX - height;
  const density = new Uint8Array(cols * rows);
  for (let row = 0; row < rows; row += 1) {
    const sceneY = row * CELL_PX + CELL_PX / 2;
    const y = sceneY - paneTop;
    const thin = 1 - (1 - levels.thinTo) * smoothstep(height * levels.thinFrom, height, y);
    const rowBottom = smoothstep(height * 0.45, height * 0.8, y);
    const sharpen =
      levels.sharpen *
      smoothstep(SCENE_HEIGHT_PX * levels.sharpenFrom, SCENE_HEIGHT_PX * levels.sharpenTo, sceneY);
    const fade =
      smoothstep(SCENE_HEIGHT_PX * levels.fadeFrom, SCENE_HEIGHT_PX * levels.fade, sceneY) * thin;
    if (fade === 0) continue;
    for (let col = 0; col < cols; col += 1) {
      const index = row * cols + col;
      const base = index * 3;
      let luminance = luminanceAt(pixels, base);
      if (wide) luminance += sharpen * (luminance - luminanceAt(wide, base));
      const tone = smoothstep(levels.low, levels.high, levels.invert ? 1 - luminance : luminance);
      if (tone === 0) continue;
      const x = col * CELL_PX - paneLeft;
      const right =
        levels.thinRight > 0
          ? 1 - levels.thinRight * rowBottom * smoothstep(width * 0.35, width * 0.85, x)
          : 1;
      const gx = (x - width * GROUND_DIM.x) / (width * GROUND_DIM.rx);
      const gy = (y - height * GROUND_DIM.y) / (height * GROUND_DIM.ry);
      const ground = 1 - GROUND_DIM.amount * Math.exp(-(gx * gx + gy * gy));
      density[index] = Math.round(
        255 * levels.max * tone * fade * right * ground * quietFactor(col * CELL_PX, sceneY),
      );
    }
  }
  return { cols, rows, density };
}

function ditherDots(density, cols, rows) {
  const dots = new Uint8Array(cols * rows);
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const index = row * cols + col;
      dots[index] = density[index] > BAYER_8[(row & 7) * 8 + (col & 7)] ? 1 : 0;
    }
  }
  const clean = dots.slice();
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const index = row * cols + col;
      if (!dots[index]) continue;
      let lonely = true;
      for (let dy = -STRAY_RADIUS_CELLS; dy <= STRAY_RADIUS_CELLS && lonely; dy += 1) {
        const y = row + dy;
        if (y < 0 || y >= rows) continue;
        for (let dx = -STRAY_RADIUS_CELLS; dx <= STRAY_RADIUS_CELLS; dx += 1) {
          const x = col + dx;
          if ((dx !== 0 || dy !== 0) && x >= 0 && x < cols && dots[y * cols + x]) {
            lonely = false;
            break;
          }
        }
      }
      if (lonely) clean[index] = 0;
    }
  }
  return clean;
}

/**
 * Upstream's light theme fades the finished dots in from the top of the pane
 * (`LIGHT_SKY_MASK`), so it scales their opacity, not their density.
 */
function skyOpacity(theme, row) {
  if (theme !== "light") return 1;
  const y = row * CELL_PX + CELL_PX / 2 - (SCENE_HEIGHT_PX - REFERENCE_PANE.height);
  return Math.min(1, Math.max(0, y / (REFERENCE_PANE.height * LIGHT_SKY_MASK_END)));
}

/** Upstream's per-cell mask: `radial-gradient(circle, #000 <dot>px, transparent <dot + 0.4>px)`. */
function dotStamp(dotRadius) {
  const size = CELL_PX * DEVICE_SCALE;
  const stamp = new Uint8Array(size * size);
  for (let j = 0; j < size; j += 1) {
    for (let i = 0; i < size; i += 1) {
      const distance = Math.hypot(
        (i + 0.5) / DEVICE_SCALE - CELL_PX / 2,
        (j + 0.5) / DEVICE_SCALE - CELL_PX / 2,
      );
      const alpha = Math.min(1, Math.max(0, 1 - (distance - dotRadius) / 0.4));
      stamp[j * size + i] = Math.round(alpha * 255);
    }
  }
  return stamp;
}

function inkColor(theme) {
  const channels = [1, 3, 5].map((start) =>
    Number.parseInt(DEFAULT_ACCENT.slice(start, start + 2), 16),
  );
  return theme === "light"
    ? channels.map((channel) => Math.round(channel + (255 - channel) * LIGHT_INK_SOFTEN))
    : channels;
}

async function writeBackdrop(theme) {
  const { cols, rows, density } = await buildDensity(theme);
  const dots = ditherDots(density, cols, rows);
  const stampSize = CELL_PX * DEVICE_SCALE;
  const stamp = dotStamp(SCENE_LEVELS[theme].dot);
  const outWidth = cols * stampSize;
  const outHeight = rows * stampSize;
  const [red, green, blue] = inkColor(theme);
  const out = Buffer.alloc(outWidth * outHeight * 4);
  let dotCount = 0;
  for (let row = 0; row < rows; row += 1) {
    const sky = skyOpacity(theme, row);
    if (sky === 0) continue;
    for (let col = 0; col < cols; col += 1) {
      if (!dots[row * cols + col]) continue;
      dotCount += 1;
      for (let j = 0; j < stampSize; j += 1) {
        for (let i = 0; i < stampSize; i += 1) {
          const base = ((row * stampSize + j) * outWidth + col * stampSize + i) * 4;
          out[base] = red;
          out[base + 1] = green;
          out[base + 2] = blue;
          out[base + 3] = Math.round(stamp[j * stampSize + i] * sky);
        }
      }
    }
  }
  const file = resolve(OUT_DIR, `empty-chat-backdrop-${theme}.png`);
  const info = await sharp(out, { raw: { width: outWidth, height: outHeight, channels: 4 } })
    .png({ palette: true, colours: 64, compressionLevel: 9, effort: 10 })
    .toFile(file);
  console.log(
    `generate-empty-chat-backdrop: ${theme} ${outWidth}×${outHeight}, ${dotCount} dots, ${Math.round(info.size / 1024)} KB`,
  );
}

mkdirSync(OUT_DIR, { recursive: true });
await writeBackdrop("dark");
await writeBackdrop("light");
