#!/usr/bin/env bash
# Build the production worktree's frontend (working tree, uncommitted OK) into ./dist and (re)start the preview nginx.
set -e; D=${QA_PREVIEW_DIR:-/tmp/pc-qa-preview}; mkdir -p $D; cp "$(dirname "$0")/nginx.conf" $D/; rm -rf $D/src; mkdir -p $D/src
cd ~/businesses/pub-crawl-production && tar --exclude=node_modules --exclude=uploads --exclude=.angular --exclude=site --exclude=flask-backend -cf - . | tar -x -C $D/src
docker run --rm -v $D/src:/app -v pc-qa-nm:/app/node_modules -w /app node:20-alpine sh -c 'npm ci --no-audit --no-fund >/dev/null 2>&1; npx ng build --configuration=production 2>&1 | grep -iE "error|complete|Output" | head; chown -R 1000:1000 /app/dist /app/.angular'
rm -rf $D/dist; cp -r $D/src/dist/*/browser $D/dist 2>/dev/null || cp -r $D/src/dist/* $D/dist
docker rm -f pc-qa-preview >/dev/null 2>&1 || true
docker run -d --name pc-qa-preview --network host -v $D/nginx.conf:/etc/nginx/conf.d/default.conf:ro -v $D/dist:/usr/share/nginx/html:ro nginx:alpine >/dev/null
sleep 1; curl -s -o /dev/null -w 'preview %{http_code}\n' http://127.0.0.1:18120/
