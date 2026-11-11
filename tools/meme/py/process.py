#!/usr/bin/env python3
"""meme process entry point: ffmpeg recipes for clips and sounds."""
import argparse
import json
import math
import re
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import YouTubeBlocked, emit, fail, run  # noqa: E402

ENCODE_TIMEOUT = 600
PROBE_TIMEOUT = 60
HDR_TRANSFERS = ("smpte2084", "arib-std-b67")
HDR_WARNING = "hdr source converted to 8-bit SDR without tonemap; colors may look washed out"
STEREO = "aformat=channel_layouts=stereo,"  # same downmix/upmix as -ac 2, so measurements match the output
LOUD_WARNING = "loudness could not be measured; audio not normalised"
SOUND_TRIM = ("silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.02,areverse,"
              "silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.05,areverse")
MAX_EDGE_TRIM = 1.0
PRE_ROLL = 0.03
SHORT_CLIP = 1.0  # clips under this skip loudnorm and use peak gain
FFMPEG = ["ffmpeg", "-hide_banner", "-nostats", "-v", "info"]


def _rate(s: str) -> float:
    try:
        num, _, den = s.partition("/")
        d = float(den) if den else 1.0
        return float(num) / d if d else 0.0
    except ValueError:
        return 0.0


def probe(path: Path) -> dict:
    proc = run(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)],
               timeout=PROBE_TIMEOUT)
    if proc.returncode != 0:
        raise RuntimeError(f"ffprobe failed on {path}: {(proc.stderr or '').strip()[-300:]}")
    try:
        data = json.loads(proc.stdout)
    except ValueError:
        raise RuntimeError(f"ffprobe returned unreadable output for {path}")
    streams = data.get("streams", [])
    video = next((s for s in streams if s.get("codec_type") == "video"), None)
    has_audio = any(s.get("codec_type") == "audio" for s in streams)
    fmt = data.get("format", {})
    dur = fmt.get("duration") or (video or {}).get("duration") or 0
    info = {"duration": float(dur), "has_audio": has_audio, "fps": 0.0, "vfr": False, "hdr": False,
            "pix_fmt": "", "width": 0, "height": 0}
    if video:
        info.update(fps=_rate(video.get("avg_frame_rate", "0/1")) or _rate(video.get("r_frame_rate", "0/1")),
                    vfr=video.get("r_frame_rate") != video.get("avg_frame_rate"),
                    hdr=video.get("color_transfer") in HDR_TRANSFERS,
                    pix_fmt=video.get("pix_fmt", ""), width=int(video.get("width", 0)),
                    height=int(video.get("height", 0)))
    return info


def parse_loudnorm(stderr: str) -> dict:
    blocks = re.findall(r"\{[^{}]*\}", stderr or "", re.S)
    for block in reversed(blocks):
        try:
            data = json.loads(block)
        except ValueError:
            continue
        if "input_i" in data:
            keys = ("input_i", "input_tp", "input_lra", "input_thresh", "target_offset")
            return {k: data[k] for k in keys if k in data}
    raise RuntimeError("loudnorm printed no measurement")


def parse_max_volume(stderr: str) -> float:
    m = re.findall(r"max_volume:\s*(-?inf|-?[\d.]+)\s*dB", stderr or "")
    if not m or "inf" in m[-1]:
        raise RuntimeError("volumedetect found no signal (silent audio?)")
    return float(m[-1])


def peak_gain(max_volume_db: float, target_db: float = -4.0) -> float:
    return target_db - max_volume_db


def _edge_trims(duration, intervals):
    """Return (head, tail) seconds covered by intervals touching the start or end."""
    head = tail = 0.0
    for s, e in intervals:
        if s <= 0.05:
            head = max(head, e)
        if e >= duration - 0.1:
            tail = max(tail, duration - s)
    return min(max(head, 0.0), MAX_EDGE_TRIM), min(max(tail, 0.0), MAX_EDGE_TRIM)


def _usable(duration, intervals):
    total = sum(max(0.0, e - s) for s, e in intervals)
    return [] if duration <= 0 or total > 0.8 * duration else intervals


def guarded_edges(duration, has_audio, silences, blacks):
    v_head, v_tail = _edge_trims(duration, _usable(duration, blacks))
    if has_audio:
        a_head, a_tail = _edge_trims(duration, _usable(duration, silences))
        head, tail = min(v_head, a_head), min(v_tail, a_tail)
    else:
        head, tail = v_head, v_tail
    start = max(0.0, head - PRE_ROLL) if head > 0 else 0.0
    end = duration - max(0.0, tail - PRE_ROLL) if tail > 0 else duration
    if end - start < 0.1:
        return 0.0, duration
    return start, end


def _num(x: float) -> str:
    return f"{x:.3f}"


