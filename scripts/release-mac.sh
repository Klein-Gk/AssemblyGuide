#!/bin/zsh
# Builds, signs and notarizes the Mac download: scripts/release-mac.sh <output.dmg>
# Needs a "Developer ID Application" certificate in the keychain and, once:
#   xcrun notarytool store-credentials assembly-guide
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)" OUT="${1:?Give the name of the .dmg to make}" T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
APP="$T/Assembly Guide.app"
ID="$(security find-identity -v -p codesigning | sed -n 's/.*"\(Developer ID Application: .*\)"/\1/p' | head -1)"
[[ -n "$ID" ]] || { echo "No Developer ID Application certificate in the keychain."; exit 1 }
notarize() {
  local r; r="$(xcrun notarytool submit "$1" --keychain-profile assembly-guide --wait 2>&1)" || true
  echo "$r" | grep -q "status: Accepted" || { echo "$r"; echo "Apple did not accept $1."; exit 1 }
}
"$ROOT/build.sh" "$APP"
ditto -c -k --keepParent "$APP" "$T/app.zip"; notarize "$T/app.zip"; xcrun stapler staple "$APP"      # so the app also opens without internet
"$ROOT/scripts/make-dmg.sh" "$APP" "$OUT"
codesign --force --timestamp --sign "$ID" "$OUT"; notarize "$OUT"; xcrun stapler staple "$OUT"
spctl -a -vv -t open --context context:primary-signature "$OUT"; spctl -a -vv "$APP"
echo "Ready to share: $OUT"
