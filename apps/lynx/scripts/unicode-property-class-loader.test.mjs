import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  expandUnicodeProperty,
  rewriteUnicodePropertyClasses,
} from "./unicode-property-class-loader.mjs";

const config = readFileSync(new URL("../lynx.config.ts", import.meta.url), "utf8");
const listed = /UNICODE_PROPERTY_CLASS_SOURCES: readonly string\[\] = \[([^\]]*)\]/.exec(
  config,
)?.[1];
const sources = [...(listed ?? "").matchAll(/"([^"]+)"/g)].map((match) => match[1]);

test("an expanded class holds exactly the property's code points", () => {
  for (const name of ["Zs", "P"]) {
    const property = new RegExp(`^\\p{${name}}$`, "u");
    const expanded = new RegExp(`^[${expandUnicodeProperty(name)}]$`, "u");
    for (let codePoint = 0; codePoint <= 0x10ffff; codePoint += 1) {
      const character = String.fromCodePoint(codePoint);
      if (property.test(character) !== expanded.test(character)) {
        assert.fail(`\\p{${name}} and its expansion disagree at U+${codePoint.toString(16)}`);
      }
    }
  }
});

test("a property outside a character class is refused, not rewritten", () => {
  assert.equal(rewriteUnicodePropertyClasses(String.raw`/[\t\p{Zs}]+/u`).includes("\\p{"), false);
  assert.throws(() => rewriteUnicodePropertyClasses(String.raw`/\p{Zs}+/u`), /character class/);
  assert.throws(() => rewriteUnicodePropertyClasses(String.raw`/[a]\p{Zs}/u`), /character class/);
});

test("each listed upstream file still needs the rewrite and survives it", () => {
  assert.ok(sources.length > 0);
  for (const source of sources) {
    const text = readFileSync(new URL(`../../../${source}`, import.meta.url), "utf8");
    // An entry without a property escape is stale: upstream dropped them.
    assert.match(text, /\\p\{/, source);
    const rewritten = rewriteUnicodePropertyClasses(text);
    assert.doesNotMatch(rewritten, /\\p\{/, source);
    // The members are `\u{...}`, which only a `u`-flag expression reads as code points.
    for (const line of text.split("\n")) {
      if (!line.includes("\\p{")) continue;
      const literalFlags = /\/([a-z]*)[;,]?\s*$/.exec(line.trimEnd())?.[1];
      if (literalFlags !== undefined) assert.match(literalFlags, /u/, `${source}: ${line.trim()}`);
    }
    assert.doesNotMatch(text, /new RegExp\([^)]*\\p\{[^)]*\)(?!.*u)/s, source);
  }
});
