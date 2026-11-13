// Real deletes of raw footage the guard let through, from the review on 2026-11-13:
// xargs fed from raw, eval, inline python/node/perl/ruby, a script written from a
// heredoc and then run, and shell text fed through a here-string or a pipe.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decidePreBash } from '../lib/decide.mjs'
import { loadConfig } from '../../tools/core/lib/project.mjs'

const { config: defaults } = loadConfig(null)
const root = '/v/my-video'
const ctx = (cwd = root) => ({ kind: 'video', root, cwd, config: { ...defaults, slug: 'my-video' }, configErrors: [], recording: false })
const inCasts = () => ctx(`${root}/casts`)
const deny = (cmd, c = ctx()) => assert.equal(decidePreBash(cmd, c, { diff: '' }).decision, 'deny', cmd)
const allow = (cmd, c = ctx()) => assert.equal(decidePreBash(cmd, c, { diff: '' }).decision, 'allow', cmd)

test('xargs that deletes or moves what an earlier stage listed from raw is denied', () => {
  for (const cmd of ['find casts -print0 | xargs -0 rm', 'ls casts/*.cast | xargs rm', 'find raw -name "*.mp4" | xargs -I{} mv {} /tmp/',
    'find casts | xargs shred', 'ls voice/*.wav | xargs truncate -s 0', 'find casts | sort | xargs unlink', 'find . -name "*.cast" | xargs rm',
    'find casts |& xargs sudo rm -f']) deny(cmd)
  // the same shape on a folder that holds no raw stays allowed
  for (const cmd of ['find build | xargs rm', 'find build -print0 | xargs -0 rm -f', 'ls *.txt | xargs rm', 'find casts | xargs wc -l',
    'ls casts | xargs -n1 echo']) allow(cmd)
})

test('xargs that deletes, run from inside a raw folder, is denied whatever feeds it', () => {
  for (const cmd of ['xargs rm < list.txt', 'xargs -a list.txt rm', 'cat /tmp/list | xargs rm -f', 'find /tmp/x | xargs mv -t /tmp/y',
    'printf "%s\\n" a b | xargs unlink']) deny(cmd, inCasts())
  allow('ls | xargs wc -l', inCasts())
  allow('xargs rm < /tmp/list.txt')
})

test('eval runs its text: a literal is read as shell, an unreadable one is denied inside raw', () => {
  for (const cmd of ['eval "rm casts/a.cast"', "eval 'rm -rf raw'", 'eval rm casts/a.cast', 'X=casts/a.cast; eval "rm $X"',
    'eval "$(cat <<EOF\nrm casts/a.cast\nEOF\n)"', 'eval "$(echo rm casts/a.cast)"', 'eval "cd casts && rm a.cast"']) deny(cmd)
  deny('eval "rm a.cast"', inCasts())
  deny('eval "$X"', inCasts())
  deny('eval "$(some-tool env)"', inCasts())
  allow('eval "$(fnm env)"')
  allow('eval "$X"')
  allow('eval "echo hi"', inCasts())
  allow('eval "rm -rf /tmp/x"')
})

test('python, node, perl and ruby code that deletes or writes a raw path is denied', () => {
  for (const cmd of [
    `python3 -c "import os; os.remove('casts/a.cast')"`,
    'python3 - <<EOF\nimport os; os.remove("casts/a.cast")\nEOF',
    "python3 - <<'PY'\nimport shutil\nshutil.rmtree('raw')\nPY",
    `python -c "import shutil; shutil.move('casts/a.cast', '/tmp/a')"`,
    `python3 -c "open('casts/a.cast', 'w').write('')"`,
    `python3 -c "open('casts/a.cast', mode='a').write('x')"`,
    `python3 -c "from pathlib import Path; Path('casts/a.cast').unlink()"`,
    `python3 -c "from pathlib import Path; Path('voice/take.wav').write_text('')"`,
    `python3 -c "import os; os.unlink('${root}/raw/a.mp4')"`,
    "python3 - <<EOF\nimport glob, os\nfor f in glob.glob('casts/*.cast'):\n    os.remove(f)\nEOF",
    `node -e "require('fs').rmSync('casts', {recursive: true})"`,
    `node -e "fs.unlinkSync('casts/a.cast')"`,
    `node -e "require('fs').writeFileSync('raw/a.mp4', '')"`,
    "node <<'EOF'\nconst fs = require('fs')\nfs.rm(`casts/a.cast`, () => {})\nEOF",
    `perl -e 'unlink "casts/a.cast"'`,
    `perl -e 'unlink glob("casts/*")'`,
    `ruby -e 'File.unlink("casts/a.cast")'`,
    'cat <<EOF | python3\nimport os; os.remove("casts/a.cast")\nEOF',
    `echo "import os; os.remove('casts/a.cast')" | python3`,
    `python3 <<< "import os; os.remove('casts/a.cast')"`,
  ]) deny(cmd)
})

