#!/usr/bin/env python3
"""meme vault: store approved memes, reuse them, keep a readable index."""
import argparse
import datetime
import json
import os
import re
import shutil
import sys
import tempfile
import urllib.parse
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import (BadInput, emit, fail, normalize, parse_section, slugify,  # noqa: E402
                    vault_dir, youtube_id)

FIELDS = ("id", "name", "aliases", "kind", "file", "source_url", "source_range", "source_query",
          "duration_s", "situations", "emotions", "tags", "first_seen",
          "approved_on", "used_in", "times_used", "rating", "notes")
LIST_FIELDS = ("aliases", "situations", "emotions", "tags", "used_in")
KINDS = ("clip", "sound")


class VaultError(ValueError):
    """Bad input: reported as exit code 2."""


def _jsonl() -> Path:
    return vault_dir() / "vault.jsonl"


def load() -> list:
    p = _jsonl()
    if not p.exists():
        return []
    return [json.loads(line) for line in p.read_text(encoding="utf-8").splitlines() if line.strip()]


def _atomic_write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=path.name + ".", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def save(entries: list) -> None:
    text = "".join(json.dumps(e, ensure_ascii=False) + "\n" for e in entries)
    _atomic_write(_jsonl(), text)
    write_index(entries)


def write_index(entries: list) -> None:
    lines = ["id | name | kind | situations | tags"]
    for e in sorted(entries, key=lambda e: (-e.get("times_used", 0), e.get("name", ""))):
        cells = [e["id"], e["name"], e["kind"],
                 "; ".join(e.get("situations", [])), ", ".join(e.get("tags", []))]
        lines.append(" | ".join(re.sub(r"[|\r\n]+", " ", c) for c in cells))
    _atomic_write(vault_dir() / "index.md", "\n".join(lines) + "\n")


def _complete(entry: dict) -> dict:
    if not isinstance(entry, dict):
        raise VaultError("entry must be a JSON object")
    for key in ("name", "kind", "source_url"):
        if not entry.get(key) or not isinstance(entry[key], str):
            raise VaultError(f"entry is missing required field {key!r}")
    if entry["kind"] not in KINDS:
        raise VaultError(f"kind must be one of {KINDS}, got {entry['kind']!r}")
    if not slugify(entry["name"]):
        raise VaultError(f"name {entry['name']!r} has no usable characters")
    for k in LIST_FIELDS:
        v = entry.get(k)
        if v is not None and not (isinstance(v, list) and all(isinstance(x, str) for x in v)):
            raise VaultError(f"{k} must be a list of strings")
    if not _is_int(entry.get("times_used", 0)):
        raise VaultError("times_used must be an integer")
    if entry.get("rating") is not None and not _is_int(entry["rating"]):
        raise VaultError("rating must be an integer or null")
    r = entry.get("source_range")
    if r is not None:
        if not isinstance(r, str):
            raise VaultError("source_range must be a string like \"4-9\" or null")
        try:
            parse_section(r)
        except BadInput as e:
            raise VaultError(f"source_range: {e}")
    d = entry.get("duration_s")
    if d is not None and (isinstance(d, bool) or not isinstance(d, (int, float))):
        raise VaultError("duration_s must be a number or null")
    today = datetime.date.today().isoformat()
    defaults = {"id": "", "file": "", "source_query": "", "duration_s": 0,
                "first_seen": today, "approved_on": today, "times_used": 0,
                "rating": 0, "notes": ""}
    out = {k: entry.get(k, defaults.get(k)) for k in FIELDS}
    for k in LIST_FIELDS:
        out[k] = list(entry.get(k) or [])
    for k in ("first_seen", "approved_on"):
        out[k] = entry.get(k) or today
    for k, v in defaults.items():
        if out[k] is None and k not in ("rating", "duration_s"):
            out[k] = v
    return out


