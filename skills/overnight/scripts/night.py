"""Night state: every beat's steps, picks, questions, watched files. One file on disk, so any session can go on from it.

night.py init DIR --beats 1,2,17b --stop 07:00 --cap 40      cap = million token units for the night
night.py set DIR BEAT STEP STATE [--file F] [--why W]        steps: voice shot look sync; states: doing done failed standin placeholder pass fail
night.py ask DIR ID QUESTION / pick DIR QUESTION ANSWER --why W --undo U [--id ID]
night.py watch DIR NAME FILE [--max-min 20] / unwatch DIR NAME
night.py skip DIR WHAT --why W                               something that can't be undone, left for the owner
night.py tick DIR                                            what is stuck; exit 2 when nothing moves
night.py status DIR / finish DIR
night.py todo DIR                                            per order step: SKIP <step> <why> (already built and current),
                                                             DO <step> <what is missing> or UNKNOWN <step> <why>
night.py final-renders DIR                                   start the final-quality focus and motion renders in the background
                                                             (taskpolicy utility), marker final-renders.json, exit code final-renders.exit
night.py copy SRC DEST [--link FOLDER ...]                   the night's working copy of a video folder: plain files are copied,
                                                             only the folders named by --link (read only for the night) are linked
night.py guard DEST                                          fails when the copy has a linked file or a link that was not asked for
"""
import argparse, datetime, fcntl, json, os, re, shlex, shutil, subprocess, sys, time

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


PREVIEW_STALE_MIN = 20


def preview_stale_min(d):
    """Minutes cut.json changed after the newest focused preview, when that is over PREVIEW_STALE_MIN; else None."""
    cut = os.path.join(d, "video", "cut.json")
    pdir = os.environ.get("YT_NIGHT_PREVIEW_DIR") or os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(d))), "preview")
    if not os.path.exists(cut) or not os.path.isdir(pdir):
        return None
    previews = [os.path.join(pdir, f) for f in os.listdir(pdir) if f.endswith("-focus.mp4")]
    if not previews:
        return None
    gap = (os.path.getmtime(cut) - max(os.path.getmtime(f) for f in previews)) / 60
    return gap if gap > PREVIEW_STALE_MIN else None


def tick(d, s):
    now, out = time.time(), []
    if s.get("finished"):
        return ["FINISHED: nothing to do, delete the 10-minute check"], 0
    if now > s["stopAt"]:
        out.append("STOP: past the stop time. Build what is there, write the report, run finish")
    stale = preview_stale_min(d)
    if stale is not None:
        out.append(f"PREVIEW STALE {stale:.0f}: cut.json changed {stale:.0f} min after the newest focused preview. Run yt cut preview --focus --for-review now, before anything else")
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


def yt(video, *args):
    """One yt command run in the night's video folder: (exit code, output). Code None when it can't run or hangs."""
    exe = os.environ.get("YT_BIN") or shutil.which("yt") or os.path.expanduser("~/Desktop/web/youtube/video-editing/bin/yt")
    try:
        r = subprocess.run([exe, *args], cwd=video, capture_output=True, text=True, timeout=180)
    except (OSError, subprocess.TimeoutExpired) as e:
        return None, str(e)
    return r.returncode, (r.stdout + r.stderr).strip()


def first(text):
    lines = [x.strip() for x in text.splitlines() if x.strip()]
    return lines[0] if lines else "no output"


def todo(d):
    """Which order steps already have current output. Uses yt's own dry runs, nothing is rebuilt here."""
    video = os.path.join(d, "video")
    if not os.path.isdir(video):
        die(f"no video folder in {d}")
    out = []
    # voice: nothing left for the clone to read (a pick or a changed line shows up as a line to make)
    code, text = yt(video, "voice", "clone", "apply", "--dry-run")
    m = re.search(r"(\d+) lines? to make", text)
    if code != 0 or not m:
        out.append(f"UNKNOWN voice {first(text)}")
    elif int(m.group(1)) == 0:
        out.append("SKIP voice every line is read by the clone and current (dry run: 0 lines to make)")
    else:
        out.append(f"DO voice {m.group(1)} lines still to read or stale")
    # music: picks exist, every cue is on its beats
    code, text = yt(video, "audio", "music", "follow")
    code2, text2 = yt(video, "audio", "music", "apply")
    if code is None or code2 is None:
        out.append(f"UNKNOWN music {first(text if code is None else text2)}")
    elif code != 0 or "on its beats" not in text:
        out.append(f"DO music {first(text)}")
    elif code2 != 0:
        out.append(f"DO music {first(text2)}")
    else:
        out.append("SKIP music picks exist and every cue is on its beats")
    # effects: picks exist and still match the cut (apply refuses a retimed cut or a gone beat)
    code, text = yt(video, "audio", "sfx", "apply")
    if code is None:
        out.append(f"UNKNOWN effects {first(text)}")
    elif code != 0:
        out.append(f"DO effects {first(text)}")
    else:
        out.append("SKIP effects picks exist and still match the cut")
    # renders: a current draft per motion shot can't be told cheaply
    try:
        with open(os.path.join(video, "motion.json")) as f:
            shots = len(json.load(f).get("shots", []))
    except (OSError, ValueError):
        shots = None
    if shots == 0:
        out.append("SKIP renders no motion shots")
    elif shots is None:
        out.append("UNKNOWN renders no readable motion.json")
    else:
        out.append(f"UNKNOWN renders {shots} motion shots, run yt motion check to see which drafts are stale")
    out.append(final_renders(d))
    return out


