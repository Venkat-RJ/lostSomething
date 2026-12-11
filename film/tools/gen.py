"""Write index.html and compositions/*.html for the film from the script below.

The voice is the clock: with audio_meta.json present (after the voiceover is made) every cut and
caption uses the real word times; without it, word times are estimated so the picture can be cut first.
Run from the project root:  python3 tools/gen.py
"""
import json, os, re, subprocess, html

import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from script import LINES    # the narration lives in tools/script.py

GAP = 0.3           # the shortest breath between lines
RATE = 2.9          # words per second, only for the estimate
LEAD = 0.3          # picture before the first word
RING = 2.4          # the last chord rings out after the final hit
HIT = 0.15          # a marked line starts this long after its bar line, so the downbeat lands in the clear and the voice answers it

# The track is the second clock. It is built in 8-bar sections, so four lines are put on its section
# starts and each stretch in between is rounded up to whole bars; the spare time (always under one bar)
# goes into the pauses of that stretch (weights = who gets more air). tools/score.py cuts the track to match.
BAR = 4 * 60 / 121.0                       # "Motivating Mornings", 121 bpm
MARKS = ["l5", "l8", "l11", "l15"]         # bass comes in / full band on the reveal / lift on "Found it!" / last bars under the name
AIR = {"l2": 0.8, "l4": 1.6, "l5": 0.7, "l6": 1.0, "l7": 1.5, "l8": 1.0, "l9": 1.0, "l10": 1.4, "l11": 1.0, "l12": 1.3, "l13": 1.0, "l14": 1.3}

# Pictures per line. word = the word index the shot cuts in on (0 = line start). A line with no entry keeps the shot before it.
# ms = offset into the clip; anchor=(clip_time, word) puts that moment of the clip on that word; fit=True plays the whole clip in the slot.
SHOTS = {
    "l1": [dict(src="stock/wrist.mp4", word=0, ms=0.4)],
    "l2": [dict(src="stock/cushion.mp4", word=0, ms=0.3)],
    "l3": [dict(src="stock/couch.mp4", word=0, ms=0.3), dict(src="stock/wardrobe.mp4", word=4, ms=1.0), dict(src="stock/bag.mp4", word=6, ms=0.5)],
    "l4": [dict(src="stock/defeated.mp4", word=0, ms=0.9)],                       # head in his hands
    "l5": [dict(src="stock/defeated.mp4", word=0, ms=4.3)],                       # ...and he looks up
    "l6": [dict(src="stock/torch.mp4", word=0, ms=0.2)],
    "l7": [dict(src="stock/laptop.mp4", word=0, ms=1.0)],
    "l8": [dict(src="product/landing.mp4", word=0, fit=True)],                    # the reveal
    "l9": [dict(src="product/wake.mp4", word=0, ms=0.6), dict(src="product/listen.mp4", word=11, anchor=(3.25, 12))],   # the band appears on "boom!"
    "l10": [dict(src="product/hunt.mp4", word=0, fit=True)],
    "l11": [dict(src="product/found.mp4", word=0, fit=True)],                     # holds through l12
    "l13": [dict(src="stock/drawer.mp4", word=0, ms=0.2), dict(src="product/phone.mp4", word=6, ms=4.3), dict(src="product/map.mp4", word=9, ms=1.2)],
    "l14": [dict(src="product/missing.mp4", word=0, ms=0.3)],                     # "goes missing" over "What went missing?"
}
SPOT = ("l9", 12)   # the word the ping lands on
AMBER_LINE = "l11"  # the one caption allowed the accent
LAST = LINES[-1][0]

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)
os.makedirs("compositions", exist_ok=True)


def probe(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path], capture_output=True, text=True).stdout
    return float(out.strip() or 0)


meta = json.load(open("audio_meta.json")) if os.path.exists("audio_meta.json") else None
voices = {}
if meta:
    vs = meta.get("voices") or {}
    voices = vs if isinstance(vs, dict) else {v["id"]: v for v in vs}

