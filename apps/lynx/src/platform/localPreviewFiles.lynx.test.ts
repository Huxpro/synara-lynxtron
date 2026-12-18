import {
  SUPPORTED_LOCAL_IMAGE_EXTENSION_REGEX,
  SUPPORTED_LOCAL_IMAGE_EXTENSIONS,
  SUPPORTED_LOCAL_VIDEO_EXTENSION_REGEX,
  SUPPORTED_LOCAL_VIDEO_EXTENSIONS,
} from "@synara/shared/localPreviewFiles";
import { describe, expect, it } from "@rstest/core";

// The fork writes these two regexes as literals (the ReactLynx main-thread runtime
// cannot build them at module evaluation time the way upstream does), so the
// literals are compared with upstream's extension lists here.
describe("local preview extension regexes", () => {
  for (const [name, regex, extensions] of [
    ["image", SUPPORTED_LOCAL_IMAGE_EXTENSION_REGEX, SUPPORTED_LOCAL_IMAGE_EXTENSIONS],
    ["video", SUPPORTED_LOCAL_VIDEO_EXTENSION_REGEX, SUPPORTED_LOCAL_VIDEO_EXTENSIONS],
  ] as const) {
    it(`lists exactly upstream's ${name} extensions`, () => {
      const alternatives = /^\\\.\(\?:(.+)\)\$$/.exec(regex.source)?.[1]?.split("|");
      expect(alternatives).toEqual(extensions.map((extension) => extension.slice(1)));
      expect(regex.flags).toBe("i");
    });
  }
});
