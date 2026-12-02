#!/usr/bin/env bash
# Quality-loop journey walk against the CRAWLR app (127.0.0.1:8109, REAL users in its DB).
# Usage: scripts/qa-walk.sh <journey>   (runs scripts/qa_<journey>.py; screenshots + report.json in $OUT)
# Everything it makes is named "QA ..." (crawls), qa_* (accounts), label 'QA walk' (codes) and is purged afterwards.
set -uo pipefail
S=$(cd "$(dirname "$0")" && pwd); J=${1:?journey}; OUT=${OUT:-/tmp/pc-qa/$J}; mkdir -p "$OUT"; rm -f "$OUT"/*.png
set -a; . ~/businesses/pub-crawl-staging/.env; set +a
SQL() { docker exec -i ${QA_DB_CONTAINER:-pub-crawl-staging-db-1} sh -c 'mariadb -uroot -p"$MARIADB_ROOT_PASSWORD" -N pub_crawl'; }
CODE=QAWALK$(tr -dc 'A-HJ-NP-Z2-9' </dev/urandom | head -c 6); RUN=$(date +%s)
echo "INSERT INTO AccessCode (id, code, label, max_uses) VALUES (UUID(), '$CODE', 'QA walk', 1);" | SQL
docker run --rm --network host -e BASE=${BASE:-http://127.0.0.1:8109} -e CODE=$CODE -e RUN=$RUN -e SETUP_ONLY=${SETUP_ONLY:-} -e GAME=${GAME:-} -e OWNER_PW="$STAGING_OWNER_PASSWORD" -v $S:/s:ro -v $OUT:/out \
  mcr.microsoft.com/playwright/python:v1.49.1-noble sh -c "pip install -q playwright==1.49.1 2>/dev/null; cd /s && python qa_$J.py"
RC=$?
[ "${KEEP:-0}" = 1 ] && { echo "KEEP=1: left QA data in place"; exit $RC; }
"$S/qa-purge.sh"
exit $RC