FINAL_IDLE_MIN = 15  # the cut counts as finished after this many minutes with no change (or once a storyboard exists)


def storyboard_made(video):
    """True when the video has a storyboard sheet or an approval record."""
    for root, _, files in os.walk(video):
        if os.path.basename(root) == "storyboard" and any(f == "approvals.jsonl" or f.endswith("-storyboard.json") for f in files):
            return True
    return False


def final_renders(d):
    """One todo line for the final-quality renders. They don't wait for the final build: a gate stop must not leave them undone."""
    video = os.path.join(d, "video")
    cut = os.path.join(video, "cut.json")
    if not os.path.exists(cut):
        return "UNKNOWN final-renders no cut.json in the night's video folder"
    mt = os.path.getmtime(cut)
    try:
        with open(os.path.join(d, "final-renders.json")) as f:
            m = json.load(f)
    except (OSError, ValueError):
        m = {}
    if m.get("cutMtime") == mt:
        exit_file = os.path.join(d, "final-renders.exit")
        if os.path.exists(exit_file):
            with open(exit_file) as f:
                if f.read().strip() == "0":
                    return "SKIP final-renders final focus and motion renders are made and current for this cut"
            return "DO final-renders the last run failed, see final-renders.log; run night final-renders again"
        try:
            os.kill(m.get("pid", 0), 0)
            return "SKIP final-renders running in the background, see final-renders.log"
        except (OSError, TypeError):
            return "DO final-renders the background run died, run night final-renders again"
    idle = (time.time() - mt) / 60
    if idle < FINAL_IDLE_MIN and not storyboard_made(video):
        return f"SKIP final-renders cut still changing (changed {idle:.0f} min ago, no storyboard yet), try again after {FINAL_IDLE_MIN} min of quiet"
    return "DO final-renders final focus and motion renders are missing or older than the cut: run night final-renders (background, does not wait for the final build or its gates)"


def start_final_renders(d):
    video = os.path.join(d, "video")
    cut = os.path.join(video, "cut.json")
    if not os.path.exists(cut):
        die(f"no cut.json in {video}")
    exe = os.environ.get("YT_BIN") or shutil.which("yt") or os.path.expanduser("~/Desktop/web/youtube/video-editing/bin/yt")
    motion = os.path.join(video, "motion.json")
    try:
        with open(motion) as f:
            shots = len(json.load(f).get("shots", []))
    except (OSError, ValueError):
        shots = 0
    q = shlex.quote
    steps = [f"{q(exe)} cut focus {q(cut)} --final"]
    if shots:
        steps.append(f"{q(exe)} motion render {q(motion)} --final")
    exit_file = os.path.join(d, "final-renders.exit")
    if os.path.exists(exit_file):
        os.remove(exit_file)
    tp = "taskpolicy -c utility " if shutil.which("taskpolicy") else ""
    script = "; ".join(f"{tp}{c} || {{ echo $? > {q(exit_file)}; exit 1; }}" for c in steps) + f"; echo 0 > {q(exit_file)}"
    log = open(os.path.join(d, "final-renders.log"), "ab")
    p = subprocess.Popen(["sh", "-c", script], cwd=video, stdout=log, stderr=log, stdin=subprocess.DEVNULL, start_new_session=True)
    with open(os.path.join(d, "final-renders.json"), "w") as f:
        json.dump({"cutMtime": os.path.getmtime(cut), "pid": p.pid, "startedAt": time.time(), "steps": steps}, f)
    print(f"final renders started in the background (pid {p.pid}): {len(steps)} step(s), log {os.path.join(d, 'final-renders.log')}")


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
    cmd("tick"); cmd("todo"); cmd("final-renders"); cmd("status"); cmd("finish"); cmd("guard")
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
    if x.c == "final-renders":
        start_final_renders(d)
        return
    if x.c == "todo":
        print("\n".join(todo(d)))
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
