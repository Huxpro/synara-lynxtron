#!/usr/bin/env node
// Upstream's streamed-text reveal stepper, extracted verbatim; its hook wiring reads `matchMedia`.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { extractEventRouter } from "./generate-event-router.mjs";
import { generatedFileIsFresh, writeGeneratedFile } from "./format-generated.mjs";
export const SOURCE = "apps/web/src/hooks/useSmoothStreamedText.ts";
export function generateSmoothReveal(sourceText) {
  return extractEventRouter({
    sourceText,
    sourcePath: SOURCE,
    roots: ["createSmoothRevealState", "stepSmoothReveal"],
    globalPorts: {},
    generatorScript: "generate-smooth-reveal.mjs",
  });
}
export function runSmoothRevealGenerator(check = false) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."),
    output = path.join(root, "apps/lynx/src/generated/smoothReveal.generated.ts");
  const result = generateSmoothReveal(fs.readFileSync(path.join(root, SOURCE), "utf8"));
  if (check) {
    if (!generatedFileIsFresh(output, result.text)) {
      console.error("generate-smooth-reveal: generated source is stale");
      process.exitCode = 1;
    } else console.log("generate-smooth-reveal: up to date");
  } else {
    writeGeneratedFile(output, result.text);
    console.log("generate-smooth-reveal: wrote " + result.declarations.length + " declarations");
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  runSmoothRevealGenerator(process.argv.includes("--check"));
