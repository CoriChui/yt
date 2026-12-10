# A test clip for yt motion track: a patterned square on a textured floor, moving right and down at 4 px and 2 px a frame.
# usage: make-track-clip.py out.mp4 [vanish_frame]   (320x180, 25 fps, 50 frames; from vanish_frame on the square is gone)
import subprocess, sys
import numpy as np
out = sys.argv[1]; vanish = int(sys.argv[2]) if len(sys.argv) > 2 else 10**6
rng = np.random.default_rng(7)
bg = rng.integers(60, 120, (180, 320, 3), dtype=np.uint8)
sq = rng.integers(0, 255, (40, 40, 3), dtype=np.uint8); sq[:, :, 2] = 230; sq[8:32, 8:32] = (20, 220, 20)
p = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', '320x180', '-r', '25', '-i', '-', '-c:v', 'libx264', '-qp', '10', '-pix_fmt', 'yuv420p', out], stdin=subprocess.PIPE)
for n in range(50):
    f = bg.copy()
    if n >= vanish: f = np.roll(f, 37, axis=1)
    else: x, y = 20 + 4 * n, 30 + 2 * n; f[y:y + 40, x:x + 40] = sq
    p.stdin.write(f.tobytes())
p.stdin.close(); p.wait()
