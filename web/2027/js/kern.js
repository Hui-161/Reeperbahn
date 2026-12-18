/* Rechnung ohne Oberflaeche: Noten, Filter, Team-Sicht, Hinweis aus dem
   Vorjahr. Laeuft unveraendert in node (tests27/test_kern.mjs). */

export const NOTEN = [[1, 'sehr gut'], [1.5, 'sehr gut bis gut'], [2, 'gut'],
                      [2.5, 'gut bis geht so'], [3, 'geht so'], [4, 'eher nicht'],
                      [5, 'gar nicht']];
/* 1,5 zaehlt in Farbe und Filter zur 1, 2,5 zur 2. */
export const eimer = (r) => Math.floor(+r) || 0;
export const notenText = (r) => (r ? String(r).replace('.', ',') : '');
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* Nur was wirklich ein Player wird: einzelne Acts tragen ein "…/artist/"
   ohne Kennung oder eine YouTube-Adresse im Spotify-Feld. */
export function spotifyEmbed(url) {
  const m = String(url || '').match(/spotify\.com\/(?:intl-[a-z]+\/)?(artist|track|album)\/([A-Za-z0-9]{10,})/);
  return m ? `https://open.spotify.com/embed/${m[1]}/${m[2]}` : null;
}

const falten = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/* Welche Acts die Liste zeigt. filter: 'alle' | 'offen' | 'fav'. */
export function sichtbar(data, { filter = 'alle', q = '' } = {}, mine) {
  const such = falten(q).trim();
  return data.acts.filter((a) => {
    if (filter === 'offen' && mine.rate[a.id]) return false;
    if (filter === 'fav' && !mine.fav.has(a.id)) return false;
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
export function teamZuAct(actId, andere, eigeneNote) {
  const noten = [];
  let favs = 0;
  for (const o of andere || []) {
    const v = +((o.rate || {})[actId]) || 0;
    if (v) noten.push({ name: o.name || 'Team', note: v });
    if ((o.fav || []).includes(actId)) favs += 1;
  }
  if (!noten.length && !favs) return null;
  if (!eigeneNote) return { verdeckt: true };
  const alle = noten.map((n) => n.note).concat(+eigeneNote);
  const schnitt = noten.length
    ? Math.round(alle.reduce((s, n) => s + n, 0) / alle.length * 10) / 10 : null;
  return { verdeckt: false, noten, favs, schnitt };
}

/* Das eigene Team-Dokument. Feldnamen nach DATENVERTRAG.md - die Uhr liest
   dieselben. seen/seenShow/filters bleiben leer, bis es Spielzeiten gibt. */
export function meinDokument(mine, name) {
  return { name: name || 'Web', fav: [...mine.fav], seen: [], seenShow: [],
           rate: mine.rate, rateSeen: mine.rateSeen || {}, filters: [],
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
