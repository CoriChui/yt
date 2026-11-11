#!/usr/bin/env python3
"""meme fetch entry point: download clips and sounds, preview a frame."""
import argparse
import glob
import os
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import (BadInput, SectionError, YouTubeBlocked, emit, fail,  # noqa: E402,F401
                    parse_section, run, vault_dir, youtube_id)

UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/130.0 Safari/537.36")
DOWNLOAD_TIMEOUT = 600
CLIP_FORMAT = "bv*[vcodec^=avc1][height<=720]+ba[ext=m4a]/b[ext=mp4]/b"


def raw_dir() -> Path:
    d = vault_dir() / "raw"
    d.mkdir(parents=True, exist_ok=True)
    return d


def clip_cmd(url: str, out_tmpl: str, section) -> list:
    cmd = ["yt-dlp", "--no-playlist", "-f", CLIP_FORMAT, "--merge-output-format", "mp4",
           "--sleep-requests", "1", "--sleep-interval", "3", "--write-info-json",
           "-o", out_tmpl]
    if section:
        cmd += ["--download-sections", f"*{section}"]
    cmd.append(url)
    return cmd


def _check(proc, out: Path, what: str) -> Path:
    if proc.returncode != 0:
        raise RuntimeError(f"{what} failed (exit {proc.returncode}): {(proc.stderr or '').strip()[-300:]}")
    if not out.exists() or out.stat().st_size == 0:
        raise RuntimeError(f"{what} produced no file at {out}")
    return out


def _cleanup(key: str) -> None:
    for f in raw_dir().glob(glob.escape(key) + ".*"):
        try:
            f.unlink()
        except OSError:
            pass


def download_clip(url: str, section=None) -> Path:
    vid = youtube_id(url)
    key = vid
    if section:
        parse_section(section)  # SectionError (exit 2) unless "4-9" / "0:04-0:09" with start < end
        key += "__" + re.sub(r"[:\-]", "_", section)
    out = raw_dir() / f"{key}.mp4"
    if out.exists() and out.stat().st_size > 0:
        return out
    try:
        proc = run(clip_cmd(url, str(raw_dir() / f"{key}.%(ext)s"), section), timeout=DOWNLOAD_TIMEOUT)
        return _check(proc, out, "yt-dlp clip download")
    except BaseException:
        _cleanup(key)
        raise


def download_sound(url: str) -> Path:
    if urllib.parse.urlparse(url).scheme.lower() not in ("http", "https"):
        raise BadInput(f"sound URL must be http(s): {url!r}")
    host = (urllib.parse.urlparse(url).hostname or "").lower()
    if host.endswith("youtube.com") or host == "youtu.be":
        vid = youtube_id(url)
        out = raw_dir() / f"{vid}.wav"
        if out.exists() and out.stat().st_size > 0:
            return out
        cmd = ["yt-dlp", "--no-playlist", "-x", "--audio-format", "wav", "--sleep-requests", "1",
               "--sleep-interval", "3", "-o", str(raw_dir() / f"{vid}.%(ext)s"), url]
        return _check(run(cmd, timeout=DOWNLOAD_TIMEOUT), out, "yt-dlp sound download")
    base = re.sub(r"[^A-Za-z0-9._-]", "_", Path(urllib.parse.unquote(urllib.parse.urlparse(url).path)).name)
    if not base or base.startswith("."):
        raise ValueError(f"cannot derive a file name from {url!r}")
    out = raw_dir() / f"mi_{base}"
    if out.exists() and out.stat().st_size > 0:
        return out
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as resp:
        ctype = (resp.headers.get("Content-Type") or "").lower()
        data = resp.read()
    if not data:
        raise RuntimeError(f"empty download from {url}")
    if ctype.startswith("text/html") or data.lstrip()[:1] == b"<":
        raise RuntimeError(f"got an HTML page instead of audio from {url}")
    tmp = out.with_name(out.name + ".tmp")
    try:
        tmp.write_bytes(data)
        os.replace(tmp, out)
    finally:
        tmp.unlink(missing_ok=True)
    return out


def _duration(video: Path) -> float:
    proc = run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                "-of", "default=nw=1:nk=1", str(video)], timeout=60)
    try:
        return float(proc.stdout.strip())
    except ValueError:
        raise RuntimeError(f"ffprobe could not read duration of {video}")


def extract_frame(video: Path, out_dir: Path) -> Path:
    video = Path(video)
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / f"{video.stem}.jpg"
    t = _duration(video) * 0.4
    proc = run(["ffmpeg", "-y", "-ss", f"{t:.3f}", "-i", str(video), "-frames:v", "1",
                "-q:v", "3", str(out)], timeout=120)
    return _check(proc, out, "ffmpeg frame extraction")


def _guarded(fn):
    def handler(args) -> None:
        try:
            result = fn(args)
        except YouTubeBlocked as e:
            fail(3, f"YouTube blocked the request: {e}")
        except BadInput as e:  # includes SectionError
            fail(2, str(e))
        except subprocess.TimeoutExpired as e:
            fail(1, f"timed out: {e.cmd}")
        except FileNotFoundError as e:
            fail(1, f"command not found: {e.filename or e}")
        except (ValueError, RuntimeError, OSError) as e:  # URLError is an OSError
            fail(1, f"fetch failed: {e}")
        emit(result)
    return handler


def _clip(args):
    return {"file": str(download_clip(args.url, args.section))}


def _sound(args):
    return {"file": str(download_sound(args.url))}


def _preview(args):
    frame = extract_frame(Path(args.file), Path(args.out))
    if args.open:
        subprocess.run(["open", str(frame)], check=False)
    return {"frame": str(frame)}


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(prog="fetch.py")
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("clip", help="download a YouTube clip")
    p.add_argument("url")
    p.add_argument("--section", help='"M:SS-M:SS" or seconds "4-9"')
    p.set_defaults(func=_guarded(_clip))
    p = sub.add_parser("sound", help="download a sound (myinstants MP3 or YouTube audio)")
    p.add_argument("url")
    p.set_defaults(func=_guarded(_sound))
    p = sub.add_parser("preview", help="extract a preview frame")
    p.add_argument("file")
    p.add_argument("--out", required=True)
    p.add_argument("--open", action="store_true")
    p.set_defaults(func=_guarded(_preview))
    args = parser.parse_args(argv)
    args.func(args)


if __name__ == "__main__":
    main()
