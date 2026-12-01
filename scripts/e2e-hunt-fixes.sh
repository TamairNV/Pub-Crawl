#!/bin/bash
# STAGING ONLY. Runs scripts/e2e_hunt_fixes.py against http://127.0.0.1:8109 (creates an "E2E hunt fixes" crawl).
S=$(cd "$(dirname "$0")" && pwd); OUT=${OUT:-/tmp/pc-e2e}; mkdir -p $OUT
set -a; . ~/businesses/pub-crawl-staging/.env; set +a
docker run --rm --network host -e BASE=${BASE:-} -e PW="$STAGING_OWNER_PASSWORD" -v $S:/s:ro -v $OUT:/out mcr.microsoft.com/playwright/python:v1.49.1-noble \
  sh -c 'pip install -q playwright==1.49.1 2>/dev/null; python /s/e2e_hunt_fixes.py'
