> **Umgezogen:** Schönes Schrubben ist jetzt der Bereich „Putzen“ in [Schlieplich](https://fxnthrn.github.io/schlieplich/) ([Repo](https://github.com/fxnthrn/schlieplich)). Diese Seite leitet nur noch weiter; Datenbank und Push-Funktion werden weiter genutzt.

# Schönes Schrubben 🧽

Kleine Web-App (PWA) für zwei Personen: Putz-Checklisten pro Raum, Wochenplanung,
Push-Erinnerungen und Statistiken, wer wie oft und wie gründlich geputzt hat.

## Aufbau
- **Frontend:** statische Dateien (`index.html`, `app.js`, `api.js`, `style.css`, `sw.js`) – kein Build nötig, läuft auf GitHub Pages.
- **Backend:** Supabase (Postgres + Auth + Edge Function `push` + pg_cron).
- `config.js` enthält URL und Publishable Key (öffentlich, Zugriff durch Row Level Security geschützt). Leer = Demo-Modus.

## Gründlichkeit
Jeder Eintrag speichert, wie viele der *fälligen* To-dos erledigt wurden.
To-dos mit Häufigkeit „gelegentlich“ (21 Tage) oder „selten“ (90 Tage) sind nur fällig, wenn sie so lange nicht mehr gemacht wurden; vorher zählen sie als Bonus.

## Benachrichtigungen
Stündlicher Cron ruft die Edge Function `push` auf:
- Sonntag 18 Uhr: „Wann putzt du diese Woche?“ an alle ohne Plan für die nächste Woche
- täglich 9 Uhr: Erinnerung an geplante Räume

Auf dem iPhone: App in Safari öffnen → Teilen → „Zum Home-Bildschirm“, von dort starten, dann unter „Mehr“ Benachrichtigungen aktivieren.

## Zugang
Accounts werden in Supabase unter *Authentication → Users → Add user* angelegt. Nur die ersten zwei Accounts werden automatisch Mitglied.

## Neu aufsetzen
1. `supabase/schema.sql` im SQL Editor ausführen
2. In `app_secrets` die Werte `vapid_public`, `vapid_private`, `vapid_subject`, `cron_secret` eintragen (`npx web-push generate-vapid-keys`)
3. Edge Function `supabase/functions/push` deployen (Verify JWT aus)
4. `supabase/cron.sql` ausführen (Projekt-URL anpassen)
5. `config.js` ausfüllen

`node scripts/build-sql.mjs` erzeugt `schema.sql` aus `seed.js`, `node scripts/build-demo.mjs` die Demo-Datei.
