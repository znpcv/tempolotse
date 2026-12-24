# Tempolotse auf einem eigenen Server

Benötigt: Server mit Ubuntu oder Debian (1 GB RAM genügt) und eine Domain.

1. **Domain:** Beim Domain-Anbieter einen A-Record auf die IPv4-Adresse des Servers setzen, z. B. für `app`. Einen AAAA-Record nur setzen, wenn der Server IPv6 hat. Ein falscher AAAA-Record verhindert das Zertifikat.
2. **Firewall:** Die Ports 22, 80 und 443 müssen offen sein, auch in der Firewall des Server-Anbieters.
3. **Docker:** Auf dem Server nach der Anleitung unter https://docs.docker.com/engine/install/ installieren (inklusive Compose-Plugin).
4. **Hochladen**, vom eigenen Computer aus:

   ```bash
   scp tempolotse.zip root@SERVER-IP:
   ```

5. **Starten**, auf dem Server (`apt install unzip`, falls unzip fehlt):

   ```bash
   unzip tempolotse.zip && cd tempolotse && sh setup.sh
   ```

6. **Handy:** `https://deine-domain` öffnen, anmelden, Einstellungen → „Mit GPS starten“, danach „Zum Startbildschirm hinzufügen“.

## Betrieb

- Fehler ansehen: `docker compose logs --tail 50 caddy app`
- Neue Version: Dateien ersetzen (`.env` und `backup` behalten), dann `docker compose up -d --build`
- Passwort ändern: `.env` löschen und `sh setup.sh` erneut ausführen
- Für alle öffnen: in der `Caddyfile` die drei Zeilen mit `basic_auth` löschen, dann `docker compose restart caddy`
- Backups: täglich in `backup/`, 14 Tage lang. Sie liegen auf demselben Server, kopiere sie ab und zu herunter.
- Backup zurückspielen (Datum anpassen):

  ```bash
  docker compose stop app && docker compose run --rm --no-deps -T app sh -c 'cat > /data/reports.json' < backup/reports-2027-01-31.json && docker compose start app
  ```

- `docker compose down` behält die Meldungen. `docker compose down -v` löscht sie.
- Zugriffe werden nicht protokolliert, weil die Adressen ungefähre Standorte enthalten.
