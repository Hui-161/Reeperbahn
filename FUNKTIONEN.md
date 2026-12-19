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

---

# Zweite Runde — Antworten von Lars

Stand 2026-12-19. Neun Fragen zum Aufbau, zwölf weitere Ideen und freie Anmerkungen. Wo diese Runde der
ersten widerspricht, gilt diese.

## Entscheidungen zum Aufbau

| Frage | Entscheidung |
|---|---|
| Reiter unten | Sie richten sich nach der Jahreszeit: vor dem Festival Hören und Acts, im Festival Programm und Zeitleiste. **Karte und Suche stehen oben neben dem Menü, wie 2026**, nicht in der Leiste unten. |
| Start im Festival | Mit dem, was zuletzt offen war, und je Person in den Einstellungen wählbar (Lars: Zeitleiste, Linda: Programmliste). |
| Kürzel der Spielorte | Auf Karte und Zeitleiste. Die Programmliste zeigt den vollen Namen. |
| Wunsch-Act | Note 1 bis 2 (2,5 zählt zur 2) und Favoriten. |
| Note nach dem Konzert | Gleich beim Abhaken, und am Morgen danach für alles Offene. |
| Festhalten im Team | Das Team sieht es als Marke am Auftritt. |
| Festhalten und Überschneidung | **Festhalten geht vor.** Zwei festgehaltene Auftritte dürfen sich überschneiden; man kann „parallel“ bei beiden sein. Die Regel zur Überschneidung gilt nur für das, was die App vorschlägt. |
| Durchhören nach Team | Nein. Nur nach Genre. |
| Spotify-Playlist | Einstellbar: Note bis … oder Favoriten. |
| Spotify-Kennung | Die Kennung, die die Uhr schon nutzt. |

## Weitere Ideen

| Stufe | Idee | Anmerkung von Lars |
|---|---|---|
| Unbedingt | Schnell-Etiketten nach dem Konzert | Siehe „Vorauswahl“ unten: auch live und im Team geteilt. |
| Unbedingt | Vielversprechende zuerst | Muss abschaltbar sein: dann wieder nach Zeit oder Alphabet. |
| Wichtig | Entscheidungshilfe beim Konflikt | Mit Blick auf den zweiten Termin: wann er ist und welche Konflikte dort bestehen. Auch „beide nehmen“ muss gehen. |
| Wichtig | Marke „letzte Chance“ | |
| Wichtig | Liste der Zurückgestellten | Nur bei einem Tipp auf „Später“, nicht beim Wischen. |
| Teilweise | Alles vorab laden | Texte ja, Bilder egal. |
| Weglassen | Blick „Jetzt und gleich“, Hinweis „früh hingehen“, Abend als Text teilen, Treffpunkt im Team, Pausen, Clubmodus | |

## Freie Anmerkungen

1. **Noten 4 und 5 schmal** darstellen, so schmal wie die halben Noten. „Dort gehen wir meist eh nicht hin.“
2. **Farben der Noten:** 1 knalliges Lila, 1,5 Grün, 2 Gelb, 2,5 Orange, 3 Rot, 4 Dunkelblau, 5 Schwarz. Die
   Zwischennoten bekommen damit eigene Farben.
3. **Durchhören:** Beim Herunterscrollen steht gleich der Text zum Act da, ohne Umweg über „Mehr zum Act“.
4. **Programmliste:** Die von 2026 war schon sehr gut und ist das Vorbild. Bei den Filtern nur die wichtigen,
   und jeder auch umgekehrt („alles außer“).
5. **Notenskala an der Karte:** Ist ein Act bewertet, verschwindet die Skala beim nächsten Öffnen der App.
   Ändern lässt sich die Note weiter über einen Tipp auf den Act. (So verstanden; bei Lars nachgefragt.)
6. **Vorauswahl für Kommentare:** fertige Wörter zum Antippen, etwa „für die Location“, „zu viel Elektro“,
   „im Vorbeigehen“, „könnte süß sein“, „scheppert ordentlich“. Sie werden im Team geteilt.
7. **Kommentare besser kennzeichnen** und, wo Platz ist, in der Programmliste zeigen; bei Wörtern aus der
   Vorauswahl als Abkürzung.
8. **Fehler:** Die Zeitleiste ist beim Scrollen noch hakelig. Noch nicht nachgestellt.

## Was sich an den Paketen ändert

- **A — Programm** bekommt dazu: Karte und Suche als Symbole oben, Reiter nach Jahreszeit, Startansicht als
  Einstellung, neue Notenfarben, schmale 4 und 5, Skala verschwindet nach dem Bewerten, umkehrbare Filter.
- **C — Abend:** Festhalten geht vor der Überschneidung; Entscheidungshilfe mit zweitem Termin; „letzte Chance“.
- **D — Gesehen:** Schnell-Etiketten, zusammen mit der Vorauswahl für Kommentare.
- **E — Durchhören:** nach Genre, Vielversprechende zuerst (abschaltbar), Text gleich sichtbar,
  Zurückgestellte nur über „Später“.
- **Neu, vorgezogen:** der Fehler beim Scrollen der Zeitleiste.

## Nachträge vom 2026-12-19

- **Rückfragen geklärt:** Die verschwindende Notenskala ist ein Wunsch. Filter: Note, Genre, Favoriten,
  Gesehen und „Beide“, jeder umkehrbar. Die Zeitleiste hakte beim Hoch- und Runterscrollen.
- **Programmliste:** Wer mehrfach spielt, zeigt gleich die Tage, etwa „2× Fr Sa“.
- **Mehr Lila** in der ganzen App.
- **Nichts liegt übereinander.** Marken stehen neben oder unter dem Wert, notfalls in der nächsten Zeile.

## Stand der Pakete (19.12.2026)

A bis G sind gebaut und geprüft. Zwei Dinge sind nur gegen Nachbildungen geprüft, nicht gegen das Echte:

- **Spotify-Playlist (F):** gegen ein nachgebildetes Spotify. Vor dem ersten echten Lauf muss in der eigenen
  Spotify-App die Redirect-URI `https://reeperbahn.hui161.de/2027/` eingetragen sein. Die Client-ID trägt jede
  Person im Menü ein; sie steht nicht im Repository, ein Client-Secret wird nirgends verwendet.
- **Bericht als PDF (G):** der Druck ist im Browser-Test geprüft, nicht auf einem echten Telefon.

Zurückgestellt: die Uhr (Pebble), der Wechsel der Hauptseite auf 2027 und die als „weniger wichtig“ gewählten Punkte.
