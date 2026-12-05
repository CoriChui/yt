# the eye white of every key (closed outline, design px) and its pupil, for shots whose eye changes shape (a lid going up).
#   python3 trace_eyes.py <shot.trace.json>  -> <out>/eyes.json { key: { eye: [[x, y]...], pupil: [x, y, r] } }
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from trace_shot import Shot
from trace_body import boundary
sh = Shot(sys.argv[1]); body = json.load(open(os.path.join(sh.out, 'body.json'))); out = {}
for k in sh.keys:
    K = sh.body_masks(k); out[k] = {'eye': boundary(K['eyew'], 2), 'pupil': body['pupils'].get(k)}
json.dump(out, open(os.path.join(sh.out, 'eyes.json'), 'w')); print({k: (len(v['eye']), v['pupil']) for k, v in out.items()})
