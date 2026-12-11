#!/bin/sh
# Web-sized export of the film, with the finished closing card as the very
# first frame so a feed or a paused player shows it before anyone presses play.
#   usage: tools/web_export.sh <master.mp4> <out.mp4>
# HOLD seconds of card, then a FADE-second dissolve into the film. The sound is
# delayed by HOLD so picture and score stay locked.
set -e
IN="$1"; OUT="$2"; HOLD=0.5; FADE=0.5
TMP="$(mktemp -d)"
DUR="$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$IN")"
# the card is complete for the last seconds of the film; take a frame just before the end
ffmpeg -v error -y -ss "$(echo "$DUR - 0.2" | bc)" -i "$IN" -frames:v 1 "$TMP/poster.png"
ffmpeg -v error -y -loop 1 -framerate 30 -t "$(echo "$HOLD + $FADE" | bc)" -i "$TMP/poster.png" -i "$IN" \
  -filter_complex "[0:v]format=yuv420p,setsar=1[p];[1:v]format=yuv420p,setsar=1,fps=30[f];[p][f]xfade=transition=fade:duration=$FADE:offset=$HOLD[v];[1:a]adelay=$(echo "$HOLD * 1000 / 1" | bc):all=1[a]" \
  -map "[v]" -map "[a]" -c:v libx264 -preset slow -crf 23 -pix_fmt yuv420p -c:a aac -b:a 160k \
  -movflags +faststart -map_metadata -1 "$OUT"
cp "$TMP/poster.png" "$(dirname "$OUT")/film-poster.png"
rm -rf "$TMP"
