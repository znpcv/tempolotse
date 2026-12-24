#!/bin/sh
# Fragt Domain und Zugang ab, schreibt .env und startet alles.
set -eu
cd "$(dirname "$0")"
docker compose version >/dev/null 2>&1 || { echo "Docker mit Compose fehlt. Siehe HOSTING.md, Schritt 3."; exit 1; }
if [ -f .env ]; then
  echo ".env ist schon da und bleibt unverändert. Für neue Zugangsdaten vorher löschen."
else
  printf 'Domain (z. B. app.deine-domain.de): '; read -r domain
  printf 'Benutzername: '; read -r user
  case "$domain" in ''|*[!A-Za-z0-9.-]*) echo "Ungültige Domain, bitte ohne https:// eingeben."; exit 1;; esac
  case "$user" in ''|*[!A-Za-z0-9_-]*) echo "Benutzername: nur Buchstaben, Ziffern, - und _."; exit 1;; esac
  printf 'Passwort (mindestens 12 Zeichen, wird nicht angezeigt): '
  trap 'stty echo 2>/dev/null || true' EXIT INT TERM
  stty -echo 2>/dev/null || true; read -r pw; stty echo 2>/dev/null || true; echo
  [ "${#pw}" -ge 12 ] || { echo "Das Passwort ist zu kurz."; exit 1; }
  hash=$(printf '%s\n' "$pw" | docker run -i --rm caddy:2-alpine caddy hash-password | tail -n 1)
  case "$hash" in '$2'*) ;; *) echo "Das Passwort konnte nicht verschlüsselt werden."; exit 1;; esac
  umask 077
  printf "DOMAIN='%s'\nAPP_USER='%s'\nAPP_HASH='%s'\n" "$domain" "$user" "$hash" > .env
fi
mkdir -p backup
docker compose up -d --build
docker compose ps
echo "Fertig. Öffne https://$(sed -n "s/^DOMAIN='\(.*\)'$/\1/p" .env). Das Zertifikat braucht beim ersten Mal kurz."
