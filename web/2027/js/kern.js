/* Rechnung ohne Oberflaeche: Noten, Filter, Team-Sicht, Hinweis aus dem
   Vorjahr. Laeuft unveraendert in node (tests27/test_kern.mjs). */

export const NOTEN = [[1, 'sehr gut'], [1.5, 'sehr gut bis gut'], [2, 'gut'],
                      [2.5, 'gut bis geht so'], [3, 'geht so'], [4, 'eher nicht'],
                      [5, 'gar nicht']];
/* 1,5 zaehlt in Farbe und Filter zur 1, 2,5 zur 2. */
export const eimer = (r) => Math.floor(+r) || 0;
export const notenText = (r) => (r ? String(r).replace('.', ',') : '');
/* Jede der sieben Noten hat ihre eigene Farbe (Wunsch von Lars): '1', '15', '2', '25', '3', '4', '5'. */
export const stufe = (r) => (+r ? String(+r).replace('.', '') : '');
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* Nur was wirklich ein Player wird: einzelne Acts tragen ein "…/artist/"
   ohne Kennung oder eine YouTube-Adresse im Spotify-Feld. */
export function spotifyEmbed(url) {
  const m = String(url || '').match(/spotify\.com\/(?:intl-[a-z]+\/)?(artist|track|album)\/([A-Za-z0-9]{10,})/);
  return m ? `https://open.spotify.com/embed/${m[1]}/${m[2]}` : null;
}

const falten = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/* Die Filter der Liste. Nur die wichtigen (Auswahl von Lars), und jeder
   laesst sich umkehren: "alles ausser". noten und genres sind Listen, fav und
   beide kennen drei Zustaende: 0 aus, 1 nur, -1 ohne. */
export const leererFilter = () => ({ noten: [], notenNicht: false, genres: [], genresNicht: false, fav: 0, beide: 0, gesehen: 0 });
export const filterAktiv = (f) => !!(f && (f.noten.length || f.genres.length || f.fav || f.beide || f.gesehen));

/* "Beide": ein Act, den man selbst UND jemand im Team will - beide Favorit
   oder beide Note 1 bis 2 (ueber den Eimer, 2,5 zaehlt zur 2). */
export function beideWollen(id, mine, andere) {
  const will = (rate, fav) => fav || (eimer(rate) >= 1 && eimer(rate) <= 2);
  return will(mine.rate[id], mine.fav.has(id))
    && (andere || []).some((o) => will((o.rate || {})[id], (o.fav || []).includes(id)));
}

export function passt(a, f, mine, andere) {
  if (!f) return true;
  if (f.noten.length) {
    const drin = f.noten.includes(eimer(mine.rate[a.id]));      // 0 = unbewertet
    if (drin === !!f.notenNicht) return false;
  }
  if (f.genres.length) {
    const eigene = a.g && a.g.length ? a.g : [-1];               // -1 = ohne Angabe
    const drin = eigene.some((g) => f.genres.includes(g));
    if (drin === !!f.genresNicht) return false;
  }
  if (f.fav && mine.fav.has(a.id) !== (f.fav === 1)) return false;
  if (f.beide && beideWollen(a.id, mine, andere) !== (f.beide === 1)) return false;
  // Gesehen gilt fuers Team: mine.gesehenActs fasst die eigenen Haken und die der anderen.
  if (f.gesehen && !!(mine.gesehenActs && mine.gesehenActs.has(a.id)) !== (f.gesehen === 1)) return false;
  return true;
}

/* Welche Acts die Liste zeigt: Filter und Suche, alphabetisch. */
export function sichtbar(data, { f = null, q = '' } = {}, mine, andere = []) {
  const such = falten(q).trim();
  return data.acts.filter((a) => {
    if (!passt(a, f, mine, andere)) return false;
    if (!such) return true;
    const heu = falten([a.n, a.c, ...(a.g || []).map((i) => data.genres[i])].join(' '));
    return heu.includes(such);
  }).sort((x, y) => falten(x.n).localeCompare(falten(y.n)));
}

export function zaehlen(data, mine) {
  return { alle: data.acts.length,
           offen: data.acts.filter((a) => !mine.rate[a.id]).length,
           fav: data.acts.filter((a) => mine.fav.has(a.id)).length };
}

/* Was das Team zu einem Act sagt. Verdeckt, solange man selbst nicht
   bewertet hat - sonst bewertet man die Meinung der anderen mit. */
