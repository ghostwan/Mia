#!/bin/sh
# Construit dist/mia-outils-linux.run : en-tête (linux-header.sh) suivi d'une archive tar.gz des outils.
set -eu
cd "$(dirname "$0")/../.."
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/native" dist
cp release/installer/install-tools.sh "$WORK/"
for f in mia-host.mjs platform.mjs signal.mjs code.mjs gradle.mjs commit.mjs xcode.mjs capture.mjs mia-relay.mjs mia-transcribe.py mia-speak.py install.sh; do cp "native/$f" "$WORK/native/"; done
mkdir -p "$WORK/native/remote" && cp native/remote/qr.mjs "$WORK/native/remote/"
OUT=dist/mia-outils-linux.run
cat release/installer/linux-header.sh > "$OUT"
tar -czf - -C "$WORK" . >> "$OUT"
chmod +x "$OUT"
echo "$OUT"