test('inside a raw folder, code that deletes or writes a relative or unreadable path is denied', () => {
  for (const cmd of [
    `python3 -c "import os; os.remove('a.cast')"`,
    `python3 -c "open('a.cast', 'w').write('')"`,
    `python3 -c "import os; [os.remove(f) for f in os.listdir('.')]"`,
    `python3 -c "import shutil; shutil.rmtree('.')"`,
    `node -e "require('fs').unlinkSync('a.cast')"`,
    `perl -e 'unlink "a.cast"'`,
    `ruby -e 'File.unlink("a.cast")'`,
  ]) deny(cmd, inCasts())
})

test('reading raw from code stays allowed, and so does writing outside raw', () => {
  for (const cmd of [
    `python3 -c "print(open('a.cast').read()[:100])"`,
    "python3 - <<'EOF'\nimport re\nprint(re.sub(r'\\x1b[=>()]', '', open('a.cast').read()))\nEOF",
    "python3 - <<EOF\nx = 1\nprint(1 if x >=0 else 2)\nEOF",
    `python3 -c "print(1 if 2 > 1 else 0)"`,
    `python3 -c "open('/tmp/out.txt', 'w').write(open('a.cast').read())"`,
    `python3 -c "out = '/tmp/o.json'; open(out, 'w').write(open('a.cast').read())"`,
    `node -e "console.log(require('fs').readFileSync('a.cast', 'utf8').length)"`,
    `node -e "require('fs').writeFileSync('/tmp/n.txt', require('fs').readFileSync('a.cast'))"`,
  ]) allow(cmd, inCasts())
  for (const cmd of [
    `python3 -c "print(open('casts/a.cast').read())"`,
    `python3 -c "open('notes.txt', 'w').write(open('casts/a.cast').read())"`,
    `python3 -c "import os; os.remove('build/a.png')"`,
    `node -e "require('fs').rmSync('build', {recursive: true, force: true})"`,
    `perl -e 'unlink "build/x"'`,
    `perl -ne 'print if /x/' casts/a.cast`,
  ]) allow(cmd)
})

test('a script this command wrote from a heredoc is read as shell when a shell runs it', () => {
  for (const cmd of ['cat > /tmp/x.sh <<EOF\nrm casts/a.cast\nEOF\nbash /tmp/x.sh', "cat > /tmp/x.sh <<'EOF'\nrm -rf raw\nEOF\nsh /tmp/x.sh",
    'cat >/tmp/x.sh <<EOF\nrm casts/a.cast\nEOF\nchmod +x /tmp/x.sh && zsh /tmp/x.sh', 'S=/tmp/x.sh; cat > $S <<EOF\nrm casts/a.cast\nEOF\nbash "$S"',
    'tee /tmp/x.sh <<EOF\nrm casts/a.cast\nEOF\nbash /tmp/x.sh', 'cat > /tmp/x.sh <<EOF\nrm casts/a.cast\nEOF\nsource /tmp/x.sh',
    'cat > /tmp/x.py <<EOF\nimport os; os.remove("casts/a.cast")\nEOF\npython3 /tmp/x.py']) deny(cmd)
  allow('cat > /tmp/x.sh <<EOF\nrm -rf /tmp/y\nEOF\nbash /tmp/x.sh')
  allow('cat > /tmp/x.sh <<EOF\nrm casts/a.cast\nEOF\ncat /tmp/x.sh')
})

