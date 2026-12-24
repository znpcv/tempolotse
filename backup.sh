#!/bin/sh
# Läuft im Container "backup": täglich eine Kopie, 14 Tage aufbewahrt.
while true; do
  if [ -f /data/reports.json ]; then
    f=/backup/reports-$(date +%F).json
    cp /data/reports.json "$f.tmp" && mv "$f.tmp" "$f" && echo "Backup: $f"
  fi
  find /backup -name 'reports-*.json' -mtime +14 -delete
  sleep 86400
done
