/* Prueft die Rechnung der App 2027 ohne Browser.  node tests27/test_kern.mjs */
import fs from 'node:fs';
import { eimer, notenText, stufe, ortsKuerzel, leererFilter, filterAktiv, beideWollen, ETIKETTEN, kurzwort, ohneUrteil, vielversprechend, AB_NOTEN, spotifyEmbed, sichtbar, zaehlen, teamZuAct, meinDokument,
         hinweisVorjahr } from '../web/2027/js/kern.js';

let fails = 0;
const ok = (name, cond, extra = '') => {
  console.log((cond ? '  OK   ' : '  FAIL ') + name + (extra ? '  ' + extra : ''));
  if (!cond) fails++;
};

const data = { genres: ['Indie', 'Pop', 'Hip-Hop/Rap'], acts: [
  { id: 1, n: 'Zebra', c: 'DE', g: [0] }, { id: 2, n: 'Ärger', c: 'AT', g: [2] },
  { id: 3, n: 'alpha', c: 'GB', g: [0, 1], frueher: { 2026: 77 } } ] };
const mine = { rate: { 1: 1.5 }, rateSeen: {}, fav: new Set([3]), note: {} };

ok('Eimer: 1,5 zählt zur 1, 2,5 zur 2, leer ist 0', eimer(1.5) === 1 && eimer(2.5) === 2 && eimer(undefined) === 0);
ok('Note mit Komma', notenText(2.5) === '2,5' && notenText(0) === '');
ok('Spotify: Künstler-Link wird zum Player',
   spotifyEmbed('https://open.spotify.com/intl-de/artist/4KfTSPmiPutKQOrDDwrjuw?si=x')
   === 'https://open.spotify.com/embed/artist/4KfTSPmiPutKQOrDDwrjuw');
ok('Spotify: Link ohne Kennung und fremde Adresse ergeben keinen Player',
   spotifyEmbed('https://open.spotify.com/artist/') === null && spotifyEmbed('https://youtube.com/x') === null
   && spotifyEmbed(null) === null);

ok('Liste alphabetisch, Umlaut bei A, Großschreibung egal',
   sichtbar(data, {}, mine).map((a) => a.n).join(',') === 'alpha,Ärger,Zebra',
   sichtbar(data, {}, mine).map((a) => a.n).join(','));
const F = (x) => ({ ...leererFilter(), ...x });
const ids = (f, andere) => sichtbar(data, { f }, mine, andere).map((a) => a.id).join();
ok('Leerer Filter zeigt alles und gilt als aus', ids(leererFilter()) === '3,2,1' && !filterAktiv(leererFilter()));
ok('Filter Note: unbewertet (0) lässt Bewertete weg', ids(F({ noten: [0] })) === '3,2');
ok('Filter Note 1 fasst die 1,5 mit; umgekehrt bleibt der Rest',
   ids(F({ noten: [1] })) === '1' && ids(F({ noten: [1], notenNicht: true })) === '3,2');
ok('Filter Genre, mehrere, und „ohne Angabe“ (-1)',
   ids(F({ genres: [0] })) === '3,1' && ids(F({ genres: [1, 2] })) === '3,2'
   && sichtbar({ genres: [], acts: [{ id: 9, n: 'x', g: [] }] }, { f: F({ genres: [-1] }) }, mine).length === 1);
ok('Genre umgekehrt: alles außer Indie', ids(F({ genres: [0], genresNicht: true })) === '2');
ok('♥: nur, ohne, aus', ids(F({ fav: 1 })) === '3' && ids(F({ fav: -1 })) === '2,1' && ids(F({ fav: 0 })) === '3,2,1');
const team = [{ name: 'L', rate: { 1: 2.5, 2: 1 }, fav: [3] }];
ok('Beide wollen: beide Note 1–2 (2,5 zählt zur 2) oder beide Favorit',
   beideWollen(1, mine, team) && beideWollen(3, mine, team) && !beideWollen(2, mine, team) && !beideWollen(1, mine, []));
