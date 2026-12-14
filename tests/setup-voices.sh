#!/bin/bash
# Render locally with the macOS speech synthesizer. Output is never played or shared.
set -eu
mkdir -p "$1"
function sample() {
  local name="$1" speed="$2" file="$3" text="$4"
  say -v "$name" -r "$speed" -o "$file.aiff" "$text"
  ffmpeg -loglevel error -y -i "$file.aiff" -af 'aresample=48000' -ac 1 -f f32le "$file.pcm"
}
sample Samantha 178 "$1/host" 'How did you decide which interviews to keep? Was there one in particular that you remember?'
sample Daniel 149 "$1/guest" 'Well, I would say the first one was the hardest, because everything was new. I just wanted to listen.'
sample Fred 206 "$1/reply" 'Sure. The shift happened so fast that I could barely hear what she was saying.'
sample Samantha 128 "$1/slow" 'The thing is, sometimes when I stop to think, I find a much better question.'
