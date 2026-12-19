/* Zeitleiste eines Festivalabends, gerechnet ohne Oberflaeche.
   Welche Auftritte stehen drin, wo auf der Zeitachse, in welcher Spur -
   und das richtet sich nach den eigenen Noten. Erkenntnisse aus 2026:
   echte Spielzeiten statt einer Annahme, und ein Festivaltag endet nicht
   um Mitternacht. */
import { eimer } from './kern.js';

const OHNE_ENDE_MIN = 30;      // Ersatz, wo die Quelle kein Ende nennt
const TAG_ENDET_UM = 6 * 60;   // vor 6 Uhr zaehlt noch der Vorabend

/* Minuten seit Mitternacht des FESTIVALTAGS. Gelesen aus dem Text und nicht
   ueber Date: "…T00:30:00+02:00" traegt die Ortszeit des Festivals schon in
   sich, ein Date rechnete sie in die Zeitzone des Telefons um. */
export function festMinute(iso, tag) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(iso || '');
  if (!m) return null;
  return (+m[2]) * 60 + (+m[3]) + (m[1] !== tag ? 1440 : 0);
}
export const uhr = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/* Die Auftritte eines Tages, die zur eigenen Auswahl gehoeren: Note bis
   `bis` (ueber den Eimer, 1,5 zaehlt zur 1) oder Favorit. Unbewertete ohne
   Herz bleiben draussen - die Leiste soll zeigen, was man will. */
/* Beginn und Ende eines Auftritts in Festivalminuten. Ohne Endzeit gilt der
   Ersatzwert, und das wird gesagt. null, wenn es keine Uhrzeit gibt. */
export function spielzeit(sh, tag) {
  if (sh.tbd) return null;
  const start = festMinute(sh.t, tag);
  if (start == null) return null;
  const e = festMinute(sh.e, tag);
  const echt = e != null && e > start;
  return { start, ende: echt ? e : start + OHNE_ENDE_MIN, geschaetzt: !echt };
}

export function auswahl(data, tag, mine, bis = 3) {
  const out = [];
  for (const sh of data.shows) {
    if (sh.d !== tag || sh.tbd) continue;
    const act = data.acts[sh.a];
    const note = +mine.rate[act.id] || 0;
    const fav = mine.fav.has(act.id);
    if (!(note && eimer(note) <= bis) && !fav) continue;
    const z = spielzeit(sh, tag);
    if (z) out.push({ sh, act, note, fav, ...z });
  }
  return out;
}

/* Spuren verteilen: die beste Note zuerst, und jede bekommt die am weitesten
   links liegende freie Spur. So steht links, wohin man am liebsten will, und
   was sich ueberschneidet, steht nebeneinander. */
export function leiste(data, tag, mine, bis = 3) {
  const k = auswahl(data, tag, mine, bis).sort((x, y) =>
    ((x.note || 3.5) - (y.note || 3.5)) || ((y.fav ? 1 : 0) - (x.fav ? 1 : 0))
    || (x.start - y.start) || x.act.n.localeCompare(y.act.n));
  const spuren = [];                      // je Spur die belegten [start, ende)
  for (const x of k) {
    let i = spuren.findIndex((belegt) => belegt.every(([s, e]) => x.ende <= s || x.start >= e));
    if (i < 0) { i = spuren.length; spuren.push([]); }
    spuren[i].push([x.start, x.ende]);
    x.spur = i;
  }
  if (!k.length) return { kaesten: [], spuren: 0, t0: 0, t1: 0 };
  const t0 = Math.floor(Math.min(...k.map((x) => x.start)) / 60) * 60;
  const t1 = Math.ceil(Math.max(...k.map((x) => x.ende)) / 60) * 60;
  return { kaesten: k.sort((x, y) => x.start - y.start || x.spur - y.spur), spuren: spuren.length, t0, t1 };
}

/* Welcher Festivaltag gerade laeuft und wie spaet es dort ist - null, wenn
   keiner. Um 00:30 am Donnerstag laeuft noch der Mittwochabend. */
export function jetzt(tage, now = new Date()) {
  let min = now.getHours() * 60 + now.getMinutes();
  const d = new Date(now);
  if (min < TAG_ENDET_UM) { d.setDate(d.getDate() - 1); min += 1440; }
  const tag = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return tage.includes(tag) ? { tag, min } : null;
}

/* Die Programmliste: Auftritte nach Tag und Uhrzeit, mit einer Ueberschrift je
   Stunde - das Vorbild ist die Liste der App 2026. `acts` ist die Menge der
   Act-Kennungen, die Suche und Filter uebrig lassen; `tag` null heisst alle
   Tage. Auftritte ohne Uhrzeit stehen am Ende ihres Tages. */
export function programm(data, tag, acts) {
  const zeilen = [];
  for (const sh of data.shows) {
    const act = data.acts[sh.a];
    if ((tag && sh.d !== tag) || !acts.has(act.id)) continue;
    const z = spielzeit(sh, sh.d);
    zeilen.push({ sh, act, start: z ? z.start : Infinity, ende: z ? z.ende : null });
  }
  zeilen.sort((x, y) => String(x.sh.d).localeCompare(String(y.sh.d)) || (x.start - y.start)
    || x.act.n.localeCompare(y.act.n));
  let kopf = null;
  for (const e of zeilen) {
    const k = `${e.sh.d}|${e.start === Infinity ? 'offen' : Math.floor(e.start / 60)}`;
    e.kopf = k !== kopf ? { tag: e.sh.d, stunde: e.start === Infinity ? null : Math.floor(e.start / 60) % 24 } : null;
    kopf = k;
  }
  return zeilen;
}
