# Datenvertrag 2027 — was die Uhr von der Web-App braucht

Stand 2026-12-18. Abgelesen aus dem Repo `Hui-161/Pebble`, Zweig
`claude/pebble-reeperbahnfestival-app-3ev9rw`, Fassung 1.6.1 (`src/pkjs/lineup.js`, `src/pkjs/team.js`,
`src/pkjs/wire.js`, `src/c/rbf.h`). Lars hat am 2026-12-18 entschieden, dass die Uhr von Anfang an mitzieht.

Die Uhr ist ein weiteres Mitglied desselben Teams. Sie liest zwei Dinge von der Adresse der Web-App: das
Programm und die Team-Dokumente. Dieser Vertrag sagt, was davon 2027 gleich bleiben muss und was sich ändert.

## 1. Programm: `/data/lineup.json`

Die Uhr ruft `<Adresse>/data/lineup.json` ab, Vorgabe `https://reeperbahn.hui161.de`. Sie liest genau diese
Felder. Sie bleiben 2027 mit Namen und Bedeutung erhalten; zusätzliche Felder stören nicht.

| Feld | Bedeutung | Anmerkung |
|---|---|---|
| `generated_at` | Stand des Programms | |
| `days[]` | Festivaltage als `JJJJ-MM-TT` | |
| `genres[]` | Genre-Namen | Die Uhr rechnet mit dem Index als Bit einer Maske. |
| `venues[].n` | Name des Spielorts | |
| `acts[].id` | Kennung des Acts | Schlüssel aller Noten und Marken. |
| `acts[].n`, `.c`, `.g[]`, `.sp` | Name, Land, Genre-Indizes, Spotify-Adresse | Aus `.sp` liest die Uhr die 22-stellige Künstler-ID. |
| `shows[].id` | Kennung des Auftritts | Muss eine Zahl als Text sein, die Uhr rechnet sie um. |
| `shows[].a`, `.v` | Index des Acts, Index des Spielorts | |
| `shows[].d`, `.t` | Festivaltag, Beginn mit Zeitzone | Die Uhr liest die Uhrzeit aus dem Text, ohne umzurechnen. |
| `shows[].tbd` | Uhrzeit noch offen | |

`shows[].e` (Endzeit) liest die Uhr nicht.

### Obergrenzen der Uhr

| Größe | Grenze der Uhr | Stand 2026 |
|---|---|---|
| Acts | 512 | 441 |
| Auftritte | 768 | 578 |
| Spielorte | 64 | 48 |
| Genres | 24 | 16 |
| Festivaltage | 8 | 4 |

Die Grenze bei den Auftritten ist die engste. `build_web.py` soll 2027 warnen, sobald eine Größe 90 Prozent
ihrer Grenze erreicht.

### Zwei Lücken, die 2027 sichtbar werden

1. **Auftritte ohne Spielort.** Ist `shows[].v` leer, setzt die Uhr den Index 0 ein und zeigt damit den
   ersten Spielort der Liste an. 2026 betraf das sieben Auftritte, Stand heute betrifft es alle neun der
   Edition 2027. Abhilfe in der Web-App: Der Spielort mit Index 0 heißt 2027 „Spielort offen“. Dann stimmt die
   Anzeige ohne Änderung an der Uhr.
2. **Jahreswechsel auf der Uhr.** Die Uhr speichert Noten unter der Kennung des Acts und weiß nicht, zu
   welchem Jahr ein Programm gehört. Nach der Umstellung lägen die Marken 2026 als Karteileichen im Speicher,
   der 340 Einträge fasst. Deshalb bekommt `lineup.json` ein neues Feld `edition` mit dem Jahr als Zahl
   (`2027`). Die Uhr verwirft ihre Marken, wenn sich der Wert ändert. Das ist eine Änderung im Repo `Pebble`.

## 2. Wo welches Jahr liegt

| Adresse | Inhalt |
|---|---|
| `/data/lineup.json` | Das laufende Jahr. Ab der Umstellung 2027. |
| `/2026/data/lineup.json` | Das eingefrorene Programm 2026. |

Die Uhr braucht dafür keine neue Einstellung. Wer das alte Jahr auf der Uhr sehen will, trägt als Adresse
`https://reeperbahn.hui161.de/2026` ein; der Team-Abgleich läuft dann allerdings ins Leere, weil die Uhr die
Team-API unter derselben Adresse sucht.

## 3. Team-Dokument

Endpunkt, Verschlüsselung und Grenzen bleiben: `/api/team/<Team>/<Mitglied>`, PBKDF2-SHA256 mit 210.000
Runden und der Team-Kennung als Salz, AES-GCM, höchstens acht Mitglieder und 128 KB je Dokument.

