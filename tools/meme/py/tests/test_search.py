import io
import json
import sys
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import search  # noqa: E402
from common import YouTubeBlocked, title_matches  # noqa: E402
from search import (parse_myinstants, probe_heights, rank_clips, rank_sounds,  # noqa: E402
                    score_clip, search_clips, search_sounds)

FIX = ROOT / "tests" / "fixtures"


def load(name):
    return json.loads((FIX / name).read_text())


def fixture_text(name):
    return (FIX / name).read_text()


class ScoreTests(unittest.TestCase):
    def test_score_drops_nonmatching_and_short(self):
        w = ["galaxy", "brain"]
        self.assertIsNone(score_clip({"title": "cat video", "duration": 5, "view_count": 9}, w))
        self.assertIsNone(score_clip({"title": "galaxy brain", "duration": 0.5, "view_count": 9}, w))

    def test_score_penalises_compilation_and_length(self):
        w = ["galaxy", "brain"]
        a = score_clip({"title": "galaxy brain green screen", "duration": 6, "view_count": 1000}, w)
        b = score_clip({"title": "galaxy brain compilation", "duration": 6, "view_count": 1000}, w)
        c = score_clip({"title": "galaxy brain green screen", "duration": 60, "view_count": 1000}, w)
        self.assertGreater(a, b)
        self.assertGreater(a, c)

    def test_score_regex_penalty_and_missing_duration(self):
        w = ["galaxy", "brain"]
        a = score_clip({"title": "galaxy brain", "view_count": 100}, w)
        b = score_clip({"title": "galaxy brain over 50 times", "view_count": 100}, w)
        self.assertIsNotNone(a)
        self.assertAlmostEqual(a - b, 3)

    def test_score_none_views(self):
        self.assertIsNotNone(score_clip({"title": "galaxy brain", "duration": 5, "view_count": None}, ["galaxy"]))


class RankTests(unittest.TestCase):
    def test_rank_clips_merges_and_dedups_fixtures(self):
        entries = load("yt_galaxy_brain.json")["entries"] + load("yt_galaxy_brain_gs.json")["entries"]
        ranked = rank_clips(entries + entries[:2], ["galaxy", "brain"])
        self.assertTrue(ranked)
        self.assertEqual(len({r["id"] for r in ranked}), len(ranked))
        self.assertTrue(all(title_matches(r["title"], ["galaxy", "brain"]) for r in ranked))
        self.assertEqual(set(ranked[0]), {"id", "url", "title", "channel", "duration", "views", "score", "height"})
        scores = [r["score"] for r in ranked]
        self.assertEqual(scores, sorted(scores, reverse=True))

    def test_probe_heights_boosts_and_resorts(self):
        items = [
            {"id": "a", "url": "ua", "score": 5.0, "height": None},
            {"id": "b", "url": "ub", "score": 4.5, "height": None},
            {"id": "c", "url": "uc", "score": 1.0, "height": None},
        ]
        heights = {"ua": 480, "ub": 1080}

        def fake_run(cmd, timeout=120):
            return mock.Mock(returncode=0, stdout=json.dumps({"height": heights[cmd[-1]]}), stderr="")

        with mock.patch.object(search, "run", fake_run):
            out = probe_heights(items, top=2)
        self.assertEqual([i["id"] for i in out], ["b", "a", "c"])
        self.assertEqual(out[0]["height"], 1080)
        self.assertAlmostEqual(out[0]["score"], 5.5)
        self.assertIsNone(out[2]["height"])


    def test_probe_failure_on_one_item_keeps_probing(self):
        import subprocess
        items = [{"id": k, "url": "u" + k, "score": 5.0 - i, "height": None}
                 for i, k in enumerate("abc")]
        seen = []

        def fake_run(cmd, timeout=120):
            seen.append(cmd[-1])
            if cmd[-1] == "ua":
                raise subprocess.TimeoutExpired(cmd, timeout)
            if cmd[-1] == "ub":
                return mock.Mock(returncode=1, stdout="", stderr="ERROR: Sign in to confirm your age")
            return mock.Mock(returncode=0, stdout=json.dumps({"height": 1080}), stderr="")

        with mock.patch.object(search, "run", fake_run):
            out = probe_heights(items)
        self.assertEqual(seen, ["ua", "ub", "uc"])
        heights = {i["id"]: i["height"] for i in out}
        self.assertEqual(heights, {"a": None, "b": None, "c": 1080})

    def test_probe_blocked_propagates(self):
        items = [{"id": "a", "url": "ua", "score": 1.0, "height": None}]

        def fake_run(cmd, timeout=120):
            raise YouTubeBlocked("not a bot")

        with mock.patch.object(search, "run", fake_run):
            with self.assertRaises(YouTubeBlocked):
                probe_heights(items)


