/* Prueft die Rechnung der Karte gegen das Programm 2026.  node tests27/test_ort.mjs */
import fs from 'node:fs';
import { spanne, lage } from '../web/2027/js/ort.js';
import { spielzeit } from '../web/2027/js/zeit.js';

let fails = 0;
const ok = (name, cond, extra = '') => {
  console.log((cond ? '  OK   ' : '  FAIL ') + name + (extra ? '  ' + extra : ''));
  if (!cond) fails++;
};
const data = JSON.parse(fs.readFileSync('web/2026/data/lineup.json', 'utf8'));
const TAG = data.days[1];
const amTag = data.shows.filter((s) => s.d === TAG && !s.tbd && s.v != null);

const sp = spanne(data, TAG);
ok('Die Spanne des Tages fasst alle Auftritte',
   amTag.every((s) => { const z = spielzeit(s, TAG); return z.start >= sp.t0 && z.ende <= sp.t1; }),
   `${sp.t0}–${sp.t1}`);
ok('Ein Tag außerhalb des Festivals hat keine Spanne', spanne(data, '2020-01-01') === null);

/* Ein Auftritt mit Note 1,5; zur selben Zeit am selben Ort laeuft nichts anderes. */
const s1 = amTag.find((s) => { const z = spielzeit(s, TAG); return z.start >= 20 * 60 && !z.geschaetzt; });
const z1 = spielzeit(s1, TAG);
const act1 = data.acts[s1.a];
const mine = { rate: { [act1.id]: 1.5 }, fav: new Set() };
const mitte = z1.start + 5;
const L = lage(data, TAG, mitte, mine);
ok('Am Spielort des bewerteten Acts: Zustand r1 (1,5 zählt zur 1), beste Note 1,5',
   L.get(s1.v).zustand === 'r1' && L.get(s1.v).beste === 1.5 && L.get(s1.v).laeuft.some((e) => e.act.id === act1.id));
const offen = [...L.values()].filter((o) => o.zustand === 'offen').length;
const leer = [...L.values()].filter((o) => o.zustand === 'leer').length;
ok('Anderswo läuft Unbewertetes oder gerade nichts', offen >= 3 && leer >= 3, `${offen} offen, ${leer} leer`);
ok('Jeder laufende Auftritt umschließt die Uhrzeit',
   [...L.values()].every((o) => o.laeuft.every((e) => e.start <= mitte && mitte < e.ende)));
ok('„Danach“ ist nach Beginn sortiert und liegt in der Zukunft',
   [...L.values()].every((o) => o.danach.every((e, i) => e.start > mitte && (i === 0 || o.danach[i - 1].start <= e.start))));
ok('Genau am Ende läuft der Auftritt nicht mehr',
   !lage(data, TAG, z1.ende, mine).get(s1.v).laeuft.some((e) => e.act.id === act1.id));
ok('Vor dem ersten Auftritt ist überall nichts', [...lage(data, TAG, sp.t0 - 1, mine).values()].every((o) => o.zustand === 'leer'));
ok('Ohne Noten gibt es keine Farbe, nur „offen“ und „leer“',
   [...lage(data, TAG, mitte, { rate: {}, fav: new Set() }).values()].every((o) => o.zustand === 'offen' || o.zustand === 'leer'));
/* Zwei gleichzeitig am selben Ort (Nebenbuehnen teilen sich selten einen Eintrag): die bessere Note gewinnt. */
const kuenstlich = { ...data, shows: [...data.shows, { ...s1, id: 'x', a: (s1.a + 1) % data.acts.length }] };
const act2 = data.acts[(s1.a + 1) % data.acts.length];
ok('Laufen zwei am selben Ort, zählt die bessere Note',
   lage(kuenstlich, TAG, mitte, { rate: { [act1.id]: 3, [act2.id]: 2 }, fav: new Set() }).get(s1.v).zustand === 'r2');

console.log('\n' + (fails ? `FEHLGESCHLAGEN: ${fails}` : 'ALLE PRUEFUNGEN BESTANDEN'));
process.exit(fails ? 1 : 0);