# ---- the clock -------------------------------------------------------------
lines = []
for lid, text in LINES:
    toks = text.split()
    v = voices.get(lid)
    if v and v.get("words"):
        dur = float(v["duration_s"])
        ws = [(w["start"], w["end"]) for w in v["words"]]
        if len(ws) != len(toks):            # spoken words did not split like the text: spread evenly, keep the real length
            ws = [(dur * i / len(toks), dur * (i + 1) / len(toks)) for i in range(len(toks))]
    else:
        dur = len(toks) / RATE + 0.3 * len(re.findall(r"[.?!:]", text[:-1]))
        ws = [(dur * i / len(toks), dur * (i + 1) / len(toks)) for i in range(len(toks))]
    lines.append(dict(id=lid, text=text, toks=toks, dur=dur, rel=ws, path=(v or {}).get("path"), gap=GAP))
ix = {ln["id"]: i for i, ln in enumerate(lines)}
bars, prev, lead = [], 0, LEAD - HIT
for m in MARKS:                             # spread each stretch's spare time into its pauses
    seg = lines[prev:ix[m]]
    need = lead + sum(ln["dur"] + GAP for ln in seg)
    nb = -(-need // BAR)
    spare = nb * BAR - need
    wsum = sum(AIR.get(ln["id"], 1.0) for ln in seg)
    for ln in seg:
        ln["gap"] = GAP + spare * AIR.get(ln["id"], 1.0) / wsum
    bars.append(int(nb)); prev, lead = ix[m], 0.0
t = LEAD
for ln in lines:
    ln["start"] = t
    ln["words"] = [(t + a, t + b) for a, b in ln["rel"]]
    t += ln["dur"] + ln["gap"]
END_BARS = int(-(-(lines[-1]["dur"] + 0.7) // BAR))        # the track's final hit lands on a bar line just after the last word
TOTAL = round(lines[-1]["start"] - HIT + END_BARS * BAR + RING, 2)
by_id = {ln["id"]: ln for ln in lines}
E0 = by_id[LAST]["start"] - 0.15            # the end card cuts in as the name is spoken, not on a blank beat
for i, ln in enumerate(lines):
    ln["slot_end"] = lines[i + 1]["start"] if i + 1 < len(lines) else TOTAL
by_id[lines[-2]["id"]]["slot_end"] = E0
for i, ln in enumerate(lines[1:], 1):         # a line whose first picture starts on a later word leaves the words before it to the previous shot
    first = SHOTS.get(ln["id"], [{}])[0].get("word", 0)
    if first:
        lines[i - 1]["slot_end"] = ln["words"][first][0] - 0.06
for i in range(len(lines) - 2, -1, -1):      # a line with no picture of its own hands its time to the shot before it
    if lines[i + 1]["id"] not in SHOTS and lines[i + 1]["id"] != LAST:
        lines[i]["slot_end"] = lines[i + 1]["slot_end"]

# ---- pictures --------------------------------------------------------------
videos, n = [], 0
for ln in lines:
    shots = SHOTS.get(ln["id"], [])
    for k, s in enumerate(shots):
        a = ln["start"] if s["word"] == 0 else ln["words"][s["word"]][0] - 0.06
        if k == 0 and ln is lines[0]:
            a = 0.0
        b = (ln["words"][shots[k + 1]["word"]][0] - 0.06) if k + 1 < len(shots) else ln["slot_end"]
        slot, clip = b - a, probe("assets/" + s["src"])
        rate, ms = 1.0, s.get("ms", 0.0)
        if s.get("fit"):
            rate = max(0.25, min(4.0, clip / slot))
        if "anchor" in s:
            at, w = s["anchor"]
            ms = max(0.0, at - (ln["words"][w][0] - a))
        if "end" in s:
            ms = max(0.0, s["end"] - slot)
        if clip and ms + slot * rate > clip:            # never run off the end of a clip
            ms = max(0.0, clip - slot * rate)
        n += 1
        videos.append(dict(id=f"v{n:02d}-{os.path.basename(s['src']).split('.')[0]}", src="assets/" + s["src"], start=a, dur=slot, ms=ms, rate=rate))

vid_html = "\n".join(
    f'      <video id="{v["id"]}" class="clip shot" data-start="{v["start"]:.3f}" data-duration="{v["dur"]:.3f}" data-media-start="{v["ms"]:.3f}"'
    + (f' data-playback-rate="{v["rate"]:.3f}"' if abs(v["rate"] - 1) > 0.01 else "")
    + f' data-track-index="0" src="{v["src"]}" muted playsinline style="z-index:{i + 1}"></video>'
    for i, v in enumerate(videos))

# ---- captions --------------------------------------------------------------
groups = []
for ln in lines:
    phrase, phrases = [], []
    for i, tok in enumerate(ln["toks"]):
        phrase.append(i)
        if re.search(r"[.?!:,]$", tok) or i == len(ln["toks"]) - 1:
            if len(phrase) == 1 and tok.endswith(",") and i < len(ln["toks"]) - 1:
                continue                                         # "Now," rides with the words after it
            phrases.append(phrase); phrase = []
    for ph in phrases:                                           # a phrase is one card; a long one splits into even parts
        chars = sum(len(ln["toks"][j]) + 1 for j in ph)
        parts = -(-chars // 27)
        size = -(-len(ph) // parts)
        for k in range(0, len(ph), size):
            cur = ph[k:k + size]
            groups.append(dict(line=ln["id"], idx=cur, text=" ".join(ln["toks"][j] for j in cur), start=ln["words"][cur[0]][0], end=ln["words"][cur[-1]][1],
                               words=[(ln["toks"][j], ln["words"][j][0]) for j in cur]))
for i, g in enumerate(groups):                                   # hold each group until the next one, capped
    nxt = groups[i + 1]["start"] if i + 1 < len(groups) else TOTAL
    g["end"] = min(nxt - 0.09, max(g["end"] + 0.15, g["start"] + 0.5 + 0.3 * len(g["idx"])))
    g["start"] = max(0.15, g["start"] - 0.05)
cap_end = E0                                  # the end card carries its own words
caps = [g for g in groups if g["line"] != LAST]
def cap_words(i, g):
    return " ".join(f'<span id="cap-{i:02d}-w{k}" class="w">{html.escape(t)}</span>' for k, (t, _) in enumerate(g["words"]))
cap_html = "\n".join(
    f'    <div id="cap-{i:02d}" class="clip cap{" pay" if g["line"] == AMBER_LINE else ""}" data-start="{g["start"]:.3f}" data-duration="{g["end"] - g["start"]:.3f}" data-track-index="0">'
    f'<span id="cap-{i:02d}-t" class="cap-in">{cap_words(i, g)}</span></div>' for i, g in enumerate(caps))
cap_js = []
for i, g in enumerate(caps):
    cap_js.append(f'    tl.fromTo("#cap-{i:02d}-t", {{ opacity: 0 }}, {{ opacity: 1, duration: 0.14, ease: "power2.out" }}, {g["start"]:.3f});')
    for k, (_, at) in enumerate(g["words"]):                      # each word lights as it is spoken; the first is lit when the card opens
        if k:
            cap_js.append(f'    tl.fromTo("#cap-{i:02d}-w{k}", {{ opacity: 0.36 }}, {{ opacity: 1, duration: 0.12, ease: "power1.out" }}, {min(max(at - 0.04, g["start"] + 0.05), g["end"] - 0.26):.3f});')
    cap_js.append(f'    tl.to("#cap-{i:02d}-t", {{ opacity: 0, duration: 0.12, ease: "power2.in" }}, {g["end"] - 0.12:.3f});')
cap_js = "\n".join(cap_js)

open("compositions/captions.html", "w").write(f"""<template>
  <style>
    #root {{ position: absolute; inset: 0; font-family: "Inter", sans-serif; }}
    .cap {{ position: absolute; left: 0; right: 0; bottom: 100px; text-align: center; }}
    .cap-in {{ display: inline-block; padding: 8px 30px 12px; border-radius: 30px; color: #f2ebdf; font-weight: 800; font-size: 70px; line-height: 1.1; letter-spacing: -0.015em; white-space: nowrap;
               background: rgba(10, 9, 7, 0.8); box-shadow: 0 0 34px 26px rgba(10, 9, 7, 0.8);
               text-shadow: 0 2px 5px rgba(0, 0, 0, 0.9); }}
    .cap .w {{ display: inline-block; }}
    .cap.pay .cap-in {{ color: #ff9d1c; text-shadow: 0 2px 5px rgba(0, 0, 0, 0.9), 0 0 30px rgba(255, 157, 28, 0.45); }}
  </style>
  <div id="root" data-composition-id="captions" data-width="1920" data-height="1080">
{cap_html}
  </div>
  <script>
    const tl = gsap.timeline({{ paused: true }});
{cap_js}
    window.__timelines["captions"] = tl;
  </script>
</template>
""")

# ---- end card: the app's welcome screen, from tools/endcard.tpl.html ---------
e = by_id[LAST]
ED = TOTAL - E0
w = lambda i: e["words"][i][0] - E0           # word time inside the card
GLYPH = {"L": "10000 10000 10000 10000 10000 10000 11111", "O": "01110 10001 10001 10001 10001 10001 01110", "S": "01111 10000 10000 01110 00001 00001 11110",
         "T": "11111 00100 00100 00100 00100 00100 00100", "M": "10001 11011 10101 10101 10001 10001 10001", "E": "11111 10000 10000 11110 10000 10000 11111",
         "H": "10001 10001 10001 11111 10001 10001 10001", "I": "111 010 010 010 010 010 111", "N": "10001 10001 11001 10101 10011 10001 10001",
         "G": "01110 10001 10000 10111 10001 10001 01111", "?": "01110 10001 00001 00010 00100 00000 00100"}      # rows from static/dotmatrix.js
def dm(word, pitch):
    """The app's 5x7 dot-matrix lettering as one SVG (same glyph rows and dot radius as static/dotmatrix.js)."""
    x0, dots = 0, []
    for ch in word:
        rows = GLYPH[ch].split()
        dots += [f'<circle cx="{(x0 + x + 0.5) * pitch:.1f}" cy="{(y + 0.5) * pitch:.1f}" r="{pitch * 0.42:.2f}"/>' for y, row in enumerate(rows) for x, bit in enumerate(row) if bit == "1"]
        x0 += len(rows[0]) + 1
    W, H = (x0 - 1) * pitch, 7 * pitch
    return f'<svg width="{W}" height="{H}" viewBox="0 0 {W} {H}">{"".join(dots)}</svg>'
import math
ring_y = lambda m: 330 - math.log1p(m) / math.log1p(30) * 302 - 28      # scope centre 330, radius 302
last = len(e["words"]) - 1
fill = {"ED": f"{ED:.3f}", "DM1": dm("LOST", 15), "DM2": dm("SOMETHING?", 15), "Y1": f"{ring_y(1):.0f}", "Y3": f"{ring_y(3):.0f}", "Y10": f"{ring_y(10):.0f}",
        "W0": f"{max(0.05, w(0) - 0.05):.3f}", "W1": f"{w(1) - 0.05:.3f}", "WL1": f"{w(2) - 0.05:.3f}", "WL2": f"{w(7) - 0.05:.3f}",
        "WF1": f"{w(10):.3f}", "WF2": f"{w(11):.3f}", "WF3": f"{w(14):.3f}", "WCTA": f"{e['words'][last][1] - E0 + 0.25:.3f}"}
card = open("tools/endcard.tpl.html").read()
for k, v in fill.items():
    card = card.replace(f"@@{k}@@", v)
assert "@@" not in card
open("compositions/endcard.html", "w").write(card)

# ---- sound -----------------------------------------------------------------
audio = []
for ln in lines:
    if ln["path"]:
        audio.append(f'      <audio id="vo-{ln["id"]}" class="clip" data-start="{ln["start"]:.3f}" data-duration="{ln["dur"]:.3f}" data-volume="1" data-track-index="5" src="{ln["path"]}"></audio>')
sfx_plan = json.load(open("tools/sound.json")) if os.path.exists("tools/sound.json") else {}
marks = {"bass": by_id[MARKS[0]]["start"] - HIT, "reveal": by_id[MARKS[1]]["start"] - HIT, "found": by_id[MARKS[2]]["start"] - HIT, "release": by_id[MARKS[3]]["start"] - HIT,
         "hit": by_id[MARKS[3]]["start"] - HIT + END_BARS * BAR, "total": TOTAL, "spot": by_id[SPOT[0]]["words"][SPOT[1]][0]}
for i, c in enumerate(sfx_plan.get("sfx", [])):
    at = marks[c["at"]] + c.get("offset", 0)
    audio.append(f'      <audio id="sfx-{i:02d}-{c["name"]}" class="clip" data-start="{max(0, at):.3f}" data-duration="{c["dur"]:.3f}" data-volume="{c.get("volume", 0.4)}" data-track-index="{8 if c["name"] == "riser" else 7}" src="{c["src"]}"></audio>')
b = sfx_plan.get("bgm")
if b and os.path.exists(b["src"]):          # the score is cut to these marks by tools/score.py, so it simply runs the length of the film
    audio.append(f'      <audio id="score" class="clip" data-start="0" data-duration="{TOTAL:.2f}" data-volume="{b.get("volume", 1)}" data-track-index="6" src="{b["src"]}"></audio>')

# ---- root ------------------------------------------------------------------
open("index.html", "w").write(f"""<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1920, height=1080" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      * {{ margin: 0; padding: 0; box-sizing: border-box; }}
      html, body {{ margin: 0; width: 1920px; height: 1080px; overflow: hidden; background: #110f09; }}
      #root {{ position: relative; width: 1920px; height: 1080px; overflow: hidden; background: #110f09; }}
      .shot {{ position: absolute; left: 0; top: 0; width: 1920px; height: 1080px; object-fit: cover; }}
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="{TOTAL:.2f}" data-width="1920" data-height="1080">
{vid_html}
      <div id="endcard" data-composition-id="endcard" data-composition-src="compositions/endcard.html" data-start="{E0:.3f}" data-duration="{ED:.3f}"
           data-track-index="1" data-track-kind="graphics" data-width="1920" data-height="1080" style="z-index:{len(videos) + 1}"></div>
      <div id="captions" data-composition-id="captions" data-composition-src="compositions/captions.html" data-start="0" data-duration="{cap_end:.3f}"
           data-track-index="2" data-track-kind="captions" data-width="1920" data-height="1080" style="z-index:{len(videos) + 2}"></div>
{chr(10).join(audio)}
    </div>
    <script>
      window.__timelines = window.__timelines || {{}};
      window.__timelines["main"] = gsap.timeline({{ paused: true }});
    </script>
  </body>
</html>
""")
json.dump(dict(total=TOTAL, lines=[dict(id=l["id"], start=round(l["start"], 3), dur=round(l["dur"], 3), gap=round(l["gap"], 2), path=l["path"]) for l in lines],
               videos=[dict(id=v["id"], start=round(v["start"], 2), dur=round(v["dur"], 2), ms=round(v["ms"], 2), rate=round(v["rate"], 2)) for v in videos], marks={k: round(x, 3) for k, x in marks.items()}, bars=bars + [END_BARS], bar=BAR),
          open("tools/timing.json", "w"), indent=1)
print("bars between marks", bars, "+", END_BARS, "to the final hit; gaps", " ".join(f'{l["id"]}:{l["gap"]:.2f}' for l in lines[:-1]))
print("film", TOTAL, "s;", len(videos), "shots;", len(caps), "caption groups;", "voice" if meta else "ESTIMATED timing (no voice yet)")
for v in videos:
    print(f'  {v["start"]:6.2f} +{v["dur"]:5.2f}  {v["id"]:22s} from {v["ms"]:.2f}s x{v["rate"]:.2f}')
