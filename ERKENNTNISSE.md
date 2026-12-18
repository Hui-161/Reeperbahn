# Erkenntnisse aus 2026 — Grundlage für die App 2027

Stand 2026-12-18. Quelle: die Commit-Historie dieses Repos (rund 70 inhaltliche Commits von August bis
September 2026), README, DEPLOY und der Arbeitsverlauf während des Festivals. Der Quellstand der App 2026 ist
der Git-Tag `v2026`, die eingefrorene App liegt unter `web/2026/`.

Diese Datei sagt, was sich bewährt hat, was Umwege waren und welche Fallen es gab. Sie ist die
Entscheidungsgrundlage für den Zuschnitt 2027, kein Pflichtenheft.

## 1. Was die App im Festival wirklich getragen hat

Diese Funktionen wurden im Festivalbetrieb täglich benutzt und mehrfach nachgeschärft. Sie sind der Kern für
2027.

1. **Bewerten beim Anhören.** Die Anspielleiste mit Noten daneben war der schnellste Weg durch 440 Acts.
   Wischgesten wurden gebaut und wieder abgeschaltet, weil sie versehentlich auslösten.
2. **Noten 1 bis 5 mit Zwischennoten 1,5 und 2,5.** Die Zwischennoten zählen im Filter zur besseren ganzen
   Note. Die Note steht immer als Zahl da, nie nur als Farbe.
3. **Die Zeitleiste des Abends.** Sie hat den Listen-Abendplan als Hauptansicht abgelöst: echte Spielzeiten
   als Kastenhöhe, Jetzt-Strich, Griffe am Act (Note, festhalten, ausschließen), Team-Schnitt. Der Abendplan
   öffnet seit dem dritten Festivaltag direkt mit ihr.
4. **„Gesehen" je Konzert, nicht nur je Act.** Acts spielen mehrfach, und „zweimal gesehen" will man am Ende
   wissen. Ein anderswo schon gesehener Act bekommt in der Zeitleiste einen blauen Grund.
5. **„Gesehen" gilt für das ganze Team.** Wer zusammen unterwegs ist, hakt einmal ab; wer getippt hat, ist
   eine Randnotiz. Das Archiv hat das erst im Nachgang gelernt.
6. **Team-Abgleich, Ende zu Ende verschlüsselt.** Fremde Noten bleiben verdeckt, bis man selbst bewertet hat.
7. **Karte mit Spielorten nach Uhrzeit und eigener Note**, dazu Fußwege im Plan.
8. **Änderungen am Programm sichtbar machen** (verschoben, neu, gestrichen) und bei fehlendem Netz den letzten
   Stand mit deutlichem Hinweis zeigen.