def _is_int(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _union(a: list, b: list) -> list:
    return list(a) + [x for x in b if x not in a]


def _unique_id(name: str, entries: list) -> str:
    taken = {e["id"] for e in entries}
    base = slugify(name)
    if base not in taken:
        return base
    n = 2
    while f"{base}-{n}" in taken:
        n += 1
    return f"{base}-{n}"


def _url_key(url: str) -> str:
    url = url.strip()
    try:
        return "youtube:" + youtube_id(url)
    except ValueError:
        pass
    u = urllib.parse.urlsplit(url)
    return urllib.parse.urlunsplit((u.scheme.lower(), u.netloc.lower(), u.path.rstrip("/"), u.query, ""))


def _range_key(r):
    if not r:
        return None
    try:
        return parse_section(r)  # "4-9" and "0:04-0:09" are the same cut
    except BadInput:
        return r  # a hand-edited odd value in vault.jsonl still compares as text


def merge_key(entry: dict) -> tuple:
    """Same source, same kind, same cut: the only case where two adds are one meme."""
    return _url_key(entry["source_url"]), entry["kind"], _range_key(entry.get("source_range"))


def _copy_asset(src: Path, entry_id: str) -> str:
    rel = f"assets/{entry_id}/{src.name}"
    dest = vault_dir() / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(dest.name + ".tmp")
    try:
        shutil.copyfile(src, tmp)
        os.replace(tmp, dest)
    finally:
        tmp.unlink(missing_ok=True)
    return rel


def add(entry: dict, src_file: Path) -> dict:
    src_file = Path(src_file)
    new = _complete(entry)
    if not src_file.is_file():
        raise VaultError(f"file not found: {src_file}")
    entries = load()
    key = merge_key(new)
    for existing in entries:
        if merge_key(existing) == key:
            if not existing.get("file") or not (vault_dir() / existing["file"]).is_file():
                existing["file"] = _copy_asset(src_file, existing["id"])
            known = {normalize(existing["name"])} | {normalize(a) for a in existing.get("aliases", [])}
            if normalize(new["name"]) not in known:
                existing.setdefault("aliases", []).append(new["name"])
            for k in ("aliases", "situations", "emotions", "tags"):
                existing[k] = _union(existing.get(k, []), new[k])
            for k in ("source_query", "notes"):
                if new[k] and not existing.get(k):
                    existing[k] = new[k]
            save(entries)
            return existing
    new["id"] = _unique_id(new["name"], entries)
    new["file"] = _copy_asset(src_file, new["id"])  # asset first, index second
    entries.append(new)
    save(entries)
    return new


def mark_used(entry_id: str, video: str) -> dict:
    entries = load()
    for e in entries:
        if e["id"] == entry_id:
            if video not in e["used_in"]:
                e["used_in"].append(video)
            e["times_used"] = e.get("times_used", 0) + 1
            save(entries)
            return e
    raise VaultError(f"unknown vault id {entry_id!r}")


def find(name: str) -> list:
    key = normalize(name)
    return [e for e in load()
            if key in {normalize(e["name"]), *(normalize(a) for a in e.get("aliases", []))}]


def _guarded(fn):
    def handler(args) -> None:
        try:
            result = fn(args)
        except VaultError as e:
            fail(2, str(e))
        except (OSError, ValueError, KeyError) as e:
            fail(1, f"vault failed: {e}")
        emit(result)
    return handler


def _add(args):
    text = sys.stdin.read() if args.entry == "-" else args.entry
    try:
        entry = json.loads(text)
    except json.JSONDecodeError as e:
        raise VaultError(f"--entry is not valid JSON: {e}")
    if args.section is not None:
        if not isinstance(entry, dict):
            raise VaultError("entry must be a JSON object")
        try:
            parse_section(args.section)
        except BadInput as e:
            raise VaultError(f"--section: {e}")
        entry["source_range"] = args.section
    return add(entry, Path(args.file))


def _used(args):
    return mark_used(args.id, args.video)


def _find(args):
    return find(args.name)


def _index(args):
    entries = load()
    write_index(entries)
    return entries


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(prog="vault.py")
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("add", help="store an approved meme")
    p.add_argument("--entry", required=True, help="entry as JSON, or - to read it from stdin")
    p.add_argument("--file", required=True, help="source cut to store")
    p.add_argument("--section", help='range the file was cut to with fetch.py clip --section ("4-9")')
    p.set_defaults(func=_guarded(_add))
    p = sub.add_parser("used", help="record use in a video")
    p.add_argument("id")
    p.add_argument("--video", required=True)
    p.set_defaults(func=_guarded(_used))
    p = sub.add_parser("find", help="look up by name or alias")
    p.add_argument("name")
    p.set_defaults(func=_guarded(_find))
    p = sub.add_parser("index", help="rebuild index.md")
    p.set_defaults(func=_guarded(_index))
    args = parser.parse_args(argv)
    args.func(args)


if __name__ == "__main__":
    main()