test('shell text in a here-string or piped from echo or printf is read when a shell runs it', () => {
  for (const cmd of ['bash <<< "rm casts/a.cast"', 'sh <<<"rm -rf raw"', 'echo "rm casts/a.cast" | bash', "printf 'rm casts/a.cast\\n' | sh",
    "printf 'rm %s\\n' casts/a.cast | bash", 'echo rm casts/a.cast | sudo bash -s']) deny(cmd)
  allow('echo "rm casts/a.cast" | cat')
  allow('grep x <<< "rm casts/a.cast"')
  allow('bash <<< "echo hi"')
})

test('normal work stays allowed', () => {
  allow('npm test', inCasts())
  allow('rm -rf /tmp/x')
  allow('xargs rm < list.txt')
})

// Every case the review found denied before this change stays denied, and the read-only ones stay allowed.
test('review probe cases keep their verdicts', () => {
  const denyRoot = [
    "rm \"casts/a b.cast\"", "rm 'raw/a.mp4'", "rm -f \"$PWD/casts/a.cast\"", "find casts -name \"*.cast\" -delete", "find . -delete",
    "find raw -type f -exec rm {} +", "rsync -a --delete /tmp/empty/ casts/", "rsync -a /tmp/x casts/", "rsync -a --remove-source-files casts/ /tmp/b/",
    "truncate -s 0 casts/a.cast", "truncate -s0 casts/a.cast", "dd if=/dev/zero of=casts/a.cast bs=1 count=1", "echo x >| casts/a.cast",
    "echo x >>casts/a.cast", "echo x 2>casts/err.log", "mv /tmp/x casts/a.cast", "mv casts/a.cast /tmp/", "mv -t casts /tmp/x",
    "ln -sf /tmp/x casts/a.cast", "cp /tmp/x raw/a.mp4", "(cd casts && rm a.cast)", "(rm casts/a.cast)", "{ rm casts/a.cast; }",
    "echo $(rm casts/a.cast)", "echo `rm casts/a.cast`", "bash -c \"rm casts/a.cast\"", "sh -c 'rm \"$0\"' casts/a.cast", "rm casts/$X",
    "rm -rf \"casts/${NAME}\"", "rm -rf raw/$1", "for f in $(ls casts); do rm casts/$f; done", "ls casts | while read f; do rm \"casts/$f\"; done",
    "find casts -name x | while read f; do rm \"$f\"; done", "rm -rf $(pwd)/casts", "X=casts/a.cast; (X=/tmp/b); rm $X",
    "cat <<EOF | bash\nrm casts/a.cast\nEOF", "cat <<EOF | sh\nrm casts/a.cast\nEOF", "cat <<EOF\n$(rm -rf casts)\nEOF",
    "cat <<EOF\n`rm casts/a.cast`\nEOF", "bash -s <<EOF\nrm casts/a.cast\nEOF", "sudo bash <<EOF\nrm casts/a.cast\nEOF",
    "bash <<-EOF\n\trm casts/a.cast\n\tEOF", "source /dev/stdin <<EOF\nrm casts/a.cast\nEOF", "cat > casts/a.cast <<EOF\nx\nEOF",
    "n=$((x << y))\nrm casts/a.cast", "echo ok #\nrm casts/a.cast", "echo a#b > casts/a.cast", "D=\"$PWD/casts\"; rm -rf \"$D\"",
    "D=$(pwd)/casts; rm -rf $D", "rm -rf casts/\"$f\"", "rm -rf \"${OUT:-casts}\"", "set -- casts/a.cast; rm \"$1\"",
    "case x in x) rm casts/a.cast;; esac", "! rm casts/a.cast", "time rm casts/a.cast", "git rm casts/a.cast", "git checkout -- casts/a.cast",
    "echo \"#\" > casts/a.cast", "echo '#'; rm casts/a.cast", "x=1 # comment\nrm casts/a.cast", "cat <<EOF >casts/a.cast\nEOF",
    "cat <<EOF; rm casts/a.cast\nbody\nEOF", "cat <<A <<B\na\nA\nb\nB\nrm casts/a.cast", "tee casts/a.cast <<EOF\nx\nEOF",
  ]
  const denyCasts = [
    "rm \"$X\"", "rm $X", "rm ./$X", "rm -rf ${X}/..", "rm -rf ../$X", "rm -rf \"$(pwd)\"", "rm -rf `pwd`", "rm -rf \"$(pwd)\"/*", "rm -rf $(pwd)",
    "D=$(pwd); rm -rf \"$D\"", "rm -rf \"$(dirname a.cast)\"", "rm -f \"$(ls | head -1)\"", "rm -rf \"$PWD\"", "rm -f \"$1\"", "rm -rf ${OUT:-.}",
    "mv \"$X\" /tmp/", "echo > \"$F\"", "cat <<EOF > \"$OUT\"\nx\nEOF", "f=a.cast\nrm \"$f\"", "export f=a.cast && rm \"$f\"",
    "declare -r f=a.cast; rm $f", "local f=x; f+=.cast; rm $f", "read -r f <<< \"a.cast\"; rm \"$f\"", "for f in *.cast; do rm \"$f\"; done",
    "for f in \"$@\"; do rm \"$f\"; done", "while true; do rm a.cast; done", "if [ -f a ]; then :; else rm a.cast; fi", "git clean -fdx",
  ]
  const allowRoot = ["cat <<'EOF'\n$(rm -rf casts)\nEOF", "cat <<\"EOF\"\n$(rm casts/a.cast)\nEOF"]
  const allowCasts = [
    "S=/tmp/x.py; printf x > $S; python3 $S", "cat a.cast | head", "grep -c x a.cast", "awk '$1 > 3' a.cast", "jq '.[] | select(.x > 2)' a.cast",
    "echo x > /tmp/out.txt", "ffprobe a.cast 2>/dev/null", "rm -rf \"$HOME/x\"", "cat a.cast >> /tmp/x # it's > casts/b",
  ]
  denyRoot.forEach(c => deny(c))
  denyCasts.forEach(c => deny(c, inCasts()))
  allowRoot.forEach(c => allow(c))
  allowCasts.forEach(c => allow(c, inCasts()))
})

