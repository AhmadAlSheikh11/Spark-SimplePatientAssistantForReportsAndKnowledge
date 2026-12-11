#!/bin/sh
# Backup of patient data (~/spark-data) to ~/backups, keeping the last 14 of each kind.
#   backup.sh            daily backup (from crontab)   -> spark-data-*.tar.gz
#   backup.sh predeploy  before each deploy            -> predeploy-*.tar.gz
# Runs from the user's crontab. The database is copied with SQLite's backup API
# inside the running container, so the copy is consistent even while in use.
set -e
mkdir -p "$HOME/backups"
STAMP=$(date +%Y%m%d-%H%M%S)
KIND=${1:-spark-data}

if docker ps --format '{{.Names}}' | grep -qx spark; then
  docker exec spark python -c "import sqlite3; s=sqlite3.connect('/data/spark.db'); d=sqlite3.connect('/data/spark-backup.db'); s.backup(d); d.close(); s.close()"
fi

# tar exits 1 when a file changed while it was read (here: SQLite's own -wal/-shm
# files appearing in the folder, which are excluded anyway). That is a warning,
# not a failure; any other non-zero code still stops the script.
tar -czf "$HOME/backups/$KIND-$STAMP.tar.gz" -C "$HOME/spark-data" --warning=no-file-changed \
  --exclude=spark.db --exclude=spark.db-wal --exclude=spark.db-shm . || [ $? -eq 1 ]
ls -1t "$HOME"/backups/"$KIND"-*.tar.gz | tail -n +15 | xargs -r rm -f
echo "Backup written: $HOME/backups/$KIND-$STAMP.tar.gz"
