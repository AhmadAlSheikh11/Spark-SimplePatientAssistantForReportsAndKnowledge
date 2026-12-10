#!/bin/sh
# Daily backup of patient data (~/spark-data) to ~/backups, keeping the last 14.
# Runs from the user's crontab. The database is copied with SQLite's backup API
# inside the running container, so the copy is consistent even while in use.
set -e
mkdir -p "$HOME/backups"
STAMP=$(date +%Y%m%d-%H%M)

if docker ps --format '{{.Names}}' | grep -qx spark; then
  docker exec spark python -c "import sqlite3; s=sqlite3.connect('/data/spark.db'); d=sqlite3.connect('/data/spark-backup.db'); s.backup(d); d.close(); s.close()"
fi

tar -czf "$HOME/backups/spark-data-$STAMP.tar.gz" -C "$HOME/spark-data" \
  --exclude=spark.db --exclude=spark.db-wal --exclude=spark.db-shm .
ls -1t "$HOME"/backups/spark-data-*.tar.gz | tail -n +15 | xargs -r rm -f
echo "Backup written: $HOME/backups/spark-data-$STAMP.tar.gz"
