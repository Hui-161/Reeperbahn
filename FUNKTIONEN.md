# Funktionen 2027 — Auswahl von Lars

Stand 2026-12-19. Lars hat 35 Funktionen eingestuft: 25 aus der App 2026, die im Neubau noch fehlen, und
10 neue Vorschläge. Diese Datei ist der Auftrag für die weitere Arbeit an `web/2027/`. Was hier nicht steht,
ist in der Vorschau schon eingebaut (siehe README, Abschnitt „Die App 2027“).

## Vorab zugesagt

- Kürzel der Spielorte aus zwei Zeichen, auf Karte und Zeitleiste.
- Programmliste nach Tagen, nach Uhrzeit sortiert, eine Stunde je Block.

## Unbedingt (13)

| Funktion | Herkunft |
|---|---|
| Filter nach Note | 2026 |
| Marke für Mehrfachauftritte, mit Sprung zum anderen Termin | 2026 |
| Konzert als gesehen abhaken, je Auftritt und fürs Team | 2026 |
| Note nach dem Konzert, getrennt von der Erwartung | 2026 |
| „Schon gesehen“ in der Zeitleiste | 2026 |
| Plan von Hand: festhalten und ausschließen | 2026 |
| Parallele Acts umschalten | 2026 |
| Team einrichten, beitreten, Link teilen | 2026 |
| Team-Schnitt in der Zeitleiste | 2026 |
| Filter „Beide“ | 2026 |
| Konflikte zwischen Wunsch-Acts | neu |
| Durchhören nach Genre oder Team | neu |
| Gut Bewertete als Spotify-Playlist | neu |

## Wichtig (10)

| Funktion | Herkunft |
|---|---|
| Sprung zu „Jetzt“ | 2026 |
| Filter nach Genre | 2026 |
| Änderungen am Programm | 2026 |
| Automatischer Abendplan | 2026 |
| Überschneidung erlauben | 2026 |
| Bericht als PDF, Daten als Excel und JSON | 2026 |
| Team-Note ohne eigene Note aufdecken | 2026 |
| Umzug auf ein neues Gerät | 2026 |
| Gemeinsame Zeitleiste | neu |
| Rückblick am Morgen danach | neu |

## Weniger wichtig (8)

Filter nach Spielort, gespeicherte Filter, Archiv mit Kennzahlen und Nachbewertung, Kapazität und
Barrierefreiheit am Spielort, eigener Standort auf der Karte, „besser oder schlechter als erwartet“,
„neu angekündigt“ seit dem letzten Besuch, Erinnerung vor einem Wunsch-Act.

## Weglassen (4)

Route auf der Karte, Abend als Kalenderdatei, „voll, geht so, leer“ im Team, Gehzeit zum nächsten Wunsch-Act.

## Was daraus folgt

1. **Der Abendplan wird zur Auswahl von Hand.** „Festhalten und ausschließen“ und „Parallele umschalten“
   sind unbedingt, die automatische Rechnung nur wichtig, Route und Gehzeit fallen weg. Der Kern ist also die
   Zeitleiste, in der man selbst wählt. Die Wegerechnung von 2026 (`web/plan.js`) wird nicht übernommen, die
   automatische Auswahl kommt später und ohne Fußwege.
2. **Gespeicherte Filter sind weniger wichtig.** Die Uhr liest sie (DATENVERTRAG.md). Das Feld `filters`
   bleibt im Team-Dokument, vorerst leer.
3. **Bericht wichtig, Archiv weniger.** Der Bericht braucht die Zahlen des Archivs. Gebaut wird zuerst der
   Bericht mit dem, was er braucht; die Nachbewertung („was würde ich für den Act tun“) kommt danach.
4. **Die Spotify-Playlist ist unbedingt und der aufwendigste Punkt.** Sie braucht eine Anmeldung bei Spotify
   (eine bei Spotify registrierte App, Freigabe in den Sicherheitsregeln der Seite). Die Einstellungsseite der
   Uhr unter `/pebble/` macht dieselbe Anmeldung schon; ihr Vorgehen ist die Vorlage.

## Reihenfolge

| Paket | Inhalt |
|---|---|
| A — Programm | Programmliste nach Tagen und Stunden, Kürzel der Spielorte, Filter nach Note und Genre, Marke für Mehrfachauftritte, Sprung zu „Jetzt“ |
| B — Team | Team einrichten, beitreten, Link teilen; Team-Schnitt in der Zeitleiste; Filter „Beide“; aufdecken |
| C — Abend | Festhalten und ausschließen, Parallele umschalten, Konflikte zwischen Wunsch-Acts, Überschneidung, gemeinsame Zeitleiste |
| D — Gesehen | Abhaken je Auftritt, Note nach dem Konzert, „schon gesehen“ in der Zeitleiste, Rückblick am Morgen danach |
| E — Durchhören | Durchhören nach Genre oder Team |
| F — Spotify | Playlist der gut Bewerteten |
| G — Danach | Änderungen am Programm, Bericht mit Excel und JSON, Umzug auf ein neues Gerät, automatischer Abendplan |

A bis C lassen sich in der Probe mit dem Programm 2026 ausprobieren. D braucht das Festival oder die Probe.
G wird erst gebraucht, wenn das Programm 2027 Uhrzeiten hat oder das Festival vorbei ist.
