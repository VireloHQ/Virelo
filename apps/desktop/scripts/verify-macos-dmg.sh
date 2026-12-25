#!/usr/bin/env bash
set -euo pipefail

dmg=${1:?Provide a Virelo DMG}
arch=${2:?Provide arm64 or x86_64}
mount_dir=$(mktemp -d)
mounted=false
cleanup() {
  if $mounted; then
    hdiutil detach "$mount_dir" >/dev/null
  fi
  rmdir "$mount_dir"
}
trap cleanup EXIT
hdiutil attach -readonly -nobrowse -mountpoint "$mount_dir" "$dmg" >/dev/null
mounted=true
test "$(readlink "$mount_dir/Applications")" = /Applications
app="$mount_dir/Virelo.app"
runtime="$app/Contents/Resources/runtime"
codesign --verify --deep --strict "$app"
for binary in "$app/Contents/MacOS/virelo-desktop" "$runtime/mpv/libmpv.2.dylib" "$runtime/bin/node"; do
  lipo "$binary" -verify_arch "$arch"
done
"$runtime/bin/ffprobe" -version
"$runtime/bin/node" "$runtime/server/dist/cli.js" --version
echo "PASS mounted $arch DMG, Applications link, bundle signature and media runtime"
