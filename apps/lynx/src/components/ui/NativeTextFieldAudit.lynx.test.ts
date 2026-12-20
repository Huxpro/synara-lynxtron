import { describe, expect, it } from "@rstest/core";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const sourceRoot = fileURLToPath(new URL("../../", import.meta.url));
const skipped = new Set(["dist", "generated", "node_modules", "output"]);

function files(directory: string, extension: RegExp): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return skipped.has(entry.name) ? [] : files(path, extension);
    return entry.isFile() && extension.test(entry.name) ? [path] : [];
  });
}

// Lynxtron draws native text from the element's top-left and ignores its padding and
// line-height (04-lynx-patterns P-127); only NativeTextField sizes the element to that.
describe("Native text fields", () => {
  it("renders every <textarea> and <input> through NativeTextField", () => {
    const allowed = new Set([
      "components/ui/native-text-field.lynx.tsx",
      // Host event probe: measures the raw element on purpose.
      "app/HostInputProbe.tsx",
    ]);
    const offenders = files(sourceRoot, /\.tsx?$/)
      .filter((file) => !/\.test\.tsx?$/.test(file) && !file.includes("/main/"))
      .filter((file) => !allowed.has(relative(sourceRoot, file)))
      .filter((file) =>
        /<(textarea|input)(\s|\/>)|createElement\(\s*["'](textarea|input)["']/.test(
          readFileSync(file, "utf8"),
        ),
      )
      .map((file) => relative(sourceRoot, file));
    expect(offenders).toEqual([]);
  });

  it("keeps padding and line-height off the native element", () => {
    const offenders = files(sourceRoot, /\.css$/).flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/([^{}]*\.LxTextField__native[^{}]*)\{([^}]*)\}/g)]
        .filter(([, selector = "", body = ""]) => {
          const ownRule =
            /\.LxTextField__native\s*$/.test(selector.trim()) && file.endsWith("primitives.css");
          return !ownRule && /(^|[\s;])(padding|line-height)[\w-]*\s*:/.test(body);
        })
        .map(([, selector = ""]) => `${relative(sourceRoot, file)}: ${selector.trim()}`),
    );
    expect(offenders).toEqual([]);
  });
});
