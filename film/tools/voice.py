"""Narration takes with a local expressive model (Qwen3-TTS VoiceDesign via mlx-audio).

One continuous take per seed, so the energy carries across sentences the way it does
when one person is talking. Run with ~/.venvs/mlx-audio/bin/python tools/voice.py 1 2 3
"""
import sys, pathlib
import wave
import numpy as np, mlx.core as mx
from mlx_audio.tts.utils import load_model

ROOT = pathlib.Path(__file__).resolve().parent.parent
MODEL = "mlx-community/Qwen3-TTS-12Hz-1.7B-VoiceDesign-bf16"
VOICE = ("A confident man in his early thirties with a deep, warm baritone voice. A startup founder "
         "excitedly presenting what he just built in a product launch video: energetic, upbeat, fast-paced "
         "and punchy, smiling as he speaks, playful comic timing, strong emphasis on the key words, lots of "
         "momentum. Conversational and charismatic. A low-pitched masculine voice: never high-pitched, "
         "never sleepy, never sad, never slow, never announcer-like.")
# Asked for excitement, the model often answers in a much higher voice. Of twelve takes, seed 5 with this
# description is the one kept (assets/voice/takes/up5.wav): median pitch about 157 Hz, the widest range.
sys.path.insert(0, str(ROOT / "tools"))
from script import LINES            # the one place the words live
TEXT = " ".join(t for _, t in LINES)

if __name__ == "__main__":
    model = load_model(MODEL)
    for seed in map(int, sys.argv[1:]):
        mx.random.seed(seed)
        parts = [np.array(r.audio) for r in model.generate(text=TEXT, instruct=VOICE, lang_code="English")]
        audio = np.concatenate(parts)
        out = ROOT / "assets/voice/takes" / f"up{seed}.wav"
        with wave.open(str(out), "wb") as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(model.sample_rate)
            w.writeframes((np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes())
        print(out.name, round(len(audio) / model.sample_rate, 2), "s", flush=True)
