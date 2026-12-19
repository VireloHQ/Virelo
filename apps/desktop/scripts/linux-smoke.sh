#!/usr/bin/env bash
set -euo pipefail
# Run in a disposable X display, inside a dedicated D-Bus session.
: "${DISPLAY:?Run under xvfb-run}"
base="${CARGO_TARGET_DIR:-src-tauri/target}"
exe="$base/debug/virelo-desktop"
dir=$(mktemp -d)
export VIRELO_TEST_PROFILE="$dir/data" XDG_CONFIG_HOME="$dir/config" XDG_DATA_HOME="$dir/user" XDG_CACHE_HOME="$dir/cache"
export LIBGL_ALWAYS_SOFTWARE=1 WEBKIT_DISABLE_DMABUF_RENDERER=1
ffmpeg -v error -nostdin -f lavfi -i testsrc2=s=640x360:r=24 -t 30 -c:v libx264 -preset ultrafast "$dir/sample.mkv"
"$exe" "$dir/sample.mkv" >"$dir/app.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
for i in {1..180}; do
  if grep -q 'Native frame ready' "$dir/app.log"; then break; fi
  if ! kill -0 "$pid" 2>/dev/null; then cat "$dir/app.log"; exit 1; fi
  sleep .2
done
grep -q 'Native frame ready' "$dir/app.log" || { cat "$dir/app.log"; exit 1; }
window=$(xdotool search --onlyvisible --name '^Virelo$' | head -1)
xdotool windowfocus "$window" key space key 5 key i
sleep 1
# Verify a video (saturated pixels) and a populated header (bright text)
# independently. A successful decoder can still be hidden behind the WebView.
ffmpeg -v error -nostdin -f x11grab -window_id "$window" -i "$DISPLAY" -frames:v 1 -pix_fmt rgb24 -f rawvideo "$dir/frame.rgb"
width=$(xdotool getwindowgeometry --shell "$window" | sed -n 's/^WIDTH=//p')
node --input-type=module - "$dir/frame.rgb" "$width" <<'JS'
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const pixels=readFileSync(process.argv[2]),width=Number(process.argv[3]);
let bright=0,colored=0;
for(let i=0;i<pixels.length;i+=3){
  const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
  if(i<width*3*60&&Math.min(r,g,b)>170)bright++;
  if(Math.max(r,g,b)-Math.min(r,g,b)>140)colored++;
}
assert(bright>30,'header controls visible');
assert(colored>5000,'native picture visible');
console.log('PASS native video and controls are visible');
JS