Felder des Dokuments, wie Web-App und Uhr sie heute schreiben und lesen:

| Feld | Web-App 2026 | Uhr 1.6.1 | 2027 |
|---|---|---|---|
| `name`, `at` | schreibt, liest | schreibt, liest | bleibt |
| `fav[]`, `seen[]` (Act-Kennungen als Zahl) | schreibt, liest | schreibt, liest | bleibt |
| `seenShow[]` (Auftritts-Kennungen als Text) | schreibt, liest | schreibt, liest | bleibt |
| `rate{}` (Act-Kennung → Note) | schreibt, liest | schreibt, liest | bleibt |
| `rateSeen{}` (Note nach dem Sehen) | kennt es nicht | schreibt, liest | Web-App liest und schreibt es, siehe unten |
| `filters[]` mit `{name, f}` | schreibt, liest | liest | bleibt |
| `fest[]` (Auftritts-Kennungen als Text) | kennt es nicht | kennt es nicht | neu 2027: was man für den Abend festgehalten hat. Die Uhr darf es übergehen. |
| `tags{}` (Act-Kennung → Liste von Wörtern) | kennt es nicht | kennt es nicht | neu 2027: Etiketten. Die Uhr darf es übergehen. |

Im Filter `f` liest die Uhr `day`, `genres`, `venues`, `rates`, `fav`, `team` und `seen`. Diese Namen bleiben.

Stand 2026-12-19: Die App 2027 schreibt `filters` als leere Liste (gespeicherte Filter hat Lars als weniger wichtig
eingestuft) und füllt `seen`, `seenShow` und `rateSeen` wie die Uhr.

### Zwei Änderungen am Team für 2027

1. **Jedes Jahr ein eigenes Team-Dokument.** Das Archiv unter `/2026/` gleicht weiter mit demselben Team ab.
   Schriebe die App 2027 unter derselben Kennung, überschrieben sich beide Jahre gegenseitig. Vorschlag: Die
   Team-Kennung 2027 ist die alte mit angehängtem `-27`, Passphrase und Mitgliedskennung bleiben gleich. Der
   Server braucht dafür keine Änderung, und niemand muss neu beitreten. Die Uhr hängt dieselbe Endung an,
   sobald das Programm `edition: 2027` meldet.
2. **Note vorher und Note nachher.** Die Uhr trennt schon heute die Erwartung (`rate`) vom Urteil nach dem
   Konzert (`rateSeen`). Die Web-App 2026 hat nur eine Note und überschreibt sie nach dem Konzert. Vorschlag:
   Die Web-App 2027 übernimmt die Trennung der Uhr. Dann geht die Erwartung nicht verloren, und das Archiv
   kann zeigen, wer besser oder schlechter war als gedacht.

Beide Punkte sind Vorschläge und brauchen die Zustimmung von Lars.

## 4. Was daraus an Arbeit folgt

| Repo | Arbeit |
|---|---|
| `Reeperbahn` | `edition` in `lineup.json`; Spielort 0 als „Spielort offen“; Warnung an den Obergrenzen; Team-Kennung mit Jahresendung; `rateSeen` lesen und schreiben. |
| `Pebble` | Marken verwerfen, wenn `edition` wechselt; Jahresendung an der Team-Kennung. Beides zusammen in einer neuen Fassung, bevor die Hauptseite auf 2027 umstellt. |

Reihenfolge: erst die neue Fassung der Uhr, dann die Umstellung der Hauptseite. Eine Uhr mit Fassung 1.6.1
zeigte nach der Umstellung das Programm 2027 mit den Noten 2026 im Speicher und schriebe in das Team 2026.

## 5. Stand der Uhr: zurückgestellt

Lars hat am 2026-12-18 entschieden, die Uhr nach hinten zu stellen. Sie wird weiter mitgedacht: Dieser
Vertrag gilt, und jede Änderung an `lineup.json` oder am Team-Dokument wird gegen ihn geprüft. Die Arbeit im
Repo `Pebble` beginnt erst später.

Daraus folgt eine Bedingung: Solange die Uhr bei Fassung 1.6.1 steht, darf `/data/lineup.json` an der Wurzel
nicht auf 2027 wechseln. Die App 2027 liest deshalb ihr eigenes Programm unter `/2027/data/`. Zieht die App
2027 später an die Wurzel, bevor die Uhr so weit ist, bleibt `/data/lineup.json` beim Stand 2026 stehen.

## 6. Nicht geprüft

- Ob die Uhr mit einem Programm aus neun Acts ohne Uhrzeiten sinnvoll bedienbar ist. Das zeigt erst der
  Emulator.
- Ob die Spotify-Adressen 2027 dieselbe Form haben wie 2026. Die neun Acts von heute haben alle eine.
