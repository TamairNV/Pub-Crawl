#!/bin/bash
# STAGING ONLY. Runs scripts/e2e_hunt_judge.py against http://127.0.0.1:8109 (creates + purges an "E2E hunt judge" crawl).
# Photos need a paid plan, so while it runs this marks that test crawl (by name) as a Society crawl in the staging DB.
S=$(cd "$(dirname "$0")" && pwd); OUT=${OUT:-/tmp/pc-e2e}; mkdir -p $OUT
set -a; . ~/businesses/pub-crawl-staging/.env; set +a
( for i in $(seq 1 120); do docker exec pub-crawl-staging-db-1 sh -c "mariadb -uroot -p\"\$MARIADB_ROOT_PASSWORD\" pub_crawl -e \"UPDATE Event SET paid_at=COALESCE(paid_at,NOW()), paid_tier='society' WHERE name='E2E hunt judge' AND paid_at IS NULL\"" 2>/dev/null; sleep 1; done ) &
BG=$!
docker run --rm --network host -e PW="$STAGING_OWNER_PASSWORD" -v $S:/s:ro -v $OUT:/out mcr.microsoft.com/playwright/python:v1.49.1-noble \
  sh -c 'pip install -q playwright==1.49.1 pillow 2>/dev/null; python /s/e2e_hunt_judge.py'
RC=$?; kill $BG 2>/dev/null; exit $RC
