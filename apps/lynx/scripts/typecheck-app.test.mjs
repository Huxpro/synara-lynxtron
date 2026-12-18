import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { UPSTREAM_DOM_MODULES, filterDiagnostics, parseDiagnostics } from "./typecheck-app.mjs";

const lynxRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const OUTPUT = [
  "../web/src/components/ui/sidebar.tsx(165,7): error TS2339: Property 'div' does not exist on type 'JSX.IntrinsicElements'.",
  "src/app/App.tsx(3,1): error TS2322: Type 'A' is not assignable to type 'B'.",
  "  Types of property 'x' are incompatible.",
  "../web/src/store.ts(9,2): error TS2304: Cannot find name 'q'.",
  "",
].join("\n");

test("keeps a diagnostic together with its continuation lines", () => {
  const diagnostics = parseDiagnostics(OUTPUT);
  assert.deepEqual(
    diagnostics.map((diagnostic) => [diagnostic.file, diagnostic.lines.length]),
    [
      ["../web/src/components/ui/sidebar.tsx", 1],
      ["src/app/App.tsx", 2],
      ["../web/src/store.ts", 1],
    ],
  );
});

test("drops only diagnostics inside a listed module", () => {
  const modules = [{ file: "../web/src/components/ui/sidebar.tsx", reason: "type-only" }];
  const { kept, stale } = filterDiagnostics(parseDiagnostics(OUTPUT), modules);
  assert.deepEqual(
    kept.map((diagnostic) => diagnostic.file),
    ["src/app/App.tsx", "../web/src/store.ts"],
  );
  assert.deepEqual(stale, []);
});

test("reports a listed module that no longer fails", () => {
  const modules = [{ file: "../web/src/components/ui/gone.tsx", reason: "type-only" }];
  const { kept, stale } = filterDiagnostics(parseDiagnostics(OUTPUT), modules);
  assert.equal(kept.length, 3);
  assert.deepEqual(stale, modules);
});

test("keeps output that is not a file diagnostic", () => {
  const { kept } = filterDiagnostics(parseDiagnostics("error TS5083: Cannot read file 'x'.\n"), []);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].file, null);
});

test("lists only upstream files that exist, each with a reason", () => {
  for (const module of UPSTREAM_DOM_MODULES) {
    assert.match(module.file, /^\.\.\/web\/src\//);
    assert.ok(existsSync(path.resolve(lynxRoot, module.file)), module.file);
    assert.ok(module.reason.length > 0, module.file);
  }
});
