#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

# Windows 已构建好 dist，这里只编译桌面程序并打包通用 DMG。
cache="$HOME/Library/Caches/Oyama-s-HRT-Tracker"
export PATH="$cache/node/bin:$cache/cargo/bin:$HOME/.cargo/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if [[ -x "$cache/cargo/bin/rustup" ]]; then
    export CARGO_HOME="$cache/cargo" RUSTUP_HOME="$cache/rustup"
fi
export CARGO_TARGET_DIR="$cache/target" npm_config_cache="$cache/npm" CI=true
rustup target add aarch64-apple-darwin x86_64-apple-darwin
cli="$cache/cli-$2"
if [[ ! -x "$cli/node_modules/.bin/tauri" ]]; then
    npm install --prefix "$cli" --no-audit --no-fund --ignore-scripts "@tauri-apps/cli@$2"
fi
"$cli/node_modules/.bin/tauri" build --ci --target universal-apple-darwin --bundles app,dmg

bundle="$CARGO_TARGET_DIR/universal-apple-darwin/release/bundle"
mv "$bundle/dmg/"*"_${1}_universal.dmg" Tracker.dmg
hdiutil verify Tracker.dmg
mkdir volume
hdiutil attach -readonly -nobrowse -mountpoint "$PWD/volume" Tracker.dmg
trap 'hdiutil detach "$PWD/volume"' EXIT
app=(volume/*.app)
plist="$app/Contents/Info.plist"
test "$(plutil -extract CFBundleShortVersionString raw "$plist")" = "$1"
archs=$(lipo -archs "$app/Contents/MacOS/$(plutil -extract CFBundleExecutable raw "$plist")")
echo "macOS $1 ($archs)"
[[ " $archs " == *" arm64 "* && " $archs " == *" x86_64 "* ]]
codesign --verify --deep --strict "$app"
shasum -a 256 Tracker.dmg
