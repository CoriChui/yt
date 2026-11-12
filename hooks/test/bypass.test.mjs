// Ways an agent could get past the guards by accident, from the whole-branch review.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decidePreBash, decidePreWrite, addedLines, commitSpecs } from '../lib/decide.mjs'
import { loadConfig } from '../../tools/core/lib/project.mjs'
import { runtimeName } from '../../tools/core/lib/foundation.mjs'

const { config: defaults } = loadConfig(null)
const root = '/v/my-video'
function ctx(over = {}) {
  return { kind: 'video', root, cwd: root, config: { ...defaults, slug: 'my-video', title: 'My video', pitch: { id: 'abcdef12' } }, configErrors: [], recording: false, ...over }
}
const deny = (cmd, c = ctx()) => assert.equal(decidePreBash(cmd, c, { diff: '' }).decision, 'deny', cmd)
const allow = (cmd, c = ctx()) => assert.equal(decidePreBash(cmd, c, { diff: '' }).decision, 'allow', cmd)
const ask = (cmd, c = ctx()) => assert.equal(decidePreBash(cmd, c, { diff: '' }).decision, 'ask', cmd)

test('deleting a folder that holds raw is denied', () => {
  for (const cmd of ['rm -rf .', 'rm -rf /v/my-video', 'rm -rf ../my-video', 'rm -rf *', 'rm -r r*', 'rmdir raw', 'git clean -fdx', 'git clean -fdX .']) deny(cmd)
})

test('a glob that cannot match raw is allowed', () => {
  allow('rm *.txt')
  allow('rm -rf build/*')
  allow('git clean -fdx build')
})

test('raw folders match case-insensitively on macOS', { skip: process.platform !== 'darwin' }, () => {
  deny('rm RAW/a.mp4')
  deny('rm -rf Raw')
  deny('cd RAW && rm a.mp4')
  assert.equal(decidePreWrite('RAW/a.mp4', ctx()).decision, 'deny')
})

test('wrappers and absolute paths do not hide rm', () => {
  for (const cmd of ['/bin/rm raw/a', 'sudo rm raw/a', 'env rm raw/a', 'env FOO=1 rm raw/a', 'FOO=1 rm raw/a', 'command rm raw/a',
    'nice -n 5 rm raw/a', 'nohup rm raw/a', 'time rm raw/a', 'xargs rm raw/a', 'find . | xargs -0 rm -f raw/a']) deny(cmd)
})

test('sh -c and bash -c are read too', () => {
  deny('sh -c "rm raw/a"')
  deny("bash -lc 'cd raw && rm a'")
  deny('zsh -c "git clean -fdx"')
})

test('single & and subshells split commands', () => {
  deny('true & rm raw/a')
  deny('(cd raw && rm a)')
  deny('pushd raw && rm a')
})

test('other ways to overwrite or delete raw files are denied', () => {
  for (const cmd of ['echo x >| raw/a', 'echo x &> raw/a', 'cp x raw/a', 'cp -t raw x', 'tee raw/a', 'dd if=/dev/zero of=raw/a', 'ln -sf x raw/a',
    'rsync -a --delete empty/ raw/', 'sed -i "" s/a/b/ raw/a', 'find raw -delete', 'find . -name "*.mp4" -delete', 'find raw -exec rm {} +',
    'git rm -r raw', 'shred raw/a', 'truncate -s 0 raw/a']) deny(cmd)
})

test('reading raw stays allowed', () => {
  for (const cmd of ['ls raw', 'cp raw/a /tmp/a', 'ffprobe raw/a.mp4', 'find raw -name "*.mp4"', 'cat raw/a > notes.txt']) allow(cmd)
})

test('git push asks however git is called', () => {
  for (const cmd of ['git -C . push', 'git -c x=y push', 'git --no-pager push', 'env git push', 'command git push', '/usr/bin/git push',
    'GIT_TRACE=1 git push', 'true & git push', '(git push)', 'sh -c "git push"']) ask(cmd)
})

