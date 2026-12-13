# usage: verify_live.py <tool-result.json> <function> <baseline|patched>
# Compares every live file (name + exact bytes) with the package; prints version/ezbr; exit 1 on any drift.
import json, sys, hashlib, os
src, fn, kind = sys.argv[1:4]
raw = json.load(open(src)); meta = json.loads(raw[0]['text']) if isinstance(raw, list) else raw
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), kind, fn)
pkg = {os.path.relpath(os.path.join(d, f), root) for d, _, fs in os.walk(root) for f in fs}
live = {f['name']: f['content'].encode() for f in meta['files']}
bad = []
for name in sorted(pkg | set(live)):
    if name not in live: bad.append(f'missing live: {name}'); continue
    if name not in pkg: bad.append(f'extra live: {name}'); continue
    a = hashlib.sha256(live[name]).hexdigest(); b = hashlib.sha256(open(os.path.join(root, name), 'rb').read()).hexdigest()
    print(('OK   ' if a == b else 'DIFF ') + a[:16] + '  ' + name)
    if a != b: bad.append(f'content differs: {name}')
print(f"version={meta['version']} verify_jwt={meta['verify_jwt']} ezbr={meta['ezbr_sha256'][:16]} entry={meta['entrypoint_path'].split('/source/')[1]} map={meta['import_map_path'].split('/source/')[1]}")
if bad: print('DRIFT:', *bad, sep='\n  '); sys.exit(1)
print(f'ALL {len(pkg)} FILES MATCH {kind}')
