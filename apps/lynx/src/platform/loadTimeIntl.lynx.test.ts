import { describe, expect, it } from "@rstest/core";
import { readFileSync } from "node:fs";

import { Intl as loadTimeIntl } from "./loadTimeIntl.lynx";

const config = readFileSync(new URL("../../lynx.config.ts", import.meta.url), "utf8");
const listed = /LOAD_TIME_INTL_WEB_SOURCES: readonly string\[\] = \[([^\]]*)\]/.exec(config)?.[1];
const sources = [...(listed ?? "").matchAll(/"([^"]+)"/g)].map((match) => match[1]!);

describe("load-time Intl port", () => {
  it("is the engine's Intl wherever the engine has one", () => {
    expect(loadTimeIntl).toBe(globalThis.Intl);
  });

  it("lists only upstream files that still build a formatter while they load", () => {
    expect(sources.length).toBeGreaterThan(0);
    for (const source of sources) {
      const text = readFileSync(new URL(`../../../web/src/${source}`, import.meta.url), "utf8");
      // A top-level `const X = new Intl.…`; an entry without one is stale.
      expect({ source, loadTime: /^(?:export )?const \w+ = new Intl\./m.test(text) }).toEqual({
        source,
        loadTime: true,
      });
    }
  });
});
