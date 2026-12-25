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
trap 'status=$?; kill "$pid" 2>/dev/null || true; if [[ "$status" != 0 ]]; then tail -40 "$dir/app.log"; fi' EXIT
for i in {1..180}; do
  if grep -q 'Native frame ready' "$dir/app.log"; then break; fi
  if ! kill -0 "$pid" 2>/dev/null; then cat "$dir/app.log"; exit 1; fi
  sleep .2
done
grep -q 'Native frame ready' "$dir/app.log" || { cat "$dir/app.log"; exit 1; }
window=$(xdotool search --onlyvisible --name '^Virelo$' | head -1)
# Decoder readiness can precede dismissal of the startup splash. Wait for
# video pixels outside the centered logo before sending playback shortcuts.
for _ in {1..25}; do
  ffmpeg -v error -nostdin -y -f x11grab -window_id "$window" -i "$DISPLAY" \
    -frames:v 1 -vf 'crop=iw/4:ih:0:0' -pix_fmt rgb24 -f rawvideo "$dir/ready.rgb"
  if node --input-type=module -e '
    import {readFileSync} from "node:fs";
    const image=readFileSync(process.argv[1]);
    let colored=0;
    for(let i=0;i<image.length;i+=3){
      const r=image[i],g=image[i+1],b=image[i+2];
      if(Math.max(r,g,b)-Math.min(r,g,b)>140)colored++;
    }
    process.exitCode=colored>1000?0:1;
  ' "$dir/ready.rgb"; then
    ready=1
    break
  fi
  sleep .15
done
if [[ "${ready:-0}" != 1 ]]; then
  echo 'Native picture did not appear after the startup splash'
  cat "$dir/app.log"
  exit 1
fi
xdotool windowfocus "$window"
sleep 1
# Verify a video (saturated pixels) and a populated header (bright text)
# independently. A successful decoder can still be hidden behind the WebView.
ffmpeg -v error -nostdin -f x11grab -window_id "$window" -i "$DISPLAY" -frames:v 1 -pix_fmt rgb24 -f rawvideo "$dir/frame.rgb"
# Open the custom video menu from the keyboard at the center of the picture.
xdotool key shift+F10
sleep 1
ffmpeg -v error -nostdin -f x11grab -window_id "$window" -i "$DISPLAY" -frames:v 1 -pix_fmt rgb24 -f rawvideo "$dir/menu.rgb"
width=$(xdotool getwindowgeometry --shell "$window" | sed -n 's/^WIDTH=//p')
height=$(xdotool getwindowgeometry --shell "$window" | sed -n 's/^HEIGHT=//p')
mkdir -p .audit/linux-rendering
for shot in frame menu; do
  ffmpeg -v error -nostdin -y -f rawvideo -pixel_format rgb24 -video_size "${width}x${height}" \
    -i "$dir/$shot.rgb" -frames:v 1 ".audit/linux-rendering/$shot.png"
done
node --input-type=module - "$dir/frame.rgb" "$dir/menu.rgb" "$width" <<'JS'
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const pixels=readFileSync(process.argv[2]),menu=readFileSync(process.argv[3]),width=Number(process.argv[4]);
let bright=0,colored=0;
for(let i=0;i<pixels.length;i+=3){
  const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
  if(i<width*3*60&&Math.min(r,g,b)>170)bright++;
  if(Math.max(r,g,b)-Math.min(r,g,b)>140)colored++;
}
assert(bright>30,'header controls visible');
assert(colored>5000,'native picture visible');
console.log('PASS native video and controls are visible');
let popover=0,surrounding=0;
for(let y=150;y<550;y++)for(let x=60;x<1100;x++){
  const i=(y*width+x)*3;
  const [r,g,b]=menu.subarray(i,i+3);
  if(x>=300&&Math.abs(r-24)<=1&&Math.abs(g-24)<=1&&Math.abs(b-28)<=1)popover++;
  if(x<300&&Math.max(r,g,b)-Math.min(r,g,b)>140)surrounding++;
}
assert(popover>5000,'the context menu is visible inside the native video bounds');
assert(surrounding>1000,'video next to the context menu still renders');
console.log('PASS the context menu and native video render together');
JS
