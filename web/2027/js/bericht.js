/* Was vom Festival bleibt, gerechnet ohne Oberflaeche: die Bilanz fuer den
   Bericht und die Blaetter fuer die Excel-Datei. Gesehen gilt fuers Team -
   `gesehen` ist die Menge der Auftritts-Kennungen aus eigenen Haken und denen
   der anderen. Das Urteil ist die Note NACH dem Konzert; fehlt sie, zaehlt
   die Erwartung. */
import { notenText, kurzwort } from './kern.js';
import { spielzeit } from './zeit.js';

const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const wtag = (d) => WD[new Date(d + 'T12:00:00').getDay()];
const hhmm = (iso) => (iso ? iso.slice(11, 16) : '');
const stunden = (min) => (min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}` : `${min} min`);

export function bilanz(data, mine, gesehen) {
  const konzerte = data.shows.filter((s) => gesehen.has(String(s.id)))
    .sort((x, y) => String(x.t || '').localeCompare(String(y.t || '')))
    .map((sh) => {
      const act = data.acts[sh.a], z = spielzeit(sh, sh.d);
      return { sh, act, minuten: z ? z.ende - z.start : 30, erwartung: +mine.rate[act.id] || 0, urteil: +mine.rateSeen[act.id] || 0 };
    });
  const jeAct = new Map();
  for (const k of konzerte) {
    const e = jeAct.get(k.act.id) || { act: k.act, mal: 0, termine: [], erwartung: k.erwartung, urteil: k.urteil };
    e.mal += 1; e.termine.push(k.sh); jeAct.set(k.act.id, e);
  }
  const acts = [...jeAct.values()].map((e) => ({ ...e, note: e.urteil || e.erwartung,
    etiketten: mine.tags[e.act.id] || [], notiz: mine.note[e.act.id] || '' }));
  // Rangfolge: erst das Urteil (unbeurteilt nach hinten), dann wie oft gesehen, dann der Name.
  const topActs = [...acts].sort((x, y) => ((x.note || 9) - (y.note || 9)) || (y.mal - x.mal) || x.act.n.localeCompare(y.act.n, 'de'));
  const jeOrt = new Map();
  for (const k of konzerte) {
    if (k.sh.v == null || data.venues[k.sh.v].offen) continue;
    const e = jeOrt.get(k.sh.v) || { ort: data.venues[k.sh.v], konzerte: 0, noten: [] };
    e.konzerte += 1; if (k.urteil || k.erwartung) e.noten.push(k.urteil || k.erwartung);
    jeOrt.set(k.sh.v, e);
  }
  const spielorte = [...jeOrt.values()].map((e) => ({ ...e,
    schnitt: e.noten.length ? Math.round(e.noten.reduce((s, n) => s + n, 0) / e.noten.length * 10) / 10 : null }))
    .sort((x, y) => (y.konzerte - x.konzerte) || ((x.schnitt || 9) - (y.schnitt || 9)) || x.ort.n.localeCompare(y.ort.n, 'de'));
  // Besser oder schlechter als erwartet: mindestens eine halbe Note Abstand.
  const mitBeiden = acts.filter((a) => a.erwartung && a.urteil);
  const woerter = new Map();
  for (const a of acts) for (const w of a.etiketten) woerter.set(w, (woerter.get(w) || 0) + 1);
  const minuten = konzerte.reduce((s, k) => s + k.minuten, 0);
  return {
    konzerte, acts, topActs, spielorte, minuten, dauer: stunden(minuten),
    tage: [...new Set(konzerte.map((k) => k.sh.d))].sort(),
    besser: mitBeiden.filter((a) => a.urteil <= a.erwartung - 0.5).sort((x, y) => (x.urteil - x.erwartung) - (y.urteil - y.erwartung)),
    schlechter: mitBeiden.filter((a) => a.urteil >= a.erwartung + 0.5).sort((x, y) => (y.urteil - y.erwartung) - (x.urteil - x.erwartung)),
    etiketten: [...woerter.entries()].map(([wort, n]) => ({ wort, n })).sort((x, y) => y.n - x.n || x.wort.localeCompare(y.wort, 'de')),
    ohneUrteil: acts.filter((a) => !a.urteil).length,
  };
}

/* Die Blaetter der Excel-Datei: erste Zeile die Ueberschrift, Zahlen bleiben Zahlen. */
export function blaetter(data, mine, b) {
  const g = (a) => (a.g || []).map((i) => data.genres[i]).join(', ');
  const ort = (sh) => (sh.v != null ? data.venues[sh.v].n : '');
  const konzerte = [['Tag', 'Datum', 'Beginn', 'Ende', 'Minuten', 'Act', 'Land', 'Genres', 'Spielort', 'Erwartung', 'Urteil', 'Etiketten', 'Notiz']];
  for (const k of b.konzerte) {
    konzerte.push([wtag(k.sh.d), k.sh.d, hhmm(k.sh.t), hhmm(k.sh.e), k.minuten, k.act.n, k.act.c || '', g(k.act), ort(k.sh),
                   k.erwartung || '', k.urteil || '', (mine.tags[k.act.id] || []).join(', '), String(mine.note[k.act.id] || '').replace(/\s+/g, ' ')]);
  }
  const acts = [['Rang', 'Act', 'Land', 'Genres', 'Erwartung', 'Urteil', 'Unterschied', 'Favorit', 'Wie oft gesehen', 'Etiketten', 'Notiz', 'Spotify']];
  b.topActs.forEach((a, i) => acts.push([i + 1, a.act.n, a.act.c || '', g(a.act), a.erwartung || '', a.urteil || '',
    a.erwartung && a.urteil ? Math.round((a.urteil - a.erwartung) * 10) / 10 : '', mine.fav.has(a.act.id) ? 'ja' : '', a.mal,
    a.etiketten.join(', '), a.notiz.replace(/\s+/g, ' '), a.act.sp || '']));
  const orte = [['Rang', 'Spielort', 'Konzerte gesehen', 'Ø Note', 'Kapazität', 'Adresse']];
  b.spielorte.forEach((s, i) => orte.push([i + 1, s.ort.n, s.konzerte, s.schnitt == null ? '' : s.schnitt, s.ort.cap || '', s.ort.addr || '']));
  const alle = [['Tag', 'Datum', 'Beginn', 'Ende', 'Act', 'Land', 'Genres', 'Spielort', 'Erwartung', 'Urteil', 'Favorit', 'Gesehen']];
  const gesehen = new Set(b.konzerte.map((k) => String(k.sh.id)));
  for (const sh of data.shows) {
    const a = data.acts[sh.a];
    alle.push([sh.d ? wtag(sh.d) : '', sh.d || '', sh.tbd ? '' : hhmm(sh.t), hhmm(sh.e), a.n, a.c || '', g(a), ort(sh),
               +mine.rate[a.id] || '', +mine.rateSeen[a.id] || '', mine.fav.has(a.id) ? 'ja' : '', gesehen.has(String(sh.id)) ? 'ja' : '']);
  }
  return [{ name: 'Konzerte gesehen', rows: konzerte }, { name: 'Acts', rows: acts },
          { name: 'Spielorte', rows: orte }, { name: 'Line-up komplett', rows: alle }];
}

export { notenText, kurzwort, wtag, hhmm };
