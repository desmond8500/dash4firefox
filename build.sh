#!/bin/sh
# Construit dist/dash4-articles-<version>.xpi (non signé) à partir de extension/ ; version lue dans extension/manifest.json.
set -e
cd "$(dirname "$0")"
VERSION=$(node -p "require('./extension/manifest.json').version")
mkdir -p dist
OUT="dist/dash4-articles-$VERSION.xpi"
rm -f "$OUT"
(cd extension && zip -q -X -r "../$OUT" .)
echo "$OUT"
