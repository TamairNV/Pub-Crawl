#!/usr/bin/env bash
# Society invite flow test against the CRAWLR app (127.0.0.1:8109, its DB holds REAL users).
# Makes a one-use test code, runs scripts/e2e_invite.py, then removes the test crawl, code and account.
set -uo pipefail
S=$(cd "$(dirname "$0")" && pwd); OUT=${OUT:-/tmp/pc-e2e}; mkdir -p $OUT; rm -f $OUT/invite_event
set -a; . ~/businesses/pub-crawl-staging/.env; set +a
SQL() { docker exec -i ${QA_DB_CONTAINER:-pub-crawl-staging-db-1} sh -c 'mariadb -uroot -p"$MARIADB_ROOT_PASSWORD" -N pub_crawl'; }
CODE=E2EINV$(tr -dc 'A-HJ-NP-Z2-9' </dev/urandom | head -c 6); USER_NAME=e2e_inv_$(date +%s)
echo "INSERT INTO AccessCode (id, code, label, max_uses) VALUES (UUID(), '$CODE', 'E2E invite test', 1);" | SQL
docker run --rm --network host -e BASE=${BASE:-} -e CODE=$CODE -e USER_NAME=$USER_NAME -v $S:/s:ro -v $OUT:/out mcr.microsoft.com/playwright/python:v1.49.1-noble \
  sh -c 'pip install -q playwright==1.49.1 2>/dev/null; python /s/e2e_invite.py'
RC=$?
# Clean up: the test crawls through the app's own soft delete + purge (as the OWNER), then code and account
docker run --rm --network host -e PW="$STAGING_OWNER_PASSWORD" mcr.microsoft.com/playwright/python:v1.49.1-noble \
  sh -c 'pip install -q playwright==1.49.1 2>/dev/null; python - <<"PY"
import os
from playwright.sync_api import sync_playwright
J = """async ([p, b]) => { const r = await fetch(p, {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify(b)}); return r.json().catch(() => ({})); }"""
with sync_playwright() as p:
    pg = p.chromium.launch().new_page(); pg.goto("http://127.0.0.1:8109/login")
    pg.evaluate(J, ["/api/login-user", {"name": "tamair", "passkey": os.environ["PW"]}])
    for e in pg.evaluate(J, ["/api/get-events", {}]).get("received") or []:
        if str(e.get("name", "")).startswith("E2E invite"):
            pg.evaluate(J, ["/api/delete-event", {"event_id": e["id"]}])
            print("purged", e["name"], pg.evaluate(J, ["/api/purge-event", {"event_id": e["id"]}]).get("status"))
PY'
echo "DELETE cu FROM AccessCodeUse cu JOIN AccessCode c ON c.id = cu.code_id WHERE c.code = '$CODE'; DELETE FROM AccessCode WHERE code = '$CODE';
DELETE FROM EventRef WHERE user_id IN (SELECT id FROM User WHERE name = '$USER_NAME'); DELETE FROM User WHERE name = '$USER_NAME';
SELECT CONCAT('left: events ', (SELECT COUNT(*) FROM Event WHERE name LIKE 'E2E invite%'), ', users ', (SELECT COUNT(*) FROM User WHERE name = '$USER_NAME'));" | SQL
exit $RC
