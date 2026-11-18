"""Shared helpers for the meme scripts (stdlib only)."""
import json
import os
import re
import subprocess
import sys
import urllib.parse
from pathlib import Path
from typing import NoReturn

GENERIC_WORDS = frozenset({
    "meme", "memes", "green", "screen", "greenscreen", "sound", "sounds",
    "effect", "effects", "sfx", "clip", "clips", "template", "original",
    "the", "a", "an", "hd", "4k", "1080p", "720p", "free", "no", "copyright",
    "download", "for", "editing", "of", "video",
})

# Only a failed run with one of these is "YouTube blocked". "not a bot" covers both
# apostrophes of "you're". "Sign in to confirm your age" is a normal failure.
RETRY_PATTERNS = ("not a bot", "HTTP Error 429", "Too Many Requests")
RETRY_ARGS = ["--extractor-args", "youtube:player_client=android_vr"]
BLOCK_PATTERNS = ("HTTP Error 403", "not a bot")
ID_RE = re.compile(r"^[A-Za-z0-9_-]{6,20}$")
SECTION_RE = re.compile(r"(\d+)(?::(\d{2}))?-(\d+)(?::(\d{2}))?", re.ASCII)


class NoSpecificWords(ValueError):
    pass


class YouTubeBlocked(RuntimeError):
    pass


class BadInput(ValueError):
    """Bad input from the caller: reported as exit code 2."""


class SectionError(BadInput):
    pass


def _seconds(a: str, b) -> int:
    return int(a) * 60 + int(b) if b is not None else int(a)


def parse_section(section) -> tuple:
    """Parse "4-9" or "0:04-0:09" into (start_s, end_s). Raises SectionError."""
    m = SECTION_RE.fullmatch(section) if isinstance(section, str) else None
    if m:
        start, end = _seconds(m.group(1), m.group(2)), _seconds(m.group(3), m.group(4))
        if start < end:
            return start, end
    raise SectionError(f"bad section {section!r}: use \"4-9\" or \"0:04-0:09\", start before end")


def normalize(text: str) -> str:
    text = text.lower().replace("'", "").replace("’", "")
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def meme_words(name: str) -> list:
    words = [w for w in normalize(name).split() if w not in GENERIC_WORDS]
    if not words:
        raise NoSpecificWords(f"no specific words in {name!r}")
    return words


def title_matches(title: str, words: list) -> bool:
    tokens = set(normalize(title).split())
    return all(w in tokens for w in words)


def youtube_id(url: str) -> str:
    u = urllib.parse.urlparse(url)
    host = (u.hostname or "").lower()
    vid = None
    if host.endswith("youtube.com"):
        if u.path == "/watch":
            vid = (urllib.parse.parse_qs(u.query).get("v") or [None])[0]
        else:
            m = re.match(r"^/(?:shorts|embed|live)/([^/?]+)", u.path)
            vid = m.group(1) if m else None
    elif host == "youtu.be":
        vid = u.path.lstrip("/").split("/")[0] or None
    if not vid or not ID_RE.fullmatch(vid):
        raise ValueError(f"not a YouTube video URL: {url!r}")
    return vid


def slugify(text: str) -> str:
    return normalize(text).replace(" ", "-")[:40].rstrip("-")


def vault_dir() -> Path:
    env = os.environ.get("MEME_VAULT")
    return Path(env) if env else Path.home() / "MemeVault"


def emit(obj) -> None:
    json.dump(obj, sys.stdout, ensure_ascii=False)
    sys.stdout.write("\n")


def fail(code: int, msg: str) -> NoReturn:
    print(msg, file=sys.stderr)
    sys.exit(code)


def run(cmd: list, timeout: int = 120) -> subprocess.CompletedProcess:
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    # the bot check or a 429 from yt-dlp: one retry with the android_vr client, never by default
    if (proc.returncode != 0 and Path(cmd[0]).name == "yt-dlp"
            and any(p in (proc.stderr or "") for p in RETRY_PATTERNS)):
        print("yt-dlp refused the call (bot check or 429); retrying once with the android_vr client", file=sys.stderr)
        proc = subprocess.run([cmd[0], *RETRY_ARGS, *cmd[1:]], capture_output=True, text=True, timeout=timeout)
    if proc.returncode != 0 and any(p in (proc.stderr or "") for p in BLOCK_PATTERNS):
        raise YouTubeBlocked(proc.stderr.strip())
    return proc
