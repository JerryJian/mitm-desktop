#!/usr/bin/env bash
set -euo pipefail

case "$(uname -m):${RELEASE_ARCH}" in
  x86_64:x64|aarch64:arm64) ;;
  *) echo "Container and release architecture do not match" >&2; exit 1 ;;
esac

echo "Build baseline: $(. /etc/os-release; echo "$PRETTY_NAME") / $(uname -m)"
ldd --version | head -n 1
node --version
rustc --version
npm ci
npm run check
node --test tests/classification.test.ts tests/release.test.mjs

case "$RELEASE_RUNTIME" in
  electron)
    npm run build
    npx electron-builder --linux AppImage deb "--$RELEASE_ARCH" --publish never \
      --config.artifactName='mitm-desktop-${version}-electron-linux-${env.RELEASE_ARCH}.${ext}'
    ;;
  tauri)
    rustup target add "$RUST_TARGET"
    npx tauri build --ci --target "$RUST_TARGET" --bundles "$TAURI_BUNDLES" -- --locked
    ;;
  *)
    echo "Unsupported desktop runtime: $RELEASE_RUNTIME" >&2
    exit 1
    ;;
esac

node scripts/collect-release-assets.mjs
