"""Run the real guide script with a tiny fake model and no numpy or Kokoro installed."""
import json
import runpy
import sys
import types

script, log, *args = sys.argv[1:]

class Audio:
    def __init__(self, size):
        self.size = size
    def __len__(self):
        return self.size
    def reshape(self, *_):
        return self
    def __gt__(self, _):
        return self

np = types.ModuleType('numpy')
np.array = lambda a: a
np.concatenate = lambda parts: Audio(sum(len(a) for a in parts))
np.abs = lambda a: a
np.where = lambda _: ([],)
sys.modules['numpy'] = np

def generate(**kwargs):
    with open(log, 'a') as f:
        f.write(json.dumps({'speed': kwargs['speed'], 'voice': kwargs['voice']}) + '\n')
    yield types.SimpleNamespace(audio=Audio(round(300 / kwargs['speed'])), sample_rate=100)

utils = types.ModuleType('mlx_audio.tts.utils')
utils.load_model = lambda _: types.SimpleNamespace(generate=generate)
sys.modules['mlx_audio.tts.utils'] = utils
io = types.ModuleType('mlx_audio.audio_io')
def write(file, *_):
    with open(file, 'wb') as f:
        f.write(b'guide')
io.write = write
sys.modules['mlx_audio.audio_io'] = io
sys.argv = [script, *args]
runpy.run_path(script, run_name='__main__')