9. **Archiv nach dem Festival:** Kennzahlen, Nachbewertung („was würde ich für den Act tun"), druckbarer
   Bericht, Sicherung als JSON und Excel.

## 2. Umwege, die 2027 nicht wiederholt werden

| Umweg 2026 | Erkenntnis für 2027 |
|---|---|
| Abendplan zuerst als Liste, Zeitleiste erst am Ende | Die Zeitleiste ist die Planungsansicht. Von Anfang an so bauen. |
| Feste Spielzeit von 30/40/50 Minuten angenommen | Die Quelle nennt für fast alle Auftritte eine Endzeit, sie steckt im Titel des Auftritts. Von Anfang an auslesen. |
| „Gesehen" erst je Act, dann je Auftritt, dann fürs Team | Das Datenmodell von Beginn an auf den Auftritt und auf das Team auslegen. |
| Wischgesten gebaut, dann kalt gestellt | Keine Gesten, die ein Scrollen mit einer Aktion verwechseln können. |
| Abgleich zuerst über Dateiaustausch, dann online | Online-Team ist der Normalfall. Die Datei bleibt nur als Sicherung. |
| Dreistufige Ampel, dann fünf Noten, dann Zwischennoten | Die Skala steht fest: 1 bis 5 mit 1,5 und 2,5. |
| Eine Datei `app.js` mit 5.300 Zeilen | Rechnung ohne Oberfläche in kleine Module, wie `plan.js` und `archive.js`. Jedes einzeln testbar. |
| Archiv erst nach dem Festival nachgerüstet | Das Jahr ist von Anfang an ein eigener Datensatz mit eigenem Speicher-Schlüssel, das Archiv eine Ansicht darauf. |
| Edition `4` fest im Code | Die Edition ist eine Einstellung. |

## 3. Technische Fallen

Jede dieser Fallen hat 2026 mindestens einen Fehler verursacht, der erst im Betrieb auffiel.

**Browser und Oberfläche**

- Die Content-Security-Policy (`style-src 'self'`) verwirft `style="…"`-Attribute stumm. Maße und Drehungen
  gehören über `element.style` gesetzt oder als SVG-Attribut.
- Klassische Skripte teilen sich den globalen Namensraum. Zwei Dateien mit demselben `const` brechen die
  ganze Seite. Module kapseln.
- Dateien ohne Version im Namen und ein Service Worker mit „Cache zuerst" ergaben gemischte Stände aus altem
  CSS und neuem JavaScript. Seitdem gilt: Netz zuerst, Cache als Rückfall, `no-cache` für die App-Hülle.
- Firefox für Android schließt Dialoge beim Zurück selbst und ließ einen schwarzen Hintergrund stehen.
- Die Statusleiste des Telefons übernimmt die `theme-color`. Sie braucht einen eigenen Ton, sonst geht sie in
  der App unter.
- Ein Neuaufbau der Liste nach jeder Note ließ die Ansicht springen. Geänderte Zeilen gezielt nachziehen und
  die Scroll-Stelle an einer Uhrzeit verankern, nicht an Pixeln.
- Kleine Geräte (320 bis 360 Pixel breit) früh mitprüfen. Zwei Meldungen kamen von einem kleineren Telefon.
- Die Druckansicht muss helle Farben mit derselben Selektor-Stärke erzwingen wie die Dunkel-Umschaltung.

**Daten und Zeit**

- Ein Festivaltag endet nicht um Mitternacht. Ein Auftritt um 00:30 gehört zum Vorabend. Es gibt den
  Festivaltag und die Kalenderzeit, und „heute" wechselt erst um 6 Uhr.
- Spielort-Namen der Quelle haben unsaubere Leerzeichen. Ohne Normalisierung scheitert der Abgleich.
- Manche Spielorte haben keine eigenen Koordinaten und erben sie vom Haupthaus, einzelne fehlen ganz.
- Früh angekündigte Acts tragen Platzhalter-Termine ohne Uhrzeit und Ort. Stand heute gilt das für alle neun
  Acts der Edition 2027.
- Ein kaputtes Feld der Quelle darf nicht das ganze Programm verwerfen, und ein Abruf mit auffällig weniger
  Acts darf den guten Stand nicht überschreiben.
- Links im Spotify-Feld sind nicht immer abspielbar. Vor dem Anzeigen eines Abspielknopfs prüfen.

**Cloudflare und Betrieb**

- Cloudflare KV ist verzögert konsistent: Ein neuer Schlüssel erscheint in der Verzeichnisabfrage erst nach
  rund 30 Sekunden.
- Die Freigrenzen liegen bei 100.000 Lesezugriffen, 1.000 Schreibzugriffen und 1.000 Verzeichnisabfragen am
  Tag. Eine Verzeichnisabfrage je Takt hatte das Tageskontingent nach vier Stunden verbraucht. Schreiben nur
  nach eigener Änderung, Lesen gezielt je Mitglied.
- Gleichnamige Kopfzeilen in `_headers` werden zusammengeführt, die genauere Regel gewinnt nicht.
- Der Abruf der Festival-Website braucht einen Browser-User-Agent.
- Die Live-Auslastung der Spielorte gibt es nur in der offiziellen App über einen Drittanbieter. Die
  Schnittstelle der Website kennt nur die feste Kapazität.

**Tests**

- Tests dürfen keine Annahmen über das heutige Datum oder feste Kennungen des Programms tragen. Mehrere Tests
  brachen am ersten Festivaltag und am Tag danach.
- Ein Test, der ein Element zählt, misst nichts, wenn das Element verborgen im Dokument stehen bleibt.
- Der lokale Testserver muss die echten Kopfzeilen und die Verzögerung von KV nachbilden. Ohne das war der
  Test grün, während im Betrieb nichts ankam.

## 4. Grundsätze, die bleiben

1. Kein Build-Schritt, kein Framework, keine Abhängigkeit außer der eingecheckten Kartenbibliothek.
2. Persönliche Daten bleiben im Browser. Das Repo ist öffentlich und enthält keine Bewertungen.
3. Was das Team austauscht, ist verschlüsselt. Die Passphrase steht in keiner Datei und in keiner Sicherung.
4. Zugangsschlüssel gehören in den Secret-Store von Cloudflare, nie in den Browser-Code oder ins Repository.
5. Jede Seite schreibt nur ihr eigenes Dokument. Zusammengeführt wird beim Lesen.
6. Jede gemeldete Störung wird erst durch eine Messung nachgestellt, dann behoben, dann dauerhaft getestet.
7. Die Datenschicht in Python bleibt. Sie läuft für die Edition 2027 unverändert.

## 5. Was aus 2026 nach 2027 mitwandert

Entschieden von Lars am 2026-12-18:

- Der Speicher 2027 beginnt leer unter `rbf27.`. Der Speicher `rbf26.` bleibt unberührt beim Archiv.
- Die Team-Zugehörigkeit wandert mit, damit niemand neu beitreten muss.
- Note und Nachbewertung aus 2026 erscheinen bei wiederkehrenden Acts als Hinweis, nicht als neue Note.
  Stand heute betrifft das noch keinen der neun angekündigten Acts.

## 6. Offene Fragen für den Zuschnitt 2027

1. Woran wird ein wiederkehrender Act erkannt? Die Kennungen der Quelle sind je Jahr neu vergeben, vermutlich
   bleibt nur der Name oder der Spotify-Link. Das ist noch nicht geprüft.
2. Was zeigt die Startseite, solange es keine Spielzeiten gibt? Vorschlag: Acts zum Anhören und Vorbewerten.
3. Soll die Anbindung an die Pebble-Uhr (`web/pebble/`) für 2027 weiterlaufen?
4. Geschmacksvorschläge (`taste.py`): 2026 gebaut, im Festival kaum genutzt. Behalten oder weglassen?
5. Soll der tägliche Abgleich der Edition 2026 enden, sobald 2027 umgestellt ist?
