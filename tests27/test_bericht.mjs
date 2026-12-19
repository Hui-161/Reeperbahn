/* Prueft Bilanz und Excel-Blaetter der App 2027.  node tests27/test_bericht.mjs */
import { bilanz, blaetter } from '../web/2027/js/bericht.js';
import { build } from '../web/2027/js/xlsx.js';

let fails = 0;
const ok = (name, cond, extra = '') => {
  console.log((cond ? '  OK   ' : '  FAIL ') + name + (extra ? '  ' + extra : ''));
  if (!cond) fails++;
};
const data = { genres: ['Indie', 'Pop'], venues: [{ n: 'Spielort offen', offen: true }, { n: 'Molotow', cap: 300 }, { n: 'Docks', cap: 1500 }],
  acts: [{ id: 1, n: 'Alpha', c: 'DE', g: [0] }, { id: 2, n: 'Beta', c: 'UK', g: [1] }, { id: 3, n: 'Gamma', g: [] }, { id: 4, n: 'Delta', g: [0] }],
  shows: [
    { id: '10', a: 0, d: '2027-09-16', t: '2027-09-16T20:00:00+02:00', e: '2027-09-16T20:45:00+02:00', v: 1 },
    { id: '11', a: 0, d: '2027-09-17', t: '2027-09-17T22:00:00+02:00', e: '2027-09-17T22:30:00+02:00', v: 2 },
    { id: '12', a: 1, d: '2027-09-16', t: '2027-09-16T21:00:00+02:00', e: null, v: 1 },
    { id: '13', a: 2, d: '2027-09-17', t: '2027-09-17T23:30:00+02:00', e: '2027-09-18T00:30:00+02:00', v: 2 },
    { id: '14', a: 3, d: '2027-09-17', t: '2027-09-17T19:00:00+02:00', e: '2027-09-17T19:30:00+02:00', v: 1 } ] };
const mine = { rate: { 1: 2, 2: 2, 3: 3, 4: 1 }, rateSeen: { 1: 1, 2: 4 }, fav: new Set([1]),
               tags: { 1: ['tanzbar', 'Stimme'], 2: ['tanzbar'] }, note: { 2: 'zu  laut' } };
const b = bilanz(data, mine, new Set(['10', '11', '12', '13']));

ok('Vier Konzerte, drei Acts, Alpha zweimal', b.konzerte.length === 4 && b.acts.length === 3 && b.acts.find((a) => a.act.n === 'Alpha').mal === 2);
ok('Minuten: 45 + 30 + 30 (ohne Ende) + 60 über Mitternacht', b.minuten === 165 && b.dauer === '2 h 45 min', b.dauer);
ok('Rang nach Urteil, ohne Urteil nach der Erwartung: Alpha (1), Gamma (3), Beta (4)',
   b.topActs.map((a) => a.act.n).join() === 'Alpha,Gamma,Beta', b.topActs.map((a) => `${a.act.n}:${a.note}`).join());
ok('Besser als erwartet: Alpha (2 → 1); schlechter: Beta (2 → 4)',
   b.besser.map((a) => a.act.n).join() === 'Alpha' && b.schlechter.map((a) => a.act.n).join() === 'Beta');
ok('Spielorte nach Konzerten, bei Gleichstand der bessere Schnitt: Molotow (1 und 4) hinter Docks (1 und 3)',
   b.spielorte.map((s) => `${s.ort.n} ${s.konzerte} ${s.schnitt}`).join(' | ') === 'Docks 2 2 | Molotow 2 2.5', b.spielorte.map((s) => `${s.ort.n} ${s.schnitt}`).join());
ok('Etiketten gezählt: tanzbar 2, Stimme 1', b.etiketten.map((e) => `${e.wort}${e.n}`).join() === 'tanzbar2,Stimme1');
ok('Ein Act ohne Urteil wird genannt', b.ohneUrteil === 1 && b.tage.length === 2);
ok('Nichts gesehen: leere Bilanz ohne Absturz', bilanz(data, mine, new Set()).konzerte.length === 0);

const bl = blaetter(data, mine, b);
ok('Vier Blätter', bl.map((x) => x.name).join('|') === 'Konzerte gesehen|Acts|Spielorte|Line-up komplett');
ok('Konzerte: Kopf und vier Zeilen, Minuten als Zahl, Notiz mit einfachen Leerzeichen',
   bl[0].rows.length === 5 && bl[0].rows[1][4] === 45 && bl[0].rows[2][12] === 'zu laut' && bl[0].rows[2][3] === '');
const kopf = bl[1].rows[0], alpha = bl[1].rows[1];
ok('Acts: Erwartung, Urteil und Unterschied stehen als Zahlen da',
   alpha[kopf.indexOf('Erwartung')] === 2 && alpha[kopf.indexOf('Urteil')] === 1 && alpha[kopf.indexOf('Unterschied')] === -1
   && alpha[kopf.indexOf('Favorit')] === 'ja' && alpha[kopf.indexOf('Etiketten')] === 'tanzbar, Stimme');
ok('Line-up komplett: alle fünf Auftritte, der nicht gesehene ohne Haken',
   bl[3].rows.length === 6 && bl[3].rows.find((r) => r[4] === 'Delta')[11] === '' && bl[3].rows.find((r) => r[4] === 'Beta')[11] === 'ja');
const bytes = build(bl);
ok('Daraus entsteht eine ZIP-Datei mit acht Teilen', bytes[0] === 0x50 && bytes[1] === 0x4B
   && new DataView(bytes.buffer).getUint16(bytes.length - 12, true) === 9, String(new DataView(bytes.buffer).getUint16(bytes.length - 12, true)));

console.log('\n' + (fails ? `FEHLGESCHLAGEN: ${fails}` : 'ALLE PRUEFUNGEN BESTANDEN'));
process.exit(fails ? 1 : 0);
