import { readFileSync } from "node:fs";

import { describe, expect, it } from "@rstest/core";

import { HUGEICON_SVG } from "../../generated/hugeicons.generated";
import { hugeiconSvg } from "../../lib/hugeicons.lynx";
import { RAIL_CENTRAL_GLYPH_NAMES, RAIL_HUGEICON_GLYPH_NAMES } from "./AppRail.lynx";

const upstreamRail = readFileSync(
  new URL("../../../../web/src/components/AppRail.tsx", import.meta.url),
  "utf8",
);
const railSource = readFileSync(new URL("./AppRail.lynx.tsx", import.meta.url), "utf8");

/**
 * `{ id: [idle, active] }` from upstream's `RAIL_SINGLE_GLYPHS` table (`RAIL_HUGEICON_GLYPHS`
 * before v2.0.0). Mates is left out: its glyph is SynMate's own mark, not a Hugeicon, and
 * has its own test below.
 */
function upstreamHugeiconGlyphs(): Record<string, readonly [string, string]> {
  const table = /const RAIL_SINGLE_GLYPHS[^=]*=\s*\{([\s\S]*?)\n\};/.exec(upstreamRail)?.[1];
  if (!table) throw new Error("RAIL_SINGLE_GLYPHS not found in upstream's AppRail.tsx");
  const glyphs: Record<string, readonly [string, string]> = {};
  for (const [, id, icon] of table.matchAll(/(\w+): sameGlyphs\((\w+)\)/g)) {
    glyphs[id!] = [icon!, icon!];
  }
  for (const [, id, idle, active] of table.matchAll(/(\w+): \{ idle: (\w+), active: (\w+) \}/g)) {
    glyphs[id!] = [idle!, active!];
  }
  expect(glyphs.mates).toEqual(["MatesMarkIcon", "MatesMarkIcon"]);
  delete glyphs.mates;
  return glyphs;
}

describe("app rail glyphs", () => {
  it("draws upstream's Mates mark, generated from its component", async () => {
    const { generatedSource } = await import("../../../scripts/generate-mates-mark.mjs");
    const upstreamMark = readFileSync(
      new URL("../../../../web/src/components/mates/MatesMarkIcon.tsx", import.meta.url),
      "utf8",
    );
    const generated = readFileSync(
      new URL("../../generated/matesMark.generated.ts", import.meta.url),
      "utf8",
    );
    // Stale after an upstream change: run `bun run generate:mates-mark`.
    expect(generated).toBe(generatedSource(upstreamMark));
    expect(railSource).toContain('if (props.id === "mates")');
    expect(railSource).toContain("colorizeLynxSvg(MATES_MARK_SVG, color)");
    expect(railSource).toContain("matesAvailable: true,");
  });

  it("names the same Hugeicon as upstream for every rail item, at rest and active", () => {
    const upstream = upstreamHugeiconGlyphs();
    expect(Object.keys(upstream).length).toBeGreaterThan(0);
    expect(
      Object.fromEntries(
        Object.entries(RAIL_HUGEICON_GLYPH_NAMES).map(([id, glyph]) => [
          id,
          [glyph.idle, glyph.active],
        ]),
      ),
    ).toEqual(upstream);
  });

  it("names upstream's Central icons for Kanban, Settings and More", () => {
    expect(upstreamRail).toContain(`kanban: "${RAIL_CENTRAL_GLYPH_NAMES.kanban}"`);
    expect(upstreamRail).toContain(`settings: "${RAIL_CENTRAL_GLYPH_NAMES.settings}"`);
    expect(upstreamRail).toContain(`railCentralGlyphs("${RAIL_CENTRAL_GLYPH_NAMES.more}")`);
    // Outline at rest, the fill set while active (upstream `railCentralGlyphs`).
    for (const name of Object.values(RAIL_CENTRAL_GLYPH_NAMES)) {
      expect(railSource).toContain(`"@synara-central-icons/${name}.svg?raw"`);
      expect(railSource).toContain(`"@synara-central-icons-fill/${name}.svg?raw"`);
    }
  });

  it("draws them from upstream's paths, not the Tabler stand-ins", () => {
    expect(railSource).not.toContain('"../../lib/icons.lynx"');
    expect(railSource).not.toContain("PullRequestCompareIcon");
    // Home07Icon's roof, and the hub's stroke glyph (upstream v1.0.4 dropped its solid
    // active twin): upstream's own drawings and options.
    expect(HUGEICON_SVG.HomeIcon).toContain('stroke-width="1.5"');
    expect(HUGEICON_SVG.HomeIcon).toContain('viewBox="0 0 24 24"');
    expect(HUGEICON_SVG.HubIcon).toContain('fill="none"');
    expect(hugeiconSvg("HomeIcon", 2)).toContain('stroke-width="2"');
    expect(hugeiconSvg("HomeIcon", 2)).not.toContain('stroke-width="1.5"');
  });
});
