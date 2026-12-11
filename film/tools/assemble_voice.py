"""Splice the re-voiced opening and closing lines onto the kept narration take -> takes/final.wav + final.words.json.

The middle of the story is the original take, untouched; the opening and close are the same voice cloned
(tools/voice_patch.py). Each piece is matched to the original's speech level before joining.
  ~/.venvs/mlx-audio/bin/python tools/assemble_voice.py intro3 outro1
"""
import sys, json, wave, pathlib
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
T = ROOT / "assets/voice/takes"
KEEP = (11, 103)      # words of take1 that stay: "I tore the house apart" ... "Now, you can hear them."
GAP = 0.6

def load(name):
    with wave.open(str(T / f"{name}.wav")) as w:
        sr = w.getframerate(); x = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype(np.float32) / 32768
    d = json.load(open(T / f"{name}.words.json")); return x, sr, (d["words"] if isinstance(d, dict) else d)
def speech_db(x, sr):
    hop = sr // 50; e = np.array([np.sqrt(np.mean(x[i:i + hop] ** 2)) for i in range(0, len(x) - hop, hop)])
    return 20 * np.log10(np.sqrt(np.mean(e[e > e.max() * 0.1] ** 2)))
def quiet_mid(x, sr, a, b):
    """Middle of the longest quiet run between seconds a and b."""
    hop = sr // 100; e = np.array([np.sqrt(np.mean(x[i:i + hop] ** 2)) for i in range(int(a * sr), int(b * sr), hop)])
    q = 20 * np.log10(e + 1e-7) < 20 * np.log10(np.abs(x).max()) - 38
    best, run = (0, 0), None
    for i, v in enumerate(list(q) + [False]):
        if v and run is None: run = i
        if not v and run is not None:
            if i - run > best[1] - best[0]: best = (run, i)
            run = None
    return a + (best[0] + best[1]) / 2 / 100

main, sr, W = load("take1")
a = quiet_mid(main, sr, W[KEEP[0] - 1]["start"] + 0.1, W[KEEP[0]]["start"] + 0.4)
b = quiet_mid(main, sr, W[KEEP[1] - 1]["start"] + 0.1, W[KEEP[1]]["start"] + 0.3)
mid = main[int(a * sr):int(b * sr)]; ref = speech_db(mid, sr)
pieces, words, t = [], [], 0.0
for name, x, ws, off in [(sys.argv[1], *load(sys.argv[1])[::2], 0.0), ("take1", mid, W[KEEP[0]:KEEP[1]], a), (sys.argv[2], *load(sys.argv[2])[::2], 0.0)]:
    g = 1.0 if name == "take1" else 10 ** ((ref - speech_db(x, sr)) / 20)
    print(f"{name:7s} {len(x) / sr:6.2f} s  gain {20 * np.log10(g):+.1f} dB")
    pieces += [x * g, np.zeros(int(GAP * sr), dtype=np.float32)]
    words += [dict(text=q["text"], start=round(q["start"] - off + t, 3), end=round(q["end"] - off + t, 3)) for q in ws]
    t += len(x) / sr + GAP
out = np.concatenate(pieces[:-1])
with wave.open(str(T / "final.wav"), "wb") as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes((np.clip(out, -1, 1) * 32767).astype("<i2").tobytes())
json.dump(dict(words=words), open(T / "final.words.json", "w"))
print("final.wav", round(len(out) / sr, 2), "s,", len(words), "words")
