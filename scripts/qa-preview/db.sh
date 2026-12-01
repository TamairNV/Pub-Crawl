#!/usr/bin/env bash
# Throwaway copy of the CRAWLR DB for testing migrations + code before they go live: container pc-qa-db
# (network pub-crawl-staging_default, no published port) loaded from the newest nightly/manual dump, then every
# migration applied. Use with: QA_DB=pc-qa-db scripts/qa-preview/backend.sh ; QA_DB_CONTAINER=pc-qa-db scripts/qa-walk.sh ...
# Remove with: docker rm -f pc-qa-db
set -euo pipefail
cd "$(dirname "$0")/../.."
DUMP=$(ls -t ~/backups/pub-crawl-db/staging/pub_crawl_*.sql.gz | head -1)
docker rm -f pc-qa-db >/dev/null 2>&1 || true
docker run -d --name pc-qa-db --network pub-crawl-staging_default -e MARIADB_ROOT_PASSWORD="qa-$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')" \
  -e MARIADB_DATABASE=pub_crawl mariadb:10.11 >/dev/null
for i in $(seq 1 60); do docker exec pc-qa-db healthcheck.sh --connect >/dev/null 2>&1 && break; sleep 1; done
gunzip -c "$DUMP" | docker exec -i pc-qa-db sh -c 'mariadb -uroot -p"$MARIADB_ROOT_PASSWORD" pub_crawl'
# the app's own DB user, same name + password as live (read from the live backend's env, never printed)
python3 - <<'PY'
import json, subprocess
env = dict(e.split('=', 1) for e in json.loads(subprocess.check_output(['docker', 'inspect', 'pub-crawl-staging-backend-1']))[0]['Config']['Env'])
q = lambda v: v.replace('\\', '\\\\').replace("'", "''")
sql = f"CREATE USER IF NOT EXISTS '{q(env['DB_USER'])}'@'%' IDENTIFIED BY '{q(env['DB_PASSWORD'])}'; GRANT SELECT, INSERT, UPDATE, DELETE ON pub_crawl.* TO '{q(env['DB_USER'])}'@'%'; FLUSH PRIVILEGES;"
subprocess.run(['docker', 'exec', '-i', 'pc-qa-db', 'sh', '-c', 'mariadb -uroot -p"$MARIADB_ROOT_PASSWORD"'], input=sql, text=True, check=True)
PY
scripts/migrate.sh docker exec -i pc-qa-db sh -c 'mariadb -uroot -p"$MARIADB_ROOT_PASSWORD" "$@" pub_crawl' sh | grep -v '^skip'
echo "pc-qa-db ready from $(basename "$DUMP")"