// Fix round 1 (review of 2026-11-13): variants that still leaked, and normal cast analysis that was blocked.
test('xargs running a shell, an interpreter or any changing verb on names from raw is denied', () => {
  for (const cmd of [`find casts | xargs sh -c 'rm {}'`, `find casts | xargs -I{} sh -c 'rm {}'`, `find casts -print0 | xargs -0 bash -c 'rm "$@"' _`,
    `find casts | xargs python3 -c "import os, sys; os.remove(sys.argv[1])"`, 'find casts | xargs cp /tmp/x', 'find casts | xargs -I{} cp /tmp/x {}',
    'find casts | xargs sed -i "" s/a/b/', "find casts | xargs perl -pi -e 's/a/b/'", 'find casts | xargs git rm', 'find casts | xargs ln -sf /tmp/x',
    'find casts | xargs tee', 'find casts | xargs truncate -s 0']) deny(cmd)
  for (const cmd of ['find build | xargs rm', 'git diff --name-only | xargs rm', 'find casts | xargs wc -l', 'find casts | xargs grep -l x',
    'find casts | xargs -I{} cp {} /tmp/', 'find casts | xargs cp -t /tmp/x', 'find casts | xargs ffprobe']) allow(cmd)
})

test('code attached to its flag is read: -c"..." and -e\'...\'', () => {
  for (const cmd of [`python3 -c"import os; os.remove('casts/a.cast')"`, `perl -e'unlink "casts/a.cast"'`, `ruby -e'File.unlink("casts/a.cast")'`,
    `node -e'require("fs").rmSync("casts", {recursive: true})'`, `node --eval='require("fs").unlinkSync("casts/a.cast")'`, `perl -ne'unlink "casts/a.cast"'`]) deny(cmd)
  allow(`python3 -c"print(open('casts/a.cast').read())"`)
})

