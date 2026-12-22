"""Puts each scene's narration at the time the scene starts in the recording.
Usage: python3 mux.py <video.webm> <timeline.json> <audio-dir> <out.mp4>
"""
import json
import os
import subprocess
import sys

video, timeline, audio_dir, out = sys.argv[1:5]
starts = json.load(open(timeline))  # [{id, ms}]
inputs = ['-i', video]
filters = []
labels = []
for i, s in enumerate(starts):
    wav = os.path.join(audio_dir, s['id'] + '.wav')
    if not os.path.exists(wav):
        continue
    inputs += ['-i', wav]
    n = len(labels) + 1
    delay = max(0, int(s['ms']) + 350)
    filters.append(f'[{n}:a]aresample=48000,adelay={delay}|{delay}[a{n}]')
    labels.append(f'[a{n}]')
filters.append(''.join(labels) + f'amix=inputs={len(labels)}:normalize=0:dropout_transition=0,volume=1.3,alimiter=limit=0.95,apad[aout]')
filters.append('[0:v]scale=1920:1080:flags=lanczos,format=yuv420p[vout]')
cmd = ['ffmpeg', '-loglevel', 'error', '-y', *inputs, '-filter_complex', ';'.join(filters),
       '-map', '[vout]', '-map', '[aout]', '-c:v', 'libx264', '-preset', 'slow', '-crf', '20',
       '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-shortest', out]
print(' '.join(cmd[:6]), '...')
subprocess.run(cmd, check=True)

# Subtitles, for YouTube and players that show them. A problem here keeps the video.
try:
    narration = {s['id']: s['text'] for s in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'narration.json')))}
    durations = json.load(open(os.path.join(audio_dir, 'durations.json')))['durations']


    def stamp(ms):
        ms = int(ms)
        return f'{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}'


    with open(os.path.splitext(out)[0] + '.srt', 'w', encoding='utf-8') as f:
        for i, s in enumerate(starts, 1):
            if s['id'] not in narration:
                continue
            begin = int(s['ms']) + 350
            end = begin + int(durations.get(s['id'], 3) * 1000)
            f.write(f"{i}\n{stamp(begin)} --> {stamp(end)}\n{narration[s['id']]}\n\n")

except Exception as e:  # noqa: BLE001
    print('::warning title=Subtitles::' + repr(e))
