#!/usr/bin/env node
// FILE: apps/lynx/scripts/typecheck-app.mjs
// Purpose: `tsc -p tsconfig.app.json`, minus diagnostics in upstream DOM modules that the
//   Lynx bundle never loads.
//
// Lynx compiles upstream modules directly. `tsconfig.app.json` `paths` point `~/…` imports
// of DOM components at their Lynx ports, but upstream also imports some of them relatively
// (`../../components/ui/sidebar`), and `paths` cannot redirect a relative import. Such a
// module then joins the type program and fails against Lynx's element types (`div` is not
// a Lynx element), although the bundle never loads it: the import is type-only and erased,
// or `lynxResourceReplacements` swaps the module after resolution.
//
// `UPSTREAM_DOM_MODULES` lists those modules with the reason each stays out of the bundle.
// Diagnostics inside them are dropped; every other diagnostic fails the check. An entry
// whose file no longer reports anything fails too, so the list cannot outlive its cause.
//
//   node scripts/typecheck-app.mjs

import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const lynxRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Upstream modules in the type program that the Lynx bundle does not load. */
export const UPSTREAM_DOM_MODULES = [
  {
    file: "../web/src/lib/hosts/ExecutionFolderPicker.tsx",
    reason:
      "wsNativeApi.ts imports it relatively; the bundle loads adapters/ExecutionFolderPicker.lynx.ts",
  },
  {
    file: "../web/src/components/ui/sidebar.tsx",
    reason: "lib/hosts/workspaceFrame.ts imports a type from it; the import is erased",
  },
  // The DOM primitives the two modules above import relatively.
  { file: "../web/src/components/ui/button-group.tsx", reason: "imported by ui/sidebar.tsx" },
  { file: "../web/src/components/ui/dialog.tsx", reason: "imported by ExecutionFolderPicker.tsx" },
  { file: "../web/src/components/ui/input.tsx", reason: "imported by ExecutionFolderPicker.tsx" },
  { file: "../web/src/components/ui/sheet.tsx", reason: "imported by ui/sidebar.tsx" },
  { file: "../web/src/components/ui/skeleton.tsx", reason: "imported by ui/sidebar.tsx" },
  {
    file: "../web/src/lib/hosts/FolderPathInput.tsx",
    reason: "imported by ExecutionFolderPicker.tsx",
  },
  {
    file: "../web/src/components/ui/autocomplete.tsx",
    reason: "imported by lib/hosts/FolderPathInput.tsx",
  },
  {
    file: "../web/src/components/ui/kbd.tsx",
    reason:
      "contextMenuFallback.ts imports it relatively; the bundle loads adapters/contextMenuFallback.lynx.ts",
  },
];

/** Groups `tsc --pretty false` output into one entry per diagnostic, with its file. */
export function parseDiagnostics(output) {
  const diagnostics = [];
  for (const line of output.split("\n")) {
    const match = /^(.+?)\(\d+,\d+\): (?:error|warning|message|suggestion) TS\d+/.exec(line);
    if (match) diagnostics.push({ file: match[1].replaceAll("\\", "/"), lines: [line] });
    else if (line.trim() !== "" && diagnostics.length > 0) diagnostics.at(-1).lines.push(line);
    else if (line.trim() !== "") diagnostics.push({ file: null, lines: [line] });
  }
  return diagnostics;
}

/** Splits diagnostics into the ones that count and the listed modules that reported none. */
export function filterDiagnostics(diagnostics, modules = UPSTREAM_DOM_MODULES) {
  const listed = new Set(modules.map((module) => module.file));
  const seen = new Set();
  const kept = [];
  for (const diagnostic of diagnostics) {
    if (diagnostic.file !== null && listed.has(diagnostic.file)) seen.add(diagnostic.file);
    else kept.push(diagnostic);
  }
  return { kept, stale: modules.filter((module) => !seen.has(module.file)) };
}

function main() {
  const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");
  const result = spawnSync(
    process.execPath,
    [tsc, "-p", "tsconfig.app.json", "--pretty", "false"],
    {
      cwd: lynxRoot,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
    },
  );
  if (result.error) throw result.error;
  const diagnostics = parseDiagnostics(`${result.stdout}${result.stderr}`);
  const { kept, stale } = filterDiagnostics(diagnostics);
  for (const diagnostic of kept) console.log(diagnostic.lines.join("\n"));
  for (const module of stale) {
    console.log(
      `typecheck-app: ${module.file} reports no diagnostics; remove it from UPSTREAM_DOM_MODULES`,
    );
  }
  // A non-zero exit with nothing parsed is a crash, not a clean run.
  const crashed = result.status !== 0 && diagnostics.length === 0;
  if (crashed) console.log(`typecheck-app: tsc exited ${result.status} without diagnostics`);
  process.exitCode = kept.length > 0 || stale.length > 0 || crashed ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
