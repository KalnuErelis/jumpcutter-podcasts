#!/bin/bash
# Render locally with the macOS speech synthesizer. Output is never played or shared.
set -eu
mkdir -p "$1"
function sample() {
  local name="$1" speed="$2" file="$3" text="$4"
  say -v "$name" -r "$speed" -o "$file.aiff" "$text"
  ffmpeg -loglevel error -y -i "$file.aiff" -af 'aresample=48000' -ac 1 -f f32le "$file.pcm"
}
sample Daniel 198 "$1/question" 'What was the book that changed your mind, and why did you end up reading it three times?'
sample Samantha 202 "$1/story" 'We were passing the microphone around the room. One person raised a hand and asked a very simple question.'
sample Karen 161 "$1/answer" 'I suppose the simplest explanation is that I wanted to be better at listening.'
sample Alex 155 "$1/end" 'We have time for one more thought before the show ends. What would you like to add?'
