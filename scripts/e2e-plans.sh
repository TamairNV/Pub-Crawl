#!/bin/bash
# STAGING ONLY. Runs scripts/e2e_plans.py; when it asks for a tier to be paid, marks that STAGING test crawl paid in the staging DB.
S=$(cd "$(dirname "$0")" && pwd); OUT=${OUT:-/tmp/pc-e2e}; mkdir -p $OUT
rm -f $OUT/paywait_* $OUT/paydone_*
set -a; . ~/businesses/pub-crawl-staging/.env; set +a
docker run --rm --network host -e BASE=${BASE:-} -e PW="$STAGING_OWNER_PASSWORD" -v $S:/s:ro -v $OUT:/out mcr.microsoft.com/playwright/python:v1.49.1-noble \
  sh -c 'pip install -q playwright==1.49.1 2>/dev/null; python /s/e2e_plans.py' &
PID=$!
while kill -0 $PID 2>/dev/null; do
  if [ -f $OUT/paywait_lock ] && [ ! -f $OUT/paydone_lock ]; then
    EV=$(cat $OUT/paywait_lock)
    docker exec ${QA_DB_CONTAINER:-pub-crawl-staging-db-1} sh -c "mariadb -uroot -p\"\$MARIADB_ROOT_PASSWORD\" pub_crawl -e \"UPDATE Event SET paid_at=NOW() - INTERVAL 21 DAY, started_at=NOW() - INTERVAL 21 DAY WHERE id='$EV' AND name='E2E plans test'\""
    touch $OUT/paydone_lock
  fi
  for t in group upgrade; do
    if [ -f $OUT/paywait_$t ] && [ ! -f $OUT/paydone_$t ]; then
      EV=$(cat $OUT/paywait_$t); TIER=$([ $t = upgrade ] && echo society || echo group)
      docker exec ${QA_DB_CONTAINER:-pub-crawl-staging-db-1} sh -c "mariadb -uroot -p\"\$MARIADB_ROOT_PASSWORD\" pub_crawl -e \"UPDATE Event SET paid_at=COALESCE(paid_at,NOW()), paid_tier='$TIER' WHERE id='$EV' AND name='E2E plans test'\""
      touch $OUT/paydone_$t
    fi
  done
  sleep 1
done
wait $PID
