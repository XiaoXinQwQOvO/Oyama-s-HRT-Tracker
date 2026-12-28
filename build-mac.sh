#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

echo "正在构建适用于 Apple 芯片和 Intel 的 macOS 客户端..."
export VITE_API_ORIGIN=https://hrt.mtf.quest
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm ci --include=dev --no-audit --no-fund
npm run tauri:build -- --target universal-apple-darwin --bundles app,dmg
