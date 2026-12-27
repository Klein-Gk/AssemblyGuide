#!/bin/zsh
# Builds Assembly Guide.app into this folder
set -e
cd "$(dirname "$0")"
[[ -d node_modules ]] || npm install
npm run bundle
swift build -c release
APP="${1:-Assembly Guide.app}"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp .build/release/AssemblyGuide "$APP/Contents/MacOS/AssemblyGuide"
cp -R ui "$APP/Contents/Resources/ui"
node scripts/licenses.cjs "$APP/Contents/Resources/Open Source Licenses.txt"
if [[ ! -f build/AppIcon.icns ]]; then
  ICONSET=build/AppIcon.iconset
  rm -rf "$ICONSET"; mkdir -p "$ICONSET"
  swift scripts/make-icon.swift "$ICONSET"
  iconutil -c icns "$ICONSET" -o build/AppIcon.icns
  rm -rf "$ICONSET"
fi
cp build/AppIcon.icns "$APP/Contents/Resources/AppIcon.icns"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Assembly Guide</string>
  <key>CFBundleDisplayName</key><string>Assembly Guide</string>
  <key>CFBundleIdentifier</key><string>local.assemblyguide</string>
  <key>CFBundleExecutable</key><string>AssemblyGuide</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>2.0</string>
  <key>CFBundleVersion</key><string>4</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>CFBundleDocumentTypes</key><array><dict>
    <key>CFBundleTypeName</key><string>Assembly Guide project</string>
    <key>CFBundleTypeRole</key><string>Editor</string>
    <key>LSItemContentTypes</key><array><string>local.assemblyguide.project</string></array>
  </dict></array>
  <key>UTExportedTypeDeclarations</key><array><dict>
    <key>UTTypeIdentifier</key><string>local.assemblyguide.project</string>
    <key>UTTypeDescription</key><string>Assembly Guide project</string>
    <key>UTTypeConformsTo</key><array><string>public.data</string></array>
    <key>UTTypeTagSpecification</key><dict><key>public.filename-extension</key><array><string>asmguide</string></array></dict>
  </dict></array>
</dict></plist>
PLIST
# With a Developer ID certificate in the keychain the app is signed for sharing; without one it only gets a local signature
ID="$(security find-identity -v -p codesigning | sed -n 's/.*"\(Developer ID Application: .*\)"/\1/p' | head -1)"
if [[ -n "$ID" ]]; then codesign --force --options runtime --timestamp --sign "$ID" "$APP"; echo "Signed: $ID"
else codesign --force --options runtime --sign - "$APP" >/dev/null 2>&1 || true; fi
echo "Built: $PWD/$APP"
