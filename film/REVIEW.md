# Review: "Three minutes, seven seconds"

## Fourth cut (owner's note: the room behind the phone shot looked untidy; keep the hand, change the background)

- The hand and phone are the owner's real footage, untouched apart from a small lift and warm-up. The room behind them is replaced with the empty living room from the film's own cushion shot (stock), out of focus. So this shot is now a composite, not a straight recording; the readout panel is still the real app.
- How: the camera was fixed, so each frame is compared with the empty room (`.video/matte.py`), after matching the webcam's exposure drift and a 4-8 px nudge of the laptop mid-shot. `.video/bgswap.py` composites and rebuilds `assets/product/phone.mp4`. The automatic background remover was tried first and dropped the phone or the hand in most frames.
- The readout panel moved from top-right to top-left; on the right it covered the hand.
- The original shot is kept at `.video/bg/phone_original_room.mp4`.
- Looked at: six frames of the shot in the rendered film. Edges of the arm are slightly soft; the hand is darker than the new room's light would make it.
- Measured on the render: 69.6 s, -14.8 LUFS, peak -1.2 dBFS (sound unchanged).

## Third cut (owner's notes: say "I lost my Google Fitbit" up front; better captions; closing screen in the app's welcome style; say what the product is)

- Tagline, chosen by the owner: **"Locate any Bluetooth-enabled device with your Mac."** Spoken in the close and set on the closing screen.
- Opening is now "This morning, I lost my Google Fitbit. And I couldn't find it... anywhere." Close is "Lost Something. Locate any Bluetooth enabled device with your Mac. Free. Open source. And nothing ever leaves your Mac."
- Those two passages are the same narrator, cloned from the first 11 s of the kept take (Qwen3-TTS Base, `tools/voice_patch.py`), level-matched and spliced onto the untouched middle by `tools/assemble_voice.py`. Four takes each; intro 3 and outro 1 kept (words correct, pitch and pace closest to the original).
- Closing screen (`tools/endcard.tpl.html`) is the app's welcome screen rebuilt at 2x from its own source: boot log, dot-matrix "LOST SOMETHING?" (glyph rows from `static/dotmatrix.js`), the amber key, the glass, and the scope drawn by a port of `drawScope` driven by timeline time. The seven dots are invented, not anyone's devices. This breaks the first spec's "never redrawn" rule on purpose, at the owner's request.
- Captions: Inter 800 at 70 px on a soft feathered plate; one phrase per card; each word lights as it is spoken; the payoff line stays amber.
- Measured on the render: 69.6 s, -14.8 LUFS, peak -1.2 dBFS; the three re-voiced lines sit at the same level as the rest (-14 to -15 dB RMS); score entrances still land on their marks. `check` passes with no errors.
- Not checked by ear: whether the cloned opening and close are indistinguishable from the original narrator.
- Build order now: `voice_patch.py` -> transcribe -> `assemble_voice.py` -> `cut_voice.py` -> `gen.py` -> `score.py` -> `gen.py` -> check -> render.

## Second cut (after the owner's notes: "reads like a machine", "tell a story, don't read the screen", "score it like a film")

### Calls made
- Script rewritten as a first-person story in `tools/script.py`. It never names a button or a screen; the pictures carry the product.
- Voice: Qwen3-TTS VoiceDesign (1.7B, mlx-audio, on this Mac), a designed low male narrator, recorded as one continuous 55 s take so the delivery carries across sentences. Three takes were made; take 1 was kept (all 114 words correct, widest pitch movement, not the slowest). Chatterbox was tried and rushed the line with no pauses; Qwen3 CustomVoice dragged. `tools/voice.py` makes takes, `tools/cut_voice.py` cuts the take inside its own silences into 15 lines.
- Score: "Silent Descent" (Mixkit 614, film-score genre, 140 bpm, A minor), cut to picture by `tools/score.py`: bass on "It was still here", pulse on "Two minutes of silence", full theme on "And there it was", the track's own ending falling to piano under the end card. The level drops under each line and swells in the pauses. Effects cut down to three: the ping when the band appears, a riser and an impact into the payoff.
- The pauses between lines are solved from the score (`PINS` in `tools/gen.py`), which is why the film is 66.8 s, 20 s longer than the first cut.
- The house map is not in this cut (it is in `docs/launch.mp4`); the story did not need it.
- Build order after a script change: `voice.py` (new take) -> `hyperframes transcribe` -> `cut_voice.py` -> `gen.py` -> `score.py` -> `gen.py` -> check -> render.