def clip_cmd(src, dst, start, dur, info, loud, comment: str = "") -> list:
    vf = "scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p"
    if info.get("vfr"):
        vf = f"fps={min(round(info['fps']), 60)}," + vf
    cmd = ["ffmpeg", "-hide_banner", "-v", "error", "-y", "-ss", _num(start), "-t", _num(dur),
           "-i", str(src), "-vf", vf, "-c:v", "libx264", "-crf", "18", "-preset", "medium",
           "-movflags", "+faststart"]
    if info.get("hdr"):
        cmd[cmd.index("-vf") + 1] += ",setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709"
        cmd += ["-color_trc", "bt709", "-color_primaries", "bt709", "-colorspace", "bt709"]
    if info.get("has_audio"):
        if loud and "gain_db" in loud:
            af = STEREO + f"volume={loud['gain_db']:.2f}dB,aresample=48000"
        elif loud:
            af = (STEREO + "loudnorm=I=-16:TP=-1.5:LRA=11:"
                  f"measured_I={loud['input_i']}:measured_TP={loud['input_tp']}:"
                  f"measured_LRA={loud['input_lra']}:measured_thresh={loud['input_thresh']}:"
                  f"offset={loud['target_offset']}:linear=true,aresample=48000")
        else:
            af = STEREO + "aresample=48000"
        cmd += ["-af", af, "-ac", "2", "-c:a", "aac", "-b:a", "192k"]
    else:
        cmd += ["-an"]
    if comment:
        cmd += ["-metadata", f"comment={comment}"]
    cmd.append(str(dst))
    return cmd


def _check(proc, out: Path, what: str) -> Path:
    if proc.returncode != 0:
        raise RuntimeError(f"{what} failed (exit {proc.returncode}): {(proc.stderr or '').strip()[-300:]}")
    if not out.exists() or out.stat().st_size == 0:
        raise RuntimeError(f"{what} produced no file at {out}")
    return out


def _intervals(stderr: str, start_key: str, end_key: str, duration: float):
    out, cur = [], None
    for m in re.finditer(rf"{start_key}:\s*(-?[\d.]+)|{end_key}:\s*(-?[\d.]+)", stderr or ""):
        if m.group(1) is not None:
            cur = max(0.0, float(m.group(1)))
        elif cur is not None:
            out.append((cur, float(m.group(2))))
            cur = None
    if cur is not None:  # runs to end of input
        out.append((cur, duration))
    return out


def _detect(src, start, dur, has_audio):
    cmd = FFMPEG + ["-ss", _num(start), "-t", _num(dur), "-i", str(src),
                    "-vf", "blackdetect=d=0.1:pix_th=0.10"]
    if has_audio:
        cmd += ["-af", "silencedetect=noise=-50dB:d=0.2"]
    else:
        cmd += ["-an"]
    proc = run(cmd + ["-f", "null", "-"], timeout=ENCODE_TIMEOUT)
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg edge detection failed: {(proc.stderr or '').strip()[-300:]}")
    return (_intervals(proc.stderr, "silence_start", "silence_end", dur),
            _intervals(proc.stderr, "black_start", "black_end", dur))


def _finite(loud: dict) -> bool:
    try:
        return all(math.isfinite(float(loud[k])) for k in
                   ("input_i", "input_tp", "input_lra", "input_thresh", "target_offset"))
    except (KeyError, ValueError):
        return False


def _measure_peak(src, start, dur) -> float:
    proc = run(FFMPEG + ["-ss", _num(start), "-t", _num(dur), "-i", str(src), "-vn",
                         "-af", STEREO + "volumedetect", "-f", "null", "-"], timeout=ENCODE_TIMEOUT)
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg volumedetect failed: {(proc.stderr or '').strip()[-300:]}")
    return parse_max_volume(proc.stderr)


def process_clip(src: Path, dst: Path, start=None, end=None, edge_trim: bool = True,
                 comment: str = "") -> dict:
    src, dst = Path(src), Path(dst)
    info = probe(src)
    total = info["duration"]
    s = max(0.0, start or 0.0)
    e = min(end, total) if end else total
    if e - s <= 0:
        raise RuntimeError(f"empty range {s}-{e} for {src}")
    if edge_trim:
        sil, blk = _detect(src, s, e - s, info["has_audio"])
        rs, re_ = guarded_edges(e - s, info["has_audio"], sil, blk)
        s, e = s + rs, s + re_
    dur = e - s
    loud = None
    warnings = [HDR_WARNING] if info["hdr"] else []
    if info["has_audio"]:
        if dur < SHORT_CLIP:
            try:
                peak = _measure_peak(src, s, dur)
                if peak < -80.0:  # digital silence reads about -91 dB
                    raise RuntimeError("silent audio")
                loud = {"gain_db": peak_gain(peak, -4.0)}
            except RuntimeError:
                loud = None  # silent audio: leave untouched
                warnings.append(LOUD_WARNING)
        else:
            proc = run(FFMPEG + ["-ss", _num(s), "-t", _num(dur), "-i", str(src), "-vn",
                                 "-af", STEREO + "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json",
                                 "-f", "null", "-"], timeout=ENCODE_TIMEOUT)
            if proc.returncode != 0:
                raise RuntimeError(f"ffmpeg loudnorm pass 1 failed: {(proc.stderr or '').strip()[-300:]}")
            loud = parse_loudnorm(proc.stderr)
            if not _finite(loud):
                loud = None
                warnings.append(LOUD_WARNING)
    dst.parent.mkdir(parents=True, exist_ok=True)
    proc = run(clip_cmd(src, dst, s, dur, info, loud, comment), timeout=ENCODE_TIMEOUT)
    _check(proc, dst, "ffmpeg clip encode")
    return {"file": str(dst), "duration": probe(dst)["duration"], "warnings": warnings}


