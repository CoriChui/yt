#!/usr/bin/env python3
"""meme search entry point: preflight, clips, sounds."""
import argparse
import html
import json
import math
import re
import shutil
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import (NoSpecificWords, YouTubeBlocked, emit, fail,  # noqa: E402
                    meme_words, run, title_matches)

UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/130.0 Safari/537.36")
MYINSTANTS = "https://www.myinstants.com"

PENALTY_WORDS = ("compilation", "all versions", "remix", "phonk", "reacts",
                 "reaction", "highlights", "tutorial", "1 hour", "10 hours")
PENALTY_RE = re.compile(r"over \d+ times")


def score_clip(entry: dict, words: list):
    title = entry.get("title") or ""
    if not title_matches(title, words):
        return None
    duration = entry.get("duration")
    if duration is None:
        duration = 10
    if duration < 1:
        return None
    low = title.lower()
    score = math.log10((entry.get("view_count") or 0) + 1)
    hits = sum(1 for w in PENALTY_WORDS if w in low)
    if PENALTY_RE.search(low):
        hits += 1
    score -= 3 * hits
    score -= 0.1 * max(0, duration - 20)
    if "green screen" in low:
        score += 1
    return score


def rank_clips(entries: list, words: list) -> list:
    seen = set()
    out = []
    for e in entries:
        vid = e.get("id")
        if not vid or vid in seen:
            continue
        seen.add(vid)
        score = score_clip(e, words)
        if score is None:
            continue
        out.append({
            "id": vid,
            "url": e.get("url") or e.get("webpage_url") or f"https://www.youtube.com/watch?v={vid}",
            "title": e.get("title"),
            "channel": e.get("channel") or e.get("uploader"),
            "duration": e.get("duration"),
            "views": e.get("view_count"),
            "score": score,
            "height": None,
        })
    out.sort(key=lambda r: r["score"], reverse=True)
    return out


def probe_heights(items: list, top: int = 3) -> list:
    for item in items[:top]:
        try:
            proc = run(["yt-dlp", "-J", "--skip-download", "--sleep-requests", "1", item["url"]], timeout=120)
            height = json.loads(proc.stdout).get("height") if proc.returncode == 0 else None
        except YouTubeBlocked:
            raise
        except (ValueError, AttributeError, subprocess.TimeoutExpired, OSError, RuntimeError):
            height = None  # one bad probe (age gate, timeout, odd JSON) must not sink the search
        item["height"] = height
        if height and height >= 720:
            item["score"] += 1
    items.sort(key=lambda r: r["score"], reverse=True)
    return items


def search_clips(name: str, n: int = 8, queries=None) -> list:
    words = meme_words(name)
    if queries is None:
        queries = [f"{name} green screen", f"{name} meme"]
    entries = []
    for q in queries:
        proc = run(["yt-dlp", "--flat-playlist", "-J", "--sleep-requests", "1", f"ytsearch{n}:{q}"])
        if not proc.stdout.strip():
            raise RuntimeError(f"yt-dlp search failed: {(proc.stderr or '').strip()[:300]}")
        try:
            entries.extend(json.loads(proc.stdout).get("entries") or [])
        except (ValueError, AttributeError):
            raise RuntimeError("could not parse yt-dlp output")
    return probe_heights(rank_clips([e for e in entries if e], words))


def parse_myinstants(page: str) -> list:
    blocks = page.split('<div class="instant">')[1:]
    items = []
    for block in blocks:
        m = re.search(r"play\('(/media/sounds/[\w./%-]+)'", block)
        if not m:
            continue
        a = re.search(r'<a href="([^"]+)" class="instant-link[^"]*">(.*?)</a>', block, re.S)
        title = html.unescape(re.sub(r"<[^>]+>", "", a.group(2))).strip() if a else ""
        page_url = MYINSTANTS + a.group(1) if a else None
        items.append({"title": title, "mp3_url": MYINSTANTS + m.group(1), "page_url": page_url})
    if not items and page.strip() and ("instants result-page" not in page
                                         or "play('/media/sounds/" in page):
        raise ValueError("myinstants markup changed")
    return items


def rank_sounds(items: list, words: list) -> list:
    return [i for i in items if title_matches(i["title"], words)]


def fetch_myinstants(name: str) -> str:
    url = f"{MYINSTANTS}/en/search/?name={urllib.parse.quote(name, safe='')}"
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return resp.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as e:
        if e.code == 404:  # myinstants answers a no-result search with 404; parse checks the body
            return e.read().decode("utf-8", errors="replace")
        raise


def search_sounds(name: str) -> list:
    words = meme_words(name)
    items = rank_sounds(parse_myinstants(fetch_myinstants(name)), words)
    if items:
        return [dict(i, source="myinstants") for i in items]
    print(f"myinstants: no match for {name}, using YouTube", file=sys.stderr)
    return [dict(i, source="youtube") for i in search_clips(name, queries=[f"{name} sound effect"])]


def _cmd_find(finder):
    def handler(args) -> None:
        try:
            words = meme_words(args.name)
        except NoSpecificWords:
            fail(2, "name has no specific words: add one")
        try:
            results = finder(args.name)
        except YouTubeBlocked as e:
            fail(3, f"YouTube blocked the request: {e}")
        except ValueError as e:
            fail(2, str(e))
        except subprocess.TimeoutExpired as e:
            fail(1, f"timed out: {e.cmd}")
        except FileNotFoundError as e:
            fail(1, f"command not found: {e.filename or e}")
        except (urllib.error.URLError, OSError, RuntimeError) as e:
            fail(1, f"search failed: {e}")
        if not results:
            fail(2, f"no results for {args.name!r}")
        emit({"name": args.name, "words": words, "results": results[:3]})
    return handler


def python_problem(version_info):
    if tuple(version_info[:2]) < (3, 11):
        found = ".".join(str(n) for n in version_info[:3])
        return f"python 3.11+ needed, found {found}: brew install python@3.11"
    return None


def cmd_preflight(args) -> None:
    problems = []
    py_problem = python_problem(sys.version_info)
    if py_problem:
        problems.append(py_problem)
    yt_dlp = None
    if shutil.which("yt-dlp"):
        try:
            yt_dlp = run(["yt-dlp", "--version"], timeout=30).stdout.strip() or None
        except Exception:
            yt_dlp = None
    if not yt_dlp:
        problems.append("yt-dlp missing or broken: brew upgrade yt-dlp")
    deno = shutil.which("deno") is not None
    if not deno:
        problems.append("deno missing: brew install deno")
    ffmpeg = shutil.which("ffmpeg") is not None
    if not ffmpeg:
        problems.append("ffmpeg missing: brew install ffmpeg")
    ffprobe = shutil.which("ffprobe") is not None
    if not ffprobe:
        problems.append("ffprobe missing (it ships with ffmpeg): brew reinstall ffmpeg")
    if problems:
        fail(4, "\n".join(problems))
    py = ".".join(str(n) for n in sys.version_info[:3])
    emit({"ok": True, "yt_dlp": yt_dlp, "python": py, "deno": deno, "ffmpeg": ffmpeg,
          "ffprobe": ffprobe})


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(prog="search.py")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("preflight", help="check python, yt-dlp, deno, ffmpeg, ffprobe").set_defaults(func=cmd_preflight)
    for cmd, finder in (("clips", lambda n: search_clips(n)), ("sounds", lambda n: search_sounds(n))):
        p = sub.add_parser(cmd, help=f"find {cmd} for a meme name")
        p.add_argument("name")
        p.set_defaults(func=_cmd_find(finder))
    args = parser.parse_args(argv)
    args.func(args)


if __name__ == "__main__":
    main()
