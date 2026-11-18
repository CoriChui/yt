import io
import os
import subprocess
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from common import (RETRY_ARGS, NoSpecificWords, SectionError, YouTubeBlocked, meme_words,  # noqa: E402
                    parse_section, run, slugify, title_matches, vault_dir)


class TestCommon(unittest.TestCase):
    def test_meme_words_drops_generic(self):
        self.assertEqual(meme_words("Galaxy Brain meme green screen"), ["galaxy", "brain"])

    def test_meme_words_keeps_single_word(self):
        self.assertEqual(meme_words("bruh sound effect"), ["bruh"])

    def test_meme_words_all_generic_raises(self):
        with self.assertRaises(NoSpecificWords):
            meme_words("meme green screen")

    def test_title_matches_emoji_case_punct(self):
        self.assertTrue(title_matches("Galaxy Brain 🧠 | GREEN SCREEN", ["galaxy", "brain"]))
        self.assertTrue(title_matches("It's Payback Time meme", meme_words("it's payback time")))

    def test_title_matches_whole_tokens_only(self):
        self.assertFalse(title_matches("brainstorm galaxy", ["galaxy", "brain"]))

    def test_slugify(self):
        self.assertEqual(slugify("A few moments later (SpongeBob)"), "a-few-moments-later-spongebob")

    def test_slugify_truncates_without_trailing_dash(self):
        s = slugify("word " * 20)
        self.assertLessEqual(len(s), 40)
        self.assertFalse(s.endswith("-"))

    def test_run_raises_blocked(self):
        with self.assertRaises(YouTubeBlocked):
            run(["sh", "-c", "echo 'ERROR: Sign in to confirm you are not a bot' >&2; exit 1"])

    def test_run_raises_blocked_curly_apostrophe(self):
        with self.assertRaises(YouTubeBlocked):
            run(["sh", "-c", "echo 'ERROR: Sign in to confirm you’re not a bot' >&2; exit 1"])

    def test_run_raises_blocked_403_on_failure(self):
        with self.assertRaises(YouTubeBlocked):
            run(["sh", "-c", "echo 'ERROR: unable to download: HTTP Error 403: Forbidden' >&2; exit 1"])

    def test_run_age_restricted_is_not_blocked(self):
        proc = run(["sh", "-c", "echo 'ERROR: [youtube] x: Sign in to confirm your age. "
                                "This video may be inappropriate for some users.' >&2; exit 1"])
        self.assertEqual(proc.returncode, 1)

    def test_run_recovered_403_warning_on_success_does_not_raise(self):
        proc = run(["sh", "-c", "echo 'WARNING: HTTP Error 403: Forbidden, retrying' >&2; echo ok"])
        self.assertEqual(proc.returncode, 0)
        self.assertEqual(proc.stdout.strip(), "ok")

    def test_parse_section(self):
        self.assertEqual(parse_section("4-9"), (4, 9))
        self.assertEqual(parse_section("0:04-1:09"), (4, 69))
        for bad in ("9-4", "5-5", "4-9x", "x4-9", "4-9\n", "4:9-10", "1/2-3", "", "abc"):
            with self.assertRaises(SectionError, msg=bad):
                parse_section(bad)

    def test_vault_dir_env(self):
        with mock.patch.dict(os.environ, {"MEME_VAULT": "/tmp/x"}):
            self.assertEqual(str(vault_dir()), "/tmp/x")


def _done(code, err="", out=""):
    return subprocess.CompletedProcess([], code, stdout=out, stderr=err)


class TestYtDlpRetry(unittest.TestCase):
    def test_bot_check_retries_once_with_android_vr(self):
        calls = []

        def fake(cmd, **kw):
            calls.append(cmd)
            return _done(1, "ERROR: Sign in to confirm you are not a bot") if len(calls) == 1 else _done(0, out="ok")

        with mock.patch("common.subprocess.run", fake), mock.patch("sys.stderr", new=io.StringIO()) as err:
            proc = run(["yt-dlp", "-J", "https://x"])
        self.assertEqual(proc.returncode, 0)
        self.assertEqual(len(calls), 2)
        self.assertEqual(calls[1][1:3], RETRY_ARGS)
        self.assertEqual(calls[1][-2:], ["-J", "https://x"])
        self.assertNotIn("--extractor-args", calls[0])
        self.assertEqual(err.getvalue().count("android_vr"), 1)

    def test_429_retries_and_a_failed_retry_fails_as_before(self):
        calls = []

        def fake(cmd, **kw):
            calls.append(cmd)
            return _done(1, "ERROR: unable to download: HTTP Error 429: Too Many Requests")

        with mock.patch("common.subprocess.run", fake), mock.patch("sys.stderr", new=io.StringIO()):
            proc = run(["yt-dlp", "-J", "https://x"])
        self.assertEqual(proc.returncode, 1)
        self.assertEqual(len(calls), 2)

    def test_a_failed_retry_after_the_bot_check_still_raises_blocked(self):
        calls = []

        def fake(cmd, **kw):
            calls.append(cmd)
            return _done(1, "ERROR: Sign in to confirm you are not a bot")

        with mock.patch("common.subprocess.run", fake), mock.patch("sys.stderr", new=io.StringIO()):
            with self.assertRaises(YouTubeBlocked):
                run(["yt-dlp", "-J", "https://x"])
        self.assertEqual(len(calls), 2)

    def test_other_errors_and_other_commands_do_not_retry(self):
        calls = []

        def fake(cmd, **kw):
            calls.append(cmd)
            return _done(1, "ERROR: [youtube] x: Video unavailable")

        with mock.patch("common.subprocess.run", fake):
            run(["yt-dlp", "-J", "https://x"])
        self.assertEqual(len(calls), 1)
        calls.clear()

        def bot(cmd, **kw):
            calls.append(cmd)
            return _done(1, "not a bot")

        with mock.patch("common.subprocess.run", bot):
            with self.assertRaises(YouTubeBlocked):
                run(["sh", "-c", "x"])
        self.assertEqual(len(calls), 1)


if __name__ == "__main__":
    unittest.main()