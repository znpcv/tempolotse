# Tempolotse

Eigenständige Blitzer- und Gefahrenwarnung als installierbare Web-App. Kein Bezug zu Blitzer.de.

Starten: `npm start`, dann http://localhost:8080. Tests: `npm test`. Benötigt Node 18+.

- GPS auf dem Handy braucht **https**. Einrichtung auf einem Server: siehe `HOSTING.md`.
- Feste Blitzer: OpenStreetMap über die Overpass-API (ODbL, Namensnennung steht auf der Karte). Die Abdeckung ist lückenhaft.
- Mobile Blitzer und Gefahren: Meldungen der eigenen Nutzer, gespeichert in `reports.json` (Pfad per `DATA`).
- Die Messrichtung fester Blitzer wird nicht ausgewertet; es wird auch bei Blitzern der Gegenspur gewarnt.
- Die öffentlichen Karten- und Overpass-Server sind nur für kleine Nutzerzahlen gedacht. Für eine Veröffentlichung eigene Anbieter einsetzen.
- Im Hintergrund oder bei gesperrtem Handy liefert der Browser kein GPS. Dafür wäre eine native Hülle nötig.
- Deutschland: § 23 Abs. 1c StVO verbietet dem Fahrer die Nutzung während der Fahrt.

## Kostenlos über GitHub Pages

Die Web-App liegt in `docs/`. Unter Settings → Pages „Deploy from a branch“, Branch `main`, Ordner `/docs` wählen. Ohne `server.js` bleiben Meldungen auf dem eigenen Gerät.