export function teamZuAct(actId, andere, eigeneNote, aufgedeckt = false) {
  const noten = [];
  let favs = 0;
  for (const o of andere || []) {
    const v = +((o.rate || {})[actId]) || 0;
    if (v) noten.push({ name: o.name || 'Team', note: v });
    if ((o.fav || []).includes(actId)) favs += 1;
  }
  if (!noten.length && !favs) return null;
  // Aufdecken ist ein bewusster Tipp: dann sieht man die Noten auch ohne eigene.
  if (!eigeneNote && !aufgedeckt) return { verdeckt: true };
  const alle = noten.map((n) => n.note).concat(eigeneNote ? [+eigeneNote] : []);
  const schnitt = noten.length
    ? Math.round(alle.reduce((s, n) => s + n, 0) / alle.length * 10) / 10 : null;
  return { verdeckt: false, noten, favs, schnitt, mitMir: !!eigeneNote };
}

/* Das eigene Team-Dokument. Feldnamen nach DATENVERTRAG.md - die Uhr liest
   dieselben. seen/seenShow/filters bleiben leer, bis es Spielzeiten gibt. */
export function meinDokument(mine, name) {
  return { name: name || 'Web', fav: [...mine.fav],
           seen: [...(mine.eigeneGesehenActs || [])], seenShow: [...(mine.seenShow || [])],
           rate: mine.rate, rateSeen: mine.rateSeen || {}, filters: [],
           tags: mine.tags || {},             // Etiketten je Act - im Team geteilt
           fest: [...(mine.fest || [])],      // was man fuer den Abend festgehalten hat - das Team sieht es
           at: new Date().toISOString() };
}

const EINSATZ = { ak: 'Abendkasse', vvk: 'Vorverkauf', sp: 'Spotify folgen',
                  cute: 'Niedlichkeitsbonus', berlin: 'Konzert in Berlin' };

/* War der Act im Vorjahr dabei, zeigt die App, was man damals von ihm
   hielt. Ein Hinweis, keine Note: bewertet wird 2027 neu. */
export function hinweisVorjahr(act, alt) {
  const eintrag = Object.entries(act.frueher || {})[0];
  if (!eintrag || !alt) return null;
  const [jahr, id] = eintrag;
  const note = +((alt.rate || {})[id]) || 0;
  const c = (alt.commit || {})[id] || null;
  const gesehen = (alt.seen || []).includes(id);
  const einsatz = c ? Object.keys(EINSATZ).filter((k) => c[k]).map((k) => EINSATZ[k])
    .concat(c.price ? [`Ticket bis ${c.price} €`] : []) : [];
  return { jahr, note, gesehen, einsatz,
           text: [`${jahr} dabei`, note ? `Note ${notenText(note)}` : 'ohne Note',
                  gesehen ? 'gesehen' : null, ...einsatz].filter(Boolean).join(' · ') };
}

/* Zwei Zeichen je Spielort, fuer Karte und Zeitleiste. Unveraendert aus der
   App 2026 uebernommen, damit dieselben Haeuser dieselben Kuerzel tragen. */
const CODE_SKIP = new Set([
  'club', 'bar', 'hall', 'halle', 'theater', 'kirche', 'saal', 'haus',
  'restaurant', 'cafe', 'café', 'kiez', 'hamburg', 'st', 'der', 'die', 'das',
  'den', 'dem', 'und', 'im', 'am', 'an', 'in', 'zur', 'zum', 'auf', 'the',
  'of', 'bei', 'beim', 'von', 'vor', 'kleine', 'grosse', 'große', 'neue',
]);

