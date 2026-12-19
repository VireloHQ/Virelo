#!/usr/bin/env bash
set -euo pipefail
# Isolate all media and server data. No application registration is performed.
dir=$(mktemp -d)
export VIRELO_TEST_PROFILE="$dir/profile"
ffmpeg -nostdin -v error -f lavfi -i testsrc2=s=640x360:r=24 -t 30 -c:v libx264 -preset ultrafast "$dir/sample.mkv"
"${CARGO_TARGET_DIR:-src-tauri/target}/debug/virelo-desktop" "$dir/sample.mkv" >"$dir/app.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
for _ in {1..180}; do
  if grep -q 'Native frame ready' "$dir/app.log"; then
    echo 'PASS libmpv reports playback readiness in the native macOS application'
    exit 0
  fi
  if ! kill -0 "$pid" 2>/dev/null; then break; fi
  sleep .2
done
tail -40 "$dir/app.log"
exit 1
