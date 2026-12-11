"""Re-voice a few lines in the narrator's own voice (Qwen3-TTS Base, cloned from the kept take).

The narrator was a designed voice, so a fresh take would be a slightly different person. Cloning from
the first 11 s of the kept take keeps him the same.  ~/.venvs/mlx-audio/bin/python tools/voice_patch.py intro 1 2 3
"""
import sys, wave, pathlib
import numpy as np, mlx.core as mx
from mlx_audio.tts.utils import load_model

ROOT = pathlib.Path(__file__).resolve().parent.parent
MODEL = "mlx-community/Qwen3-TTS-12Hz-1.7B-Base-bf16"
REF = ROOT / "assets/voice/takes/ref.wav"
REF_TEXT = "This morning, it was on my wrist. And then... it wasn't. I tore the house apart. The couch. The wardrobe. Every bag I own."
TEXTS = {
    "intro": "This morning, I lost my Google Fitbit. And I couldn't find it... anywhere.",
    "outro": "Lost Something. Locate any Bluetooth enabled device with your Mac. Free. Open source. And nothing ever leaves your Mac.",
}

if __name__ == "__main__":          # voice_patch.py <intro|outro> <seed> [seed ...]
    name, seeds = sys.argv[1], map(int, sys.argv[2:])
    model = load_model(MODEL)
    for seed in seeds:
        mx.random.seed(seed)
        audio = np.concatenate([np.array(r.audio) for r in model.generate(text=TEXTS[name], ref_audio=str(REF), ref_text=REF_TEXT, lang_code="English")])
        out = ROOT / "assets/voice/takes" / f"{name}{seed}.wav"
        with wave.open(str(out), "wb") as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(model.sample_rate)
            w.writeframes((np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes())
        print(out.name, round(len(audio) / model.sample_rate, 2), "s", flush=True)
