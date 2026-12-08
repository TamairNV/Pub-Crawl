#!/usr/bin/env bash
# TEST STAGING for Pub Crawl: https://crawl-staging.isotopicstudios.co.uk (Cloudflare Access, Tamair only).
# Separate from the live app (compose project pub-crawl-staging = app.pub-crawler.uk). Own DB, own uploads.
# Agents may deploy here WITHOUT asking Tamair (his standing OK, 2026-12-08). Live still needs his OK.
#   scripts/stage.sh deploy   build current working tree, start, run migrations, seed demo data if empty
#   scripts/stage.sh seed     wipe nothing, (re)insert the demo crawl + accounts (tamair / demo-ref / alex...)
#   scripts/stage.sh reset    DELETE the stage DB + uploads volumes, then deploy fresh (stage only)
#   scripts/stage.sh down     stop (keeps volumes)
#   scripts/stage.sh <compose args>   e.g. ps, logs -f backend
set -euo pipefail
cd "$(dirname "$0")/.."
ENVF="${STAGE_ENV:-$HOME/businesses/pub-crawl-stage/.env}"
DC=(docker compose -f deploy/staging/docker-compose.yml -f deploy/stage/docker-compose.override.yml --env-file "$ENVF")
DBX=(docker exec -i pub-crawl-stage-db-1 sh -c 'mariadb -uroot -p"$MARIADB_ROOT_PASSWORD" "$@" pub_crawl' sh)
seed() {
  set -a; . "$ENVF"; set +a
  python3 -c 'import os,sys
s=sys.stdin.read()
for ph,v in (("__OWNER_PW__","STAGING_OWNER_PASSWORD"),("__REF_PW__","STAGING_REF_PASSWORD"),("__PLAYER_PW__","STAGING_PLAYER_PASSWORD")):
    s=s.replace(ph,os.environ[v].replace("\\","\\\\").replace("\x27","\x27\x27"))
sys.stdout.write(s)' < deploy/staging/seed.sql | "${DBX[@]}"
  echo seeded
}
deploy() {
  "${DC[@]}" up -d --build db
  for i in $(seq 1 60); do docker exec pub-crawl-stage-db-1 healthcheck.sh --connect >/dev/null 2>&1 && break; sleep 2; done
  scripts/migrate.sh "${DBX[@]}" | grep -v '^skip' || true
  if [ "$(echo 'SELECT COUNT(*) FROM Event;' | "${DBX[@]}" -N)" = "0" ]; then seed; fi
  "${DC[@]}" up -d --build backend web
  "${DC[@]}" ps
}
case "${1:-deploy}" in
  deploy|up) deploy ;;
  seed) seed ;;
  reset) "${DC[@]}" down -v; deploy ;;
  down) "${DC[@]}" down ;;
  *) "${DC[@]}" "$@" ;;
esac