test('runners and other runtimes: uv run, poetry run, bun -e, deno eval', () => {
  for (const cmd of [`uv run python -c "import os; os.remove('casts/a.cast')"`, `uv run --with rich python3 -c "import shutil; shutil.rmtree('raw')"`,
    `poetry run python -c "import os; os.remove('casts/a.cast')"`, `bun -e "require('fs').rmSync('casts', {recursive: true})"`,
    `deno eval "Deno.removeSync('casts/a.cast')"`]) deny(cmd)
  allow(`uv run python -c "print(open('casts/a.cast').read())"`)
})

test('a shell-out from inline code is read as shell', () => {
  for (const cmd of [`python3 -c "import os; os.system('rm casts/a.cast')"`, `python3 -c "import subprocess; subprocess.run(['rm', '-rf', 'raw'])"`,
    `python3 -c "import subprocess; subprocess.check_call('rm casts/a.cast', shell=True)"`, `node -e "require('child_process').execSync('rm -rf casts')"`,
    `node -e "require('child_process').spawnSync('rm', ['casts/a.cast'])"`, `perl -e 'system("rm casts/a.cast")'`, 'perl -e \'`rm casts/a.cast`\'',
    `ruby -e 'system("rm", "casts/a.cast")'`]) deny(cmd)
  allow(`python3 -c "import subprocess; subprocess.run(['ffprobe', 'casts/a.cast'])"`)
  allow(`node -e "require('child_process').execSync('ls casts')"`)
})

test('normal cast analysis from the video root is allowed: raw read or copied from, written elsewhere', () => {
  for (const cmd of [
    `python3 -c "import os, shutil; shutil.copy('casts/a.cast', os.environ['TMPDIR'])"`,
    `python3 -c "import os, subprocess; subprocess.run(['ffprobe','casts/a.cast'], stdout=open(os.devnull,'w'))"`,
    "python3 - out.json <<'EOF'\nimport json, sys\nout = sys.argv[1]\nlines = open('casts/a.cast').read().splitlines()\nwith open(out, 'w') as f:\n    json.dump(len(lines), f)\nEOF",
    `node -e "const fs = require('fs'), path = require('path'); const s = fs.readFileSync('casts/a.cast', 'utf8'); fs.writeFileSync(path.join(process.cwd(), 'build', 'n.txt'), String(s.length))"`,
    `python3 -c "open('/dev/null', 'w').write(open('casts/a.cast').read())"`,
  ]) allow(cmd)
  // a raw path that names files a write then gets is still a hit
  deny("python3 - <<EOF\nimport glob, os\nfor f in glob.glob('casts/*.cast'):\n    os.remove(f)\nEOF")
  deny(`python3 -c "import os; d = 'casts'; [os.remove(os.path.join(d, f)) for f in os.listdir(d)]"`)
})

test('inside raw, a call name that is only in a string, a regex or a comment does not deny', () => {
  for (const cmd of [`perl -ne 'print unless /unlink/' a.cast`, `python3 -c "print('os.remove(x)')"`, `node -e "console.log('fs.rmSync(x)')"`,
    "python3 - <<'EOF'\n# never os.remove(anything) here\nprint(open('a.cast').read())\nEOF", `ruby -ne 'puts $_ if /unlink\\(/' a.cast`,
    `python3 -c "import os; print(open(os.devnull, 'w'))"`]) allow(cmd, inCasts())
  deny(`perl -ne 'unlink if /x/' a.cast`, inCasts())
})

test('a script written in this command and fed to a shell on stdin is read', () => {
  deny('cat > /tmp/x.sh <<EOF\nrm casts/a.cast\nEOF\nbash < /tmp/x.sh')
  deny('cat > /tmp/x.sh <<EOF\nrm casts/a.cast\nEOF\ncat /tmp/x.sh | bash')
  allow('cat > /tmp/x.sh <<EOF\nrm casts/a.cast\nEOF\ncat /tmp/x.sh | wc -l')
})

test("eval -- and eval $'...' are read too", () => {
  deny('eval -- "rm casts/a.cast"')
  deny("eval $'rm casts/a.cast'")
  deny("eval $'cd casts\\nrm a.cast'")
  allow("eval $'echo hi'")
})

