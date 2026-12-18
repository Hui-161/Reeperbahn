/* Die Karte, gerechnet ohne Oberflaeche: was laeuft zu einer Uhrzeit an
   welchem Spielort, und wie gut ist es nach den eigenen Noten. Daraus
   bekommt jeder Spielort seine Farbe und seine Zahl. */
import { eimer } from './kern.js';
import { spielzeit } from './zeit.js';

/* Erste und letzte Minute des Festivaltags, fuer den Regler. */
export function spanne(data, tag) {
  let t0 = Infinity, t1 = -Infinity;
  for (const sh of data.shows) {
    if (sh.d !== tag) continue;
    const z = spielzeit(sh, tag);
    if (z) { t0 = Math.min(t0, z.start); t1 = Math.max(t1, z.ende); }
  }
  return t0 === Infinity ? null : { t0, t1 };
}

/* Je Spielort: was um `min` laeuft, was danach kommt, und der Zustand.
   zustand: 'r1'…'r5' (beste eigene Note des Laufenden, ueber den Eimer),
   'offen' (es laeuft etwas Unbewertetes) oder 'leer' (gerade nichts). */
export function lage(data, tag, min, mine) {
  const out = new Map();
  for (const sh of data.shows) {
    if (sh.d !== tag || sh.v == null) continue;
    const z = spielzeit(sh, tag);
    if (!z) continue;
    const act = data.acts[sh.a];
    if (!out.has(sh.v)) out.set(sh.v, { laeuft: [], danach: [] });
    const e = { sh, act, note: +mine.rate[act.id] || 0, fav: mine.fav.has(act.id), ...z };
    if (z.start <= min && min < z.ende) out.get(sh.v).laeuft.push(e);
    else if (z.start > min) out.get(sh.v).danach.push(e);
  }
  for (const o of out.values()) {
    o.danach.sort((a, b) => a.start - b.start);
    const noten = o.laeuft.map((e) => e.note).filter(Boolean);
    o.beste = noten.length ? Math.min(...noten) : 0;
    o.zustand = !o.laeuft.length ? 'leer' : (o.beste ? 'r' + eimer(o.beste) : 'offen');
  }
  return out;
}
