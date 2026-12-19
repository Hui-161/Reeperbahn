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

/* opt.wert(act, note) liefert den Wert, nach dem ausgewaehlt und geordnet
   wird - fuer die gemeinsame Zeitleiste ist das der Schnitt im Team. Ohne
   opt.wert zaehlt die eigene Note. Was festgehalten ist (mine.fest), steht
   immer drin; was fuer heute herausgenommen ist (mine.raus), bleibt sichtbar
   und tritt nur zurueck. Wunsch-Act: Note 1 bis 2 oder Favorit. */
export function auswahl(data, tag, mine, bis = 3, opt = {}) {
  const out = [];
  for (const sh of data.shows) {
    if (sh.d !== tag || sh.tbd) continue;
    const act = data.acts[sh.a];
    const note = +mine.rate[act.id] || 0;
    const fav = mine.fav.has(act.id);
    const sid = String(sh.id);
    const fest = !!(mine.fest && mine.fest.has(sid));
    const wert = opt.wert ? opt.wert(act, note) : note;
    if (!fest && !(wert && eimer(wert) <= bis) && !fav) continue;
    const z = spielzeit(sh, tag);
    if (z) {
      out.push({ sh, act, note, wert, fav, fest, raus: !fest && !!(mine.raus && mine.raus.has(sid)),
                 wunsch: fav || (eimer(note) >= 1 && eimer(note) <= 2), ...z });
    }
  }
  return out;
}

/* Konflikte: zwei Wunsch-Acts, die sich um mehr als `toleranz` Minuten
   ueberschneiden. Kein Konflikt mehr, sobald man sich entschieden hat: einer
   festgehalten, einer herausgenommen - oder BEIDE festgehalten, denn
   Festhalten geht vor (man kann bei beiden kurz sein). */
export function konflikte(kaesten, toleranz = 0) {
  const w = kaesten.filter((x) => x.wunsch && !x.raus).sort((x, y) => x.start - y.start);
  const out = [];
  for (let i = 0; i < w.length; i++) {
    for (let j = i + 1; j < w.length; j++) {
      const a = w[i], b = w[j];
      const minuten = Math.min(a.ende, b.ende) - Math.max(a.start, b.start);
      if (minuten <= toleranz || a.act.id === b.act.id) continue;
      if (a.fest || b.fest) continue;
      out.push({ a, b, minuten });
    }
  }
  return out;
}

/* Die anderen Termine desselben Acts - fuer "auch Sa 21:00" und "letzte Chance". */
export function weitere(data, sh) {
  return data.shows.filter((s) => s.a === sh.a && !s.tbd && String(s.id) !== String(sh.id))
    .sort((x, y) => String(x.t).localeCompare(String(y.t)));
}

/* Mit welchen Wunsch-Acts ein Auftritt kollidiert - fuer die Frage, ob der
   zweite Termin die bessere Wahl waere. */
export function kollidiertMit(data, sh, mine, toleranz = 0) {
  const z = spielzeit(sh, sh.d);
  if (!z) return [];
  return auswahl(data, sh.d, mine, 5).filter((x) => x.wunsch && !x.raus && x.sh.a !== sh.a
    && Math.min(x.ende, z.ende) - Math.max(x.start, z.start) > toleranz);
}

/* Spuren verteilen: die beste Note zuerst, und jede bekommt die am weitesten
   links liegende freie Spur. So steht links, wohin man am liebsten will, und
   was sich ueberschneidet, steht nebeneinander. */
export function leiste(data, tag, mine, bis = 3, opt = {}) {
  // Festgehaltenes zuerst (ganz links), Herausgenommenes zuletzt, dazwischen nach Wert.
  const rang = (x) => (x.fest ? 0 : (x.raus ? 2 : 1));
  const k = auswahl(data, tag, mine, bis, opt).sort((x, y) => (rang(x) - rang(y))
    || ((x.wert || 3.5) - (y.wert || 3.5)) || ((y.fav ? 1 : 0) - (x.fav ? 1 : 0))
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

/* Vorschlag fuer den Abend: die wertvollste Folge von Auftritten, die sich
   hoechstens um `toleranz` Minuten ueberschneiden. Ohne Fusswege - die
   Wegerechnung von 2026 ist bewusst nicht uebernommen (FUNKTIONEN.md). Was
   festgehalten ist, steht immer drin; was herausgenommen ist, nie.
   Klassische gewichtete Intervallplanung: nach Ende sortiert, je Auftritt die
   beste Kette, die mit ihm endet. */
const WERT = { 1: 10, 1.5: 8, 2: 6, 2.5: 4, 3: 2 };
export function vorschlag(kaesten, toleranz = 0) {
  const k = kaesten.filter((x) => !x.raus).sort((x, y) => x.ende - y.ende || x.start - y.start);
  const wert = (x) => (x.fest ? 1000 : (WERT[x.note] || (x.note ? 1 : 0)) + (x.fav ? 3 : 0));
  const beste = [], von = [];
  for (let i = 0; i < k.length; i++) {
    beste[i] = wert(k[i]); von[i] = -1;
    for (let j = 0; j < i; j++) {
      if (k[j].ende - toleranz <= k[i].start && beste[j] + wert(k[i]) > beste[i]) { beste[i] = beste[j] + wert(k[i]); von[i] = j; }
    }
  }
  let i = beste.indexOf(Math.max(...beste, -1));
  const out = [];
  while (i >= 0) { out.unshift(k[i]); i = von[i]; }
  return out;
}