test('commit specs: -a, --all, -am and pathspecs read the working tree, -C and cd pick the folder', () => {
  assert.deepEqual(commitSpecs('git commit -m x', root), [{ dir: root, all: false, paths: [] }])
  assert.deepEqual(commitSpecs('git commit -am x', root), [{ dir: root, all: true, paths: [] }])
  assert.deepEqual(commitSpecs('git commit -a -m x', root), [{ dir: root, all: true, paths: [] }])
  assert.deepEqual(commitSpecs('git commit --all -m x', root), [{ dir: root, all: true, paths: [] }])
  assert.deepEqual(commitSpecs('git commit a.md -m x', root), [{ dir: root, all: false, paths: ['a.md'] }])
  assert.deepEqual(commitSpecs('git commit -m x -- a.md', root), [{ dir: root, all: false, paths: ['a.md'] }])
  assert.deepEqual(commitSpecs('git -C /other commit -m x', root), [{ dir: '/other', all: false, paths: [] }])
  assert.deepEqual(commitSpecs('cd /other && git commit -m x', root), [{ dir: '/other', all: false, paths: [] }])
  assert.deepEqual(commitSpecs('git --no-pager --git-dir=.git commit -m x', root), [{ dir: root, all: false, paths: [] }])
  assert.deepEqual(commitSpecs('env git commit -F msg.txt', root), [{ dir: root, all: false, paths: [] }])
  assert.deepEqual(commitSpecs('sh -c "git commit -m x"', root), [{ dir: root, all: false, paths: [] }])
  assert.deepEqual(commitSpecs('git status', root), [])
})

test('the commit check reads the diff for the spec the command implies', () => {
  const word = runtimeName()
  const seen = []
  const getDiff = spec => { seen.push(spec); return { diff: `+++ b/a.md\n@@ -0,0 +1 @@\n+by ${word}\n`, names: ['a.md'] } }
  assert.equal(decidePreBash('git commit -am x', ctx(), getDiff).decision, 'deny')
  assert.deepEqual(seen, [{ dir: root, all: true, paths: [] }])
})

test('a commit whose diff cannot be read is denied with the reason', () => {
  const r = decidePreBash('git commit -m x', ctx(), () => { throw new Error('ENOBUFS') })
  assert.equal(r.decision, 'deny')
  assert.match(r.reason, /ENOBUFS/)
})

test('a committed file name with the runtime word is denied', () => {
  const name = `${runtimeName().toUpperCase()}.md`
  const r = decidePreBash('git commit -m x', ctx(), { diff: '', names: [name] })
  assert.equal(r.decision, 'deny')
  assert.match(r.reason, new RegExp(name.replace('.', '\\.')))
})

test('em-dashes are caught in json, yaml and txt lines, not in code', () => {
  for (const file of ['video.json', 'a.yaml', 'b.yml', 'c.txt', 'd.md']) {
    const r = decidePreBash('git commit -m x', ctx(), { diff: `+++ b/${file}\n@@ -0,0 +1 @@\n+a — b\n` })
    assert.equal(r.decision, 'deny', file)
  }
  assert.equal(decidePreBash('git commit -m x', ctx(), { diff: '+++ b/a.mjs\n@@ -0,0 +1 @@\n+// a — b\n' }).decision, 'allow')
})

test('addedLines keeps an added line that starts with ++', () => {
  const diff = '+++ b/a.md\n@@ -0,0 +1,2 @@\n+++ looks like a header\n+second\n'
  assert.deepEqual(addedLines(diff).map(a => a.text), ['++ looks like a header', 'second'])
})

// False denies seen from inside <video>/casts/ (2026-11-13): script text and unset variables read as targets.
const inCasts = () => ctx({ cwd: `${root}/casts` })

test('a heredoc body is script text, not shell: its regex characters are not write targets', () => {
  allow(String.raw`python3 - <<EOF
x = 'a'
print(1 if x >=0 else 2)
EOF`, inCasts())
  allow(String.raw`python3 - <<'EOF'
import re, sys
# strip the cast's mode escapes, read only
for line in open('a.cast'):
    print(re.sub(r'\x1b[=>()]', '', line))
EOF`, inCasts())
  allow("cat <<-EOF | wc -l\n\tit's > here\n\tEOF", inCasts())
})

test('a variable the command set to a path outside raw is filled in, so writing there is allowed from inside casts', () => {
  allow("S=/tmp/x.py; printf 'print(1)' > $S; python3 $S", inCasts())
  allow('S=/tmp/x.py; printf x > $S; python3 $S', inCasts())
  allow('echo x > "$HOME/notes.txt"', inCasts())
  allow('T=$(mktemp); echo x > "$T"; rm -f "$T"', inCasts())
  deny('T=casts/a.cast; echo x > $T')
  deny('D=casts && rm -f "${D}/a.cast"')
  deny('export T=raw/a.mp4; tee $T < /dev/null')
})

// From the independent review (2026-11-13): $ words the guard can't read must not slip a delete through.
test('a $ part after a literal raw folder is read as a glob in that folder', () => {
  for (const cmd of ['rm casts/$X', 'rm -rf "casts/${NAME}"', 'rm -rf raw/$1', 'rm -rf casts/"$f"', 'for f in $(ls casts); do rm casts/$f; done',
    'ls casts | while read f; do rm "casts/$f"; done', 'rm -rf "${OUT:-casts}"']) deny(cmd)
  // the same shape outside raw stays allowed
  allow('rm -rf build/$X')
  allow('rm -f "$TMPFILE"')
})

