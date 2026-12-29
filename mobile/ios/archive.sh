#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

# 与 SaltDX 相同，禁用签名归档后将设备应用放进 Payload。
xcodebuild -quiet -project Tracker.xcodeproj -scheme Tracker -configuration Release \
    -destination 'generic/platform=iOS' -archivePath "$PWD/Tracker.xcarchive" \
    -derivedDataPath "$PWD/DerivedData" MARKETING_VERSION="$1" CURRENT_PROJECT_VERSION="$2" \
    CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY='' archive

app="$PWD/Tracker.xcarchive/Products/Applications/Tracker.app"
plutil -lint "$app/Info.plist"
test "$(plutil -extract CFBundleShortVersionString raw "$app/Info.plist")" = "$1"
test "$(plutil -extract CFBundleVersion raw "$app/Info.plist")" = "$2"
file "$app/Tracker"
test -s "$app/index.html"
test ! -e "$app/_CodeSignature"
test ! -e "$app/embedded.mobileprovision"
if codesign -d "$app" 2>/dev/null; then
    echo "归档意外包含签名" >&2
    exit 1
fi
mkdir -p Package/Payload
ditto "$app" Package/Payload/Tracker.app
(cd Package && /usr/bin/zip -qry ../Tracker.ipa Payload)
unzip -tq Tracker.ipa
shasum -a 256 Tracker.ipa
