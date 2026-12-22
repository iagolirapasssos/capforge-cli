"""Turns narration.json into one WAV per scene and durations.json.

Kokoro (am_michael, a natural male American voice) first; Piper (en_US-ryan-high)
when Kokoro can't be installed or run.
Usage: python3 tts.py <narration.json> <out-dir>
"""
import json
import os
import subprocess
import sys
import wave


def duration(path):
    with wave.open(path) as w:
        return w.getnframes() / float(w.getframerate())


def kokoro(scenes, out):
    import numpy as np
    import soundfile as sf
    from kokoro import KPipeline
    pipe = KPipeline(lang_code='a')
    for s in scenes:
        parts = [audio for _, _, audio in pipe(s['text'], voice='am_michael', speed=1.0)]
        audio = np.concatenate([p.numpy() if hasattr(p, 'numpy') else p for p in parts])
        sf.write(os.path.join(out, s['id'] + '.wav'), audio, 24000, subtype='PCM_16')
    return 'Kokoro am_michael'


def piper(scenes, out):
    model = os.path.join(out, 'en_US-ryan-high.onnx')
    base = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/ryan/high/en_US-ryan-high.onnx'
    for suffix in ('', '.json'):
        if not os.path.exists(model + suffix):
            subprocess.run(['curl', '-fsSL', '-o', model + suffix, base + suffix], check=True)
    for s in scenes:
        subprocess.run(['piper', '--model', model, '--output_file', os.path.join(out, s['id'] + '.wav')],
                       input=s['text'].encode(), check=True)
    return 'Piper en_US-ryan-high'


def main():
    scenes = json.load(open(sys.argv[1]))
    out = sys.argv[2]
    os.makedirs(out, exist_ok=True)
    try:
        voice = kokoro(scenes, out)
    except Exception as e:  # noqa: BLE001
        print('Kokoro failed, using Piper:', e)
        voice = piper(scenes, out)
    durations = {s['id']: round(duration(os.path.join(out, s['id'] + '.wav')), 3) for s in scenes}
    json.dump({'voice': voice, 'durations': durations}, open(os.path.join(out, 'durations.json'), 'w'), indent=1)
    print(voice, durations)


if __name__ == '__main__':
    main()
