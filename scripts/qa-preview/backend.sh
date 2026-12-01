#!/usr/bin/env bash
# Preview backend: the production worktree's flask-backend/app mounted into a copy of the live CRAWLR backend image,
# same env (passed through, never printed or written), same DB, on 127.0.0.1:18121. nginx.conf sends /api there.
cd ~/businesses/pub-crawl-production && python3 - <<'PY' 2>&1 | grep -viE "key|secret|password"
import json, subprocess, os
info = json.loads(subprocess.check_output(['docker', 'inspect', 'pub-crawl-staging-backend-1']))[0]
env = dict(e.split('=', 1) for e in info['Config']['Env'])
names = [k for k in env if k not in ('PATH', 'LANG', 'GPG_KEY', 'PYTHON_VERSION', 'PYTHON_SHA256') and not (k == 'DB_HOST' and os.environ.get('QA_DB'))]
subprocess.run(['docker', 'rm', '-f', 'pc-qa-backend'], capture_output=True)
cmd = ['docker', 'run', '-d', '--name', 'pc-qa-backend', '--network', 'pub-crawl-staging_default', '-p', '127.0.0.1:18121:8001',
       '-v', os.path.abspath('flask-backend/app') + ':/app/app:ro']
for k in names: cmd += ['-e', k]
cmd += ['-e', 'WEB_CONCURRENCY=2']
if os.environ.get('QA_DB'): cmd += ['-e', 'DB_HOST=' + os.environ['QA_DB']]
cmd += [info['Config']['Image']] + info['Config']['Cmd']
r = subprocess.run(cmd, env={**os.environ, **{k: env[k] for k in names}}, capture_output=True, text=True)
print('pc-qa-backend started' + (' on DB ' + os.environ['QA_DB'] if os.environ.get('QA_DB') else '') if r.returncode == 0 else 'failed rc=%s' % r.returncode)
PY
