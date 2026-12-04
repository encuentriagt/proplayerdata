#!/bin/bash
# Agrega al cron del servidor las tareas diarias que falten (idempotente; no toca las existentes).
# Hora de Guatemala (CRON_TZ ya está en el crontab).
set -euo pipefail
PHP=/usr/local/bin/php
LINE="5 0 * * * cd $HOME/ppd-api && $PHP artisan ppd:seasons-auto >/dev/null 2>&1"
current=$(crontab -l 2>/dev/null || true)
if printf '%s\n' "$current" | grep -q "ppd:seasons-auto"; then
  echo "OK: la tarea de temporada actual ya estaba en el cron."
else
  mkdir -p "$HOME/ppdback" && chmod 700 "$HOME/ppdback"
  printf '%s\n' "$current" > "$HOME/ppdback/crontab-$(date +%Y%m%d-%H%M%S).bak"
  printf '%s\n%s\n' "$current" "$LINE" | crontab -
  echo "OK: agregada «ppd:seasons-auto» a las 00:05 (Guatemala). Respaldo del cron en ~/ppdback."
fi
cd "$HOME/ppd-api" && $PHP artisan ppd:seasons-auto
