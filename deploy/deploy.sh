#!/bin/sh
# Pull the latest code from GitHub and restart SPARK. Run on the server:
#   ~/Spark/deploy/deploy.sh
set -e
cd "$(dirname "$0")/.."

echo "== Pulling latest code"
git pull --ff-only

echo "== Backing up data before the update"
sh deploy/backup.sh predeploy

echo "== Rebuilding and restarting"
# --force-recreate: code is mounted from disk, so the app must restart to load it
docker compose -f deploy/compose.yaml up -d --build --force-recreate

echo "== Health check"
for i in 1 2 3 4 5 6 7 8 9 10; do
  if python3 -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:5000/healthz', timeout=3)" 2>/dev/null; then
    echo "OK: SPARK is up ($(git log --oneline -1))"
    exit 0
  fi
  sleep 2
done
echo "FAILED: SPARK did not respond. Logs:"
docker logs --tail 30 spark
exit 1