class SearchClipsTests(unittest.TestCase):
    def _fake(self, calls):
        def fake_run(cmd, timeout=120):
            calls.append(cmd)
            q = cmd[-1]
            f = "yt_galaxy_brain_gs.json" if "green screen" in q else "yt_galaxy_brain.json"
            return mock.Mock(returncode=0, stdout=(FIX / f).read_text(), stderr="")
        return fake_run

    def test_default_queries(self):
        calls = []
        with mock.patch.object(search, "run", self._fake(calls)), \
                mock.patch.object(search, "probe_heights", lambda items, top=3: items):
            res = search_clips("galaxy brain")
        qs = [c[-1] for c in calls]
        self.assertEqual(qs, ["ytsearch8:galaxy brain green screen", "ytsearch8:galaxy brain meme"])
        self.assertTrue(all("--sleep-requests" in c for c in calls))
        self.assertTrue(res)

    def test_custom_queries_verbatim(self):
        calls = []
        with mock.patch.object(search, "run", self._fake(calls)), \
                mock.patch.object(search, "probe_heights", lambda items, top=3: items):
            search_clips("galaxy brain", n=5, queries=["galaxy brain sound effect"])
        self.assertEqual([c[-1] for c in calls], ["ytsearch5:galaxy brain sound effect"])


class MyinstantsTests(unittest.TestCase):
    def test_parse_myinstants_fixture(self):
        items = parse_myinstants(fixture_text("myinstants_bruh.html"))
        self.assertGreater(len(items), 0)
        self.assertTrue(items[0]["mp3_url"].startswith("https://www.myinstants.com/media/sounds/"))
        self.assertEqual(items[0]["title"], "BRUH")
        self.assertEqual(items[0]["page_url"], "https://www.myinstants.com/en/instant/bruh/")

    def test_parse_myinstants_markup_changed(self):
        with self.assertRaises(ValueError):
            parse_myinstants("<html><body>" + "x" * 500 + "</body></html>")

    def test_parse_myinstants_empty_page_ok(self):
        self.assertEqual(parse_myinstants(""), [])

    def test_rank_sounds_filters_keeps_order(self):
        items = [{"title": "Vine Boom"}, {"title": "Other"}, {"title": "vine boom 2"}]
        out = rank_sounds(items, ["vine", "boom"])
        self.assertEqual([i["title"] for i in out], ["Vine Boom", "vine boom 2"])

    def test_search_sounds_myinstants(self):
        with mock.patch.object(search, "fetch_myinstants", lambda name: fixture_text("myinstants_bruh.html")):
            res = search_sounds("bruh")
        self.assertTrue(res)
        self.assertTrue(all(r["source"] == "myinstants" for r in res))

    def test_parse_myinstants_play_links_but_no_items_raises(self):
        page = fixture_text("myinstants_bruh.html").replace('<div class="instant">', '<div class="instant v2">')
        self.assertIn("play('/media/sounds/", page)
        with self.assertRaisesRegex(ValueError, "myinstants markup changed"):
            parse_myinstants(page)

    def test_parse_myinstants_mp3_path_charset(self):
        page = ('<div class="instants result-page"><div class="instant">'
                "<button onclick=\"play('/media/sounds/a b\"><x>.mp3', 'l', 'x')\"></button>"
                '</div></div>')
        with self.assertRaisesRegex(ValueError, "markup changed"):
            parse_myinstants(page)
        ok = page.replace("a b\"><x>.mp3", "a_b-c%20d.v2.mp3")
        self.assertEqual(parse_myinstants(ok)[0]["mp3_url"],
                         "https://www.myinstants.com/media/sounds/a_b-c%20d.v2.mp3")

    def test_fallback_prints_one_stderr_line(self):
        page = fixture_text("myinstants_bruh.html")
        err = io.StringIO()
        with mock.patch.object(search, "fetch_myinstants", lambda name: page), \
                mock.patch.object(search, "search_clips", lambda name, n=8, queries=None: [{"id": "x"}]), \
                redirect_stderr(err):
            search_sounds("zzzqq")
        self.assertEqual(err.getvalue(), "myinstants: no match for zzzqq, using YouTube\n")

    def test_no_fallback_line_when_myinstants_matches(self):
        err = io.StringIO()
        with mock.patch.object(search, "fetch_myinstants", lambda name: fixture_text("myinstants_bruh.html")), \
                redirect_stderr(err):
            search_sounds("bruh")
        self.assertEqual(err.getvalue(), "")

    def test_search_sounds_falls_back_to_youtube(self):
        page = fixture_text("myinstants_bruh.html")
        calls = []

        def fake_clips(name, n=8, queries=None):
            calls.append((name, queries))
            return [{"id": "x", "title": "zzz sound effect"}]

        with mock.patch.object(search, "fetch_myinstants", lambda name: page), \
                mock.patch.object(search, "search_clips", fake_clips), redirect_stderr(io.StringIO()):
            results = search_sounds("zzzqq")
        self.assertEqual(calls, [("zzzqq", ["zzzqq sound effect"])])
        self.assertEqual(results[0]["source"], "youtube")


