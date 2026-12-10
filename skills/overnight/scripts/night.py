"""Night state: every beat's steps, picks, questions, watched files. One file on disk, so any session can go on from it.

night.py init DIR --beats 1,2,17b --stop 07:00 --cap 40      cap = million token units for the night
night.py set DIR BEAT STEP STATE [--file F] [--why W]        steps: voice shot look sync; states: doing done failed standin placeholder pass fail
night.py ask DIR ID QUESTION / pick DIR QUESTION ANSWER --why W --undo U [--id ID]
night.py watch DIR NAME FILE [--max-min 20] / unwatch DIR NAME
night.py skip DIR WHAT --why W                               something that can't be undone, left for the owner
night.py tick DIR                                            what is stuck; exit 2 when nothing moves
night.py status DIR / finish DIR
night.py copy SRC DEST [--link FOLDER ...]                   the night's working copy of a video folder: plain files are copied,
                                                             only the folders named by --link (read only for the night) are linked
night.py guard DEST                                          fails when the copy has a linked file or a link that was not asked for
"""
import argparse, datetime, fcntl, json, os, shutil, sys, time

LINKS = ".night-links.json"

STEPS = ("voice", "shot", "look", "sync")
STATES = ("doing", "done", "failed", "standin", "placeholder", "pass", "fail")
STALL_MIN = 20


def die(m):
    sys.exit(f"night: {m}")


def inside(d, p):
    """p, but only when it really lives inside the night folder d: a link out of it (a file linked to the real video's
    folder, say) would let a night command write into the real folder."""
    root, real = os.path.realpath(d), os.path.realpath(p)
    if real != root and not real.startswith(root + os.sep):
        die(f"{p} points outside the night folder ({real}); refusing to write through it")
    return p


def copy_tree(src, dest, link):
    """Plain files are copied (a linked file in src becomes a real file), folders are made, and only the folders
    named in link (paths relative to src) become links. Returns the links made."""
    src, dest = os.path.realpath(src), os.path.abspath(dest)
    link = {os.path.normpath(x) for x in link}
    made = []
    os.makedirs(dest, exist_ok=True)
    for cur, dirs, files in os.walk(src, followlinks=True):
        rel = os.path.relpath(cur, src)
        keep = []
        for name in dirs:
            r = os.path.normpath(os.path.join(rel, name))
            if r in link:
                os.symlink(os.path.join(cur, name), os.path.join(dest, r))
                made.append(r)
            else:
                os.makedirs(os.path.join(dest, r), exist_ok=True)
                keep.append(name)
        dirs[:] = keep
        for name in files:
            shutil.copy2(os.path.join(cur, name), os.path.join(dest, os.path.normpath(os.path.join(rel, name))))
    missing = link - set(made)
    if missing:
        die(f"--link folders not found in {src}: {', '.join(sorted(missing))}")
    with open(os.path.join(dest, LINKS), "w") as f:
        json.dump(sorted(made), f)
    return made


def guard_tree(dest):
    """What in the copy is a link it should not be: a linked file, or a link to a folder that copy did not make."""
    allowed = set()
    if os.path.exists(os.path.join(dest, LINKS)):
        with open(os.path.join(dest, LINKS)) as f:
            allowed = set(json.load(f))
    bad = []
    for cur, dirs, files in os.walk(dest):
        for name in dirs + files:
            full = os.path.join(cur, name)
            if os.path.islink(full) and (os.path.relpath(full, dest) not in allowed or os.path.isfile(full)):
                bad.append(os.path.relpath(full, dest))
        dirs[:] = [x for x in dirs if not os.path.islink(os.path.join(cur, x))]
    return sorted(bad)


def load(d):
    with open(os.path.join(d, "state.json")) as f:
        return json.load(f)


def save(d, s, moved=True):
    if moved:
        s["progressAt"] = time.time()
    p = inside(d, os.path.join(d, "state.json"))
    with open(p + ".tmp", "w") as f:
        json.dump(s, f, indent=1, ensure_ascii=False)
    os.replace(p + ".tmp", p)


def log(d, name, line):
    with open(inside(d, os.path.join(d, name)), "a") as f:
        f.write(f"- {datetime.datetime.now():%H:%M} {line}\n")


def fake(b):
    return b.get("shot", {}).get("state") in ("standin", "placeholder")


