"""Cut the music to picture: assets/bgm/score.wav from one licensed track and the film's timing.

The track ("Motivating Mornings", 121 bpm, F major) is built in 8-bar sections. tools/gen.py puts
four lines of the narration on bar lines; this script lays whole bars of the track between them, so
each section change lands on a turn in the story and every edit falls on a bar line:

  intro, no bass    the loss and the search
  bass comes in     "But here's the fun part."       (mark: bass)
  full band         "So I built Lost Something!"     (mark: reveal)
  lift              "Found it!"                      (mark: found)
  last bars + hit   the name and the tagline         (mark: release, hit)

Then the level rides the narration (down under a line, up in the pauses).
Run after gen.py with a python that has numpy:  ~/.venvs/mlx-audio/bin/python tools/score.py
"""
import json, subprocess, wave, pathlib
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
SR = 48000
TRACK = ROOT / "assets/bgm/src/motivating-mornings.mp3"
T0 = 0.485                                   # first downbeat in the file (s)
SEC = dict(intro=0, bass=6, full=14, lift=22, end=46)      # the bar each section starts on; bar 46 is the final hit

T = json.load(open(ROOT / "tools/timing.json")); M = T["marks"]; total = T["total"]; BAR = T["bar"]
n0, n1, n2, n3, n4 = T["bars"]
n = int(total * SR)

def load(path, ch=2):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-ac", str(ch), "-ar", str(SR), "-f", "f32le", "-"], capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, ch)
trk = load(TRACK)
out = np.zeros((n, 2), dtype=np.float32)

def section(start_bar, length, want):
    """`want` bars from a section: its opening bars, and always its own last bar (the fill into what follows)."""
    bars = list(range(start_bar, start_bar + length))
    if want <= length:
        return bars[:want - 1] + bars[-1:]
    return bars[:want - length] + bars            # longer than the section: its opening bars come round twice

plan = []                                         # (film time of the bar line, track bar)
def lay(film_t, bars):
    plan.extend((film_t + k * BAR, b) for k, b in enumerate(bars))
lay(M["bass"] - n0 * BAR, section(SEC["intro"], 6, n0))
lay(M["bass"], section(SEC["bass"], 8, n1))
lay(M["reveal"], section(SEC["full"], 8, n2))
lay(M["found"], list(range(SEC["lift"], SEC["lift"] + n3)))
lay(M["release"], list(range(SEC["end"] - n4, SEC["end"])))

PRE, XF = 0.03, 0.03                               # start each piece a hair before its downbeat; crossfade length
runs = []                                          # merge neighbouring bars into runs, so only real edits get a crossfade
for film_t, b in plan:
    if runs and runs[-1][2] == b and abs(runs[-1][0] + (b - runs[-1][1]) * BAR - film_t) < 1e-6:
        runs[-1][2] = b + 1
    else:
        runs.append([film_t, b, b + 1])
for i, (film_t, b0, b1) in enumerate(runs):
    last = i == len(runs) - 1
    a = T0 + b0 * BAR - PRE
    z = len(trk) / SR if last else T0 + b1 * BAR - PRE + XF       # the last run plays on through the final hit and its tail
    seg = trk[max(0, int(a * SR)):int(z * SR)].copy()
    fi, fo = int(XF * SR), int(XF * SR)
    if i: seg[:fi] *= np.sin(np.linspace(0, np.pi / 2, fi))[:, None]
    if not last: seg[-fo:] *= np.cos(np.linspace(0, np.pi / 2, fo))[:, None]
    at = int(round((film_t - PRE) * SR)) + (max(0, int(a * SR)) - int(a * SR))
    if at < 0: seg, at = seg[-at:], 0
    j = min(n, at + len(seg)); out[at:j] += seg[:j - at]
    print(f"  film {film_t:6.2f}  bars {b0:2d}-{b1 - 1:2d}  (track {T0 + b0 * BAR:6.2f}s)")
print(f"  bass {M['bass']:.2f}  reveal {M['reveal']:.2f}  found {M['found']:.2f}  release {M['release']:.2f}  final hit {M['hit']:.2f}  total {total}")

# ---- level: one gain line for the shape of the film, then the narration pushes it down
def line(points):
    ts, vs = zip(*points); return np.interp(np.arange(n) / SR, ts, vs)
B, R, F, E, H = M["bass"], M["reveal"], M["found"], M["release"], M["hit"]
# each section comes in a little louder than the one before it, so the film keeps lifting
gain_db = line([(0, -8), (B - 0.05, -8), (B, -10.5), (R - 0.05, -10.5), (R, -11), (F - 0.05, -11), (F, -8), (F + 1.2, -11.5), (E, -11.5), (H - 0.6, -12), (H, -5), (total, -5)])
duck_depth = line([(0, 4), (B, 6), (H - 0.6, 6), (H, 2), (total, 2)])

voice = np.zeros(n, dtype=np.float32)        # where the narrator is speaking
for ln in T["lines"]:
    if ln.get("path"):
        v = load(ROOT / ln["path"], 1)[:, 0]; i = int(ln["start"] * SR); j = min(n, i + len(v)); voice[i:j] += v[:j - i]
hop = SR // 100
env = np.sqrt(np.convolve(voice ** 2, np.ones(hop * 3) / (hop * 3), mode="same"))[::hop]
talking = (20 * np.log10(env + 1e-7) > -42).astype(float)
talking = np.maximum.reduce([np.roll(talking, -k) for k in range(0, 7)])       # look 60 ms ahead: the music is down as a word starts, but a downbeat just before it still lands
act = np.zeros_like(talking); a = 0.0
for i, t_ in enumerate(talking):             # fast down (80 ms), back up in 350 ms: the groove pops up in the pauses
    a += (t_ - a) * (1 - np.exp(-0.01 / (0.08 if t_ > a else 0.35))); act[i] = a
act = np.interp(np.arange(n) / SR, np.arange(len(act)) * 0.01, act)
out *= (10 ** ((gain_db - duck_depth * act) / 20))[:, None].astype(np.float32)

fo = int(0.6 * SR); out[-fo:] *= np.cos(np.linspace(0, np.pi / 2, fo))[:, None] ** 2
peak = float(np.abs(out).max()); print(f"  peak {20 * np.log10(peak):.1f} dBFS")
if peak > 0.7: out *= 0.7 / peak
with wave.open(str(ROOT / "assets/bgm/score.wav"), "wb") as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(out, -1, 1) * 32767).astype("<i2").tobytes())
blk = SR                                       # a one-line loudness strip, to read the shape without ears
rms = [20 * np.log10(np.sqrt(np.mean(out[k:k + blk] ** 2)) + 1e-7) for k in range(0, n - blk, blk)]
print("  per-second level:", " ".join(f"{-r:.0f}" for r in rms))
