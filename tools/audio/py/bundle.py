# Unpacks a sound bundle (a zip, or a folder already unpacked) into a library folder, for yt audio sfx inbox <zip|folder>.
#   python3 bundle.py zip <bundle.zip> <dest folder>
#   python3 bundle.py dir <folder> <dest folder>
# Only sound files and PDFs (the licence) are taken; paths keep the bundle's folders. A zip entry without the UTF-8 flag is
# read as cp437 by python's zipfile; its bytes are decoded again as UTF-8 (how bundle makers write them), a byte that is not
# UTF-8 becomes "-", and every name is NFC. A file already in place at the same size is skipped; one there at another size
# is a conflict and is left alone. Prints JSON: { files: [{ rel, kind, done }], conflicts: [rel], unsafe: [name] }.
import json, os, shutil, sys, unicodedata, zipfile

AUDIO = ('.wav', '.mp3', '.ogg', '.flac', '.aif', '.aiff', '.m4a')


def fix_name(name, utf8_flag):
    """the entry's name as the bundle maker meant it"""
    if not utf8_flag:
        try:
            name = name.encode('cp437').decode('utf-8', errors='replace')
        except UnicodeEncodeError:
            pass
    return unicodedata.normalize('NFC', name).replace('�', '-')


def kind_of(rel):
    low = rel.lower(); base = os.path.basename(low)
    if base.startswith('._') or '__macosx/' in low or base == '.ds_store': return None
    if low.endswith(AUDIO): return 'audio'
    if low.endswith('.pdf'): return 'pdf'
    return None


def safe(rel):
    parts = rel.replace('\\', '/').split('/')
    return rel and not rel.startswith('/') and '..' not in parts and not (len(parts[0]) == 2 and parts[0][1] == ':')


def place(dest, rel, size, write):
    """writes one file unless it is there at the same size; returns 'done', 'skipped' or 'conflict'"""
    to = os.path.join(dest, rel)
    if os.path.exists(to):
        return 'skipped' if os.path.getsize(to) == size else 'conflict'
    os.makedirs(os.path.dirname(to), exist_ok=True)
    tmp = to + '.part'
    with open(tmp, 'wb') as out: write(out)
    os.replace(tmp, to)
    return 'done'


def from_zip(src, dest):
    files, conflicts, unsafe = [], [], []
    with zipfile.ZipFile(src) as z:
        for info in z.infolist():
            if info.is_dir(): continue
            rel = fix_name(info.filename, info.flag_bits & 0x800).strip('/')
            k = kind_of(rel)
            if not k: continue
            if not safe(rel): unsafe.append(rel); continue
            r = place(dest, rel, info.file_size, lambda out: shutil.copyfileobj(z.open(info), out, 1 << 20))
            if r == 'conflict': conflicts.append(rel); continue
            files.append({'rel': rel, 'kind': k, 'done': r == 'done'})
    return files, conflicts, unsafe


def from_dir(src, dest):
    files, conflicts = [], []
    for base, dirs, names in os.walk(src):
        dirs.sort()
        for n in sorted(names):
            full = os.path.join(base, n); rel = unicodedata.normalize('NFC', os.path.relpath(full, src)).replace(os.sep, '/')
            k = kind_of(rel)
            if not k: continue
            def write(out, full=full):
                with open(full, 'rb') as f: shutil.copyfileobj(f, out, 1 << 20)
            r = place(dest, rel, os.path.getsize(full), write)
            if r == 'conflict': conflicts.append(rel); continue
            files.append({'rel': rel, 'kind': k, 'done': r == 'done'})
    return files, conflicts, []


if __name__ == '__main__':
    mode, src, dest = sys.argv[1:4]
    files, conflicts, unsafe = (from_zip if mode == 'zip' else from_dir)(src, dest)
    print(json.dumps({'files': files, 'conflicts': conflicts, 'unsafe': unsafe}, ensure_ascii=False))
