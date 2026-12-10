#!/bin/sh
# Daily backup of patient data (~/spark-data) to ~/backups, keeping the last 14.
# Runs from the user's crontab.
set -e
mkdir -p "$HOME/backups"
tar -czf "$HOME/backups/spark-data-$(date +%Y%m%d-%H%M).tar.gz" -C "$HOME" spark-data
ls -1t "$HOME"/backups/spark-data-*.tar.gz | tail -n +15 | xargs -r rm -f