def tick(d, s):
    now, out = time.time(), []
    if s.get("finished"):
        return ["FINISHED: nothing to do, delete the 10-minute check"], 0
    if now > s["stopAt"]:
        out.append("STOP: past the stop time. Build what is there, write the report, run finish")
    idle = (now - s["progressAt"]) / 60
    code = 0
    if idle > STALL_MIN:
        out.append(f"STALLED: no beat, pick or question moved for {idle:.0f} min")
        code = 2
    for n, w in s["watch"].items():
        age = (now - os.path.getmtime(w["file"])) / 60 if os.path.exists(w["file"]) else (now - w["at"]) / 60
        if age > w["max"]:
            out.append(f"STUCK FILE {n}: {w['file']} unchanged for {age:.0f} min")
            code = 2
    for k, q in s["questions"].items():
        out.append(f"OPEN QUESTION {k}: {q}")
    for k, b in s["beats"].items():
        for st, v in b.items():
            if v["state"] == "failed":
                n = v.get("tries", 0)
                if n >= 3:
                    out.append(f"PLACEHOLDER beat {k} {st}: failed {n} times, label a placeholder and move on")
                elif n == 2:
                    out.append(f"SIMPLER beat {k} {st}: failed twice, make a simpler version")
            if v["state"] == "doing" and now - v["at"] > 30 * 60:
                out.append(f"LONG beat {k} {st}: started {(now - v['at']) / 60:.0f} min ago")
            if v["state"] == "fail" and st in ("look", "sync"):
                out.append(f"FIX beat {k} {st}: {v.get('why', '')}")
    if not out:
        out = ["OK"]
    return out, code


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = a.add_subparsers(dest="c", required=True)

    def cmd(n, *pos):
        p = sub.add_parser(n)
        p.add_argument("dir")
        for x in pos:
            p.add_argument(x)
        return p
    p = cmd("init"); p.add_argument("--beats", required=True); p.add_argument("--stop", required=True); p.add_argument("--cap", type=float, required=True)
    p = cmd("set", "beat", "step", "state"); p.add_argument("--file"); p.add_argument("--why", default="")
    cmd("ask", "id", "question")
    p = cmd("pick", "question", "answer"); p.add_argument("--why", required=True); p.add_argument("--undo", required=True); p.add_argument("--id")
    p = cmd("watch", "name", "file"); p.add_argument("--max-min", type=float, default=20)
    cmd("unwatch", "name")
    p = cmd("skip", "what"); p.add_argument("--why", required=True)
    cmd("tick"); cmd("status"); cmd("finish"); cmd("guard")
    p = cmd("copy", "dest"); p.add_argument("--link", action="append", default=[])
    x = a.parse_args()
    d = x.dir
    if x.c == "copy":
        made = copy_tree(d, x.dest, x.link)
        print(f"copied {d} to {x.dest}; linked folders: {', '.join(made) or 'none'}")
        return
    if x.c == "guard":
        bad = guard_tree(d)
        if bad:
            die("links in the copy that can write into the real folder: " + ", ".join(bad))
        print("OK: no linked files, no stray links")
        return
    if x.c == "init":
        os.makedirs(d, exist_ok=True)
        if os.path.exists(os.path.join(d, "state.json")):
            die("this folder already has a night, resume it")
        h, m = map(int, x.stop.split(":"))
        n = datetime.datetime.now()
        t = n.replace(hour=h, minute=m, second=0, microsecond=0)
        t += datetime.timedelta(days=1) if t <= n else datetime.timedelta(0)
        save(d, {"startedAt": time.time(), "stopAt": t.timestamp(), "capM": x.cap, "beats": {b: {} for b in x.beats.split(",")},
                 "questions": {}, "watch": {}, "finished": False})
        return
    lock = open(os.path.join(d, ".lock"), "w")
    fcntl.flock(lock, fcntl.LOCK_EX)
    s = load(d)
    if x.c == "set":
        if x.beat not in s["beats"]:
            die(f"no beat {x.beat}")
        if x.step not in STEPS or x.state not in STATES:
            die(f"step is one of {STEPS}, state one of {STATES}")
        b = s["beats"][x.beat]
        if x.state == "pass":
            if not x.file or not os.path.exists(x.file):
                die("a pass needs --file, the frame sheet or the transcript that was checked")
            if x.step == "look" and fake(b):
                die("a stand-in or placeholder shot can't pass, it stays listed as not real")
        if x.state in ("failed", "standin", "placeholder") and not x.why:
            die(f"{x.state} needs --why")
        was = b.get(x.step, {})
        b[x.step] = {"state": x.state, "at": time.time(), "file": x.file, "why": x.why,
                     "tries": was.get("tries", 0) + (x.state == "failed")}
        save(d, s)
        log(d, "log.md", f"beat {x.beat} {x.step} {x.state} {x.why}")
    elif x.c == "ask":
        s["questions"][x.id] = x.question
        save(d, s)
    elif x.c == "pick":
        if x.id:
            s["questions"].pop(x.id, None)
        save(d, s)
        log(d, "picks.md", f"{x.question} -> {x.answer}. Why: {x.why}. Undo: {x.undo}")
    elif x.c == "watch":
        s["watch"][x.name] = {"file": x.file, "max": x.max_min, "at": time.time()}
        save(d, s, False)
    elif x.c == "unwatch":
        s["watch"].pop(x.name, None)
        save(d, s, False)
    elif x.c == "skip":
        save(d, s)
        log(d, "left-for-owner.md", f"{x.what}. Why: {x.why}")
    elif x.c == "finish":
        s["finished"] = True
        save(d, s)
    elif x.c == "tick":
        out, code = tick(d, s)
        log(d, "ticks.md", "; ".join(out))
        print("\n".join(out))
        sys.exit(code)
    elif x.c == "status":
        for k, b in s["beats"].items():
            print(k.ljust(5), "NOT REAL " if fake(b) else "         ", " ".join(f"{st}:{b[st]['state'] if st in b else '-'}" for st in STEPS))


main()