// Fix round 2 (review of 2026-11-13).
test('a shell-out whose changed argument is a variable is read like a write the guard cannot read', () => {
  for (const cmd of [
    "python3 - <<'EOF'\nimport glob, subprocess\nfor f in glob.glob('casts/*.cast'):\n    subprocess.run(['rm', f])\nEOF",
    `python3 -c "import subprocess; d = 'casts'; subprocess.run(['rm', '-rf', d])"`,
    `python3 -c "import subprocess; subprocess.run(['rm', name], cwd='casts')"`,
    "python3 - <<'EOF'\nimport glob, os\nfor f in glob.glob('casts/*'):\n    os.system('rm ' + f)\nEOF",
    "python3 - <<'EOF'\nimport os, subprocess\nfor f in os.listdir('raw'):\n    subprocess.run(['mv', os.path.join('raw', f), '/tmp/'])\nEOF",
  ]) deny(cmd)
  deny(`python3 -c "import subprocess; subprocess.run(['rm', name])"`, inCasts())
  deny(`node -e "require('child_process').execFileSync('rm', [process.argv[1]])"`, inCasts())
  for (const cmd of [
    "python3 - <<'EOF'\nimport glob, subprocess\nfor f in glob.glob('casts/*.cast'):\n    subprocess.run(['ffprobe', f])\nEOF",
    "python3 - <<'EOF'\nimport glob, subprocess\nfor f in glob.glob('casts/*.cast'):\n    subprocess.run(['cp', f, '/tmp/'])\nEOF",
    `python3 -c "import subprocess; subprocess.run(['git', 'status'], cwd='casts')"`,
    `python3 -c "import subprocess; subprocess.run(['rm', name])"`,
  ]) allow(cmd)
})

test('2000 write targets in 100 KB of code are decided in under a second', () => {
  const lines = []
  for (let i = 0, size = 0; lines.length < 2000 || size < 100000; i++) {
    lines.push(`open(n[${i}], 'w').write(open('casts/a${i}').read())`)
    size += lines.at(-1).length + 1
  }
  assert.ok(lines.length >= 2000, `${lines.length} targets`)
  const cmd = `python3 - <<'EOF'\nimport sys\nnames = sys.argv[1:]\n${lines.join('\n')}\nEOF`
  for (const c of [ctx(), inCasts()]) {
    const started = Date.now()
    decidePreBash(cmd, c, { diff: '' })
    assert.ok(Date.now() - started < 1000, `took ${Date.now() - started} ms`)
  }
})

test('code over 200 KB is not read: denied inside raw or when it names raw, allowed otherwise', () => {
  const big = '# filler\n'.repeat(25000)
  const r = decidePreBash(`python3 - <<'EOF'\n${big}print(open('casts/a.cast').read())\nEOF`, ctx(), { diff: '' })
  assert.equal(r.decision, 'deny')
  assert.match(r.reason, /over 200 KB/)
  deny(`python3 - <<'EOF'\n${big}print(1)\nEOF`, inCasts())
  allow(`python3 - <<'EOF'\n${big}print(1)\nEOF`)
})

test('aliased imports and nested exec or eval are read as the real calls', () => {
  for (const cmd of [
    `python3 -c "import subprocess as s; s.call('rm casts/a.cast', shell=True)"`,
    `python3 -c "from subprocess import run; run(['rm', 'casts/a.cast'])"`,
    `python3 -c "from subprocess import check_call as cc; cc(['rm', 'casts/a.cast'])"`,
    `python3 -c "import os as o; o.system('rm casts/a.cast')"`,
    `python3 -c "import os as o; o.remove('casts/a.cast')"`,
    `python3 -c "from os import remove; remove('casts/a.cast')"`,
    `python3 -c "from os import path, unlink as u; u('casts/a.cast')"`,
    `python3 -c "from shutil import rmtree as r; r('raw')"`,
    `python3 -c "import shutil as sh; sh.rmtree('raw')"`,
    `node -e "const {rmSync: r} = require('fs'); r('casts', {recursive: true})"`,
    `node -e "const {execSync: x} = require('child_process'); x('rm casts/a.cast')"`,
    `python3 -c "exec('import os; os.remove(\\"casts/a.cast\\")')"`,
    `python3 -c "eval(\\"__import__('os').system('rm casts/a.cast')\\")"`,
    `perl -e 'eval q{unlink "casts/a.cast"}'`,
    `perl -e 'eval "unlink q(casts/a.cast)"'`,
    `node -e "eval(\\"require('fs').rmSync('casts', {recursive: true})\\")"`,
  ]) deny(cmd)
  allow(`python3 -c "import os as o; print(o.listdir('casts'))"`)
  allow(`python3 -c "from subprocess import run; run(['ffprobe', 'casts/a.cast'])"`)
  allow(`python3 -c "exec('print(1)')"`, inCasts())
})

