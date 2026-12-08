# Splits raw extraction by concept and gives each concept its November clusters (audit entries and creator-rules lines).
# Usage: python3 -I split.py   (run from the worktree root). Writes research/by-concept/<concept>.{jsonl,audit.md}
import json, os, re, glob
R = 'workspace/features/rules-bank/research'
CONCEPTS = ['ideas','formats-series','titles','thumbnails','hooks','stakes-escalation','story-structure','pacing-retention','voice-script','editing','sound-music','style-brand','shorts','after-upload']
PREFIX = {  # audit topic prefix -> concepts that see the cluster (each must claim or leave it)
 'idea':['ideas'], 'series':['formats-series'], 'title':['titles'], 'thumbnail':['thumbnails'], 'hook':['hooks'],
 'script':['story-structure','stakes-escalation','voice-script'], 'pacing':['pacing-retention','editing','sound-music'],
 'retention':['pacing-retention','story-structure'], 'shorts':['shorts'], 'channel':['style-brand','after-upload','ideas'],
 'analytics':['after-upload'], 'algorithm':['after-upload'], 'tail':['after-upload'],
}
out = f'{R}/by-concept'; os.makedirs(out, exist_ok=True)
rows = {c: [] for c in CONCEPTS}
for f in sorted(glob.glob(f'{R}/raw/*.jsonl')):
    for l in open(f):
        l = l.strip()
        if l: rows[json.loads(l)['concept']].append(l)
audit = open('workspace/features/learning-material/rules/audit.md').read()
entries = re.split(r'\n(?=R\d+ \()', audit.split('## 1. Every cluster', 1)[1])
cr = open('skills/story-principles/creator-rules.md').read().split('\n')
seen = {c: [] for c in CONCEPTS}
for e in entries:
    m = re.match(r'R(\d+) \(([a-z /-]+):', e.strip())
    if not m: continue
    rid = 'R' + m[1]
    lines = [l for l in cr if re.match(rf'^- {rid} \(', l)]
    block = e.strip().split('\n## ')[0] + ('\n- In creator-rules.md today: ' + ' | '.join(lines) if lines else '\n- Not in creator-rules.md today.')
    for c in PREFIX[m[2].strip()]: seen[c].append(block)
for c in CONCEPTS:
    open(f'{out}/{c}.jsonl', 'w').write('\n'.join(rows[c]) + '\n')
    open(f'{out}/{c}.audit.md', 'w').write(f'# November clusters offered to {c}\n\n' + '\n\n'.join(seen[c]) + '\n')
    print(c, len(rows[c]), 'raw lines,', len(seen[c]), 'clusters')
