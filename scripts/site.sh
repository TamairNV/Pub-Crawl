#!/usr/bin/env bash
# Build and (re)start the marketing site. APP_URL = where "Open the app" links go.
set -euo pipefail
cd "$(dirname "$0")/.."
python3 site/build.py
docker compose -f deploy/site/docker-compose.yml up -d --build
