import os
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from common import meme_words, title_matches  # noqa: E402
from search import search_clips, search_sounds  # noqa: E402


@unittest.skipUnless(os.environ.get("MEME_LIVE") == "1", "set MEME_LIVE=1 to run live tests")
class LiveTests(unittest.TestCase):
    def test_clips(self):
        res = search_clips("galaxy brain")
        self.assertGreaterEqual(len(res), 1)
        self.assertTrue(title_matches(res[0]["title"], meme_words("galaxy brain")))

    def test_sounds(self):
        self.assertGreaterEqual(len(search_sounds("vine boom")), 1)


if __name__ == "__main__":
    unittest.main()