class MyinstantsEmptyTests(unittest.TestCase):
    def test_404_fixture_falls_back_to_youtube(self):
        import urllib.error
        body = (FIX / "myinstants_empty_404.html").read_bytes()
        err = urllib.error.HTTPError("u", 404, "Not Found", {}, io.BytesIO(body))
        calls = []

        def fake_clips(name, n=8, queries=None):
            calls.append((name, queries))
            return [{"id": "x"}]

        with mock.patch.object(search.urllib.request, "urlopen", side_effect=err), \
                mock.patch.object(search, "search_clips", fake_clips), redirect_stderr(io.StringIO()):
            res = search_sounds("zzzqq")
        self.assertEqual(calls, [("zzzqq", ["zzzqq sound effect"])])
        self.assertEqual(res[0]["source"], "youtube")

    def test_404_body_is_returned(self):
        import urllib.error
        body = (FIX / "myinstants_empty_404.html").read_bytes()
        err = urllib.error.HTTPError("u", 404, "Not Found", {}, io.BytesIO(body))
        with mock.patch.object(search.urllib.request, "urlopen", side_effect=err):
            self.assertEqual(search.fetch_myinstants("zzzqq"), body.decode("utf-8"))

    def test_404_without_container_fails_loudly(self):
        import urllib.error
        body = b"<html><body><h1>Page not found</h1>" + b"x" * 300 + b"</body></html>"
        err = urllib.error.HTTPError("u", 404, "Not Found", {}, io.BytesIO(body))
        with mock.patch.object(search.urllib.request, "urlopen", side_effect=err), \
                mock.patch.object(search, "search_clips") as sc:
            with self.assertRaisesRegex(ValueError, "myinstants markup changed"):
                search_sounds("zzzqq")
            sc.assert_not_called()

    def test_other_http_error_propagates(self):
        import urllib.error
        err = urllib.error.HTTPError("u", 500, "x", {}, io.BytesIO(b""))
        with mock.patch.object(search.urllib.request, "urlopen", side_effect=err):
            with self.assertRaises(urllib.error.HTTPError):
                search.fetch_myinstants("a")

    def test_200_container_without_items_is_empty(self):
        page = fixture_text("myinstants_empty_404.html")
        self.assertEqual(parse_myinstants(page), [])

    def test_200_no_container_no_play_raises(self):
        with self.assertRaises(ValueError):
            parse_myinstants("<html><body>" + "x" * 500 + "</body></html>")

    def test_bad_ytdlp_json_message(self):
        with mock.patch.object(search, "run", lambda cmd, timeout=120: mock.Mock(stdout="not json", stderr="")):
            with self.assertRaisesRegex(RuntimeError, "could not parse yt-dlp output"):
                search_clips("galaxy brain")


