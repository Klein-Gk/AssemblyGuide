#!/bin/zsh
# Packs Assembly Guide.app into a disk image with a "drag into Applications" picture: scripts/make-dmg.sh <app> <output.dmg>
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)" APP="$1" OUT="$2" B="$ROOT/build/dmg"
mkdir -p "$B"
[[ -x "$B/env/bin/dmgbuild" ]] || { /usr/bin/python3 -m venv "$B/env"; "$B/env/bin/pip" install -q dmgbuild==1.6.5 }
swift "$ROOT/scripts/make-dmg-art.swift" "$B"
rm -f "$OUT"
"$B/env/bin/dmgbuild" -s "$ROOT/scripts/dmg-settings.py" -D app="$APP" -D art="$B/dmg.png" "Assembly Guide" "$OUT" >/dev/null
echo "Built: $OUT"
