"""Local Kokoro subprocess. Line-delimited JSON in, WAV bytes as base64 out."""
import base64
import contextlib
import io
import json
import os
import sys
import wave
from pathlib import Path

# All model and voice files are supplied by the owner of the local host.
os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"

from kokoro import KModel, KPipeline
import torch

LANGUAGES = {"zh": ("z", "zf_xiaoxiao"), "ja": ("j", "jf_alpha")}
SAMPLE_RATE = 24000


def main():
    base = Path(sys.argv[1])
    torch.set_num_threads(min(4, os.cpu_count() or 1))
    with contextlib.redirect_stdout(sys.stderr):
        import unidic
        if not (Path(unidic.DICDIR) / "mecabrc").is_file():
            import unidic_lite
            unidic.DICDIR = unidic_lite.DICDIR
        model = KModel(
            repo_id="hexgrad/Kokoro-82M",
            config=str(base / "config.json"),
            model=str(base / "kokoro-v1_0.pth"),
        ).eval()
    pipelines = {}

    for raw in sys.stdin:
        try:
            message = json.loads(raw)
            language, voice = LANGUAGES[message["language"]]
            text = message["text"]
            if not isinstance(text, str) or not 1 <= len(text) <= 180:
                raise ValueError("Invalid passage")
            with contextlib.redirect_stdout(sys.stderr), torch.inference_mode():
                if language not in pipelines:
                    pipelines[language] = KPipeline(lang_code=language, model=model, repo_id="hexgrad/Kokoro-82M")
                clips = [result.audio for result in pipelines[language](text, voice=str(base / "voices" / (voice + ".pt")))
                         if result.audio is not None]
                if not clips:
                    raise ValueError("No audio")
                audio = (torch.cat(clips).clamp(-1, 1) * 32767).to(torch.int16).numpy().astype("<i2", copy=False)
            output = io.BytesIO()
            with wave.open(output, "wb") as sound:
                sound.setnchannels(1)
                sound.setsampwidth(2)
                sound.setframerate(SAMPLE_RATE)
                sound.writeframes(audio.tobytes())
            print(json.dumps({"wav": base64.b64encode(output.getvalue()).decode("ascii")}), flush=True)
        except Exception as error:
            # The reply identifies the failure type without printing a private passage.
            print(json.dumps({"error": type(error).__name__}), flush=True)


if __name__ == "__main__":
    main()
