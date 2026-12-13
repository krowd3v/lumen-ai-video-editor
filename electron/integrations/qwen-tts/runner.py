import json
import sys

import numpy as np
import soundfile as sf
from mlx_audio.tts.utils import load_model


def main():
    request = json.load(sys.stdin)
    model = load_model(request["model_path"])
    args = {"text": request["text"], "language": request["language"].lower()}
    if request["model"] == "design-1.7b":
        chunks = model.generate_voice_design(instruct=request["instruction"], **args)
    else:
        chunks = model.generate_custom_voice(
            speaker=request["voice"].lower(),
            instruct=request["instruction"] or None,
            **args,
        )

    results = list(chunks)
    if not results:
        raise ValueError("The model returned no audio.")
    audio = np.concatenate([np.asarray(chunk.audio).flatten() for chunk in results])
    if not audio.size or not np.isfinite(audio).all() or np.max(np.abs(audio)) < 1e-5:
        raise ValueError("The model returned empty, silent or invalid audio.")
    sample_rate = results[0].sample_rate
    sf.write(request["output"], audio, sample_rate, subtype="PCM_16")
    print(json.dumps({"duration": len(audio) / sample_rate}))


if __name__ == "__main__":
    main()
