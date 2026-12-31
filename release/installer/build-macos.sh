#!/bin/sh
# Construit dist/Mia-Outils-macOS.pkg (sur macOS : pkgbuild). Paquet sans fichiers installés : son script
# postinstall installe les outils pour l'utilisateur connecté (install-tools.sh).
# Signature facultative : MIA_INSTALLER_IDENTITY = « Developer ID Installer: … » présent dans le trousseau.
set -eu
cd "$(dirname "$0")/../.."
VERSION="$(node -p "require('./manifest.json').version")"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/scripts/native" dist
cp release/installer/macos/postinstall release/installer/install-tools.sh "$WORK/scripts/"
for f in mia-host.mjs platform.mjs signal.mjs code.mjs gradle.mjs commit.mjs xcode.mjs capture.mjs mia-relay.mjs mia-transcribe.py mia-speak.py install.sh; do cp "native/$f" "$WORK/scripts/native/"; done
mkdir -p "$WORK/scripts/native/remote" && cp native/remote/qr.mjs "$WORK/scripts/native/remote/"
chmod +x "$WORK/scripts/postinstall"
OUT=dist/Mia-Outils-macOS.pkg
pkgbuild --nopayload --scripts "$WORK/scripts" --identifier com.mia.outils --version "$VERSION" "$WORK/unsigned.pkg"
if [ -n "${MIA_INSTALLER_IDENTITY:-}" ]; then
  productsign --sign "$MIA_INSTALLER_IDENTITY" "$WORK/unsigned.pkg" "$OUT"
else
  cp "$WORK/unsigned.pkg" "$OUT"
fi
echo "$OUT"
