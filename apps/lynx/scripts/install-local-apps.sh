#!/usr/bin/env bash
# Builds Synara Canary (Electron) and Synara Lynxtron (Lynx renderer) from one commit and installs both apps.
# Usage: apps/lynx/scripts/install-local-apps.sh [git-ref]   (default: origin/main)
set -euo pipefail

ref="${1:-origin/main}"
script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source_dir="${SYNARA_LOCAL_APPS_SOURCE:-$HOME/.cache/synara-lynxtron/source}"
lynx_home="${SYNARA_LYNXTRON_HOME:-$HOME/.synara-lynxtron}"
apps_dir="${SYNARA_LOCAL_APPS_DIR:-/Applications}"
node_bin="${SYNARA_LOCAL_APPS_NODE:-$(command -v node || true)}"
electron_app="Synara Canary.app"
electron_bundle_id="com.emanueledipietro.synara.canary"
lynx_app="Synara Lynxtron.app"
lynx_bundle_id="com.synara.lynxtron"

fail() {
  echo "install-local-apps: $*" >&2
  exit 1
}

[[ "$(uname -s)" == "Darwin" && "$(uname -m)" == "arm64" ]] || fail "only macOS arm64 is supported"
[[ -x "$node_bin" ]] && "$node_bin" --version >/dev/null || fail "set SYNARA_LOCAL_APPS_NODE to a working node binary"
command -v bun >/dev/null || fail "bun is required"

check_replaceable() {
  local dest="$apps_dir/$1" expected="$2"
  [[ -e "$dest" ]] || return 0
  local actual
  actual="$(/usr/libexec/PlistBuddy -c "Print :CFBundleIdentifier" "$dest/Contents/Info.plist" 2>/dev/null || true)"
  [[ "$actual" == "$expected" ]] || fail "$dest belongs to '$actual', not $expected; refusing to replace it"
  if pgrep -f "$dest/Contents/MacOS/" >/dev/null; then
    fail "$dest is running; quit it first"
  fi
}
check_replaceable "$electron_app" "$electron_bundle_id"
check_replaceable "$lynx_app" "$lynx_bundle_id"

if [[ ! -d "$source_dir/.git" ]]; then
  mkdir -p "$(dirname "$source_dir")"
  git clone "$(git -C "$script_dir" remote get-url origin)" "$source_dir"
fi
cd "$source_dir"
[[ -z "$(git status --porcelain --untracked-files=no)" ]] || fail "$source_dir has local edits"
git fetch --quiet origin
git checkout --quiet --detach "$ref"
commit="$(git rev-parse HEAD)"
echo "install-local-apps: building $commit in $source_dir"

export PATH="$(dirname "$node_bin"):$HOME/.cargo/bin:$PATH"
# The Cua Driver build checks its pinned rustc; select it per process instead of changing the rustup default.
export RUSTUP_TOOLCHAIN="${RUSTUP_TOOLCHAIN:-$("$node_bin" -p 'require("./packages/shared/src/cuaDriverRelease.json").rustVersion')}"
export SDKROOT="${SDKROOT:-$(xcrun --sdk macosx --show-sdk-path)}"
out_dir="$(mktemp -d "${TMPDIR:-/tmp}/synara-local-apps.XXXXXX")"
lsregister=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
# Staged copies get registered with LaunchServices; unregister them so the bundle IDs resolve to the installed apps.
cleanup() {
  find "$out_dir" -maxdepth 4 -name '*.app' -type d -prune -exec "$lsregister" -u {} \; 2>/dev/null || true
  rm -rf "$out_dir"
}
trap cleanup EXIT

# Some Xcode installs do not search the macOS platform's SwiftUI macro plugins, which the AppSnap helper needs.
printf 'import SwiftUI\nstruct Probe: View { @State var value = 0\n var body: some View { Text("") } }\n' >"$out_dir/probe.swift"
if ! xcrun swiftc -typecheck "$out_dir/probe.swift" >/dev/null 2>&1; then
  plugins="$(xcode-select -p)/Platforms/MacOSX.platform/Developer/usr/lib/swift/host/plugins"
  frontend="$(xcrun -f swift-frontend)"
  printf '#!/bin/sh\nif [ "$1" = -frontend ]; then exec "%s" "$@" -plugin-path "%s"; fi\nexec "%s" "$@"\n' \
    "$frontend" "$plugins" "$frontend" >"$out_dir/swift-frontend"
  chmod +x "$out_dir/swift-frontend"
  export SWIFT_DRIVER_SWIFT_FRONTEND_EXEC="$out_dir/swift-frontend"
  xcrun swiftc -typecheck "$out_dir/probe.swift" >/dev/null || fail "SwiftUI macros still unavailable"
