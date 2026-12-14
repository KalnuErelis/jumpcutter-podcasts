#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Regenerate the toolbar and store PNGs from the original SVG artwork.
set -eu
cd "$(dirname "$0")/../src/icons"
for state in podcast podcast-off podcast-steady; do
  for size in 16 32 48 64 128; do
    magick -background none -density 1152 "$state.svg" -resize "${size}x${size}" -strip "PNG32:$state-$size.png"
  done
done
magick -background none -density 1152 podcast.svg -resize 96x96 \
  -gravity center -background none -extent 128x128 -strip PNG32:podcast-store-128.png
