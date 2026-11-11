import json
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from process import (guarded_edges, peak_gain, parse_loudnorm, parse_max_volume,  # noqa: E402
                     probe, process_clip, process_sound, clip_cmd, main)


def ff(*args):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)


def ffprobe_json(path, entries):
    out = subprocess.run(["ffprobe", "-v", "error", "-of", "json", *entries, str(path)],
                         capture_output=True, text=True, check=True).stdout
    return json.loads(out)


def max_volume(path):
    p = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(path), "-af", "volumedetect",
                        "-f", "null", "-"], capture_output=True, text=True)
    return parse_max_volume(p.stderr)


class PureTests(unittest.TestCase):
    def test_guarded_edges_silent_clip_not_trimmed_to_nothing(self):
        self.assertEqual(guarded_edges(5.0, True, [(0.0, 5.0)], []), (0.0, 5.0))

    def test_guarded_edges_caps_at_one_second(self):
        s, e = guarded_edges(10.0, True, [(0.0, 3.0)], [(0.0, 3.0)])
        self.assertAlmostEqual(s, 0.97, places=2)
        self.assertEqual(e, 10.0)

    def test_guarded_edges_end(self):
        s, e = guarded_edges(10.0, True, [(8.0, 10.0)], [(8.0, 10.0)])
        self.assertAlmostEqual(e, 9.03, places=2)

    def test_guarded_edges_audio_quiet_does_not_cut_picture(self):
        self.assertEqual(guarded_edges(5.0, True, [(0.0, 0.8)], []), (0.0, 5.0))

    def test_guarded_edges_no_audio_ignores_silences(self):
        s, e = guarded_edges(5.0, False, [(0.0, 0.8)], [(0.0, 0.5)])
        self.assertAlmostEqual(s, 0.47, places=2)

    def test_guarded_edges_middle_interval_ignored(self):
        self.assertEqual(guarded_edges(10.0, True, [(4.0, 5.0)], [(4.0, 5.0)]), (0.0, 10.0))

    def test_peak_gain(self):
        self.assertAlmostEqual(peak_gain(-10.0, -4.0), 6.0)

    def test_parse_max_volume(self):
        self.assertEqual(parse_max_volume("x\n[Parsed_volumedetect_0 @ 0x1] max_volume: -7.3 dB\n"), -7.3)

    def test_parse_loudnorm_last_block(self):
        s = 'noise {"a": 1}\n{\n "input_i" : "-20.1",\n "input_tp" : "-3.0",\n "input_lra" : "4.0",\n' \
            ' "input_thresh" : "-30.2",\n "target_offset" : "0.5"\n}\n'
        d = parse_loudnorm(s)
        self.assertEqual(d["input_i"], "-20.1")
        self.assertEqual(d["target_offset"], "0.5")

    def test_clip_cmd_vfr_and_no_audio(self):
        info = {"has_audio": False, "fps": 59.94, "vfr": True}
        cmd = clip_cmd("a.mp4", "b.mp4", 1.0, 2.0, info, None)
        self.assertIn("-an", cmd)
        self.assertIn("fps=60,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p", cmd)
        info = {"has_audio": False, "fps": 120.0, "vfr": True}
        self.assertIn("fps=60,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p", clip_cmd("a", "b", 0, 1, info, None))
        info = {"has_audio": False, "fps": 30.0, "vfr": False}
        self.assertIn("scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p", clip_cmd("a", "b", 0, 1, info, None))


class MediaTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp())
        t = cls.tmp
        cls.v60 = t / "v60.mp4"
        ff("-f", "lavfi", "-i", "testsrc=s=320x240:r=60:d=3", "-f", "lavfi", "-i", "sine=f=440:d=3",
           "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", str(cls.v60))
        cls.silent = t / "silent.mp4"
        ff("-f", "lavfi", "-i", "testsrc=s=320x240:r=30:d=3", "-c:v", "libx264", "-pix_fmt", "yuv420p",
           str(cls.silent))
        cls.quiet_short = t / "quiet_short.mp4"
        ff("-f", "lavfi", "-i", "testsrc=s=320x240:r=30:d=0.6", "-f", "lavfi",
           "-i", "sine=f=440:d=0.6", "-af", "volume=0.5", "-c:v", "libx264", "-pix_fmt", "yuv420p",
           "-c:a", "aac", str(cls.quiet_short))
        cls.quiet_long = t / "quiet_long.mp4"
        ff("-f", "lavfi", "-i", "testsrc=s=320x240:r=30:d=4", "-f", "lavfi",
           "-i", "sine=f=440:d=4", "-af", "volume=0.02", "-c:v", "libx264", "-pix_fmt", "yuv420p",
           "-c:a", "aac", str(cls.quiet_long))
        cls.silent_audio = t / "silent_audio.mp4"
        ff("-f", "lavfi", "-i", "testsrc=s=320x240:r=30:d=2", "-f", "lavfi",
           "-i", "anullsrc=r=44100:cl=stereo:d=2", "-c:v", "libx264", "-pix_fmt", "yuv420p",
           "-c:a", "aac", str(cls.silent_audio))
        cls.hdr = t / "hdr.mp4"
        ff("-f", "lavfi", "-i", "testsrc=s=320x240:r=30:d=1", "-c:v", "libx265", "-pix_fmt", "yuv420p10le",
           "-x265-params", "colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc", str(cls.hdr))
        cls.odd = t / "odd.mp4"
        ff("-f", "lavfi", "-i", "testsrc=s=321x241:r=30:d=1", "-pix_fmt", "yuv444p",
           "-c:v", "libx264", str(cls.odd))
        cls.beep = t / "beep.wav"
        ff("-f", "lavfi", "-i", "sine=f=1000:d=0.3", "-af", "volume=0.5,adelay=500:all=1,apad=pad_dur=0.5",
           str(cls.beep))
        cls.hot = t / "hot.wav"
        ff("-f", "lavfi", "-i", "sine=f=440:d=0.5", "-af", "volume=4", str(cls.hot))

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def test_probe(self):
        info = probe(self.v60)
        self.assertTrue(info["has_audio"])
        self.assertAlmostEqual(info["fps"], 60, delta=0.5)
        self.assertFalse(info["hdr"])
        self.assertEqual((info["width"], info["height"]), (320, 240))
        self.assertFalse(probe(self.silent)["has_audio"])

    def test_clip_keeps_60fps(self):
        out = process_clip(self.v60, self.tmp / "o.mp4", None, None)
        self.assertAlmostEqual(probe(Path(out["file"]))["fps"], 60, delta=0.5)
        self.assertEqual(out["warnings"], [])

    def test_clip_without_audio(self):
        out = process_clip(self.silent, self.tmp / "s.mp4", None, None)
        self.assertFalse(probe(Path(out["file"]))["has_audio"])

    def test_clip_audio_48k_and_comment(self):
        out = process_clip(self.v60, self.tmp / "c.mp4", 0.5, 2.5, comment="beat 3")
        j = ffprobe_json(out["file"], ["-show_streams", "-show_format"])
        a = [s for s in j["streams"] if s["codec_type"] == "audio"][0]
        self.assertEqual(a["sample_rate"], "48000")
        self.assertEqual(j["format"]["tags"]["comment"], "beat 3")
        self.assertAlmostEqual(out["duration"], 2.0, delta=0.15)

    def test_clip_edge_trim_removes_black_head(self):
        src = self.tmp / "blackhead.mp4"
        ff("-f", "lavfi", "-i", "color=c=black:s=320x240:r=30:d=0.6", "-f", "lavfi",
           "-i", "testsrc=s=320x240:r=30:d=2.4", "-f", "lavfi", "-i", "sine=f=440:d=2.4",
           "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo:d=0.6",
           "-filter_complex", "[0][1]concat=n=2:v=1:a=0[v];[3]aformat=sample_rates=44100:channel_layouts=stereo[s];"
           "[2]aformat=sample_rates=44100:channel_layouts=stereo[t];[s][t]concat=n=2:v=0:a=1[a]",
           "-map", "[v]", "-map", "[a]",
           "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", str(src))
        trimmed = process_clip(src, self.tmp / "bt.mp4", None, None)
        kept = process_clip(src, self.tmp / "bk.mp4", None, None, edge_trim=False)
        self.assertLess(trimmed["duration"], kept["duration"] - 0.4)

    def test_clip_short_uses_peak_gain_not_loudnorm(self):
        # source peak is about -24 dB; the short path must lift it to about -4 dB
        self.assertLess(max_volume(self.quiet_short), -20)
        out = process_clip(self.quiet_short, self.tmp / "short.mp4", None, None, edge_trim=False)
        self.assertEqual(out["warnings"], [])
        self.assertTrue(-5.0 <= max_volume(out["file"]) <= -3.0, max_volume(out["file"]))
        info = {"has_audio": True, "fps": 30.0, "vfr": False}
        cmd = clip_cmd("a", "b", 0, 0.5, info, {"gain_db": 3.0})
        self.assertNotIn("loudnorm", " ".join(cmd))

    def test_two_pass_loudnorm_moves_quiet_clip_to_target(self):
        def lufs(path):
            p = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(path), "-af",
                                "ebur128", "-f", "null", "-"], capture_output=True, text=True)
            return float(re.findall(r"I:\s*(-?[\d.]+) LUFS", p.stderr)[-1])
        before = lufs(self.quiet_long)
        self.assertLess(before, -25)
        out = process_clip(self.quiet_long, self.tmp / "ql.mp4", None, None, edge_trim=False)
        self.assertAlmostEqual(lufs(out["file"]), -16.0, delta=2.0)

    def test_clip_silent_audio_fallback_warns(self):
        for name, start, end in (("sa_long.mp4", None, None), ("sa_short.mp4", 0.0, 0.5)):
            out = process_clip(self.silent_audio, self.tmp / name, start, end, edge_trim=False)
            self.assertTrue(Path(out["file"]).exists())
            self.assertTrue(probe(Path(out["file"]))["has_audio"])
            self.assertEqual(out["warnings"], ["loudness could not be measured; audio not normalised"])

    def test_clip_hdr_tags_replaced_and_warns(self):
        out = process_clip(self.hdr, self.tmp / "hdr_out.mp4", None, None, edge_trim=False)
        j = ffprobe_json(out["file"], ["-show_streams"])
        v = [s for s in j["streams"] if s["codec_type"] == "video"][0]
        self.assertNotEqual(v.get("color_transfer"), "smpte2084")
        self.assertEqual(out["warnings"],
                         ["hdr source converted to 8-bit SDR without tonemap; colors may look washed out"])

    def test_clip_odd_dimensions_yuv444p(self):
        out = process_clip(self.odd, self.tmp / "odd_out.mp4", None, None, edge_trim=False)
        info = probe(Path(out["file"]))
        self.assertEqual((info["width"], info["height"], info["pix_fmt"]), (320, 240, "yuv420p"))

    def test_clip_bad_source_raises(self):
        with self.assertRaises(RuntimeError):
            process_clip(self.tmp / "nope.mp4", self.tmp / "x.mp4", None, None)

    def test_sound_trim_and_peak(self):
        out = process_sound(self.beep, self.tmp / "b.wav", "wav", -4.0)
        self.assertLess(out["duration"], 0.5)
        self.assertTrue(-4.5 <= max_volume(out["file"]) <= -3.5)

    def test_sound_hot_file_lowered(self):
        out = process_sound(self.hot, self.tmp / "h.wav")
        self.assertLessEqual(max_volume(out["file"]), -3.5)

    def test_sound_mp3(self):
        out = process_sound(self.beep, self.tmp / "b.mp3", "mp3")
        j = ffprobe_json(out["file"], ["-show_streams"])
        self.assertEqual(j["streams"][0]["codec_name"], "mp3")

    def test_sound_max_sec_trims(self):
        long_sine = self.tmp / "sine4.wav"
        ff("-f", "lavfi", "-i", "sine=f=440:d=4", str(long_sine))
        out = process_sound(long_sine, self.tmp / "m.wav", max_sec=2.0)
        j = ffprobe_json(out["file"], ["-show_format"])
        self.assertLessEqual(float(j["format"]["duration"]), 2.05)

    def test_cli(self):
        script = Path(__file__).resolve().parent.parent / "process.py"
        p = subprocess.run([sys.executable, str(script), "sound", str(self.beep), str(self.tmp / "cli.wav"),
                            "--comment", "x"], capture_output=True, text=True)
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertEqual(json.loads(p.stdout)["warnings"], [])
        p = subprocess.run([sys.executable, str(script), "clip", str(self.tmp / "missing.mp4"),
                            str(self.tmp / "m.mp4")], capture_output=True, text=True)
        self.assertEqual(p.returncode, 1)


if __name__ == "__main__":
    unittest.main()
