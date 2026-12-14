#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# The browser loads the included PNGs, so this is needed only for changing the toolbar artwork.
set -eu
cd "$(dirname "$0")/../src/icons"
for state in podcast podcast-off podcast-steady; do
  case "$state" in
    podcast) color='#ef5425'; path='M6.38 14 L5.6 18 M12.35 9 L9.63 23 M17.93 6 L14.04 26 M22.16 10 L19.82 22 M26.38 14 L25.60 18' ;;
    podcast-off) color='#727272'; path='M6.38 14 L5.6 18 M12.35 9 L9.63 23 M17.93 6 L14.04 26 M22.16 10 L19.82 22 M26.38 14 L25.60 18' ;;
    podcast-steady) color='#493731'; path='M6.38 14 L5.6 18 M12.35 9 L9.63 23 M17.35 9 L14.63 23 M22.35 9 L19.63 23 M26.38 14 L25.60 18' ;;
  esac
  cat > "$state.svg" <<SVG
<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
  <rect x="0" y="0" width="32" height="32" rx="8" fill="$color"/>
  <path d="$path" fill="none" stroke="#fffaf5" stroke-opacity="1" stroke-width="3.3" stroke-linecap="round"/>
</svg>
SVG
  for size in 64 128; do
    magick -background none -density 1152 "$state.svg" -resize "${size}x${size}" -strip "PNG32:$state-$size.png"
  done
done
