import io
import json
import os
import shutil
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import vault  # noqa: E402
from common import vault_dir  # noqa: E402
from vault import add, find, load, mark_used, save  # noqa: E402


def base(name, url="u1", **kw):
    e = {"name": name, "kind": "clip", "source_url": url}
    e.update(kw)
    return e


class VaultTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self._old = os.environ.get("MEME_VAULT")
        os.environ["MEME_VAULT"] = str(self.tmp / "vault")
        self.src = self.tmp / "cut.mp4"
        self.src.write_bytes(b"video")

    def tearDown(self):
        if self._old is None:
            os.environ.pop("MEME_VAULT", None)
        else:
            os.environ["MEME_VAULT"] = self._old
        shutil.rmtree(self.tmp, ignore_errors=True)

    def cli(self, *argv):
        out, err = io.StringIO(), io.StringIO()
        code = 0
        with redirect_stdout(out), redirect_stderr(err):
            try:
                vault.main(list(argv))
            except SystemExit as e:
                code = e.code or 0
        return code, out.getvalue(), err.getvalue()

    def test_add_copies_file_and_indexes(self):
        e = add(base("galaxy brain"), self.src)
        self.assertTrue((vault_dir() / e["file"]).exists())
        self.assertEqual(e["file"], "assets/galaxy-brain/cut.mp4")
        self.assertIn("galaxy-brain | galaxy brain | clip", (vault_dir() / "index.md").read_text())

    def test_defaults_filled(self):
        e = add(base("bruh"), self.src)
        self.assertEqual(e["times_used"], 0)
        self.assertEqual(e["tags"], [])
        self.assertRegex(e["approved_on"], r"^\d{4}-\d{2}-\d{2}$")
        self.assertRegex(e["first_seen"], r"^\d{4}-\d{2}-\d{2}$")

    def test_same_url_merges(self):
        add(base("galaxy brain", situations=["overthinking"]), self.src)
        e = add(base("galaxy brain", situations=["smug idea"]), self.src)
        self.assertEqual(len(load()), 1)
        self.assertEqual(set(e["situations"]), {"overthinking", "smug idea"})

    def test_same_name_new_url_is_variant(self):
        add(base("yeah boy", url="u1"), self.src)
        e = add(base("yeah boy", url="u2"), self.src)
        self.assertEqual(e["id"], "yeah-boy-2")
        e3 = add(base("yeah boy", url="u3"), self.src)
        self.assertEqual(e3["id"], "yeah-boy-3")

    def test_mark_used_no_duplicate_video(self):
        add(base("bruh"), self.src)
        mark_used("bruh", "ep1")
        e = mark_used("bruh", "ep1")
        self.assertEqual(e["used_in"], ["ep1"])
        self.assertEqual(e["times_used"], 2)

    def test_mark_used_unknown_id(self):
        code, _, err = self.cli("used", "nope", "--video", "ep1")
        self.assertEqual(code, 2)
        self.assertIn("nope", err)

    def test_find_by_alias(self):
        add(base("a few moments later", aliases=["spongebob later"]), self.src)
        self.assertEqual(find("SpongeBob Later")[0]["id"], "a-few-moments-later")

    def test_load_missing_is_empty(self):
        self.assertEqual(load(), [])

    def test_index_sorted_by_use(self):
        add(base("aaa", url="a"), self.src)
        add(base("zzz", url="z", tags=["x", "y"], situations=["s1", "s2"]), self.src)
        mark_used("zzz", "ep1")
        lines = (vault_dir() / "index.md").read_text().splitlines()
        self.assertTrue(lines[1].startswith("zzz | zzz | clip | s1; s2 | x, y"))
        self.assertTrue(lines[2].startswith("aaa |"))

    def test_cli_bad_entry_json(self):
        code, _, err = self.cli("add", "--entry", "{nope", "--file", str(self.src))
        self.assertEqual(code, 2)
        self.assertTrue(err)
        self.assertEqual(load(), [])

    def test_cli_missing_file(self):
        code, _, err = self.cli("add", "--entry", json.dumps(base("x")), "--file", str(self.tmp / "no.mp4"))
        self.assertEqual(code, 2)
        self.assertIn("no.mp4", err)
        self.assertEqual(load(), [])
        self.assertFalse((vault_dir() / "assets").exists())

    def test_cli_missing_required_field(self):
        code, _, _ = self.cli("add", "--entry", json.dumps({"name": "x"}), "--file", str(self.src))
        self.assertEqual(code, 2)
        code, _, _ = self.cli("add", "--entry", json.dumps(base("x", kind="gif")), "--file", str(self.src))
        self.assertEqual(code, 2)

    def test_cli_add_find_index(self):
        code, out, _ = self.cli("add", "--entry", json.dumps(base("bruh")), "--file", str(self.src))
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(out)["id"], "bruh")
        code, out, _ = self.cli("find", "BRUH")
        self.assertEqual(json.loads(out)[0]["id"], "bruh")
        code, out, _ = self.cli("index")
        self.assertEqual(code, 0)
        self.assertEqual(len(json.loads(out)), 1)

    def test_string_aliases_rejected(self):
        with self.assertRaises(vault.VaultError):
            add(base("x", aliases="foo"), self.src)
        self.assertEqual(load(), [])
        self.assertFalse((vault_dir() / "assets").exists())

    def test_wrong_types_exit_2_and_write_nothing(self):
        for bad in ({"situations": 5}, {"tags": [1]}, {"times_used": "3"},
                    {"rating": "high"}, {"duration_s": "2"}, {"times_used": True}):
            code, _, err = self.cli("add", "--entry", json.dumps(base("x", **bad)), "--file", str(self.src))
            self.assertEqual(code, 2, bad)
            self.assertNotIn("Traceback", err)
        self.assertEqual(load(), [])
        self.assertFalse((vault_dir() / "assets").exists())
        self.assertFalse((vault_dir() / "index.md").exists())

    def test_valid_numeric_types_accepted(self):
        e = add(base("x", rating=None, duration_s=1.5, times_used=2), self.src)
        self.assertIsNone(e["rating"])
        self.assertEqual(e["duration_s"], 1.5)

    def test_index_escapes_pipes_and_newlines(self):
        add(base("Galaxy Brain | green screen", situations=["a|b\nc"], tags=["t|1"]), self.src)
        lines = (vault_dir() / "index.md").read_text().splitlines()
        self.assertEqual(len(lines), 2)
        self.assertEqual(len(lines[1].split("|")), 5)
        self.assertNotIn("a|b", lines[1])
        self.assertTrue(lines[1].split(" | ")[1].startswith("Galaxy Brain"))

    def test_merge_adds_new_name_as_alias(self):
        add(base("galaxy brain"), self.src)
        e = add(base("Big Brain"), self.src)
        self.assertEqual(e["aliases"], ["Big Brain"])
        e = add(base("BIG BRAIN"), self.src)
        self.assertEqual(e["aliases"], ["Big Brain"])
        self.assertEqual(find("big brain")[0]["id"], "galaxy-brain")

    def test_same_url_different_kind_is_new_entry(self):
        clip = add(base("vine boom", url="https://youtu.be/abc123DEF45"), self.src)
        snd = add(base("vine boom", url="https://youtu.be/abc123DEF45", kind="sound"), self.src)
        self.assertEqual(len(load()), 2)
        self.assertEqual((clip["kind"], snd["kind"]), ("clip", "sound"))
        self.assertEqual(snd["id"], "vine-boom-2")
        self.assertEqual(find("vine boom")[0]["kind"], "clip")

    def test_same_url_different_section_is_new_entry_with_own_file(self):
        a_src, b_src = self.tmp / "a" / "cut.mp4", self.tmp / "b" / "cut.mp4"
        for p, data in ((a_src, b"first"), (b_src, b"second")):
            p.parent.mkdir()
            p.write_bytes(data)
        a = add(base("galaxy brain", source_range="4-9"), a_src)
        b = add(base("Big Brain", source_range="12-15"), b_src)
        self.assertEqual(len(load()), 2)
        self.assertNotEqual(a["file"], b["file"])
        self.assertEqual((vault_dir() / a["file"]).read_bytes(), b"first")
        self.assertEqual((vault_dir() / b["file"]).read_bytes(), b"second")
        self.assertEqual(b["source_range"], "12-15")
        self.assertEqual(load()[0]["aliases"], [])  # not a merge, so no alias

    def test_same_url_kind_range_merges(self):
        add(base("galaxy brain", url="https://www.youtube.com/watch?v=abc123DEF45",
                 source_range="0:04-0:09", situations=["s1"]), self.src)
        e = add(base("Big Brain", url="https://youtu.be/abc123DEF45", source_range="4-9",
                     situations=["s2"]), self.src)
        self.assertEqual(len(load()), 1)
        self.assertEqual(e["id"], "galaxy-brain")
        self.assertEqual(e["aliases"], ["Big Brain"])
        self.assertEqual(e["situations"], ["s1", "s2"])
        self.assertEqual(e["source_range"], "0:04-0:09")

    def test_whole_and_ranged_are_different(self):
        add(base("galaxy brain"), self.src)
        add(base("galaxy brain", source_range="4-9"), self.src)
        self.assertEqual([x["source_range"] for x in load()], [None, "4-9"])

    def test_merge_recopies_missing_asset(self):
        e = add(base("bruh"), self.src)
        (vault_dir() / e["file"]).unlink()
        new_src = self.tmp / "new.mp4"
        new_src.write_bytes(b"fresh")
        e = add(base("bruh"), new_src)
        self.assertEqual(len(load()), 1)
        self.assertEqual((vault_dir() / e["file"]).read_bytes(), b"fresh")
        self.assertEqual(load()[0]["file"], e["file"])

    def test_merge_keeps_existing_asset(self):
        e = add(base("bruh"), self.src)
        other = self.tmp / "other.mp4"
        other.write_bytes(b"other")
        e2 = add(base("bruh"), other)
        self.assertEqual(e2["file"], e["file"])
        self.assertEqual((vault_dir() / e["file"]).read_bytes(), b"video")

    def test_cli_section_sets_source_range(self):
        code, out, err = self.cli("add", "--entry", json.dumps(base("bruh")), "--file", str(self.src),
                                  "--section", "0:04-0:09")
        self.assertEqual(code, 0, err)
        self.assertEqual(json.loads(out)["source_range"], "0:04-0:09")
        self.assertEqual(load()[0]["source_range"], "0:04-0:09")

    def test_cli_bad_section_exit_2(self):
        for bad in ("9-4", "1/2-3", "4-9x"):
            code, _, err = self.cli("add", "--entry", json.dumps(base("bruh")), "--file", str(self.src),
                                    "--section", bad)
            self.assertEqual(code, 2, bad)
            self.assertNotIn("Traceback", err)
        self.assertEqual(load(), [])

    def test_source_range_type_checked(self):
        for bad in (5, ["4-9"], "9-4"):
            code, _, _ = self.cli("add", "--entry", json.dumps(base("x", source_range=bad)),
                                  "--file", str(self.src))
            self.assertEqual(code, 2, bad)
        self.assertEqual(load(), [])
        self.assertIsNone(add(base("x", source_range=None), self.src)["source_range"])

    def test_cli_entry_from_stdin(self):
        entry = json.dumps(base("it's payback time", notes='say "hi"'))
        with mock.patch("sys.stdin", io.StringIO(entry)):
            code, out, err = self.cli("add", "--entry", "-", "--file", str(self.src))
        self.assertEqual(code, 0, err)
        self.assertEqual(json.loads(out)["notes"], 'say "hi"')

    def test_cli_entry_from_empty_stdin_exit_2(self):
        with mock.patch("sys.stdin", io.StringIO("")):
            code, _, err = self.cli("add", "--entry", "-", "--file", str(self.src))
        self.assertEqual(code, 2)
        self.assertIn("--entry", err)

    def test_save_leaves_no_temp_files(self):
        save([])
        self.assertEqual(sorted(p.name for p in vault_dir().iterdir()), ["index.md", "vault.jsonl"])


if __name__ == "__main__":
    unittest.main()