fi

bun install --frozen-lockfile

bun run dist:desktop:artifact -- --platform mac --target dmg --arch arm64 --flavor canary \
  --output-dir "$out_dir/electron"

bun run --cwd apps/server build
# Lynxtron 0.0.34 runtimes carry no fuse wire, so lynxtron-builder fails after the app is packed; accept only that failure.
(
  cd apps/lynx
  bun run build
  if ! bunx lynxtron-builder --publish never --mac dir \
    -c.productName="Synara Lynxtron" -c.appId="$lynx_bundle_id" \
    -c.directories.output="$out_dir/lynx" 2>&1 | tee "$out_dir/lynx-builder.log"; then
    grep -q "Unable to locate a Lynxtron fuse wire" "$out_dir/lynx-builder.log" || exit 1
  fi
)

dmg="$(find "$out_dir/electron" -maxdepth 1 -name '*.dmg' | head -n 1)"
[[ -n "$dmg" ]] || fail "Electron DMG missing in $out_dir/electron"
mount_dir="$out_dir/mount"
mkdir -p "$mount_dir"
hdiutil attach -quiet -nobrowse -readonly -mountpoint "$mount_dir" "$dmg"
ditto "$mount_dir/$electron_app" "$out_dir/$electron_app"
hdiutil detach -quiet "$mount_dir"

built_lynx="$(find "$out_dir/lynx" -maxdepth 2 -name "$lynx_app" -type d | head -n 1)"
[[ -n "$built_lynx" && -f "$built_lynx/Contents/Resources/app.asar" ]] || fail "$lynx_app missing in $out_dir/lynx"
# The builder stops before the helper hook's afterPack, so drop its marker-owned Helper placeholder here.
helper_shim="$built_lynx/Contents/Frameworks/Synara Lynxtron Helper.app"
[[ -e "$helper_shim/.synara-lynxtron-missing-helper-shim" ]] && rm -rf "$helper_shim"
plist="$built_lynx/Contents/Info.plist"
# Apps opened from Finder or the Dock get no shell environment, so the owned-backend settings live in LSEnvironment.
/usr/libexec/PlistBuddy -c "Add :LSEnvironment dict" "$plist" 2>/dev/null || true
set_plist() {
  /usr/libexec/PlistBuddy -c "Delete :$1" "$plist" 2>/dev/null || true
  /usr/libexec/PlistBuddy -c "Add :$1 string $2" "$plist"
}
set_plist LSEnvironment:SYNARA_LYNX_OWN_BACKEND 1
set_plist LSEnvironment:SYNARA_LYNX_USER_DATA_DIR "$lynx_home"
set_plist LSEnvironment:SYNARA_LYNX_BACKEND_HOME "$lynx_home/backend"
set_plist LSEnvironment:SYNARA_LYNX_SERVER_ENTRY "$source_dir/apps/server/dist/index.mjs"
set_plist LSEnvironment:SYNARA_LYNX_NODE_EXECUTABLE "$node_bin"
set_plist SynaraSourceCommit "$commit"
codesign --force --deep --sign - "$built_lynx"

check_replaceable "$electron_app" "$electron_bundle_id"
check_replaceable "$lynx_app" "$lynx_bundle_id"
rm -rf "${apps_dir:?}/$electron_app" "${apps_dir:?}/$lynx_app"
ditto "$out_dir/$electron_app" "$apps_dir/$electron_app"
ditto "$built_lynx" "$apps_dir/$lynx_app"
"$lsregister" -f "$apps_dir/$electron_app" "$apps_dir/$lynx_app"

echo "install-local-apps: installed $commit"
echo "  $apps_dir/$electron_app  data: ~/.synara-canary"
echo "  $apps_dir/$lynx_app  data: $lynx_home"
