"""Cut one continuous narration take into per-line clips and write audio_meta.json.

The take is one performance; the cut only happens inside the silences between lines, so each
line keeps its own delivery and the edit decides how long the story breathes between them.
Run with the mlx-audio venv python (needs numpy):  python tools/cut_voice.py assets/voice/takes/take1.wav words.json
"""
import sys, json, re, subprocess, wave, pathlib
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
from script import LINES           # the one place the words live

TARGET_LUFS = -17.0
LINE_RMS_DB = -15.0     # level of the voiced part of each line after the take-wide gain
SR = 48000
take, words_json = sys.argv[1], sys.argv[2]

# 1. one gain + gentle levelling for the whole take, so the performance's own dynamics survive
def lufs(path, af="anull"):
    err = subprocess.run(["ffmpeg", "-hide_banner", "-i", path, "-af", af + ",ebur128", "-f", "null", "-"], capture_output=True, text=True).stderr
    return float(re.findall(r"I:\s+(-?[\d.]+) LUFS", err)[-1])
chain = "highpass=f=60,acompressor=threshold=-24dB:ratio=2.2:attack=12:release=220:makeup=2"
gain = TARGET_LUFS - lufs(take, chain)
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", take, "-af", f"{chain},volume={gain:.2f}dB,alimiter=limit=0.84:level=false", "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True).stdout
x = np.frombuffer(raw, dtype=np.float32)

# 2. where speech really stops and starts (10 ms energy), since transcript times sit on an 80 ms grid
hop = SR // 100
env = np.array([np.sqrt(np.mean(x[i:i + hop] ** 2)) for i in range(0, len(x) - hop, hop)])
quiet = 20 * np.log10(env + 1e-7) < 20 * np.log10(env.max()) - 38

d = json.load(open(words_json)); W = d["words"] if isinstance(d, dict) else d
counts = [len(t.split()) for _, t in LINES]
if sum(counts) != len(W):                    # the transcript wrote "Bluetooth-enabled" as one word where the script has two
    W = [dict(text=part, start=q["start"] + (q["end"] - q["start"]) * k / len(parts), end=q["start"] + (q["end"] - q["start"]) * (k + 1) / len(parts))
         for q in W for parts in [q["text"].split("-")] for k, part in enumerate(parts)]
assert sum(counts) == len(W), f"script has {sum(counts)} words, the take has {len(W)}"

def silence(a, b):
    """Longest quiet run between seconds a and b -> (start, end) in seconds."""
    best, run0 = (a, a), None
    for i in range(int(a * 100), min(int(b * 100), len(quiet))):
        if quiet[i] and run0 is None: run0 = i
        if (not quiet[i] or i == min(int(b * 100), len(quiet)) - 1) and run0 is not None:
            if i - run0 > (best[1] - best[0]) * 100: best = (run0 / 100, i / 100)
            run0 = None
    return best

k, cuts = 0, []
for n in counts:
    cuts.append((k, k + n)); k += n
edges = [0.0]                                    # cut points between lines
gaps = []
for (a0, a1), (b0, b1) in zip(cuts, cuts[1:]):
    s0, s1 = silence(W[a1 - 1]["start"] + 0.1, W[b0]["start"] + 0.2)
    gaps.append(round(s1 - s0, 2))
    edges.append((s0, s1))
voices = []
for i, ((w0, w1), (lid, text)) in enumerate(zip(cuts, LINES)):
    start = 0.0 if i == 0 else max(edges[i][1] - 0.07, edges[i][0])              # 70 ms of air before the first sound
    end = len(x) / SR if i == len(cuts) - 1 else min(edges[i + 1][0] + 0.22, edges[i + 1][1])   # let the tail ring out
    seg = x[int(start * SR):int(end * SR)].copy()
    loud = seg[np.abs(seg) > 0.02]                                               # an energetic take drifts in level; pull each line most of the way to one level
    lift = float(np.clip(1.0 * (LINE_RMS_DB - 20 * np.log10(np.sqrt(np.mean(loud ** 2)) + 1e-7)), -5, 6)) if len(loud) else 0.0
    seg = np.tanh(seg * 10 ** (lift / 20) / 0.9) * 0.9 if lift > 0 else seg * 10 ** (lift / 20)
    f = int(0.008 * SR); seg[:f] *= np.linspace(0, 1, f); seg[-f:] *= np.linspace(1, 0, f)
    out = ROOT / "assets/voice" / f"{lid}.wav"
    with wave.open(str(out), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((np.clip(seg, -1, 1) * 32767).astype("<i2").tobytes())
    ws = [dict(text=q["text"], start=round(max(0.0, q["start"] - start), 3), end=round(min(end, q["end"]) - start, 3)) for q in W[w0:w1]]
    voices.append(dict(id=lid, text=text, path=f"assets/voice/{lid}.wav", duration_s=round(len(seg) / SR, 3), words=ws, take_start=round(start, 3)))
    print(f"{lid:4s} {len(seg) / SR:5.2f}s  {lift:+.1f}dB  pause after in take: {gaps[i] if i < len(gaps) else '-'}  {text}")
json.dump(dict(provider="local: Qwen3-TTS VoiceDesign (mlx-audio)", take=take, gain_db=round(gain, 2), voices=voices), open(ROOT / "audio_meta.json", "w"), indent=1)
print("gain", round(gain, 2), "dB; total speech", round(sum(v["duration_s"] for v in voices), 2), "s")
