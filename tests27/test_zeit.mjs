/* Prueft die Zeitleiste gegen das Programm 2026 - 578 echte Auftritte.
   node tests27/test_zeit.mjs */
import fs from 'node:fs';
import { festMinute, uhr, auswahl, leiste, jetzt, programm, spielzeit } from '../web/2027/js/zeit.js';

let fails = 0;
const ok = (name, cond, extra = '') => {
  console.log((cond ? '  OK   ' : '  FAIL ') + name + (extra ? '  ' + extra : ''));
  if (!cond) fails++;
};
const data = JSON.parse(fs.readFileSync('web/2026/data/lineup.json', 'utf8'));
const TAG = data.days[1];

ok('Festivalminute: 21:15 am Tag, 00:30 danach als 24:30',
   festMinute(`${TAG}T21:15:00+02:00`, TAG) === 1275 && festMinute('2099-01-01T00:30:00+02:00', TAG) === 1470);
ok('Uhrzeit läuft über Mitternacht um', uhr(1470) === '00:30' && uhr(1275) === '21:15');

/* Noten nach Reihenfolge verteilt, damit jeder Tag genug Ueberschneidungen hat. */
const mine = { rate: {}, fav: new Set() };
data.acts.forEach((a, i) => { if (i % 2 === 0) mine.rate[a.id] = [1, 1.5, 2, 2.5, 3, 4, 5][i % 7]; });
const ohneNote = data.acts.find((a) => !mine.rate[a.id] && data.shows.some((s) => s.a === data.acts.indexOf(a) && s.d === TAG && !s.tbd));
mine.fav.add(ohneNote.id);

const bis3 = auswahl(data, TAG, mine, 3);
ok('Auswahl bis 3: nur Noten bis 3 (2,5 zählt zur 2) und Favoriten',
   bis3.length > 20 && bis3.every((x) => (x.note && Math.floor(x.note) <= 3) || x.fav), `${bis3.length} Auftritte`);
ok('Ein Favorit ohne Note steht drin', bis3.some((x) => x.act.id === ohneNote.id && !x.note));
ok('Bis 1 ist enger als bis 3, bis 5 weiter',
   auswahl(data, TAG, mine, 1).length < bis3.length && bis3.length < auswahl(data, TAG, mine, 5).length);
ok('Nur der gewählte Tag, keine offenen Uhrzeiten', bis3.every((x) => x.sh.d === TAG && !x.sh.tbd));
ok('Echte Spielzeit: Ende nach Beginn, die Längen unterscheiden sich',
   bis3.every((x) => x.ende > x.start) && new Set(bis3.map((x) => x.ende - x.start)).size >= 3,
   [...new Set(bis3.map((x) => x.ende - x.start))].sort((a, b) => a - b).join(','));
ok('Nachtauftritte liegen hinter 24:00, nicht am Morgen',
   auswahl(data, TAG, mine, 5).some((x) => x.start >= 1440) && auswahl(data, TAG, mine, 5).every((x) => x.start >= 6 * 60));

const L = leiste(data, TAG, mine, 3);
const kreuzt = (a, b) => a.start < b.ende && b.start < a.ende;
let ueberlappt = 0, besserRechts = 0, paare = 0;
for (const a of L.kaesten) for (const b of L.kaesten) {
  if (a === b || !kreuzt(a, b)) continue;
  if (a.spur === b.spur) ueberlappt++;
  if (a.note && b.note && a.note < b.note) { paare++; if (a.spur > b.spur) besserRechts++; }
}
ok('In keiner Spur überschneiden sich zwei Auftritte', ueberlappt === 0, `${L.kaesten.length} Kästen in ${L.spuren} Spuren`);
/* Keine Garantie, sondern eine Neigung: steht links schon ein besserer, rueckt
   der naechste nach rechts, und ein schlechterer findet daneben frueher Platz.
   Gemessen an diesem bewusst dichten Abend (jeder zweite Act benotet): 10 %. */
ok('Von zwei gleichzeitigen steht der besser bewertete meist weiter links',
   paare > 10 && besserRechts / paare <= 0.15, `${besserRechts} von ${paare} Paaren verkehrt`);
ok('Die Achse beginnt und endet auf der vollen Stunde und fasst alles',
   L.t0 % 60 === 0 && L.t1 % 60 === 0 && L.kaesten.every((x) => x.start >= L.t0 && x.ende <= L.t1));
ok('Mehr als eine Spur, sonst gäbe es nichts zu entscheiden', L.spuren >= 2);
ok('Ohne Noten ist die Leiste leer', leiste(data, TAG, { rate: {}, fav: new Set() }, 3).kaesten.length === 0);
/* Die beste Note zuerst: ein Act mit Note 1 landet in Spur 0, wenn er der einzige mit 1 zu seiner Zeit ist. */
const einser = L.kaesten.filter((x) => x.note === 1);
ok('Eine 1 ohne gleichzeitige 1 steht ganz links',
   einser.filter((x) => !einser.some((y) => y !== x && kreuzt(x, y))).every((x) => x.spur === 0));

const [y, m, d] = TAG.split('-').map(Number);
ok('Jetzt: am Festivalabend um 21:15', JSON.stringify(jetzt(data.days, new Date(y, m - 1, d, 21, 15))) === JSON.stringify({ tag: TAG, min: 1275 }));
ok('Jetzt: um 00:30 des Folgetags läuft noch der Abend',
   JSON.stringify(jetzt(data.days, new Date(y, m - 1, d + 1, 0, 30))) === JSON.stringify({ tag: TAG, min: 1470 }));
ok('Jetzt: außerhalb des Festivals nichts', jetzt(data.days, new Date(y, 0, 5, 20, 0)) === null);

/* Programmliste */
const alleIds = new Set(data.acts.map((a) => a.id));
const P = programm(data, TAG, alleIds);
ok('Programm: alle Auftritte des Tages, nach Uhrzeit aufsteigend',
   P.length === data.shows.filter((s) => s.d === TAG).length && P.every((e, i) => i === 0 || P[i - 1].start <= e.start));
const koepfe = P.filter((e) => e.kopf);
ok('Programm: eine Überschrift je Stunde, keine doppelt',
   koepfe.length >= 8 && new Set(koepfe.map((e) => e.kopf.stunde)).size === koepfe.length
   && P.every((e) => e.start === Infinity || e.kopf === null || Math.floor(e.start / 60) % 24 === e.kopf.stunde),
   koepfe.map((e) => e.kopf.stunde).join(' '));
ok('Programm: nach Mitternacht steht hinter 23 Uhr, nicht am Anfang',
   koepfe.findIndex((e) => e.kopf.stunde === 0) > koepfe.findIndex((e) => e.kopf.stunde === 23));
const PA = programm(data, null, alleIds);
ok('Programm über alle Tage: Tage in Reihenfolge, jeder Tag beginnt mit einer Überschrift',
   PA.length === data.shows.length && PA.every((e, i) => i === 0 || PA[i - 1].sh.d <= e.sh.d)
   && data.days.every((d) => PA.find((e) => e.sh.d === d).kopf.tag === d));
ok('Programm: nur die Acts, die Suche und Filter übrig lassen',
   programm(data, TAG, new Set([P[0].act.id])).every((e) => e.act.id === P[0].act.id));

console.log('\n' + (fails ? `FEHLGESCHLAGEN: ${fails}` : 'ALLE PRUEFUNGEN BESTANDEN'));
process.exit(fails ? 1 : 0);
