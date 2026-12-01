#!/usr/bin/env bash
# Purge everything the quality-loop walks and e2e tests leave in the CRAWLR app's LIVE DB: crawls named "QA ..." or
# "E2E ..." (soft delete + purge as the OWNER, so media goes too), accounts qa_* / e2e<digits>, 'QA walk' codes, and
# guest accounts named "QA ..." left with no crawl.
set -uo pipefail
set -a; . ~/businesses/pub-crawl-staging/.env; set +a
SQL() { docker exec -i ${QA_DB_CONTAINER:-pub-crawl-staging-db-1} sh -c 'mariadb -uroot -p"$MARIADB_ROOT_PASSWORD" -N pub_crawl'; }
docker run --rm --network host -e PURGE_BASE=${BASE:-} -e PW="$STAGING_OWNER_PASSWORD" mcr.microsoft.com/playwright/python:v1.49.1-noble \
  sh -c 'pip install -q playwright==1.49.1 2>/dev/null; python - <<"PY"
import os
from playwright.sync_api import sync_playwright
J = """async ([p, b]) => { const r = await fetch(p, {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify(b)}); return r.json().catch(() => ({})); }"""
with sync_playwright() as p:
    pg = p.chromium.launch().new_page(); pg.goto(os.environ.get("PURGE_BASE") or "http://127.0.0.1:8109"); pg.goto((os.environ.get("PURGE_BASE") or "http://127.0.0.1:8109") + "/login")
    pg.evaluate(J, ["/api/login-user", {"name": "tamair", "passkey": os.environ["PW"]}])
    for e in pg.evaluate(J, ["/api/get-events", {}]).get("received") or []:
        if str(e.get("name", "")).startswith(("QA ", "E2E ")):
            pg.evaluate(J, ["/api/delete-event", {"event_id": e["id"]}])
            print("purged", e["name"], pg.evaluate(J, ["/api/purge-event", {"event_id": e["id"]}]).get("status"))
PY'
echo "SELECT CONCAT('QA guests still there after the purge (should be 0): ', COUNT(*)) FROM User WHERE role = 'guest' AND name LIKE 'QA %';
DELETE cu FROM AccessCodeUse cu JOIN AccessCode c ON c.id = cu.code_id WHERE c.label = 'QA walk'; DELETE FROM AccessCode WHERE label = 'QA walk';
DELETE FROM EventRef WHERE user_id IN (SELECT id FROM User WHERE name LIKE 'qa\_%' OR name REGEXP '^e2e(_inv_)?[0-9]+$'); DELETE FROM User WHERE name LIKE 'qa\_%' OR name REGEXP '^e2e(_inv_)?[0-9]+$';
DELETE u FROM User u WHERE u.role = 'guest' AND u.name LIKE 'QA %' AND NOT EXISTS (SELECT 1 FROM Participant p WHERE p.userID = u.id);
SELECT CONCAT('left: QA crawls ', (SELECT COUNT(*) FROM Event WHERE name LIKE 'QA %'), ', qa users ', (SELECT COUNT(*) FROM User WHERE name LIKE 'qa\_%'));" | SQL
