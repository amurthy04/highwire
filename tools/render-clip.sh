#!/bin/bash
# Record from deterministic 60 Hz input. Each video frame requests finished GPU work.
set -euo pipefail
export W="${W:-1280}" H="${H:-720}" Q="${Q:-cinematic}" PFX="${PFX:-orbit}" TAKE="${TAKE:-orbit}"
export FPS="${FPS:-30}" FRAMES="${FRAMES:-180}"
[[ "$PFX" =~ ^[a-zA-Z0-9_-]+$ ]] || exit 1
mkdir -p artifacts "work/$PFX"
if [[ "${MEMORY:-0}" == 1 ]]; then
  [[ ! -e "artifacts/$PFX.mp4" ]] || { echo "Choose a new PFX for buffered recording" >&2; exit 1; }
  export STREAM=1
fi
node tools/play.mjs tools/record-replay.mjs
ext=png
if [[ "${JPEG:-0}" == 1 ]]; then ext=jpg; fi
if [[ "${STREAM:-0}" == 1 ]]; then
  src="work/$PFX/video.mp4"
  if [[ "${MEMORY:-0}" == 1 ]]; then src="artifacts/$PFX.mp4"; fi
  frames=$(ffprobe -v error -select_streams v:0 -show_entries stream=nb_frames -of default=nokey=1:noprint_wrappers=1 "$src")
  [[ "$frames" == "$FRAMES" ]] || { echo "Expected $FRAMES rendered frames, received $frames" >&2; exit 1; }
  if [[ "${MEMORY:-0}" != 1 ]]; then
    ffmpeg -loglevel error -y -i "work/$PFX/video.mp4" -f s16le -ar 44100 -ac 2 -i "work/$PFX/mix.pcm" -c:v copy -c:a aac -b:a 224k -movflags +faststart -shortest "artifacts/$PFX.mp4"
  fi
else
  ffmpeg -loglevel error -y -framerate "$FPS" -i "work/$PFX/frame-%04d.$ext" -f s16le -ar 44100 -ac 2 -i "work/$PFX/mix.pcm" -frames:v "$FRAMES" -filter:v 'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p' -c:v libx264 -preset medium -crf 15 -colorspace bt709 -color_trc bt709 -color_primaries bt709 -c:a aac -b:a 224k -movflags +faststart -shortest "artifacts/$PFX.mp4"
fi
ffprobe -v error -show_entries stream=codec_name,duration,nb_frames,width,height -of compact "artifacts/$PFX.mp4"
ffmpeg -v error -y -i "artifacts/$PFX.mp4" -vf "select='not(mod(n,$(( (FRAMES+9) / 10 ))))',scale=384:-2,tile=2x5" -frames:v 1 "work/$PFX/frames.jpg"