ok('Filter Beide: nur und ohne', ids(F({ beide: 1 }), team) === '3,1' && ids(F({ beide: -1 }), team) === '2');
ok('Filter greifen zusammen', ids(F({ noten: [1], fav: -1 })) === '1' && ids(F({ noten: [1], fav: 1 })) === '');
ok('Aktiv, sobald einer gesetzt ist', filterAktiv(F({ fav: -1 })) && filterAktiv(F({ genres: [2] })));
ok('Suche findet Genre, Land und Namen ohne Akzent',
   sichtbar(data, { q: 'hip-hop' }, mine).length === 1 && sichtbar(data, { q: 'gb' }, mine)[0].id === 3
   && sichtbar(data, { q: 'arger' }, mine)[0].id === 2);
ok('Zähler', JSON.stringify(zaehlen(data, mine)) === '{"alle":3,"offen":2,"fav":1}');

const andere = [{ name: 'L', rate: { 1: 2, 2: 1 }, fav: [2] }, { name: 'M', rate: { 1: 3 }, fav: [] }];
ok('Team: niemand hat etwas gesagt -> nichts', teamZuAct(3, andere, 0) === null);
ok('Team: ohne eigene Note bleibt es verdeckt',
   JSON.stringify(teamZuAct(2, andere, undefined)) === '{"verdeckt":true}');
const t = teamZuAct(1, andere, 1.5);
ok('Team: mit eigener Note sichtbar, Schnitt aus 2, 3 und 1,5 = 2,2',
   !t.verdeckt && t.noten.length === 2 && t.schnitt === 2.2, JSON.stringify(t));
ok('Team: nur Favorit, keine Note -> kein Schnitt',
   teamZuAct(2, [{ name: 'L', rate: {}, fav: [2] }], 1).schnitt === null);

const auf = teamZuAct(2, andere, undefined, true);
ok('Team: aufgedeckt zeigt die Noten auch ohne eigene, der Schnitt ist dann ohne mich',
   !auf.verdeckt && auf.noten[0].note === 1 && auf.schnitt === 1 && auf.mitMir === false && t.mitMir === true);

const doc = meinDokument(mine, 'Ich');
ok('Team-Dokument trägt die Felder des Datenvertrags',
   ['name', 'fav', 'seen', 'seenShow', 'rate', 'rateSeen', 'filters', 'at'].every((k) => k in doc)
   && doc.fav.join() === '3' && doc.rate[1] === 1.5 && !('note' in doc));
ok('Team-Dokument: was festgehalten ist, geht mit; was herausgenommen ist, nicht',
   meinDokument({ ...mine, fest: new Set(['77']), raus: new Set(['88']) }, 'Ich').fest.join() === '77'
   && !JSON.stringify(meinDokument({ ...mine, fest: new Set(), raus: new Set(['88']) }, 'Ich')).includes('88'));

ok('Vorjahr: kein Wiederkehrer -> kein Hinweis', hinweisVorjahr(data.acts[0], { rate: {} }) === null);
const h = hinweisVorjahr(data.acts[2], { rate: { 77: 1.5 }, seen: [77], commit: { 77: { vvk: true, price: 30 } } });
ok('Vorjahr: Note, gesehen und Einsatz stehen im Hinweis',
   h.text === '2026 dabei · Note 1,5 · gesehen · Vorverkauf · Ticket bis 30 €', h.text);
ok('Vorjahr: dabei, aber nie bewertet',
   hinweisVorjahr(data.acts[2], { rate: {}, seen: [], commit: {} }).text === '2026 dabei · ohne Note');

const mitGesehen = { ...mine, gesehenActs: new Set([2]) };
ok('Filter Gesehen: nur und ohne - über die Menge, die auch die Haken des Teams fasst',
   sichtbar(data, { f: F({ gesehen: 1 }) }, mitGesehen).map((a) => a.id).join() === '2'
   && sichtbar(data, { f: F({ gesehen: -1 }) }, mitGesehen).map((a) => a.id).join() === '3,1');
const dg = meinDokument({ ...mine, seenShow: new Set(['5', '6']), eigeneGesehenActs: new Set([2]), tags: { 2: ['tanzbar'] } }, 'Ich');
ok('Team-Dokument: abgehakte Auftritte, daraus die Acts, und die Etiketten gehen mit',
   dg.seenShow.join() === '5,6' && dg.seen.join() === '2' && dg.tags[2][0] === 'tanzbar');