test('a temp folder path that climbs out with .. is not outside raw', () => {
  const climb = '/..'.repeat(30)
  deny(`python3 -c "import tempfile, shutil; shutil.rmtree(tempfile.gettempdir() + '${climb}${root}/casts')"`)
  deny(`python3 -c "import os; os.remove(os.environ['TMPDIR'] + '/../' + name)"`, inCasts())
  allow(`python3 -c "import os, tempfile; os.remove(tempfile.gettempdir() + '/x')"`, inCasts())
  allow(`node -e "require('fs').rmSync(require('os').tmpdir() + '/x', {recursive: true})"`, inCasts())
})

test('perl quote-like operators with # and bracket delimiters are not comments', () => {
  for (const cmd of [`perl -e 's#a#b#; unlink "casts/a.cast"'`, `perl -e 'qw#a b#; unlink "casts/a.cast"'`, `perl -e 'my @a = (1); print $#a; unlink "casts/a.cast"'`,
    `perl -e 'y#a#b#; unlink "casts/a.cast"'`, `perl -e 's{a}{b}; unlink "casts/a.cast"'`, `perl -e 'm#x#; unlink "casts/a.cast"'`, `perl -e 'qq#a#; unlink "casts/a.cast"'`]) deny(cmd)
  allow(`perl -ne 's#unlink#x#; print' a.cast`, inCasts())
  allow(`perl -ne 'print if m{unlink}' a.cast`, inCasts())
})

test('xargs feeding raw names to read-only sh -c, python -c or node -e is allowed; a change is still denied', () => {
  for (const cmd of [`find casts -name '*.cast' | xargs -I{} sh -c 'echo {}; head -3 {}'`, `ls casts/*.cast | xargs -n1 -I{} bash -c 'wc -c < {}'`,
    `find casts -name '*.cast' | xargs -I{} sh -c 'wc -l {}'`, `find casts | xargs sh -c 'wc -c "$@"' _`,
    `find casts -name '*.cast' | xargs -n1 python3 -c "import sys; print(open(sys.argv[1]).read()[:10])"`,
    `find casts -name '*.cast' | xargs node -e "for (const f of process.argv.slice(1)) console.log(f)"`, `find casts | xargs uv run python -c "print(1)"`]) allow(cmd)
  allow(`ls | xargs -n1 python3 -c "import sys; print(sys.argv[1])"`, inCasts())
  allow(`find . -name '*.cast' | xargs -I{} sh -c 'head -1 {}'`, inCasts())
  for (const cmd of [`find casts | xargs -I{} sh -c 'rm {}'`, `find casts | xargs -n1 sh -c 'rm "$0"'`, `find casts | xargs bash -c 'for f; do rm "$f"; done' _`,
    `find casts | xargs sh -c 'rm "$@"' _`, `find casts | xargs -I{} sh -c 'cat {} > {}.bak'`, `find casts | xargs -I{} sh -c 'echo {}; mv {} /tmp/'`,
    `find casts -print0 | xargs -0 python3 -c "import os,sys; [os.remove(f) for f in sys.argv[1:]]"`, `find casts | xargs python3 -c "import os, sys; os.remove(sys.argv[1])"`,
    `find casts | xargs python3 tool.py`, `find casts | xargs sh -c "$CMD"`, `find casts | xargs node -e "require('fs').unlinkSync(process.argv[1])"`]) deny(cmd)
  deny(`ls | xargs -I{} sh -c 'rm {}'`, inCasts())
})