class CliTests(unittest.TestCase):
    def _main(self, argv):
        out, err = io.StringIO(), io.StringIO()
        code = 0
        with redirect_stdout(out), redirect_stderr(err):
            try:
                search.main(argv)
            except SystemExit as e:
                code = e.code
        return code, out.getvalue(), err.getvalue()

    def test_cli_blocked_exit_3(self):
        def boom(cmd, timeout=120):
            raise YouTubeBlocked("HTTP Error 403")
        with mock.patch.object(search, "run", boom):
            code, _, _ = self._main(["clips", "galaxy brain"])
        self.assertEqual(code, 3)

    def test_cli_no_specific_words_exit_2(self):
        code, _, err = self._main(["clips", "meme"])
        self.assertEqual(code, 2)
        self.assertIn("name has no specific words: add one", err)

    def test_cli_no_results_exit_2(self):
        with mock.patch.object(search, "search_clips", lambda name, n=8, queries=None: []):
            code, _, _ = self._main(["clips", "galaxy brain"])
        self.assertEqual(code, 2)

    def test_cli_markup_changed_exit_2(self):
        def bad(name):
            raise ValueError("myinstants markup changed")
        with mock.patch.object(search, "fetch_myinstants", bad):
            code, _, err = self._main(["sounds", "bruh"])
        self.assertEqual(code, 2)
        self.assertIn("markup changed", err)

    def test_cli_timeout_and_missing_binary_exit_1(self):
        import subprocess
        for exc in (subprocess.TimeoutExpired("yt-dlp", 1), FileNotFoundError("yt-dlp")):
            def boom(cmd, timeout=120, exc=exc):
                raise exc
            with mock.patch.object(search, "run", boom):
                code, _, err = self._main(["clips", "galaxy brain"])
            self.assertEqual(code, 1)
            self.assertTrue(err.strip())

    def _preflight(self, which=None, problem=None):
        tools = which if which is not None else {"yt-dlp", "deno", "ffmpeg", "ffprobe"}
        ok = mock.Mock(returncode=0, stdout="2026.10.26\n", stderr="")
        with mock.patch.object(search.shutil, "which", lambda t: f"/bin/{t}" if t in tools else None), \
                mock.patch.object(search, "run", lambda cmd, timeout=120: ok), \
                mock.patch.object(search, "python_problem", lambda vi: problem):
            return self._main(["preflight"])

    def test_preflight_ok(self):
        code, out, _ = self._preflight()
        self.assertEqual(code, 0)
        d = json.loads(out)
        self.assertTrue(d["ffprobe"])
        self.assertEqual(d["yt_dlp"], "2026.10.26")

    def test_preflight_missing_ffprobe_exit_4(self):
        code, _, err = self._preflight(which={"yt-dlp", "deno", "ffmpeg"})
        self.assertEqual(code, 4)
        self.assertIn("ffprobe", err)

    def test_preflight_old_python_exit_4(self):
        code, _, err = self._preflight(problem="python 3.11+ needed, found 3.10.4")
        self.assertEqual(code, 4)
        self.assertIn("3.11", err)

    def test_python_problem(self):
        self.assertIsNone(search.python_problem((3, 11, 0)))
        self.assertIsNone(search.python_problem((3, 13, 1)))
        self.assertIn("3.11", search.python_problem((3, 10, 9)))

    def test_cli_ok_shape_top3(self):
        fake = [{"id": str(i)} for i in range(5)]
        with mock.patch.object(search, "search_clips", lambda name, n=8, queries=None: fake):
            code, out, _ = self._main(["clips", "galaxy brain"])
        self.assertEqual(code, 0)
        d = json.loads(out)
        self.assertEqual(d["name"], "galaxy brain")
        self.assertEqual(d["words"], ["galaxy", "brain"])
        self.assertEqual(len(d["results"]), 3)


if __name__ == "__main__":
    unittest.main()
