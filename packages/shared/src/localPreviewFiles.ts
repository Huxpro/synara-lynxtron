export const LOCAL_IMAGE_ROUTE_PATH = "/api/local-image" as const;
export const LOCAL_PDF_PAGE_ROUTE_PATH = "/api/local-pdf-page" as const;

export const SUPPORTED_LOCAL_IMAGE_EXTENSIONS = [
  ".avif",
  ".bmp",
  ".gif",
  ".heic",
  ".heif",
  ".ico",
  ".jpeg",
  ".jpg",
  ".png",
  ".svg",
  ".tiff",
  ".webp",
] as const;

const SUPPORTED_LOCAL_IMAGE_EXTENSIONS_SET: ReadonlySet<string> = new Set(
  SUPPORTED_LOCAL_IMAGE_EXTENSIONS,
);

export function lowerCaseExtensionOf(filePath: string): string | null {
  const dot = filePath.lastIndexOf(".");
  if (dot < 0) return null;
  return filePath.slice(dot).toLowerCase();
}

export function isSupportedLocalImagePath(filePath: string): boolean {
  const extension = lowerCaseExtensionOf(filePath);
  return extension !== null && SUPPORTED_LOCAL_IMAGE_EXTENSIONS_SET.has(extension);
}

export const SUPPORTED_LOCAL_PDF_EXTENSION = ".pdf" as const;

export function isSupportedLocalPdfPath(filePath: string): boolean {
  return lowerCaseExtensionOf(filePath) === SUPPORTED_LOCAL_PDF_EXTENSION;
}

// Codec support inside these containers isn't guaranteed (HEVC or ProRes `.mov`), so video surfaces need a download fallback on error.
export const SUPPORTED_LOCAL_VIDEO_EXTENSIONS = [".m4v", ".mov", ".mp4", ".ogv", ".webm"] as const;

const SUPPORTED_LOCAL_VIDEO_EXTENSIONS_SET: ReadonlySet<string> = new Set(
  SUPPORTED_LOCAL_VIDEO_EXTENSIONS,
);

export function isSupportedLocalVideoPath(filePath: string): boolean {
  const extension = lowerCaseExtensionOf(filePath);
  return extension !== null && SUPPORTED_LOCAL_VIDEO_EXTENSIONS_SET.has(extension);
}

export function isSupportedLocalPreviewFilePath(filePath: string): boolean {
  return (
    isSupportedLocalImagePath(filePath) ||
    isSupportedLocalVideoPath(filePath) ||
    isSupportedLocalPdfPath(filePath)
  );
}

// Fork: keep these literals aligned with SUPPORTED_LOCAL_IMAGE_EXTENSIONS and
// SUPPORTED_LOCAL_VIDEO_EXTENSIONS (apps/lynx/src/platform/localPreviewFiles.lynx.test.ts
// compares them). Upstream builds them with Array.map + String.replaceAll at module
// evaluation time, which the ReactLynx main-thread runtime does not support.
export const SUPPORTED_LOCAL_IMAGE_EXTENSION_REGEX: RegExp =
  /\.(?:avif|bmp|gif|heic|heif|ico|jpeg|jpg|png|svg|tiff|webp)$/i;

export const SUPPORTED_LOCAL_VIDEO_EXTENSION_REGEX: RegExp = /\.(?:m4v|mov|mp4|ogv|webm)$/i;