### Measured, looked at, not checked
- Measured: `check` passes, no errors (two `timeline_track_too_dense` warnings kept on purpose).
- Measured on the render: 66.8 s, -14.8 LUFS integrated, peak -1.0 dBFS. The three score entrances land within 0.05 s of their marks in the rendered audio, and the picture cuts on the same frames.
- Measured: under speech the music sits 7 to 20 dB below the voice-plus-music level; closest on lines 10 to 12 (the build and the theme).
- Looked at: 31 frames across the cut and two frames at each of the four score marks.
- Not checked by ear, by anyone: whether the voice now sounds like a storyteller, whether the two music edits are seamless, and whether the theme is too loud under "Three minutes. That's all it took."

### Weakest shots
- The torch shot is a 1.7x crop of a very dark clip; it reads as mood, not detail.
- `couch.mp4` is still a hostel lounge, not a home.
- "found" plays at 0.67x to cover two lines; the confetti is slow.
- The end card still says "link below" because there is no public repo URL yet.

## First cut (kept for the record)

### Calls made
- Storyline A, picked by the owner. B ("Hot and cold") and C ("Nobody hears me") are in STORYLINES.md, unbuilt.
- Voice: Kokoro `af_heart` at 0.9 speed, generated on this Mac (the owner chose local over signing in). Word timings from Parakeet; all 11 lines matched the script word for word.
- Music: "Curiosity" (Mixkit 480, 80 bpm). Its quiet 12 s intro plays under the search and its entrance is placed on the cut to the app's landing screen.
- No free stock clip of cushions being thrown or of looking under a bed was found, so the film opens on a band on a wrist and line 2 names the couch, the wardrobe and a bag.
- Product shots are crops of the real recordings, enlarged; nothing is redrawn. The end card uses the app's own logo SVG, wordmark styling and the real `uv run radar.py` command.
- To retime or change copy: edit `tools/gen.py` (script, shots, holds) or `tools/sound.json` (effects, music), then `python3 tools/gen.py`. `index.html` and `compositions/` are generated.

### Measured, looked at, not checked
- Measured: `check` passes with no errors; two `timeline_track_too_dense` warnings kept on purpose (one caption track, one end card).
- Measured on the rendered file: 47.1 s, integrated loudness -15.2 LUFS, peak -1.1 dBFS, no clipping.
- Looked at: 20 frames across the film, every shot, after retiming to the voice, plus the cut into the end card.
- Not checked by ear: the voice, the music and the effect levels. Nobody has listened to the mix.

### Weakest shots
- `couch.mp4` is a hostel lounge, not a home. Replace with a real cushion search if one is filmed.
- The hunt plays the 30 s walk in 4 s; the readout is readable but fast.
- Caption plates cover a little of the app's small print on the landing and "What went missing?" screens.
- The end card says "link below" because there is no public repo URL yet.

## Fifth cut (upbeat)

Asked for: the film felt sad; make the voice upbeat, energetic and interesting, like a launch video. Also: the first frame should be the closing card, so a feed shows it before anyone presses play.

What changed
- **Script** rewritten as a founder showing what he built (153 words, was 124): the joke first ("Nothing!" / "But here's the fun part."), the product named at 24 s ("So I built Lost Something!"), then the pitch. The tagline line is unchanged.
- **Voice**: new voice description (energetic founder, baritone). Twelve takes over three descriptions; asked for excitement the model usually answers far too high (median 200 to 310 Hz). Kept: seed 5 of the second description, median about 157 Hz, range 17 semitones, 57.7 s. Every take was word-checked by transcription; the kept one reads "follow" where the script has "followed".
- **Music**: "Motivating Mornings" (Mixkit 33, 121 bpm, F major) replaces the film score. Whole bars are laid between four lines so its sections change on the story's turns: bass at 11.90 s, full band at 23.80 s, lift at 39.67 s, last five bars from 55.54 s, the track's own final hit at 65.45 s. Each of those lines starts 0.15 s after its bar line.
- **Picture**: same footage, recut to the new lines (18 shots). New: the man looks up on "But here's the fun part", the welcome screen is the reveal, "something goes missing" plays over the app's "What went missing?" screen.
- **Export**: `tools/web_export.sh` holds the finished closing card for 0.5 s, dissolves into the film over 0.5 s, and encodes a 15.9 MB file for the web.

Measured
- 67.85 s film, 68.38 s export; check passes with 0 errors (2 density warnings, kept).
- Loudness of the export: -15.1 LUFS, peak -1.3 dBFS. Voice sits within about 1 dB across the film; music is 10.5 to 16 dB under it while he speaks.

Not checked
- Nobody has listened to it. Pitch, pace and levels are measured; whether the voice sounds natural and the bar edits are clean is unheard.
- The torch shot (14 to 20 s) is still the darkest picture in an otherwise bright cut.