export function ortsKuerzel(venues) {
  const words = (n) => String(n || '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/).filter(Boolean);

  /* Kandidaten in der Reihenfolge, in der sie versucht werden. */
  function candidates(name) {
    const all = words(name);
    const sig = all.filter((w) => !CODE_SKIP.has(w.toLowerCase()));
    const use = sig.length ? sig : all;
    const out = [];

    /* Nebenraeume heissen "Haus / Raum" ("Mojo Club / Mojo Jazz Café").
       Dann ist der Anfangsbuchstabe des Hauses plus der des ERSTEN eigenen
       Wortes des Raumes das sprechendste Kuerzel: MJ, nicht MM. */
    const parts = String(name || '').split('/');
    if (parts.length >= 2) {
      const head = words(parts[0]).filter((w) => !CODE_SKIP.has(w.toLowerCase()));
      const seen = new Set(words(parts[0]).map((w) => w.toLowerCase()));
      const tail = words(parts.slice(1).join(' '))
        .filter((w) => !seen.has(w.toLowerCase())
                       && !CODE_SKIP.has(w.toLowerCase()));
      if (head[0] && tail[0]) out.push(head[0][0] + tail[0][0]);
    }

    if (use.length >= 2) out.push(use[0][0] + use[1][0]);
    if (use[0] && use[0].length >= 2) out.push(use[0].slice(0, 2));
    if (use[0]) {
      // Erster Buchstabe plus jeder weitere Buchstabe desselben Wortes -
      // "Molotow" ergibt so MO, ML, MT, MW ...
      for (const c of use[0].slice(1)) out.push(use[0][0] + c);
    }
    if (all.length >= 2) out.push(all[0][0] + all[1][0]);
    if (use[0]) for (let d = 2; d <= 9; d++) out.push(use[0][0] + d);
    return out.map((c) => c.toUpperCase());
  }

  // Nach Namen sortiert vergeben, nicht nach Array-Position: dann bleibt ein
  // Kuerzel gleich, auch wenn das Line-up neue Haeuser dazwischenschiebt.
  const order = venues.map((v, i) => [i, v])
    .filter(([, v]) => v)
    .sort((a, b) => String(a[1].n).localeCompare(String(b[1].n), 'de'));

  const codes = [];
  const taken = new Set();
  for (const [i, v] of order) {
    let code = candidates(v.n).find((c) => !taken.has(c));
    if (!code) code = 'X' + (taken.size % 10);      // sollte nie eintreten
    taken.add(code);
    codes[i] = code;
  }
  return codes;
}

/* Etiketten: fertige Woerter zum Antippen, statt im Club einen Satz zu tippen.
   Die Vorauswahl stammt von Lars; die Abkuerzung steht in der Programmliste,
   wo fuer das ganze Wort kein Platz ist. Eigene Woerter kuerzt die App selbst. */
export const ETIKETTEN = [
  ['für die Location', 'Loc'], ['zu viel Elektro', 'Elek'], ['im Vorbeigehen', 'Vorb'],
  ['könnte süß sein', 'süß'], ['scheppert ordentlich', 'schep'], ['live besser', 'live+'],
  ['Stimme', 'Stim'], ['tanzbar', 'tanz'], ['zu voll', 'voll'], ['zu leise', 'leise'],
];
export const kurzwort = (wort) => (ETIKETTEN.find((e) => e[0] === wort) || [null, String(wort).trim().slice(0, 5)])[1];

/* Gesehene Konzerte, zu denen das Urteil noch fehlt - fuer den Rueckblick.
   Gezaehlt wird je Act einmal, mit seinem letzten abgehakten Auftritt. */
export function ohneUrteil(data, mine) {
  const out = new Map();
  for (const sh of data.shows) {
    if (!mine.seenShow.has(String(sh.id))) continue;
    const act = data.acts[sh.a];
    if (mine.rateSeen[act.id]) continue;
    out.set(act.id, { act, sh });
  }
  return [...out.values()];
}

/* Vielversprechende zuerst: aus den eigenen Noten wird je Genre ein Schnitt,
   und die offenen Acts stehen nach dem Schnitt ihrer Genres. Gerechnet wird
   nur auf dem Geraet. Erst ab AB_NOTEN Noten - darunter waere es Kaffeesatz -,
   und ein Genre zaehlt erst mit drei Noten. Gibt null zurueck, solange es zu
   wenig Noten gibt; dann bleibt es beim Alphabet. */
export const AB_NOTEN = 20;
export function vielversprechend(data, mine, acts) {
  const jeGenre = new Map();
  let summe = 0, anzahl = 0;
  for (const a of data.acts) {
    const r = +mine.rate[a.id];
    if (!r) continue;
    summe += r; anzahl += 1;
    for (const g of a.g || []) {
      const e = jeGenre.get(g) || { s: 0, n: 0 };
      e.s += r; e.n += 1; jeGenre.set(g, e);
    }
  }
  if (anzahl < AB_NOTEN) return null;
  const gesamt = summe / anzahl;
  const wert = (a) => {
    const bekannt = (a.g || []).map((g) => [g, jeGenre.get(g)]).filter(([, e]) => e && e.n >= 3);
    if (!bekannt.length) return { w: gesamt, grund: '' };
    const w = bekannt.reduce((x, [, e]) => x + e.s / e.n, 0) / bekannt.length;
    const [g, e] = bekannt.sort((x, y) => x[1].s / x[1].n - y[1].s / y[1].n)[0];
    return { w, grund: `${data.genres[g]}: bei dir Ø ${notenText(Math.round(e.s / e.n * 10) / 10)}` };
  };
  return acts.map((a) => ({ a, ...wert(a) })).sort((x, y) => (x.w - y.w) || falten(x.a.n).localeCompare(falten(y.a.n)));
}
