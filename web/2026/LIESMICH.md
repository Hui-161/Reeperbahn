# Archiv 2026 — eingefroren

Die App des Reeperbahn Festivals 2026 mit ihrem letzten Programmstand, erreichbar unter `/2026/`.
Dieser Ordner wird nicht mehr weiterentwickelt und vom täglichen Abgleich nicht angefasst.
Der Quellstand ist der Git-Tag `v2026`.

Unterschiede zur Hauptseite am Tag des Einfrierens:

- Der Archiv-Modus ist die Vorgabe (eigener Speicher-Schlüssel `rbf26.archive2026`).
- Die Team-API wird unter `/api/team` an der Wurzel angesprochen.
- Der Service Worker hat einen eigenen Cache (`rbf26-archiv-v1`).

Bewertungen, Haken und Nachbewertung liegen weiter im Browser unter `rbf26.*` und werden mit der
Hauptseite derselben Adresse geteilt.