test('$(pwd), `pwd` and $PWD are the folder the command runs in', () => {
  for (const cmd of ['rm -rf "$(pwd)"', 'rm -rf "$(pwd)"/*', 'rm -rf $(pwd)', 'rm -rf `pwd`', 'rm -rf "$PWD"', 'D=$(pwd); rm -rf "$D"']) deny(cmd, inCasts())
  for (const cmd of ['rm -rf $(pwd)/casts', 'D=$(pwd)/casts; rm -rf $D', 'D="$PWD/casts"; rm -rf "$D"', 'rm -f "$PWD/casts/a.cast"']) deny(cmd)
  allow('rm -rf "$(pwd)/build"')
})

test('inside a raw folder, a write target that starts with something unreadable is a hit; reading stays allowed', () => {
  for (const cmd of ['rm "$X"', 'rm $X', 'rm ./$X', 'rm -rf ${X}/..', 'rm -rf "$(dirname a.cast)"', 'rm -f "$(ls | head -1)"', 'rm -f "$1"',
    'rm -rf ${OUT:-.}', 'mv "$X" /tmp/', 'echo > "$F"', 'echo x > "$OUT"', 'echo x > ${OUT}/a', 'cat <<EOF > "$OUT"\nx\nEOF',
    'read -r f <<< a.cast; rm "$f"', 'for f in "$@"; do rm "$f"; done', 'for f in *.cast; do rm "$f"; done']) deny(cmd, inCasts())
  for (const cmd of ['cat "$X"', 'grep -c x "$F"', 'cp "$X" /tmp/x', 'ffprobe "$(ls | head -1)"', 'echo "$X" > /tmp/out.txt']) allow(cmd, inCasts())
})

test('a cd or an assignment inside ( ) ends with the subshell', () => {
  deny('(cd /tmp); rm casts/a.cast')
  deny('(cd /tmp) && rm casts/a.cast')
  deny('X=casts/a.cast; (X=/tmp/b); rm $X')
  deny('(cd casts && rm a.cast)')
  deny('case x in x) rm casts/a.cast;; esac')
})

test('scripts given their arguments: sh -c and set -- fill in $0 and $1', () => {
  deny('sh -c \'rm "$0"\' casts/a.cast')
  deny('set -- casts/a.cast; rm "$1"')
})

test('a here-document that a shell runs is read as shell; substitutions in an unquoted one run too', () => {
  for (const cmd of ['cat <<EOF | bash\nrm casts/a.cast\nEOF', 'cat <<EOF | sh\nrm casts/a.cast\nEOF', 'source /dev/stdin <<EOF\nrm casts/a.cast\nEOF',
    '. /dev/stdin <<EOF\nrm casts/a.cast\nEOF', "cat <<'EOF' | sudo bash\nrm casts/a.cast\nEOF", 'bash -s <<EOF\nrm casts/a.cast\nEOF',
    'cat <<EOF\n$(rm -rf casts)\nEOF', 'cat <<EOF\n`rm casts/a.cast`\nEOF', 'echo `rm casts/a.cast`', 'echo "$(rm casts/a.cast)"']) deny(cmd)
  // a quoted delimiter keeps the body as text, and a heredoc read by another tool is data
  allow("cat <<'EOF'\n$(rm -rf casts)\nEOF")
  allow('cat <<"EOF"\n$(rm casts/a.cast)\nEOF')
  allow('cat <<EOF | wc -l\nrm casts/a.cast\nEOF')
})

test('real writes into casts are still denied, around heredocs and comments too', () => {
  deny('echo x > a.cast', inCasts())
  deny('cat <<EOF > casts/a.cast\nx\nEOF')
  deny("python3 - <<'EOF'\nprint(1)\nEOF\nrm casts/a.cast")
  deny('bash <<EOF\nrm casts/a.cast\nEOF')
  deny("echo ok # it's fine\nrm casts/a.cast")
  deny('sed -i "" s/a/b/ a.cast', inCasts())
  // loops, keywords and a cd through a variable do not hide a delete either
  deny('for f in casts/*.cast; do rm "$f"; done')
  deny('if true; then rm casts/a.cast; fi')
  deny('D=casts; cd $D && rm a.cast')
  deny('n=$((1 << 2)); rm casts/a.cast')
  // a heredoc with no closing line is read as shell, so nothing hides behind it
  deny('cat <<EOF\nrm casts/a.cast')
})