def process_sound(src: Path, dst: Path, fmt: str = "wav", peak_db: float = -4.0,
                  comment: str = "", max_sec: float | None = None) -> dict:
    if fmt not in ("wav", "mp3"):
        raise ValueError(f"unknown format {fmt!r}")
    src, dst = Path(src), Path(dst)
    dst.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as td:
        trimmed = Path(td) / "trim.wav"
        # -t as an output option cuts after the silence trim, so the fade below lands on the new end.
        cap = ["-t", f"{max_sec:.4f}"] if max_sec is not None else []
        proc = run(["ffmpeg", "-hide_banner", "-v", "error", "-y", "-i", str(src), "-vn",
                    "-af", SOUND_TRIM, *cap, "-c:a", "pcm_s16le", str(trimmed)], timeout=ENCODE_TIMEOUT)
        _check(proc, trimmed, "ffmpeg silence trim")
        dur = probe(trimmed)["duration"]
        if dur <= 0:
            raise RuntimeError(f"{src} is silent after trimming")
        proc = run(FFMPEG + ["-i", str(trimmed), "-af", "volumedetect", "-f", "null", "-"],
                   timeout=ENCODE_TIMEOUT)
        if proc.returncode != 0:
            raise RuntimeError(f"ffmpeg volumedetect failed: {(proc.stderr or '').strip()[-300:]}")
        gain = peak_gain(parse_max_volume(proc.stderr), peak_db)
        fade = min(0.015, dur)
        af = f"volume={gain:.2f}dB,afade=t=out:st={max(0.0, dur - fade):.4f}:d={fade:.4f},aresample=48000"
        codec = ["-c:a", "pcm_s16le"] if fmt == "wav" else ["-c:a", "libmp3lame", "-q:a", "2"]
        cmd = ["ffmpeg", "-hide_banner", "-v", "error", "-y", "-i", str(trimmed), "-af", af, *codec]
        if comment:
            cmd += ["-metadata", f"comment={comment}"]
        proc = run(cmd + [str(dst)], timeout=ENCODE_TIMEOUT)
        _check(proc, dst, "ffmpeg sound encode")
    return {"file": str(dst), "duration": probe(dst)["duration"], "warnings": []}


def _guarded(fn):
    def handler(args) -> None:
        try:
            result = fn(args)
        except YouTubeBlocked as e:
            fail(3, f"blocked: {e}")
        except subprocess.TimeoutExpired as e:
            fail(1, f"timed out: {e.cmd}")
        except FileNotFoundError as e:
            fail(1, f"command not found: {e.filename or e}")
        except (ValueError, RuntimeError, OSError) as e:
            fail(1, f"process failed: {e}")
        emit(result)
    return handler


def _clip(args):
    return process_clip(Path(args.src), Path(args.dst), args.start, args.end,
                        edge_trim=not args.no_edge_trim, comment=args.comment)


def _sound(args):
    return process_sound(Path(args.src), Path(args.dst), args.format, args.peak, args.comment,
                         max_sec=args.max_sec)


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(prog="process.py")
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("clip", help="re-encode a clip (loudnorm, edge trim)")
    p.add_argument("src")
    p.add_argument("dst")
    p.add_argument("--start", type=float)
    p.add_argument("--end", type=float)
    p.add_argument("--no-edge-trim", action="store_true")
    p.add_argument("--comment", default="")
    p.set_defaults(func=_guarded(_clip))
    p = sub.add_parser("sound", help="trim, peak-normalize and encode a sound")
    p.add_argument("src")
    p.add_argument("dst")
    p.add_argument("--format", choices=["wav", "mp3"], default="wav")
    p.add_argument("--peak", type=float, default=-4.0)
    p.add_argument("--comment", default="")
    p.add_argument("--max-sec", type=float, default=None, help="cut the sound to at most this many seconds")
    p.set_defaults(func=_guarded(_sound))
    args = parser.parse_args(argv)
    args.func(args)


if __name__ == "__main__":
    main()
