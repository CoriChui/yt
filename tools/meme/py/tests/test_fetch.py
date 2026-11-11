import io
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import fetch  # noqa: E402
from common import YouTubeBlocked  # noqa: E402
from fetch import (clip_cmd, download_clip, download_sound, extract_frame,  # noqa: E402
                   raw_dir, youtube_id)


def proc(rc=0, out="", err=""):
    return subprocess.CompletedProcess([], rc, out, err)


class FetchTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        patcher = mock.patch.dict(os.environ, {"MEME_VAULT": self.tmp.name})
        patcher.start()
        self.addCleanup(patcher.stop)

    def cli(self, *argv):
        out, err = io.StringIO(), io.StringIO()
        code = 0
        with redirect_stdout(out), redirect_stderr(err):
            try:
                fetch.main(list(argv))
            except SystemExit as e:
                code = e.code or 0
        return code, out.getvalue(), err.getvalue()

    def test_raw_dir_created_in_vault(self):
        self.assertEqual(raw_dir(), Path(self.tmp.name) / "raw")
        self.assertTrue(raw_dir().is_dir())

    def test_youtube_id_forms(self):
        for u in ["https://www.youtube.com/watch?v=abc123DEF45", "https://youtu.be/abc123DEF45",
                  "https://www.youtube.com/shorts/abc123DEF45"]:
            self.assertEqual(youtube_id(u), "abc123DEF45")

    def test_youtube_id_invalid(self):
        with self.assertRaises(ValueError):
            youtube_id("https://example.com/x")

    def test_clip_cmd_section(self):
        cmd = clip_cmd("U", "T", "0:04-0:09")
        self.assertIn("--download-sections", cmd)
        self.assertIn("*0:04-0:09", cmd)
        self.assertNotIn("--cookies-from-browser", cmd)
        self.assertIn("--sleep-requests", cmd)
        self.assertEqual(cmd[-1], "U")

    def test_clip_cmd_no_section(self):
        self.assertNotIn("--download-sections", clip_cmd("U", "T", None))

    def test_download_clip_uses_cache(self):
        p = raw_dir() / "abc123DEF45.mp4"
        p.write_bytes(b"x")
        with mock.patch("fetch.run") as r:
            self.assertEqual(download_clip("https://youtu.be/abc123DEF45"), p)
            r.assert_not_called()

    def test_download_clip_section_cache_key(self):
        p = raw_dir() / "abc123DEF45__0_04_0_09.mp4"
        p.write_bytes(b"x")
        with mock.patch("fetch.run") as r:
            self.assertEqual(download_clip("https://youtu.be/abc123DEF45", "0:04-0:09"), p)
            r.assert_not_called()

    def test_download_clip_runs_ytdlp(self):
        def fake(cmd, timeout=120):
            (raw_dir() / "abc123DEF45.mp4").write_bytes(b"v")
            return proc()
        with mock.patch("fetch.run", side_effect=fake) as r:
            p = download_clip("https://youtu.be/abc123DEF45")
        self.assertEqual(p.name, "abc123DEF45.mp4")
        self.assertGreaterEqual(r.call_args.kwargs["timeout"], 600)

    def test_download_clip_nonzero_exit(self):
        with mock.patch("fetch.run", return_value=proc(1, "", "boom")):
            with self.assertRaises(RuntimeError):
                download_clip("https://youtu.be/abc123DEF45")

    def test_download_clip_missing_output(self):
        with mock.patch("fetch.run", return_value=proc(0)):
            with self.assertRaises(RuntimeError):
                download_clip("https://youtu.be/abc123DEF45")

    def test_download_sound_myinstants(self):
        class Resp:
            def __enter__(self): return self
            def __exit__(self, *a): return False
            headers = {"Content-Type": "audio/mpeg"}
            body = b"ID3data"
            def read(self): return self.body
        with mock.patch("fetch.urllib.request.urlopen", return_value=Resp()) as u:
            p = download_sound("https://www.myinstants.com/media/sounds/bruh.mp3")
        self.assertEqual(p, raw_dir() / "mi_bruh.mp3")
        self.assertEqual(p.read_bytes(), b"ID3data")
        req = u.call_args.args[0]
        self.assertIn("Mozilla/5.0", req.get_header("User-agent"))
        with mock.patch("fetch.urllib.request.urlopen") as u2:
            self.assertEqual(download_sound("https://www.myinstants.com/media/sounds/bruh.mp3"), p)
            u2.assert_not_called()

    def _resp(self, ctype, body):
        class R:
            headers = {"Content-Type": ctype}
            def __enter__(self): return self
            def __exit__(self, *a): return False
            def read(self): return body
        return R()

    def test_download_sound_rejects_html(self):
        for ctype, body in (("text/html; charset=utf-8", b"<html>"), ("audio/mpeg", b"<!doctype html>")):
            with mock.patch("fetch.urllib.request.urlopen", return_value=self._resp(ctype, body)):
                with self.assertRaises(RuntimeError):
                    download_sound("https://www.myinstants.com/media/sounds/bad.mp3")
            self.assertEqual(list(raw_dir().iterdir()), [])

    def test_download_sound_atomic_no_tmp_left(self):
        with mock.patch("fetch.urllib.request.urlopen", return_value=self._resp("audio/mpeg", b"ID3x")):
            download_sound("https://www.myinstants.com/media/sounds/ok.mp3")
        self.assertEqual([f.name for f in raw_dir().iterdir()], ["mi_ok.mp3"])

    def test_section_validation(self):
        for ok in ("4-9", "0:04-0:09"):
            (raw_dir() / ("abc123DEF45__" + ok.replace(":", "_").replace("-", "_") + ".mp4")).write_bytes(b"x")
            download_clip("https://youtu.be/abc123DEF45", ok)
        for bad in ("1/2-3", "../x", "4:9", "abc"):
            with mock.patch("fetch.run") as r:
                with self.assertRaises(ValueError):
                    download_clip("https://youtu.be/abc123DEF45", bad)
                r.assert_not_called()

    def test_cli_bad_section_exit_2(self):
        code, _, err = self.cli("clip", "https://youtu.be/abc123DEF45", "--section", "1/2-3")
        self.assertEqual(code, 2)
        self.assertIn("0:04-0:09", err)

    def test_failure_cleans_leftovers(self):
        def fake(cmd, timeout=120):
            for n in ("abc123DEF45.mp4.part", "abc123DEF45.f137.mp4", "abc123DEF45.info.json"):
                (raw_dir() / n).write_bytes(b"p")
            other = raw_dir() / "zzz.mp4"
            other.write_bytes(b"keep")
            return proc(1, "", "boom")
        with mock.patch("fetch.run", side_effect=fake):
            with self.assertRaises(RuntimeError):
                download_clip("https://youtu.be/abc123DEF45")
        self.assertEqual([f.name for f in raw_dir().iterdir()], ["zzz.mp4"])

    def test_download_sound_youtube(self):
        def fake(cmd, timeout=120):
            self.assertIn("-x", cmd)
            self.assertIn("wav", cmd)
            (raw_dir() / "abc123DEF45.wav").write_bytes(b"w")
            return proc()
        with mock.patch("fetch.run", side_effect=fake):
            p = download_sound("https://youtu.be/abc123DEF45")
        self.assertEqual(p.name, "abc123DEF45.wav")

    @unittest.skipUnless(shutil.which("ffmpeg"), "ffmpeg missing")
    def test_extract_frame_real_ffmpeg(self):
        video = Path(self.tmp.name) / "t.mp4"
        subprocess.run(["ffmpeg", "-y", "-f", "lavfi", "-i", "testsrc=duration=2:size=160x120:rate=10",
                        "-pix_fmt", "yuv420p", str(video)], capture_output=True, check=True)
        out = Path(self.tmp.name) / "frames"
        jpg = extract_frame(video, out)
        self.assertEqual(jpg, out / "t.jpg")
        self.assertGreater(jpg.stat().st_size, 0)

    def test_cli_clip_ok(self):
        with mock.patch("fetch.download_clip", return_value=Path("/x/a.mp4")):
            code, out, _ = self.cli("clip", "https://youtu.be/abc123DEF45", "--section", "4-9")
        self.assertEqual(code, 0)
        self.assertIn('"file": "/x/a.mp4"', out)

    def test_cli_blocked_exit_3(self):
        with mock.patch("fetch.download_clip", side_effect=YouTubeBlocked("403")):
            code, _, _ = self.cli("clip", "https://youtu.be/abc123DEF45")
        self.assertEqual(code, 3)

    def test_cli_errors_exit_1(self):
        for exc in (subprocess.TimeoutExpired("yt-dlp", 600), FileNotFoundError(2, "no", "yt-dlp"),
                    RuntimeError("bad")):
            with mock.patch("fetch.download_clip", side_effect=exc):
                code, _, err = self.cli("clip", "https://youtu.be/abc123DEF45")
            self.assertEqual(code, 1)
            self.assertTrue(err.strip())

    def test_cli_age_restricted_exit_1_not_3(self):
        age = proc(1, "", "ERROR: [youtube] abc123DEF45: Sign in to confirm your age. "
                          "This video may be inappropriate for some users.")
        with mock.patch("common.subprocess.run", return_value=age):
            code, _, err = self.cli("clip", "https://youtu.be/abc123DEF45")
        self.assertEqual(code, 1)
        self.assertIn("confirm your age", err)

    def test_cli_bot_check_exit_3(self):
        bot = proc(1, "", "ERROR: [youtube] abc123DEF45: Sign in to confirm you’re not a bot.")
        with mock.patch("common.subprocess.run", return_value=bot):
            code, _, _ = self.cli("clip", "https://youtu.be/abc123DEF45")
        self.assertEqual(code, 3)

    def test_section_start_must_be_before_end(self):
        for bad in ("9-4", "0:09-0:04", "5-5", "4-9x"):
            with mock.patch("fetch.run") as r:
                code, _, err = self.cli("clip", "https://youtu.be/abc123DEF45", "--section", bad)
                r.assert_not_called()
            self.assertEqual(code, 2, bad)

    def test_download_sound_rejects_non_http(self):
        for url in ("file:///etc/passwd", "ftp://x/y.mp3", "/tmp/a.mp3", "data:audio/mpeg,xx"):
            with mock.patch("fetch.urllib.request.urlopen") as u:
                code, _, err = self.cli("sound", url)
                u.assert_not_called()
            self.assertEqual(code, 2, url)
            self.assertIn("http", err)
        self.assertEqual(list(raw_dir().iterdir()), [])

    def test_cli_bad_url_exit_1(self):
        code, _, err = self.cli("clip", "https://example.com/x")
        self.assertEqual(code, 1)

    def test_cli_sound_ok(self):
        with mock.patch("fetch.download_sound", return_value=Path("/x/a.mp3")):
            code, out, _ = self.cli("sound", "https://x/y.mp3")
        self.assertEqual(code, 0)
        self.assertIn("a.mp3", out)

    def test_cli_preview_open(self):
        with mock.patch("fetch.extract_frame", return_value=Path("/x/a.jpg")), \
                mock.patch("fetch.subprocess.run") as sr:
            code, out, _ = self.cli("preview", "/x/a.mp4", "--out", "/x", "--open")
        self.assertEqual(code, 0)
        self.assertIn('"frame": "/x/a.jpg"', out)
        sr.assert_called_once_with(["open", "/x/a.jpg"], check=False)


if __name__ == "__main__":
    unittest.main()
