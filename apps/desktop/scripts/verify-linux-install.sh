#!/usr/bin/env bash
set -euo pipefail

package=${1:?Provide a Virelo Debian package}
if [[ ${GITHUB_ACTIONS:-} != true || ${RUNNER_ENVIRONMENT:-} != github-hosted ]]; then
  echo "Package installation checks require a disposable GitHub-hosted runner" >&2
  exit 1
fi
name=$(dpkg-deb -f "$package" Package)
if dpkg-query -W "$name" >/dev/null 2>&1; then
  echo "Test runner already has $name registered" >&2
  exit 1
fi
test "$(dpkg-deb -f "$package" Architecture)" = amd64
depends=$(dpkg-deb -f "$package" Depends)
grep -F libmpv2 <<< "$depends"
grep -F ffmpeg <<< "$depends"

cleanup() {
  if dpkg-query -W -f='${db:Status-Status}' "$name" 2>/dev/null | grep -q '^installed$'; then
    sudo dpkg -r "$name"
  fi
}
trap cleanup EXIT
sudo dpkg -i "$package"
test -x /usr/bin/virelo-desktop
files=$(dpkg-query -L "$name")
desktop=$(grep '^/usr/share/applications/.*\.desktop$' <<< "$files")
grep -Fx 'Exec=virelo-desktop %F' "$desktop"
grep -q '^MimeType=.*video/mp4' "$desktop"
node=$(grep '/runtime/bin/node$' <<< "$files")
runtime=$(dirname "$(dirname "$node")")
"$node" "$runtime/server/dist/cli.js" --version
ffprobe -version
sudo dpkg -r "$name"
test ! -e /usr/bin/virelo-desktop
test ! -e "$desktop"
echo "PASS Debian package installation, media registration, bundled runtime and removal"
