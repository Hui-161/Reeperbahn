/* Prueft die Rechnung der App 2027 ohne Browser.  node tests27/test_kern.mjs */
import { eimer, notenText, spotifyEmbed, sichtbar, zaehlen, teamZuAct, meinDokument,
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
ok('Filter "offen" lässt Bewertete weg', sichtbar(data, { filter: 'offen' }, mine).map((a) => a.id).join() === '3,2');
ok('Filter "fav"', sichtbar(data, { filter: 'fav' }, mine).map((a) => a.id).join() === '3');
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

const doc = meinDokument(mine, 'Ich');
ok('Team-Dokument trägt die Felder des Datenvertrags',
   ['name', 'fav', 'seen', 'seenShow', 'rate', 'rateSeen', 'filters', 'at'].every((k) => k in doc)
   && doc.fav.join() === '3' && doc.rate[1] === 1.5 && !('note' in doc));

ok('Vorjahr: kein Wiederkehrer -> kein Hinweis', hinweisVorjahr(data.acts[0], { rate: {} }) === null);
const h = hinweisVorjahr(data.acts[2], { rate: { 77: 1.5 }, seen: [77], commit: { 77: { vvk: true, price: 30 } } });
ok('Vorjahr: Note, gesehen und Einsatz stehen im Hinweis',
   h.text === '2026 dabei · Note 1,5 · gesehen · Vorverkauf · Ticket bis 30 €', h.text);
ok('Vorjahr: dabei, aber nie bewertet',
   hinweisVorjahr(data.acts[2], { rate: {}, seen: [], commit: {} }).text === '2026 dabei · ohne Note');

console.log('\n' + (fails ? `FEHLGESCHLAGEN: ${fails}` : 'ALLE PRUEFUNGEN BESTANDEN'));
process.exit(fails ? 1 : 0);