ok('Etiketten: die Vorauswahl von Lars ist dabei, jedes Wort hat eine eigene Abkürzung',
   ['für die Location', 'zu viel Elektro', 'im Vorbeigehen', 'könnte süß sein', 'scheppert ordentlich'].every((w) => ETIKETTEN.some((e) => e[0] === w))
   && new Set(ETIKETTEN.map((e) => e[1])).size === ETIKETTEN.length);
ok('Abkürzung: aus der Vorauswahl die feste, ein eigenes Wort wird gekürzt',
   kurzwort('zu viel Elektro') === 'Elek' && kurzwort('Gänsehaut pur') === 'Gänse');
const dz = { acts: [{ id: 1, n: 'A' }, { id: 2, n: 'B' }], shows: [{ id: '5', a: 0 }, { id: '6', a: 1 }, { id: '7', a: 1 }] };
ok('Rückblick: gesehen ohne Urteil - je Act einmal, Beurteilte fehlen',
   ohneUrteil(dz, { seenShow: new Set(['5', '6', '7']), rateSeen: { 1: 2 } }).map((e) => e.act.id).join() === '2'
   && ohneUrteil(dz, { seenShow: new Set(), rateSeen: {} }).length === 0);

/* Vielversprechende zuerst: 30 Acts, Genre 0 gut bewertet, Genre 1 schlecht. */
const dv = { genres: ['Gut', 'Mau', 'Neu'], acts: [] };
const mv = { rate: {}, fav: new Set() };
for (let i = 0; i < 12; i++) { dv.acts.push({ id: 100 + i, n: 'g' + i, g: [0] }); mv.rate[100 + i] = i % 2 ? 1 : 2; }
for (let i = 0; i < 12; i++) { dv.acts.push({ id: 200 + i, n: 'm' + i, g: [1] }); mv.rate[200 + i] = 4; }
const offenV = [{ id: 1, n: 'Zett', g: [0] }, { id: 2, n: 'Anna', g: [1] }, { id: 3, n: 'Mitte', g: [2] }, { id: 4, n: 'Beides', g: [0, 1] }];
dv.acts.push(...offenV);
const vv = vielversprechend(dv, mv, offenV);
ok('Vielversprechend: das gut bewertete Genre zuerst, das schlechte zuletzt, Unbekanntes dazwischen',
   vv.map((x) => x.a.n).join() === 'Zett,Beides,Mitte,Anna', vv.map((x) => `${x.a.n}:${x.w.toFixed(2)}`).join(' '));
ok('Der Grund nennt das Genre und den eigenen Schnitt', vv[0].grund === 'Gut: bei dir Ø 1,5' && vv[2].grund === '', vv[0].grund);
ok(`Unter ${AB_NOTEN} Noten gibt es keine Reihenfolge - dann bleibt es beim Alphabet`,
   vielversprechend(dv, { rate: Object.fromEntries(Object.entries(mv.rate).slice(0, AB_NOTEN - 1)), fav: new Set() }, offenV) === null);

ok('Stufe: jede der sieben Noten hat ihre eigene', [1, 1.5, 2, 2.5, 3, 4, 5].map(stufe).join() === '1,15,2,25,3,4,5' && stufe(0) === '');
const orte26 = JSON.parse(fs.readFileSync('web/2026/data/lineup.json', 'utf8')).venues;
const kz = ortsKuerzel(orte26);
ok('Kürzel: zwei Zeichen je Spielort, keines doppelt',
   kz.length === orte26.length && kz.every((c) => /^[A-Z0-9ÄÖÜ]{2}$/.test(c)) && new Set(kz).size === kz.length, kz.slice(0, 8).join(' '));
ok('Kürzel bleiben gleich, wenn ein neues Haus dazukommt',
   ortsKuerzel([...orte26, { n: 'Zzz Neues Haus' }]).slice(0, orte26.length).join() === kz.join());

console.log('\n' + (fails ? `FEHLGESCHLAGEN: ${fails}` : 'ALLE PRUEFUNGEN BESTANDEN'));
process.exit(fails ? 1 : 0);
