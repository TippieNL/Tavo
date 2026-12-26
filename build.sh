#!/bin/sh
# Packs nsfw-level/ into dist/nsfw-level.tpg (a zip with manifest.json at its root).
set -e
cd "$(dirname "$0")/nsfw-level"
mkdir -p ../dist
rm -f ../dist/nsfw-level.tpg
zip -X ../dist/nsfw-level.tpg manifest.json entry.js ui/badge.html
