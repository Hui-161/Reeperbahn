/* Reeperbahn 2027 - Oberflaeche. Gerechnet wird in kern.js, gespeichert in
   speicher.js, abgeglichen in team.js. Kein Build-Schritt. */
import { NOTEN, eimer, notenText, stufe, ortsKuerzel, leererFilter, filterAktiv, ETIKETTEN, kurzwort, ohneUrteil, vielversprechend, AB_NOTEN, esc, spotifyEmbed, sichtbar, zaehlen, teamZuAct,
         meinDokument, hinweisVorjahr } from './kern.js';
import { store, vorjahr, teamUebernehmen, probeFuellen, PROBE } from './speicher.js';
import { leiste, uhr, jetzt, programm, konflikte, weitere, kollidiertMit, auswahl, spielzeit, vorschlag } from './zeit.js';
import { spanne, lage as ortsLage } from './ort.js';
import { teamClient } from './team.js';
import { bilanz, blaetter } from './bericht.js';
import { build as xlsxBauen } from './xlsx.js';
import * as spotify from './spotify.js';

const $ = (s) => document.querySelector(s);
const S = { data: null, f: Object.assign(leererFilter(), store.get('filter', {})), box: null, q: '', spielt: null,
            sicht: null,            // 'hoeren' | 'liste'; null = beim Laden entscheiden
            dran: null,             // der Act, der im Durchhoeren gerade dran ist
            tag: null, bis: 3,      // Zeitleiste: Festivaltag und "Noten bis"
            vorschlag: null,        // Zeitleiste: die Auftritte des gerade gezeigten Vorschlags
            teamLeiste: false,      // Zeitleiste nach dem Schnitt im Team statt nach der eigenen Note
            min: null,              // Karte: gewaehlte Uhrzeit in Festivalminuten; null = jetzt bzw. 21 Uhr
            spaeter: new Set(),     // "Später" gilt fuer diese Sitzung
            hoerGenre: null, hoerOrdnung: store.get('hoerordnung', 'viel'), hoerZurueck: false,   // Durchhoeren: Genre, Reihenfolge, Zurueckgestellte
            verlauf: [], zurueck: null,   // Durchhoeren: woher man kam, und der Act, zu dem man zurueckging
            spotifyAn: false,
            ordnung: store.get('ordnung', 'zeit'), ltag: null,   // Programmliste: 'zeit' oder 'name', und ihr Tag
            frisch: new Set() };    // in dieser Sitzung bewertet: dort bleibt die Skala stehen     // nach dem ersten Anspielen laedt der Player von selbst
probeFuellen();
const mine = { rate: store.get('rate', {}), rateSeen: store.get('rateSeen', {}),
               fav: new Set(store.get('fav', [])), note: store.get('note', {}),
               fest: new Set(store.get('fest', [])),      // Auftritte, die man fuer den Abend festhaelt
               raus: new Set(store.get('raus', [])),      // Auftritte, die man herausgenommen hat
               seenShow: new Set(store.get('seenShow', [])),   // abgehakte Konzerte, je Auftritt
               tags: store.get('tags', {}),               // Etiketten je Act
               spaeter: new Set(store.get('spaeter', [])) };   // mit "Später" zurueckgestellt - bleibt ueber das Schliessen hinweg
let andere = store.get('andere', []);      // letzte bekannte Team-Dokumente, auch ohne Netz
const alt = vorjahr();
const aufgedeckt = new Set(store.get('aufgedeckt', []));
let eigeneWoerter = store.get('woerter', []);          // eigene Etiketten zusaetzlich zur Vorauswahl

/* Gesehen gilt fuers ganze Team: wer zusammen hingeht, hakt einmal ab. Die
   eigene Menge bleibt aber die eigene - der Haken der anderen wird nicht
   hineingeschrieben, sonst kaeme ein zurueckgenommener beim Abgleich zurueck. */
const gesehenSids = () => new Set([...mine.seenShow, ...andere.flatMap((o) => (o.seenShow || []).map(String))]);
function gesehenNeuRechnen() {
  const alle = gesehenSids();
  const acts = (sids) => new Set(S.data.shows.filter((s) => sids.has(String(s.id))).map((s) => S.data.acts[s.a].id));
  mine.gesehenActs = acts(alle);
  mine.eigeneGesehenActs = acts(mine.seenShow);
}
const team = teamClient(store);
const uebernommen = teamUebernehmen();

/* ---------- Ansicht ---------- */

let ansicht = store.get('ansicht', 'system');
function ansichtSetzen(neu) {
  if (neu) { ansicht = neu; store.set('ansicht', neu); }
  if (ansicht === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', ansicht);
  for (const b of document.querySelectorAll('[data-ansicht]')) {
    b.setAttribute('aria-pressed', String(b.dataset.ansicht === ansicht));
  }
  // Die Statusleiste des Telefons traegt dieselbe Farbe wie die Kopfleiste - aus EINER Quelle.
  const band = getComputedStyle(document.documentElement).getPropertyValue('--bg-top').trim();
  for (const m of document.querySelectorAll('meta[name="theme-color"]')) m.remove();
  const meta = document.createElement('meta');
  meta.name = 'theme-color'; meta.content = band || '#1c1a2b';
  document.head.appendChild(meta);
}
ansichtSetzen();

let toastZeit = null;
/* Mit aktion bekommt die Meldung einen Knopf - fuer "Zurücknehmen". */
function toast(text, ms = 3200, aktion = null) {
  const t = $('#toast');
  t.textContent = text; t.hidden = false;
  if (aktion) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = aktion.name;
    b.addEventListener('click', () => { t.hidden = true; aktion.tun(); });
    t.append(b);
  }
  clearTimeout(toastZeit);
  toastZeit = setTimeout(() => { t.hidden = true; }, ms);
}

/* ---------- Bausteine ---------- */

const actVon = (id) => S.data.acts.find((a) => a.id === +id);
const genres = (a) => (a.g || []).map((i) => S.data.genres[i]);
const marke = (r, fremd = '') => (eimer(r)
  ? `<span class="note note-${eimer(r)} n-${stufe(r)}${fremd ? ' fremd' : ''}"${
      fremd ? ` title="${esc(fremd)}"` : ' title="Meine Note"'}>${notenText(r)}</span>` : '');

function teamMarken(a) {
  const t = teamZuAct(a.id, andere, mine.rate[a.id], aufgedeckt.has(a.id));
  if (!t) return '';
  if (t.verdeckt) {
    return '<span class="note fremd verdeckt" title="Das Team hat schon bewertet — sichtbar, sobald du selbst bewertest">?</span>';
  }
  return t.noten.map((n) => marke(n.note, `${n.name}: ${notenText(n.note)}`)).join('')
    + (t.favs ? '<span class="herz-fremd" title="Favorit im Team">♥</span>' : '');
}

const notenKnoepfe = (id) => NOTEN.map(([k, label]) =>
  `<button type="button" data-r="${k}" class="${Number.isInteger(k) ? (k >= 4 ? 'schmal' : '') : 'halb'}"
    aria-pressed="${+mine.rate[id] === k}" aria-label="${notenText(k)} – ${label}"><b>${notenText(k)}</b><small>${label}</small></button>`).join('');

/* Das Urteil nach dem Konzert steht neben der Erwartung, mit einem Pfeil davor. */
const urteilMarke = (a) => (mine.rateSeen[a.id]
  ? `<span class="note nach n-${stufe(mine.rateSeen[a.id])}" title="Nach dem Konzert">→${notenText(mine.rateSeen[a.id])}</span>` : '');
/* Etiketten als Abkuerzung: die eigenen gefuellt, die des Teams umrandet. */
function etikettenKurz(a) {
  const eigene = mine.tags[a.id] || [];
  const team_ = [...new Set(andere.flatMap((o) => (o.tags || {})[a.id] || []))].filter((w) => !eigene.includes(w));
  if (!eigene.length && !team_.length) return '';
  return `<p class="act-etiketten">${eigene.map((w) => `<span class="wort" title="${esc(w)}">${esc(kurzwort(w))}</span>`).join('')}${
    team_.map((w) => `<span class="wort fremd" title="${esc(w)} (Team)">${esc(kurzwort(w))}</span>`).join('')}</p>`;
}
const urteilKnoepfe = (id) => NOTEN.map(([k, label]) =>
  `<button type="button" data-rs="${k}" class="${Number.isInteger(k) ? (k >= 4 ? 'schmal' : '') : 'halb'}"
    aria-pressed="${+mine.rateSeen[id] === k}" aria-label="Nach dem Konzert: ${notenText(k)} – ${label}"><b>${notenText(k)}</b><small>${label}</small></button>`).join('');

/* Die Auftritte eines Acts mit Uhrzeit, in Reihenfolge - fuer die Marke
   "2× Fr Sa": man sieht in der Liste gleich, an welchen Tagen er noch spielt. */
let termineJeAct = null;
function termine(a) {
  if (!termineJeAct) {
    termineJeAct = new Map();
    for (const s of S.data.shows) {
      if (s.tbd) continue;
      if (!termineJeAct.has(s.a)) termineJeAct.set(s.a, []);
      termineJeAct.get(s.a).push(s);
    }
    for (const l of termineJeAct.values()) l.sort((x, y) => String(x.t).localeCompare(String(y.t)));
  }
  return termineJeAct.get(S.data.acts.indexOf(a)) || [];
}

/* Eine Karte. Ohne sh steht der Act da (mit Bild), mit sh ein Auftritt der
   Programmliste: links die Uhrzeit, darunter der Spielort mit vollem Namen. */
function karte(a, sh = null) {
  const hin = hinweisVorjahr(a, alt);
  const emb = spotifyEmbed(a.sp);
  const r = mine.rate[a.id];
  const tm = sh ? termine(a) : [];
  const n = tm.length;
  let tageKurz = [...new Set(tm.map((s) => tagName(s.d).slice(0, 2)))].join(' ');
  // Zweimal am selben Tag: dann sagen erst die Uhrzeiten etwas.
  if (n > 1 && !tageKurz.includes(' ')) tageKurz += ' ' + tm.map((s) => s.t.slice(11, 16)).join(' ');
  const links = sh
    ? `<span class="act-zeit">${sh.tbd ? '<small>Zeit offen</small>'
        : `<b>${sh.t.slice(11, 16)}</b>${sh.e ? `<small>–${sh.e.slice(11, 16)}</small>` : ''}`}${
        aenderungJe.has(String(sh.id)) ? `<small class="geaendert" title="${esc(aenderungJe.get(String(sh.id)).what)}">⟳ ${
          esc(AENDERUNG[aenderungJe.get(String(sh.id)).kind] || '')}</small>` : ''}</span>`
    : (a.img ? `<img class="act-bild" src="${esc(a.img)}" alt="" loading="lazy" decoding="async" width="72" height="72">`
             : '<span class="act-bild act-ohne" aria-hidden="true">♪</span>');
  const unter = sh
    ? [sh.v != null ? S.data.venues[sh.v].n : 'Spielort offen', a.c, ...genres(a)]
    : [a.c, ...genres(a)];
  // Ist ein Act bewertet, verschwindet die Skala beim naechsten Oeffnen der App
  // (Wunsch von Lars); aendern geht ueber den Tipp auf den Act.
  const skala = !r || S.frisch.has(a.id);
  return `<article class="act${sh ? ' termin' : ''}${eimer(r) ? ' hat-' + eimer(r) + ' n-' + stufe(r) : ''}" data-id="${a.id}"${
      sh ? ` data-show="${esc(sh.id)}"` : ''}>
    ${links}
    <div class="act-text">
      <h2${mine.gesehenActs && mine.gesehenActs.has(a.id) ? ' class="war-da" title="Gesehen"' : ''}>${esc(a.n)}${n > 1 ? `<span class="mal" title="${esc(tm.map((s) => `${tagName(s.d)} ${s.t.slice(11, 16)} ${
        s.v != null ? S.data.venues[s.v].n : ''}`).join(' · '))}">${n}× ${tageKurz}</span>` : ''}${marke(r)}${urteilMarke(a)}${teamMarken(a)}</h2>
      <p>${unter.filter(Boolean).map(esc).join(' · ')}</p>
      ${etikettenKurz(a)}${mine.note[a.id] ? `<p class="act-notiz" title="Meine Notiz">✎ ${esc(mine.note[a.id])}</p>` : ''}
      ${hin ? `<p class="act-alt">${esc(hin.text)}</p>` : ''}
    </div>
    <button type="button" class="rund${S.spielt === a.id ? ' an' : ''}" data-spiel="${a.id}"
      aria-label="${emb ? 'Anspielen' : 'Bei Spotify suchen'}"
      title="${emb ? 'Anspielen' : 'Kein Spotify-Link vom Festival — öffnet die Suche bei Spotify'}">${
      S.spielt === a.id ? '❙❙' : (emb ? '▶' : '⌕')}</button>
    <button type="button" class="rund herz" data-fav="${a.id}" aria-pressed="${mine.fav.has(a.id)}"
      aria-label="Favorit">${mine.fav.has(a.id) ? '♥' : '♡'}</button>
    ${skala ? `<div class="noten mini act-noten">${notenKnoepfe(a.id)}</div>` : ''}
  </article>`;
}

/* ---------- Filter ----------
   Vier Filter, jeder umkehrbar: Note und Genre klappen eine Auswahl auf,
   ♥ und "Beide" schalten mit jedem Tipp weiter: aus, nur, ohne. */
function filterZeichnen() {
  const f = S.f;
  const tri = (k, name) => `<button type="button" class="chip${f[k] === -1 ? ' nicht' : ''}" data-ftri="${k}"
    aria-pressed="${f[k] !== 0}">${f[k] === 1 ? 'nur ' : (f[k] === -1 ? 'ohne ' : '')}${name}</button>`;
  const auf = (k, name) => `<button type="button" class="chip${f[k + 'Nicht'] && f[k].length ? ' nicht' : ''}" data-fbox="${k}"
    aria-expanded="${S.box === k}" aria-pressed="${f[k].length > 0}">${name}${
      f[k].length ? ` ${f[k + 'Nicht'] ? 'außer ' : ''}(${f[k].length})` : ''}</button>`;
  $('#filter').innerHTML = (filterAktiv(f) ? '<button type="button" class="chip" data-freset aria-label="Filter zurücksetzen" title="Filter zurücksetzen">↺</button>' : '')
    + auf('noten', 'Note') + auf('genres', 'Genre') + tri('fav', '♥')
    + (team.config ? tri('beide', 'Beide') : '')
    + (mine.gesehenActs && mine.gesehenActs.size ? tri('gesehen', '✓ gesehen') : '');
  const box = $('#filterbox');
  box.hidden = !S.box;
  if (!S.box) return;
  const wert = (liste, w, name, cls = '') => `<button type="button" class="chip ${cls}" data-fliste="${liste}" data-fwert="${w}"
    aria-pressed="${f[liste].includes(w)}">${esc(name)}</button>`;
  const um = `<button type="button" class="chip um" data-fnicht="${S.box}" aria-pressed="${!!f[S.box + 'Nicht']}"
    title="Kehrt die Auswahl um">alles außer</button>`;
  box.innerHTML = (S.box === 'noten'
    ? [1, 2, 3, 4, 5].map((n) => wert('noten', n, String(n))).join('') + wert('noten', 0, 'unbewertet')
    : S.data.genres.map((g, i) => wert('genres', i, g)).join('') + wert('genres', -1, 'ohne Angabe')) + um;
}
function filterGeaendert() {
  store.set('filter', S.f);
  zeichnen(); scrollTo({ top: 0, behavior: 'instant' });
}

/* Zur aktuellen Stunde springen - nur waehrend das Festival laeuft. */
function zuJetzt() {
  const nun = jetzt(S.data.days);
  if (!nun) return;
  const kopf = $('.top').offsetHeight;
  if (S.sicht === 'zeit') {
    S.tag = nun.tag; zeitZeichnen();
    const strich = document.querySelector('.zeit-jetzt');
    if (strich) scrollTo({ top: Math.max(0, strich.getBoundingClientRect().top + scrollY - kopf - 80), behavior: 'instant' });
    return;
  }
  S.ltag = nun.tag; S.ordnung = 'zeit'; zeichnen();
  // Die Ueberschrift der laufenden Stunde, sonst die letzte davor.
  const h = Math.floor(nun.min / 60) % 24;
  const koepfe = [...document.querySelectorAll(`.stunde[data-stunde^="${nun.tag}|"]`)];
  const std = (e) => { const x = +e.dataset.stunde.split('|')[1]; return x < 6 ? x + 24 : x; };
  const ziel = koepfe.filter((e) => std(e) <= (h < 6 ? h + 24 : h)).pop() || koepfe[0];
  if (ziel) scrollTo({ top: Math.max(0, ziel.getBoundingClientRect().top + scrollY - kopf), behavior: 'instant' });
}

/* ---------- Zeichnen ---------- */

function lage(z) {
  const mitZeit = S.data.shows.filter((s) => !s.tbd).length;
  $('#lage').textContent = `${z.alle} Acts angekündigt · ${z.alle - z.offen} bewertet. `
    + (mitZeit ? `${mitZeit} Auftritte mit Uhrzeit.` : 'Spielzeiten und Spielorte folgen.');
}

function zeichnen() {
  if (!S.data) return;
  const z = zaehlen(S.data, mine);
  // Die Stunden-Ueberschriften der Programmliste kleben unter der Kopfleiste, deren Hoehe sich aendert.
  requestAnimationFrame(() => document.documentElement.style.setProperty('--kopf', `${$('.top').offsetHeight}px`));
  const mitZeiten = S.data.shows.some((s) => !s.tbd);
  const fest = !!jetzt(S.data.days);              // laeuft gerade ein Festivaltag?
  gesehenNeuRechnen();
  // Rueckblick: gesehene Konzerte ohne Urteil - sobald der Abend vorbei ist.
  const nunR = jetzt(S.data.days);
  const offenR = ohneUrteil(S.data, mine).filter((e) => !nunR || e.sh.d < nunR.tag);
  $('#rueck-hinweis').hidden = !offenR.length;
  if (offenR.length) {
    $('#rueck-hinweis').innerHTML = `${offenR.length} gesehene${offenR.length === 1 ? 's Konzert' : ' Konzerte'} ohne Urteil.
      <button type="button" class="link" data-rueck>Rückblick öffnen</button>`;
  }
  if (!S.sicht) {
    // Womit die App oeffnet, waehlt jede Person selbst (Menue). Vorgabe: was
    // zuletzt offen war - und beim allerersten Mal das Durchhören.
    const wahl = store.get('start', 'zuletzt');
    let s = wahl === 'zuletzt' ? store.get('sicht', null) : wahl;
    if (s === 'zeit' && !mitZeiten) s = null;
    if (s === 'hoeren' && !z.offen) s = null;
    S.sicht = s || (z.offen && !fest ? 'hoeren' : 'liste');
  }
  document.body.dataset.sicht = S.sicht;
  for (const b of document.querySelectorAll('button[data-sicht]')) {
    b.setAttribute('aria-pressed', String(b.dataset.sicht === S.sicht));
  }
  $('#tab-offen').textContent = z.offen || '';
  $('#tab-alle').textContent = z.alle;
  /* Die Reiter richten sich nach der Jahreszeit (Entscheidung von Lars):
     ohne Uhrzeiten Durchhören und Acts; mit Uhrzeiten kommt die Zeitleiste
     dazu und die Liste heisst Programm; laeuft das Festival, weicht das
     Durchhören ins Menue. Karte und Suche stehen oben. */
  $('#tab-zeit').hidden = !mitZeiten;
  $('#tab-hoeren').hidden = fest && mitZeiten;
  $('#tab-liste-name').textContent = mitZeiten ? 'Programm' : 'Alle Acts';
  $('#btn-karte').hidden = !mitZeiten || !S.data.venues.some((v) => v.lat != null);
  $('#btn-karte').setAttribute('aria-pressed', String(S.sicht === 'karte'));
  filterZeichnen();
  if (S.sicht === 'hoeren') hoerenZeichnen();
  if (S.sicht === 'zeit') zeitZeichnen();
  if (S.sicht === 'karte') karteZeichnen();
  lage(z);
  const acts = sichtbar(S.data, S, mine, andere);
  $('#ordnung').hidden = !mitZeiten;
  let html;
  if (mitZeiten && S.ordnung === 'zeit') {
    // Die Programmliste: nach Tag und Uhrzeit, eine Stunde je Block.
    const tage = S.data.days;
    $('#ordnung').innerHTML = `<button type="button" class="chip" data-ltag="" aria-pressed="${!S.ltag}">Alle Tage</button>`
      + tage.map((t) => `<button type="button" class="chip" data-ltag="${t}" aria-pressed="${t === S.ltag}">${tagName(t).slice(0, 2)}</button>`).join('')
      + (fest ? '<button type="button" class="chip jetzt" data-jetzt>Jetzt</button>' : '')
      + '<button type="button" class="chip" data-ordnung="name" aria-pressed="false">A–Z</button>';
    html = programm(S.data, S.ltag || null, new Set(acts.map((x) => x.id))).map((e) =>
      (e.kopf ? `<h3 class="stunde" data-stunde="${e.kopf.tag}|${e.kopf.stunde}">${tagName(e.kopf.tag).slice(0, 2)} · ${e.kopf.stunde == null ? 'Uhrzeit offen' : e.kopf.stunde + ' Uhr'}</h3>` : '')
      + karte(e.act, e.sh)).join('');
  } else {
    $('#ordnung').innerHTML = '<button type="button" class="chip" data-ordnung="zeit" aria-pressed="false">Nach Uhrzeit</button>'
      + '<button type="button" class="chip" data-ordnung="name" aria-pressed="true">A–Z</button>';
    html = acts.map((x) => karte(x)).join('');
  }
  $('#liste').innerHTML = html ? html
    : `<p class="leer"><b>Nichts gefunden.</b> ${filterAktiv(S.f) || S.q ? 'Filter oder Suche lockern.' : ''}</p>`;
  const d = new Date(S.data.generated_at);
  $('#stand').textContent = `Stand ${isNaN(d) ? S.data.generated_at : d.toLocaleDateString('de-DE')}`
    + (team.config ? ` · Team-Abgleich an${letzterAbgleich ? ', ' + letzterAbgleich : ''}` : '');
}

/* Nach einer Note nur die eine Karte tauschen: ein Neuaufbau der Liste liess
   2026 die Ansicht springen. Ausnahme: der Filter "Noch offen" - dort bleibt
   die Karte bis zum naechsten Filterwechsel stehen, damit sie nicht unter
   dem Finger verschwindet. */
function actNeu(id) {
  // Ein Act kann in der Programmliste mehrfach stehen - jede seiner Karten nachziehen.
  for (const knoten of document.querySelectorAll(`#liste .act[data-id="${id}"]`)) {
    const sh = knoten.dataset.show ? S.data.shows.find((s) => String(s.id) === knoten.dataset.show) : null;
    knoten.outerHTML = karte(actVon(id), sh);
  }
  const z = zaehlen(S.data, mine);
  lage(z);
  $('#tab-offen').textContent = z.offen || '';
  for (const host of [$('#detail'), $('#player'), $('#hoeren')]) {
    if (+host.dataset.id !== +id) continue;
    for (const b of host.querySelectorAll('[data-r]')) {
      b.setAttribute('aria-pressed', String(+mine.rate[id] === +b.dataset.r));
    }
    const tm = host.querySelector('.d-team');
    if (tm) tm.innerHTML = teamText(actVon(id));
  }
}

function teamText(a) {
  const t = teamZuAct(a.id, andere, mine.rate[a.id], aufgedeckt.has(a.id));
  if (!t) return 'Vom Team hat noch niemand bewertet.';
  if (t.verdeckt) {
    return `Das Team hat schon bewertet. Die Noten siehst du, sobald du selbst bewertet hast.
      <button type="button" class="link" data-aufdecken="${a.id}">Trotzdem zeigen</button>`;
  }
  return t.noten.map((n) => `${esc(n.name)} ${marke(n.note, n.name)}`).join(' · ')
    + (t.schnitt ? ` · Schnitt ${t.mitMir ? 'mit dir ' : ''}${notenText(t.schnitt)}` : '')
    + (t.favs ? ` · ${t.favs}× Favorit` : '');
}

/* ---------- Durchhören ----------
   Der kurze Weg: App auf, anspielen, eine Note tippen, naechster Act. Keine
   Liste, kein Dialog dazwischen. */

/* Die Reihe im Durchhören: nach Genre gefiltert, und entweder die
   Vielversprechenden zuerst oder nach Alphabet. hoerGrund merkt sich je Act,
   warum er vorn steht. */
let hoerGrund = new Map();
function hoerReihe() {
  let acts = sichtbar(S.data, {}, mine).filter((a) => S.hoerGenre == null || (a.g || []).includes(S.hoerGenre));
  hoerGrund = new Map();
  if (S.hoerOrdnung === 'viel') {
    const v = vielversprechend(S.data, mine, acts);
    if (v) { acts = v.map((x) => x.a); for (const x of v) if (x.grund) hoerGrund.set(x.a.id, x.grund); }
  }
  return acts;
}
/* Wer dran sein kann: unbewertet, in dieser Sitzung nicht ueberwischt - und
   je nach Modus entweder die Zurueckgestellten oder gerade nicht die. */
const hoerKandidat = (a) => !mine.rate[a.id] && !S.spaeter.has(a.id) && mine.spaeter.has(a.id) === S.hoerZurueck;
function naechsterOffener(nach) {
  const alle = hoerReihe();
  const start = alle.findIndex((a) => a.id === nach);      // -1: von vorn
  for (let i = 1; i <= alle.length; i++) {
    const a = alle[(start + i + alle.length) % alle.length];
    if (hoerKandidat(a)) return a.id;
  }
  return null;
}

function hoerenZeichnen() {
  const h = $('#hoeren');
  const z = zaehlen(S.data, mine);
  let a = S.dran != null ? actVon(S.dran) : null;
  // Wer zurueckgewischt hat, will den Act sehen, auch wenn er schon eine Note hat.
  const passtNicht = (x) => (mine.rate[x.id] && S.zurueck !== x.id) || S.spaeter.has(x.id)
    || (S.zurueck !== x.id && mine.spaeter.has(x.id) !== S.hoerZurueck)
    || (S.hoerGenre != null && !(x.g || []).includes(S.hoerGenre));
  if (!a || passtNicht(a)) {
    let id = naechsterOffener(S.dran);
    // Nur noch Ueberwischte uebrig: dann sind die jetzt dran.
    if (id == null && S.spaeter.size) { S.spaeter.clear(); id = naechsterOffener(S.dran); }
    // Alle anderen sind durch: dann kommen die Zurueckgestellten von selbst.
    if (id == null && !S.hoerZurueck && [...mine.spaeter].some((x) => !mine.rate[x])) { S.hoerZurueck = true; id = naechsterOffener(null); }
    if (id == null && S.hoerZurueck) { S.hoerZurueck = false; id = naechsterOffener(null); }
    a = id != null ? actVon(id) : null;
  } else hoerReihe();
  const nZurueck = [...mine.spaeter].filter((x) => !mine.rate[x] && actVon(x)).length;
  const zuWenig = S.hoerOrdnung === 'viel' && Object.keys(mine.rate).length < AB_NOTEN;
  const stand = `<div class="hoer-stand"><span>${z.alle - z.offen} von ${z.alle} bewertet</span>
    <progress max="${z.alle}" value="${z.alle - z.offen}"></progress></div>
    <div class="hoer-wahl">
      <select id="hoer-genre" aria-label="Genre im Durchhören">
        <option value="">Alle Genres</option>${S.data.genres.map((g, i) =>
          `<option value="${i}"${S.hoerGenre === i ? ' selected' : ''}>${esc(g)}</option>`).join('')}
      </select>
      <button type="button" class="chip" data-hoerordnung aria-pressed="${S.hoerOrdnung === 'viel'}"
        title="${zuWenig ? `Greift ab ${AB_NOTEN} Noten – bis dahin nach Alphabet` : 'Aus deinen Noten je Genre. Tippen schaltet auf Alphabet.'}">${
        S.hoerOrdnung === 'viel' ? 'Vielversprechende zuerst' : 'A–Z'}</button>
      ${nZurueck ? `<button type="button" class="chip" data-hoerzurueck aria-pressed="${S.hoerZurueck}">Zurückgestellt (${nZurueck})</button>` : ''}
    </div>`;
  if (!a) {
    S.dran = null; delete h.dataset.id;
    h.innerHTML = `${stand}<p class="leer"><b>${S.hoerGenre != null && z.offen
        ? `In „${esc(S.data.genres[S.hoerGenre])}“ ist nichts mehr offen.` : `Alle ${z.alle} angekündigten Acts sind bewertet.`}</b>
      ${S.hoerGenre != null && z.offen ? 'Wähle oben ein anderes Genre.' : 'Neue erscheinen hier, sobald das Festival sie ankündigt.'}</p>
      <div class="knoepfe mitte"><button type="button" data-sicht="liste">Alle Acts ansehen</button></div>`;
    return;
  }
  S.dran = a.id; h.dataset.id = a.id;
  const emb = spotifyEmbed(a.sp);
  const hin = hinweisVorjahr(a, alt);
  h.innerHTML = `${stand}
    ${a.img ? `<img class="hoer-bild" src="${esc(a.img)}" alt="" decoding="async" width="600" height="400">` : ''}
    <div class="hoer-kopf">
      <div><h2>${esc(a.n)}</h2>
        <p class="klein">${[a.c, ...genres(a)].filter(Boolean).map(esc).join(' · ')}</p>
        ${hoerGrund.has(a.id) ? `<p class="hoer-grund">${esc(hoerGrund.get(a.id))}</p>` : ''}
        ${hin ? `<p class="act-alt">${esc(hin.text)}</p>` : ''}</div>
      <button type="button" class="rund herz" data-fav="${a.id}" aria-pressed="${mine.fav.has(a.id)}"
        aria-label="Favorit">${mine.fav.has(a.id) ? '♥' : '♡'}</button>
    </div>
    <div id="hoer-platz" class="hoer-platz">${emb
      ? (S.spotifyAn ? playerHtml(emb)
        : `<button type="button" class="gross" data-hoerspiel>▶ Anspielen</button>
           <p class="klein">Lädt den Spotify-Player. Danach startet er bei jedem Act von selbst.</p>`)
      : `<a class="gross" href="https://open.spotify.com/search/${encodeURIComponent(a.n)}"
           target="_blank" rel="noopener noreferrer">Bei Spotify suchen</a>
         <p class="klein">Das Festival nennt für diesen Act keinen Spotify-Link.</p>`}</div>
    <div class="noten">${notenKnoepfe(a.id)}</div>
    <div class="knoepfe mitte">
      <button type="button" data-spaeter="${a.id}">Später</button>
      <button type="button" data-mehr="${a.id}">Mehr zum Act</button>
    </div>
    <p class="klein mitte-text">Wischen: nach links weiter, nach rechts zurück.</p>
    ${a.bio ? `<p class="bio">${esc(a.bio)}</p>` : ''}
    ${auftritte(a)}`;
}

const playerHtml = (emb) => `<iframe src="${esc(emb)}" title="Spotify-Player" loading="lazy"
  allow="encrypted-media; clipboard-write" referrerpolicy="no-referrer"></iframe>`;

/* Nach einer Note im Durchhören: weiter, mit der Moeglichkeit zurueckzunehmen -
   ein Tipp daneben passiert schnell, und der Act waere sonst schon weg. */
function weiter(id, note) {
  const a = actVon(id);
  S.verlauf.push(id); S.zurueck = null;
  S.dran = naechsterOffener(id);
  hoerenZeichnen();
  scrollTo({ top: 0, behavior: 'instant' });
  toast(`${a.n}: Note ${notenText(note)}`, 5000, { name: 'Zurücknehmen', tun() {
    delete mine.rate[id]; store.set('rate', mine.rate);
    S.dran = id; zeichnen(); abgleichBald();
  } });
}

/* ---------- Zeitleiste ----------
   Der Abend als Zeitachse: was man will (Note bis … oder Favorit), in echter
   Laenge, das Beste links. Gerechnet wird in zeit.js. Lage und Groesse der
   Kaesten stehen ueber element.style - ein style="…" im Markup verwirft die
   CSP stumm. */
const PX_JE_MIN = 1.3;      // kompakt: ein Abend von 18 bis 2 Uhr passt auf gut einen Bildschirm
const RAND = 36;            // Platz fuer die Stunden links
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
let kuerzel_ = null;
const kuerzel = () => (kuerzel_ || (kuerzel_ = ortsKuerzel(S.data.venues)));
const tagName = (iso) => `${WD[new Date(iso + 'T12:00:00').getDay()]} ${iso.slice(8)}.${iso.slice(5, 7)}.`;

const toleranz = () => +store.get('toleranz', 10);
/* Fuer die gemeinsame Zeitleiste: der Wert eines Acts ist der Schnitt im Team, wo er sichtbar ist. */
function zeitOpt() {
  if (!S.teamLeiste || !andere.length) return {};
  return { wert: (act, note) => {
    const t = teamZuAct(act.id, andere, note, aufgedeckt.has(act.id));
    return t && !t.verdeckt && t.schnitt ? t.schnitt : note;
  } };
}
/* Nur die Knoepfe nachziehen, nichts neu bauen: im Durchhören hielte ein Neuaufbau den Player an. */
function griffeNeu(sid) {
  for (const b of document.querySelectorAll(`[data-fest="${CSS.escape(sid)}"]`)) b.setAttribute('aria-pressed', String(mine.fest.has(sid)));
  for (const b of document.querySelectorAll(`[data-raus="${CSS.escape(sid)}"]`)) b.setAttribute('aria-pressed', String(mine.raus.has(sid)));
}
const showVon = (sid) => S.data.shows.find((s) => String(s.id) === String(sid));
const merkeAbend = () => { store.set('fest', [...mine.fest]); store.set('raus', [...mine.raus]); abgleichBald(); };

/* Entscheidungshilfe: zwei gleichzeitige Wunsch-Acts nebeneinander. Was man
   wissen will, um in fuenf Sekunden zu entscheiden: die Noten, ob einer noch
   einmal spielt und ob es DORT wieder einen Konflikt gaebe. */
function wahlOeffnen(sidA, sidB) {
  const seite = (sid) => {
    const sh = showVon(sid), a = S.data.acts[sh.a], z = spielzeit(sh, sh.d);
    const t = teamZuAct(a.id, andere, mine.rate[a.id], aufgedeckt.has(a.id));
    const mehr = weitere(S.data, sh);
    const v = sh.v != null ? S.data.venues[sh.v] : null;
    return `<div class="wahl-seite" data-wahlseite="${esc(sid)}">
      <h3>${esc(a.n)}${marke(mine.rate[a.id])}${mine.fav.has(a.id) ? '<span class="herz-fremd">♥</span>' : ''}</h3>
      <p class="klein"><b>${uhr(z.start)}–${uhr(z.ende)}</b> · ${esc(v ? `${kuerzel()[sh.v]} ${v.n}` : 'Spielort offen')}${v && v.cap ? ` · ${v.cap} Plätze` : ''}</p>
      ${t && !t.verdeckt && t.schnitt ? `<p class="klein">Team: Schnitt ${notenText(t.schnitt)}</p>` : ''}
      ${mehr.length ? mehr.map((s) => {
          const mit = kollidiertMit(S.data, s, mine, toleranz());
          return `<p class="klein">Spielt auch <b>${tagName(s.d).slice(0, 2)} ${s.t.slice(11, 16)}</b> — ${
            mit.length ? 'dort gleichzeitig mit ' + mit.map((x) => esc(x.act.n)).join(', ') : 'dort ohne Konflikt'}.</p>`;
        }).join('') : '<p class="klein"><b>Letzte Chance:</b> danach spielt der Act nicht mehr.</p>'}
      <button type="button" class="gross" data-nehmen="${esc(sid)}">Den nehme ich</button>
    </div>`;
  };
  const d = $('#wahl');
  d.dataset.paar = `${sidA}|${sidB}`;
  d.innerHTML = `<div class="blatt-kopf"><h2>Beide zur selben Zeit</h2><button class="icon-btn" data-zu aria-label="Schließen">✕</button></div>
    <div class="wahl-paar">${seite(sidA)}${seite(sidB)}</div>
    <div class="knoepfe mitte"><button type="button" data-nehmen="beide">Beide festhalten</button></div>
    <p class="klein mitte-text">„Beide“ heißt: du bist bei beiden kurz. Festhalten geht vor der Überschneidung.</p>`;
  if (!d.open) d.showModal();
}

/* Der Schnitt des Teams am Kasten. Verdeckt als "Ø?", solange man selbst nicht bewertet hat. */
function schnittText(a, note) {
  const t = teamZuAct(a.id, andere, note, aufgedeckt.has(a.id));
  if (!t) return '';
  if (t.verdeckt) return ' · <span class="schnitt" title="Das Team hat bewertet — sichtbar nach deiner Note">Ø?</span>';
  return t.schnitt ? ` · <span class="schnitt" title="Schnitt im Team">Ø${notenText(t.schnitt)}</span>` : '';
}

function zeitZeichnen() {
  const tage = S.data.days;
  const nun = jetzt(tage);
  if (!S.tag || !tage.includes(S.tag)) S.tag = nun ? nun.tag : tage[0];
  $('#zeit-tage').innerHTML = tage.map((t) =>
    `<button type="button" class="chip" data-tag="${t}" title="${tagName(t)}" aria-label="${tagName(t)}"
      aria-pressed="${t === S.tag}">${tagName(t).slice(0, 2)}</button>`).join('');
  $('#zeit-bis').innerHTML = '<span class="klein">bis</span>' + [1, 2, 3, 4, 5].map((b) =>
    `<button type="button" class="chip" data-bis="${b}" aria-label="Noten bis ${b}"
      aria-pressed="${b === S.bis}">${b}</button>`).join('');
  if (nun) $('#zeit-tage').insertAdjacentHTML('beforeend', '<button type="button" class="chip jetzt" data-jetzt>Jetzt</button>');
  // Gemeinsame Zeitleiste: Auswahl und Reihenfolge nach dem Schnitt im Team. Verdecktes fliesst nicht ein.
  if (andere.length) {
    $('#zeit-bis').insertAdjacentHTML('beforeend', `<button type="button" class="chip" data-teamleiste
      aria-pressed="${S.teamLeiste}" title="Auswahl und Reihenfolge nach dem Schnitt im Team">Team</button>`);
  }
  const L = leiste(S.data, S.tag, mine, S.bis, zeitOpt());
  const feld = $('#zeit-feld');
  feld.textContent = '';
  // Konflikte zwischen Wunsch-Acts stehen ueber der Leiste, zum Antippen.
  const gesehenS = gesehenSids();
  const kon = konflikte(L.kaesten, toleranz());
  const imKonflikt = new Set(kon.flatMap((c) => [String(c.a.sh.id), String(c.b.sh.id)]));
  $('#zeit-konflikte').hidden = !kon.length;
  $('#zeit-konflikte').innerHTML = kon.length ? `<span class="klein"><b>${kon.length}</b> ${kon.length === 1 ? 'Konflikt' : 'Konflikte'}</span>`
    + kon.map((c) => `<button type="button" class="chip konflikt" data-konflikt="${esc(c.a.sh.id)}|${esc(c.b.sh.id)}">${
      uhr(Math.max(c.a.start, c.b.start))} ${esc(c.a.act.n)} ↔ ${esc(c.b.act.n)}</button>`).join('') : '';
  // Vorschlag: die App schlaegt eine Folge vor, uebernommen wird sie erst auf Tipp.
  const vor = S.vorschlag ? new Set(vorschlag(L.kaesten, toleranz()).map((x) => String(x.sh.id))) : null;
  const neuDabei = vor ? [...vor].filter((x) => !mine.fest.has(x)).length : 0;
  $('#zeit-vorschlag').innerHTML = !L.kaesten.length ? '' : (vor
    ? `<span class="klein"><b>${vor.size}</b> Konzerte vorgeschlagen${neuDabei ? '' : ', alle schon festgehalten'}</span>
       ${neuDabei ? '<button type="button" class="chip" data-vornehmen>Übernehmen</button>' : ''}
       <button type="button" class="chip" data-vorweg>Verwerfen</button>`
    : '<button type="button" class="chip" data-vorschlag title="Die App schlägt aus deinen Noten eine Folge für den Abend vor">Abend vorschlagen</button>');
  if (!L.kaesten.length) {
    feld.innerHTML = `<p class="leer"><b>Für ${tagName(S.tag)} steht noch nichts in der Leiste.</b>
      Sie zeigt Acts mit Note bis ${S.bis} und Favoriten. Bewerte ein paar Acts oder stell „Noten bis“ höher.</p>`;
    return;
  }
  // Bis zu drei Spuren teilen sich die Breite ohne Scrollen; ab der vierten wird gescrollt.
  const platz = feld.clientWidth - RAND;
  const breit = Math.max(92, Math.min(150, Math.floor(platz / Math.min(L.spuren, 3)) - 4));
  const flaeche = document.createElement('div');
  flaeche.className = 'zeit-flaeche';
  flaeche.style.height = `${(L.t1 - L.t0) * PX_JE_MIN}px`;
  flaeche.style.width = `${RAND + L.spuren * (breit + 4)}px`;
  for (let t = L.t0; t <= L.t1; t += 60) {
    const st = document.createElement('div');
    st.className = 'zeit-stunde';
    st.style.top = `${(t - L.t0) * PX_JE_MIN}px`;
    st.textContent = uhr(t);
    flaeche.append(st);
  }
  for (const k of L.kaesten) {
    const b = document.createElement('button');
    const dauer = k.ende - k.start;
    b.type = 'button';
    const sid = String(k.sh.id);
    b.className = `zeit-act${eimer(k.note) ? ' hat-' + eimer(k.note) + ' n-' + stufe(k.note) : ''}${dauer * PX_JE_MIN < 32 ? ' kurz' : ''}${dauer * PX_JE_MIN >= 56 ? ' hoch' : ''}${
      k.fest ? ' fest' : ''}${k.raus ? ' raus' : ''}${imKonflikt.has(sid) ? ' konflikt' : ''}${
      gesehenS.has(sid) ? ' gesehen' : (mine.gesehenActs.has(k.act.id) ? ' anderswo' : '')}${
      vor ? (vor.has(sid) ? ' vorgeschlagen' : ' nicht-vorgeschlagen') : ''}`;
    b.dataset.zeitact = k.act.id;
    b.dataset.zeitshow = sid;
    b.dataset.dauer = dauer;
    b.style.top = `${(k.start - L.t0) * PX_JE_MIN}px`;
    b.style.height = `${Math.max(20, dauer * PX_JE_MIN - 2)}px`;
    b.style.left = `${RAND + k.spur * (breit + 4)}px`;
    b.style.width = `${breit}px`;
    const ort = k.sh.v != null ? S.data.venues[k.sh.v].n : 'Spielort offen';
    const mehr = weitere(S.data, k.sh);
    // Wer im Team diesen Auftritt festgehalten hat - als Anfangsbuchstaben am Kasten.
    const teamFest = andere.filter((o) => (o.fest || []).includes(sid)).map((o) => (o.name || '?').slice(0, 1).toUpperCase());
    b.title = `${k.act.n} · ${uhr(k.start)}–${uhr(k.ende)}${k.geschaetzt ? ' (Ende geschätzt)' : ''} · ${ort}`
      + (k.wunsch ? (mehr.length ? ` · auch ${mehr.map((s) => `${tagName(s.d).slice(0, 2)} ${s.t.slice(11, 16)}`).join(', ')}` : ' · letzte Chance') : '')
      + (k.fest ? ' · festgehalten' : '') + (k.raus ? ' · nicht heute' : '')
      + (gesehenS.has(sid) ? ' · gesehen' : (mine.gesehenActs.has(k.act.id) ? ' · an einem anderen Termin schon gesehen' : ''));
    // Zwei Zeilen: Name, darunter Beginn und Ort. Das Ende zeigt die Hoehe.
    // Nichts liegt uebereinander: die Note steht in der Zeile neben dem Namen und nimmt ihm lieber Breite.
    b.innerHTML = `<span class="zeit-kopfzeile"><span class="zeit-name">${esc(k.act.n)}</span>${marke(k.note)}</span>
      <span class="zeit-ort">${uhr(k.start)}${k.fav ? ' ♥' : ''} · <b>${esc(k.sh.v != null ? kuerzel()[k.sh.v] || '' : '?')}</b>${schnittText(k.act, k.note)}${
        k.wunsch && !mehr.length ? ' · <span class="letzte" title="Danach spielt der Act nicht mehr">letzte</span>' : ''}${
        teamFest.length ? ` · <span class="teamfest" title="Im Team festgehalten">${esc(teamFest.join(''))}</span>` : ''}</span>`;
    flaeche.append(b);
  }
  if (nun && nun.tag === S.tag && nun.min >= L.t0 && nun.min <= L.t1) {
    const strich = document.createElement('div');
    strich.className = 'zeit-jetzt';
    strich.style.top = `${(nun.min - L.t0) * PX_JE_MIN}px`;
    flaeche.append(strich);
  }
  feld.append(flaeche);
}

/* ---------- Karte ----------
   Die Spielorte, eingefaerbt nach dem, was dort zur gewaehlten Uhrzeit laeuft
   und wie man es bewertet hat: die Zahl im Punkt ist die beste eigene Note.
   Der Regler faehrt durch den Abend. Gerechnet wird in ort.js. Leaflet wird
   erst beim ersten Oeffnen geladen - wer nur durchhoert, laedt es nie. */
let karte_ = null, gruppe = null, punkte = new Map(), leafletLaedt = null;

function leaflet() {
  if (!leafletLaedt) {
    const skript = (src) => new Promise((ja, nein) => {
      const js = document.createElement('script');
      js.src = src; js.onload = ja; js.onerror = nein;
      document.head.append(js);
    });
    for (const href of ['vendor/leaflet/leaflet.css', 'vendor/leaflet/MarkerCluster.css']) {
      const css = document.createElement('link');
      css.rel = 'stylesheet'; css.href = href;
      document.head.append(css);
    }
    // Nacheinander: das Buendeln haengt sich an das fertige Leaflet.
    leafletLaedt = skript('vendor/leaflet/leaflet.js')
      .then(() => skript('vendor/leaflet/leaflet.markercluster.js'))
      .catch((e) => { leafletLaedt = null; throw e; });
  }
  return leafletLaedt;
}

function tagWahl(ziel) {
  const tage = S.data.days, nun = jetzt(tage);
  if (!S.tag || !tage.includes(S.tag)) S.tag = nun ? nun.tag : tage[0];
  $(ziel).innerHTML = tage.map((t) =>
    `<button type="button" class="chip" data-tag="${t}" title="${tagName(t)}" aria-label="${tagName(t)}"
      aria-pressed="${t === S.tag}">${tagName(t).slice(0, 2)}</button>`).join('');
  return nun;
}

async function karteZeichnen() {
  const nun = tagWahl('#karte-tage');
  const sp = spanne(S.data, S.tag);
  const regler = $('#karte-regler');
  regler.disabled = !sp;
  if (!sp) { $('#karte-uhr').textContent = '—'; return; }
  // Vorgabe: jetzt, wenn der Abend laeuft, sonst 21 Uhr - dann ist am meisten los.
  let min = S.min != null ? S.min : (nun && nun.tag === S.tag ? nun.min : 21 * 60);
  min = Math.max(sp.t0, Math.min(sp.t1 - 5, min));
  regler.min = sp.t0; regler.max = sp.t1 - 5; regler.value = min;
  $('#karte-uhr').textContent = uhr(min);
  try { await leaflet(); } catch (e) { $('#karte-feld').textContent = 'Die Karte konnte nicht geladen werden.'; return; }
  if (S.sicht !== 'karte') return;
  const mitOrt = S.data.venues.map((v, i) => [v, i]).filter(([v]) => v.lat != null);
  // Die Karte nimmt, was bis zu den Reitern bleibt - gemessen, weil darueber ein Hinweis stehen kann.
  const feldEl = $('#karte-feld');
  feldEl.style.height = `${Math.max(260, innerHeight - (feldEl.getBoundingClientRect().top + scrollY) - 120)}px`;
  if (!karte_) {
    karte_ = window.L.map('karte-feld', { zoomControl: false, attributionControl: true });
    window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(karte_);
    // Der Ausschnitt richtet sich nach dem Kern: ein einzelnes Haus weit draussen
    // (2026 die Elbphilharmonie) drueckte sonst den Kiez auf Daumennagelgroesse.
    const mittel = (f) => { const w = mitOrt.map(([v]) => f(v)).sort((x, y) => x - y); return w[Math.floor(w.length / 2)]; };
    const mLat = mittel((v) => v.lat), mLng = mittel((v) => v.lng);
    const nah = [...mitOrt].sort((x, y) => Math.hypot(x[0].lat - mLat, (x[0].lng - mLng) * .6) - Math.hypot(y[0].lat - mLat, (y[0].lng - mLng) * .6))
      .slice(0, Math.max(1, Math.ceil(mitOrt.length * .85)));
    karte_.fitBounds(nah.map(([v]) => [v.lat, v.lng]), { padding: [24, 24] });
    /* Im Kiez liegen die Spielorte dicht beieinander und ueberdeckten sich.
       Nahe Punkte werden deshalb gebuendelt: das Buendel traegt die beste
       Note seiner Spielorte und daneben ihre Zahl. Ein Tipp zoomt hinein. */
    gruppe = window.L.markerClusterGroup({ maxClusterRadius: 30,      // gut eine halbe Pillenbreite: gebuendelt wird nur, was sich sonst ueberdeckte showCoverageOnHover: false,
      iconCreateFunction(c) {
        const kinder = c.getAllChildMarkers();
        const noten = kinder.map((m) => m.options.lage.beste).filter(Boolean);
        const beste = noten.length ? Math.min(...noten) : 0;
        const zustand = beste ? 'r' + eimer(beste)
          : (kinder.some((m) => m.options.lage.zustand === 'offen') ? 'offen' : 'leer');
        return window.L.divIcon({ className: 'ort-halter', iconSize: [56, 26],
          html: `<span class="ort buendel ort-${zustand}${beste ? ' n-' + stufe(beste) : ''}" data-orte="${kinder.map((m) => m.options.ort).join(',')}">${
            beste ? notenText(beste) : (zustand === 'offen' ? '·' : '')}<small>${kinder.length}</small></span>` });
      } });
    for (const [v, i] of mitOrt) {
      const m = window.L.marker([v.lat, v.lng], { icon: window.L.divIcon({ className: '', html: '', iconSize: [28, 28] }),
                                                  title: v.n, keyboard: true, ort: i, lage: { zustand: 'leer', beste: 0 } });
      m.on('click', () => ortOeffnen(i));
      punkte.set(i, m);
      gruppe.addLayer(m);
    }
    karte_.addLayer(gruppe);
  }
  karte_.invalidateSize();
  const L = ortsLage(S.data, S.tag, min, mine);
  for (const [i, m] of punkte) {
    const o = L.get(i) || { zustand: 'leer', beste: 0 };
    m.options.lage = o;
    // Die Zahl steht im Punkt: Farbe allein ist fuer Farbfehlsichtige keine Information.
    m.setIcon(window.L.divIcon({ className: 'ort-halter', iconSize: [56, 26],
      html: `<span class="ort ort-${o.zustand}${o.beste ? ' n-' + stufe(o.beste) : ''}" data-ort="${i}">${
        o.zustand === 'leer' ? '' : esc(kuerzel()[i] || '')}${o.beste ? `<small>${notenText(o.beste)}</small>` : ''}</span>` }));
    m.setZIndexOffset(o.zustand === 'leer' ? 0 : (o.beste ? 2000 - o.beste * 100 : 500));
  }
  gruppe.refreshClusters();
  if (offenerOrt != null) ortOeffnen(offenerOrt, true);
}

/* Was an einem Spielort laeuft und danach kommt - als Blatt von unten, wie
   das Detail. Ein Tipp auf einen Act fuehrt zu ihm. */
let offenerOrt = null;
function ortOeffnen(i, still = false) {
  const v = S.data.venues[i];
  const min = +$('#karte-regler').value;
  const o = ortsLage(S.data, S.tag, min, mine).get(i) || { laeuft: [], danach: [] };
  const zeile = (e) => `<li><button type="button" data-zeitact="${e.act.id}">
    <b>${uhr(e.start)}–${uhr(e.ende)}</b> ${esc(e.act.n)}${marke(e.note)}${e.fav ? '<span class="herz-fremd">♥</span>' : ''}</button></li>`;
  const k = $('#ort');
  offenerOrt = i;
  k.innerHTML = `<div class="blatt-kopf"><div><h2><span class="etikett">${esc(kuerzel()[i] || '')}</span> ${esc(v.n)}</h2>
      <p class="klein">${[v.cap ? v.cap + ' Plätze' : '', v.addr].filter(Boolean).map(esc).join(' · ')}</p></div>
      <button class="icon-btn" data-ortzu aria-label="Schließen">✕</button></div>
    <section><h3>Um ${uhr(min)}</h3>${o.laeuft.length ? `<ul class="termine">${o.laeuft.map(zeile).join('')}</ul>`
      : '<p class="klein">Gerade nichts.</p>'}</section>
    ${o.danach.length ? `<section><h3>Danach</h3><ul class="termine">${o.danach.slice(0, 4).map(zeile).join('')}</ul></section>` : ''}`;
  k.hidden = false;
  if (!still) {
    k.scrollTop = 0;
    // Der getippte Punkt soll nicht unter dem Blatt liegen.
    if (karte_ && v.lat != null && karte_.hasLayer(punkte.get(i))) karte_.panInside([v.lat, v.lng], { paddingTopLeft: [30, 30], paddingBottomRight: [30, k.offsetHeight + 20] });
  }
}

/* Zum naechsten, ohne zu bewerten - und zurueck zum vorigen. Beides auch
   per Wisch und per Pfeiltaste. */
/* "Später" als Knopf: der Act wird zurueckgestellt und bleibt es, auch wenn man
   die App schliesst. Wischen dagegen blaettert nur (Entscheidung von Lars). */
function zurueckstellen() {
  if (S.dran == null) return;
  S.verlauf.push(S.dran); S.zurueck = null;
  mine.spaeter.add(S.dran); store.set('spaeter', [...mine.spaeter]);
  hoerenZeichnen(); scrollTo({ top: 0, behavior: 'instant' });
}
function ueberspringen() {
  if (S.dran == null) return;
  S.verlauf.push(S.dran); S.zurueck = null;
  S.spaeter.add(S.dran);
  hoerenZeichnen(); scrollTo({ top: 0, behavior: 'instant' });
}
function zurueck() {
  const id = S.verlauf.pop();
  if (id == null) { toast('Davor war kein Act.', 1800); return; }
  S.spaeter.delete(id);
  S.dran = S.zurueck = id;
  hoerenZeichnen(); scrollTo({ top: 0, behavior: 'instant' });
}

/* Wischen im Durchhören: nach links weiter, nach rechts zurueck. Bewertet
   wird damit NICHT - 2026 loesten Wischgesten zu oft versehentlich eine Note
   aus, deshalb bleibt die Note ein bewusster Tipp. Senkrechtes Scrollen
   gehoert dem Browser (touch-action: pan-y), also bleiben alle Zuhoerer
   passiv. */
const WISCH_WEITE = 64;
let wisch = null, klickSperre = 0;
const hoer = $('#hoeren');
hoer.addEventListener('touchstart', (e) => {
  // Auch ohne Act (alles bewertet): von dort fuehrt der Wisch nach rechts zurueck.
  wisch = e.touches.length === 1
    ? { x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, quer: false } : null;
}, { passive: true });
hoer.addEventListener('touchmove', (e) => {
  if (!wisch) return;
  wisch.dx = e.touches[0].clientX - wisch.x;
  const dy = e.touches[0].clientY - wisch.y;
  if (!wisch.quer && Math.abs(dy) > Math.abs(wisch.dx)) { wisch = null; hoer.style.transform = ''; return; }
  if (Math.abs(wisch.dx) > 12) wisch.quer = true;
  if (wisch.quer) { hoer.style.transform = `translateX(${wisch.dx}px)`; hoer.style.opacity = String(1 - Math.min(.5, Math.abs(wisch.dx) / 400)); }
}, { passive: true });
const wischEnde = () => {
  hoer.style.transform = ''; hoer.style.opacity = '';
  if (!wisch) return;
  const dx = wisch.dx, quer = wisch.quer;
  wisch = null;
  if (quer) klickSperre = Date.now() + 400;       // der Wisch darf nicht als Tipp auf eine Note enden
  if (Math.abs(dx) < WISCH_WEITE) return;
  if (dx < 0) ueberspringen(); else zurueck();
};
hoer.addEventListener('touchend', wischEnde, { passive: true });
hoer.addEventListener('touchcancel', () => { wisch = null; hoer.style.transform = ''; hoer.style.opacity = ''; }, { passive: true });
hoer.addEventListener('click', (e) => {
  if (Date.now() < klickSperre) { e.stopPropagation(); e.preventDefault(); }
}, true);
addEventListener('keydown', (e) => {
  if (S.sicht !== 'hoeren' || document.querySelector('dialog[open]') || /INPUT|TEXTAREA/.test(e.target.tagName)) return;
  if (e.key === 'ArrowRight') ueberspringen();
  if (e.key === 'ArrowLeft') zurueck();
});

/* ---------- Detail ---------- */

function auftritte(a) {
  const ai = S.data.acts.indexOf(a);
  const l = S.data.shows.filter((s) => s.a === ai && !s.tbd);
  if (!l.length) return '';
  /* Je Auftritt zwei Griffe: festhalten ("da gehe ich hin") und herausnehmen
     ("nicht heute"). Darunter, was man stattdessen gleichzeitig hoeren koennte. */
  return `<section><h3>Auftritte</h3><ul class="termine">${l.map((s) => {
    const sid = String(s.id);
    const z = spielzeit(s, s.d);
    const gleich = z ? auswahl(S.data, s.d, mine, S.bis, zeitOpt()).filter((x) => x.sh.a !== s.a && !x.raus
      && Math.min(x.ende, z.ende) - Math.max(x.start, z.start) > 0).sort((x, y) => (x.wert || 9) - (y.wert || 9)).slice(0, 3) : [];
    return `<li data-termin="${esc(sid)}"><b>${tagName(s.d)} ${s.t.slice(11, 16)}${s.e ? '–' + s.e.slice(11, 16) : ''}</b>
      ${esc(s.v != null ? S.data.venues[s.v].n : 'Spielort offen')}
      <span class="griffe">
        <button type="button" data-fest="${esc(sid)}" aria-pressed="${mine.fest.has(sid)}">Festhalten</button>
        <button type="button" data-raus="${esc(sid)}" aria-pressed="${mine.raus.has(sid)}">Nicht heute</button>
        <button type="button" data-gesehen="${esc(sid)}" aria-pressed="${mine.seenShow.has(sid)}">✓ Gesehen</button>
        ${!mine.seenShow.has(sid) && gesehenSids().has(sid) ? '<span class="klein" title="Im Team abgehakt">✓ Team</span>' : ''}
      </span>
      ${gleich.length ? `<span class="statt klein">Gleichzeitig: ${gleich.map((x) =>
        `<button type="button" class="link" data-statt="${esc(x.sh.id)}" data-fuer="${esc(sid)}"
          title="Stattdessen diesen festhalten">${esc(x.act.n)} ${notenText(x.note)}</button>`).join(' · ')}</span>` : ''}</li>`;
  }).join('')}</ul></section>`;
}

function teamWoerter(a) {
  const z = andere.map((o) => [o.name || 'Team', (o.tags || {})[a.id] || []]).filter(([, w]) => w.length);
  return z.length ? `<p class="klein">${z.map(([n, w]) => `${esc(n)}: ${w.map(esc).join(', ')}`).join(' · ')}</p>` : '';
}

/* Aenderungen am Programm: verschoben, neu, gestrichen. Die Datei baut der
   taegliche Abgleich; hier steht sie als Liste und als Marke am Auftritt. */
let aenderungen = [];
const aenderungJe = new Map();
const AENDERUNG = { moved: 'verschoben', added: 'neu', removed: 'gestrichen' };
async function aenderungenLaden() {
  try {
    const res = await fetch(PROBE ? '../2026/data/changes.json' : 'data/changes.json', { cache: 'no-cache' });
    if (!res.ok) return;
    aenderungen = (await res.json()).entries || [];
    for (const e of aenderungen) if (e.show != null && !aenderungJe.has(String(e.show))) aenderungJe.set(String(e.show), e);
  } catch (e) { /* ohne Netz gibt es eben keine Liste */ }
}
function aenderungenZeigen() {
  const d = $('#wahl');
  d.dataset.paar = '';
  d.innerHTML = `<div class="blatt-kopf"><h2>Änderungen am Programm</h2><button class="icon-btn" data-zu aria-label="Schließen">✕</button></div>
    ${aenderungen.length ? `<ul class="aenderungen">${aenderungen.slice(0, 60).map((e) => `<li class="ae-${esc(e.kind)}">
        <span class="etikett">${esc(AENDERUNG[e.kind] || e.kind)}</span> <b>${esc(e.act)}</b>
        <span class="klein">${esc(e.what)}${e.from || e.to ? `: ${esc(e.from || '–')} → ${esc(e.to || '–')}` : ''}
          · bemerkt am ${new Date(e.at).toLocaleDateString('de-DE')}</span></li>`).join('')}</ul>`
      : '<p class="leer"><b>Noch keine Änderungen.</b> Verschiebungen, Nachträge und Absagen stehen hier, sobald das Festival etwas ändert.</p>'}`;
  if (!d.open) d.showModal();
}

/* Rueckblick: gesehene Konzerte, zu denen das Urteil noch fehlt, mit der Skala gleich daneben. */
function rueckblick() {
  const l = ohneUrteil(S.data, mine);
  const d = $('#wahl');
  d.dataset.paar = '';
  d.innerHTML = `<div class="blatt-kopf"><h2>Rückblick</h2><button class="icon-btn" data-zu aria-label="Schließen">✕</button></div>
    ${l.length ? l.map((e) => `<section data-id="${e.act.id}"><h3 class="rueck-name">${esc(e.act.n)}
        <span class="klein">${tagName(e.sh.d).slice(0, 2)} ${e.sh.tbd ? '' : e.sh.t.slice(11, 16)}</span></h3>
        <div class="noten mini urteil">${urteilKnoepfe(e.act.id)}</div></section>`).join('')
      : '<p class="leer"><b>Alles beurteilt.</b> Zu jedem gesehenen Konzert steht eine Note.</p>'}`;
  if (!d.open) d.showModal();
}

function detail(id) {
  const a = actVon(id);
  if (!a) return;
  const hin = hinweisVorjahr(a, alt);
  const links = [['Spotify', a.sp], ['YouTube', a.yt], ['Website', a.web],
                 ['Festivalseite', a.url && 'https://www.reeperbahnfestival.com' + a.url]]
    .filter(([, u]) => /^https:\/\//.test(u || ''));
  const d = $('#detail');
  d.dataset.id = a.id;
  d.innerHTML = `<div class="blatt-kopf">
      <div><h2>${esc(a.n)}</h2><p class="klein">${[a.c, ...genres(a)].filter(Boolean).map(esc).join(' · ')}</p></div>
      <button class="icon-btn" data-zu aria-label="Schließen">✕</button>
    </div>
    ${hin ? `<section><h3>Vorjahr</h3><p class="klein">${esc(hin.text)}. Bewertet wird 2027 neu.</p></section>` : ''}
    <section><h3>Meine Erwartung</h3><div class="noten">${notenKnoepfe(a.id)}</div></section>
    ${mine.gesehenActs && mine.gesehenActs.has(a.id) ? `<section id="d-nachher"><h3>Nach dem Konzert: wie war es?</h3>
      <div class="noten urteil">${urteilKnoepfe(a.id)}</div></section>` : ''}
    <section><h3>Etiketten <span class="etikett">im Team sichtbar</span></h3>
      <div class="woerter">${[...ETIKETTEN.map((e) => e[0]), ...eigeneWoerter].map((w) =>
        `<button type="button" class="chip" data-wort="${esc(w)}" aria-pressed="${(mine.tags[a.id] || []).includes(w)}">${esc(w)}</button>`).join('')}
        <form class="wort-neu" id="wort-neu"><input id="wort-feld" type="text" maxlength="24" placeholder="eigenes Wort" aria-label="Eigenes Etikett">
          <button type="submit" class="chip">+</button></form></div>
      ${teamWoerter(a)}</section>
    ${auftritte(a)}
    ${team.config ? `<section><h3>Team</h3><p class="klein d-team">${teamText(a)}</p></section>` : ''}
    <section><h3>Notiz <span class="etikett">privat</span></h3>
      <textarea id="d-notiz" placeholder="Warum hin? Wer kommt mit?">${esc(mine.note[a.id] || '')}</textarea></section>
    <section class="knoepfe">
      ${S.sicht === 'liste' ? `<button type="button" data-spiel="${a.id}">${
        spotifyEmbed(a.sp) ? '▶ Anspielen' : 'Bei Spotify suchen'}</button>` : ''}
      <button type="button" data-fav="${a.id}" aria-pressed="${mine.fav.has(a.id)}">${
        mine.fav.has(a.id) ? '♥ Favorit' : '♡ Als Favorit merken'}</button>
    </section>
    ${links.length ? `<section class="links">${links.map(([n, u]) =>
      `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${n}</a>`).join('')}</section>` : ''}
    ${a.img ? `<img class="d-bild" src="${esc(a.img)}" alt="${esc(a.n)}" loading="lazy" decoding="async">` : ''}
    ${a.bio ? `<section><h3>Über</h3><p class="bio">${esc(a.bio)}</p></section>` : ''}`;
  if (!d.open) d.showModal();
}

/* ---------- Anspielen ---------- */

function spielen(id) {
  const a = actVon(id);
  const emb = spotifyEmbed(a.sp);
  if (!emb) {
    // Vor dem Tippen geht nichts zu Spotify, auch hier nicht.
    window.open('https://open.spotify.com/search/' + encodeURIComponent(a.n), '_blank', 'noopener');
    return;
  }
  const p = $('#player'), platz = $('#player-platz');
  const vorher = S.spielt;
  if (vorher === a.id) { playerZu(); return; }
  S.spielt = a.id;
  p.dataset.id = a.id;
  $('#player-name').textContent = a.n;
  $('#player-noten').innerHTML = notenKnoepfe(a.id);
  if (platz.dataset.src !== emb) {
    platz.dataset.src = emb;
    platz.innerHTML = playerHtml(emb);
  }
  p.hidden = false;
  document.body.classList.add('hat-player');
  if (vorher) actNeu(vorher);
  actNeu(a.id);
}
function playerZu() {
  const war = S.spielt;
  S.spielt = null;
  const p = $('#player');
  p.hidden = true; delete p.dataset.id;
  $('#player-platz').innerHTML = ''; delete $('#player-platz').dataset.src;
  document.body.classList.remove('hat-player');
  if (war) actNeu(war);
}

/* ---------- Eingaben ---------- */

document.addEventListener('click', (e) => {
  const t = e.target;
  if (t.closest('[data-zu]')) { t.closest('dialog').close(); return; }
  if (t.tagName === 'DIALOG') { t.close(); return; }          // Tipp auf den Hintergrund

  const r = t.closest('[data-r]');
  if (r) {
    const id = +r.closest('[data-id]').dataset.id;
    const wert = +r.dataset.r;
    if (+mine.rate[id] === wert) delete mine.rate[id]; else mine.rate[id] = wert;
    S.frisch.add(id);
    if (mine.rate[id] && mine.spaeter.delete(id)) store.set('spaeter', [...mine.spaeter]);
    store.set('rate', mine.rate);
    actNeu(id); abgleichBald();
    if (r.closest('#hoeren') && mine.rate[id]) weiter(id, wert);
    return;
  }
  const fav = t.closest('[data-fav]');
  if (fav) {
    const id = +fav.dataset.fav;
    if (mine.fav.has(id)) mine.fav.delete(id); else mine.fav.add(id);
    store.set('fav', [...mine.fav]);
    if ($('#detail').open && +$('#detail').dataset.id === id) detail(id);
    // Im Durchhören nur den Knopf tauschen: ein Neuaufbau hielte den Player an.
    for (const b of document.querySelectorAll(`#hoeren [data-fav="${id}"]`)) {
      b.setAttribute('aria-pressed', String(mine.fav.has(id)));
      b.textContent = mine.fav.has(id) ? '♥' : '♡';
    }
    actNeu(id);    // auch unter dem Filter ♥ bleibt die Karte bis zum naechsten Filterwechsel stehen
    abgleichBald();
    return;
  }
  const si = t.closest('button[data-sicht]');       // body traegt data-sicht auch
  if (si) {
    S.sicht = si.dataset.sicht;
    store.set('sicht', S.sicht);
    if (si.closest('dialog')) si.closest('dialog').close();
    if (S.sicht !== 'liste') playerZu();
    if (S.sicht !== 'karte') { $('#ort').hidden = true; offenerOrt = null; }
    zeichnen(); scrollTo({ top: 0, behavior: 'instant' });
    return;
  }
  if (t.closest('[data-hoerspiel]')) {
    S.spotifyAn = true;
    $('#hoer-platz').innerHTML = playerHtml(spotifyEmbed(actVon(S.dran).sp));
    return;
  }
  // ---- Gesehen, Urteil, Etiketten ----
  const ge = t.closest('[data-gesehen]');
  if (ge) {
    const sid = ge.dataset.gesehen, neu = !mine.seenShow.has(sid);
    if (neu) mine.seenShow.add(sid); else mine.seenShow.delete(sid);
    store.set('seenShow', [...mine.seenShow]); gesehenNeuRechnen(); abgleichBald();
    const id = S.data.acts[showVon(sid).a].id;
    if ($('#detail').open) {
      detail(id);
      // Abhaken und beurteilen gehoeren zusammen: wer gerade herauskommt, hat eine Meinung.
      if (neu) { const n = $('#d-nachher'); if (n) n.scrollIntoView({ block: 'center' }); }
    } else ge.setAttribute('aria-pressed', String(neu));
    actNeu(id);
    return;
  }
  const rs = t.closest('[data-rs]');
  if (rs) {
    const id = +rs.closest('[data-id]').dataset.id, wert = +rs.dataset.rs;
    if (+mine.rateSeen[id] === wert) delete mine.rateSeen[id]; else mine.rateSeen[id] = wert;
    store.set('rateSeen', mine.rateSeen); abgleichBald();
    for (const b of rs.parentElement.querySelectorAll('[data-rs]')) b.setAttribute('aria-pressed', String(+mine.rateSeen[id] === +b.dataset.rs));
    actNeu(id);
    return;
  }
  const wo = t.closest('[data-wort]');
  if (wo) {
    const id = +$('#detail').dataset.id, w = wo.dataset.wort;
    const l = mine.tags[id] || [];
    if (l.includes(w)) l.splice(l.indexOf(w), 1); else l.push(w);
    if (l.length) mine.tags[id] = l; else delete mine.tags[id];
    store.set('tags', mine.tags); abgleichBald();
    wo.setAttribute('aria-pressed', String(l.includes(w)));
    actNeu(id);
    return;
  }
  if (t.closest('[data-rueck]')) { if ($('#menu').open) $('#menu').close(); rueckblick(); return; }
  // ---- Abend von Hand ----
  const fe = t.closest('[data-fest]');
  if (fe) {
    const sid = fe.dataset.fest;
    if (mine.fest.has(sid)) mine.fest.delete(sid); else { mine.fest.add(sid); mine.raus.delete(sid); }
    merkeAbend(); griffeNeu(sid);
    return;
  }
  const ra = t.closest('[data-raus]');
  if (ra) {
    const sid = ra.dataset.raus;
    if (mine.raus.has(sid)) mine.raus.delete(sid); else { mine.raus.add(sid); mine.fest.delete(sid); }
    merkeAbend(); griffeNeu(sid);
    return;
  }
  const st = t.closest('[data-statt]');
  if (st) {
    // Zum gleichzeitigen Act wechseln: der wird festgehalten, dieser losgelassen.
    mine.fest.add(st.dataset.statt); mine.raus.delete(st.dataset.statt); mine.fest.delete(st.dataset.fuer);
    merkeAbend(); $('#detail').close();
    toast(`${S.data.acts[showVon(st.dataset.statt).a].n} festgehalten.`);
    return;
  }
  const ko = t.closest('[data-konflikt]');
  if (ko) { const [x, y] = ko.dataset.konflikt.split('|'); wahlOeffnen(x, y); return; }
  const ne = t.closest('[data-nehmen]');
  if (ne) {
    const [x, y] = $('#wahl').dataset.paar.split('|');
    const w = ne.dataset.nehmen;
    if (w === 'beide') { for (const s of [x, y]) { mine.fest.add(s); mine.raus.delete(s); } }
    else { const anderer = w === x ? y : x; mine.fest.add(w); mine.raus.delete(w); mine.raus.add(anderer); mine.fest.delete(anderer); }
    merkeAbend(); $('#wahl').close(); zeitZeichnen();
    return;
  }
  if (t.closest('[data-vorschlag]')) { S.vorschlag = true; zeitZeichnen(); return; }
  if (t.closest('[data-vorweg]')) { S.vorschlag = null; zeitZeichnen(); return; }
  if (t.closest('[data-vornehmen]')) {
    const L2 = leiste(S.data, S.tag, mine, S.bis, zeitOpt());
    for (const x of vorschlag(L2.kaesten, toleranz())) { mine.fest.add(String(x.sh.id)); mine.raus.delete(String(x.sh.id)); }
    S.vorschlag = null; merkeAbend(); zeitZeichnen();
    toast('Vorschlag übernommen. Einzelne Auftritte änderst du über den Tipp auf den Kasten.', 4500);
    return;
  }
  if (t.closest('[data-aenderungen]')) { if ($('#menu').open) $('#menu').close(); aenderungenZeigen(); return; }
  if (t.closest('[data-teamleiste]')) { S.teamLeiste = !S.teamLeiste; zeitZeichnen(); return; }
  const auf = t.closest('[data-aufdecken]');
  if (auf) {
    aufgedeckt.add(+auf.dataset.aufdecken); store.set('aufgedeckt', [...aufgedeckt]);
    actNeu(+auf.dataset.aufdecken);
    return;
  }
  const za = t.closest('[data-zeitact]');
  if (za) { detail(za.dataset.zeitact); return; }
  const tg = t.closest('[data-tag]');
  if (tg) { S.tag = tg.dataset.tag; S.min = null; S.vorschlag = null; if (S.sicht === 'karte') karteZeichnen(); else zeitZeichnen(); return; }
  if (t.closest('[data-ortzu]')) { $('#ort').hidden = true; offenerOrt = null; return; }
  const bs = t.closest('[data-bis]');
  if (bs) { S.bis = +bs.dataset.bis; zeitZeichnen(); return; }
  const spaeter = t.closest('[data-spaeter]');
  if (spaeter) { zurueckstellen(); return; }
  if (t.closest('[data-hoerordnung]')) {
    S.hoerOrdnung = S.hoerOrdnung === 'viel' ? 'name' : 'viel'; store.set('hoerordnung', S.hoerOrdnung);
    S.dran = null; hoerenZeichnen(); return;
  }
  if (t.closest('[data-hoerzurueck]')) { S.hoerZurueck = !S.hoerZurueck; S.dran = null; hoerenZeichnen(); return; }
  const mehr = t.closest('[data-mehr]');
  if (mehr) { detail(mehr.dataset.mehr); return; }
  const sp = t.closest('[data-spiel]');
  if (sp) { spielen(+sp.dataset.spiel); return; }
  // ---- Filter ----
  const fb = t.closest('[data-fbox]');
  if (fb) { S.box = S.box === fb.dataset.fbox ? null : fb.dataset.fbox; filterZeichnen(); return; }
  const fw = t.closest('[data-fwert]');
  if (fw) {
    const liste = S.f[fw.dataset.fliste], w = +fw.dataset.fwert;
    if (liste.includes(w)) liste.splice(liste.indexOf(w), 1); else liste.push(w);
    filterGeaendert(); return;
  }
  const fn = t.closest('[data-fnicht]');
  if (fn) { S.f[fn.dataset.fnicht + 'Nicht'] = !S.f[fn.dataset.fnicht + 'Nicht']; filterGeaendert(); return; }
  const ft = t.closest('[data-ftri]');
  if (ft) { const k = ft.dataset.ftri; S.f[k] = S.f[k] === 0 ? 1 : (S.f[k] === 1 ? -1 : 0); filterGeaendert(); return; }
  if (t.closest('[data-freset]')) { S.f = leererFilter(); S.box = null; filterGeaendert(); return; }
  if (t.closest('[data-jetzt]')) { zuJetzt(); return; }
  const an = t.closest('[data-ansicht]');
  if (an) { ansichtSetzen(an.dataset.ansicht); return; }
  const ord = t.closest('[data-ordnung]');
  if (ord) { S.ordnung = ord.dataset.ordnung; store.set('ordnung', S.ordnung); zeichnen(); return; }
  const lt = t.closest('[data-ltag]');
  if (lt) { S.ltag = lt.dataset.ltag || null; zeichnen(); scrollTo({ top: 0, behavior: 'instant' }); return; }
  const k = t.closest('.act');
  if (k) detail(k.dataset.id);
});

$('#karte-regler').addEventListener('input', (e) => { S.min = +e.target.value; karteZeichnen(); });

/* Suche: das Feld klappt erst auf Tipp auf - es gehoert zur Liste. */
$('#btn-suche').addEventListener('click', () => {
  const an = !document.body.classList.contains('suche');
  document.body.classList.toggle('suche', an);
  $('#btn-suche').setAttribute('aria-pressed', String(an));
  if (an) {
    if (S.sicht !== 'liste') { S.sicht = 'liste'; store.set('sicht', 'liste'); playerZu(); zeichnen(); }
    $('#q').focus({ preventScroll: true });       // im Tipp selbst, sonst oeffnet iOS die Tastatur nicht
  } else if (S.q) { $('#q').value = ''; S.q = ''; zeichnen(); }
});
/* Karte: ein Tipp oeffnet sie, der naechste fuehrt zurueck, wo man war. */
let vorKarte = 'liste';
$('#btn-karte').addEventListener('click', () => {
  if (S.sicht === 'karte') S.sicht = vorKarte; else { vorKarte = S.sicht; S.sicht = 'karte'; }
  playerZu();
  if (S.sicht !== 'karte') { $('#ort').hidden = true; offenerOrt = null; }
  zeichnen(); scrollTo({ top: 0, behavior: 'instant' });
});
$('#start-wahl').addEventListener('change', (e) => store.set('start', e.target.value));
$('#toleranz').addEventListener('change', (e) => store.set('toleranz', +e.target.value));

let qZeit = null;
$('#q').addEventListener('input', () => {
  clearTimeout(qZeit);
  qZeit = setTimeout(() => { S.q = $('#q').value; zeichnen(); }, 120);
});
$('#player-zu').addEventListener('click', playerZu);

// "Mehr zum Act" aus dem Durchhören: wurde dort bewertet, geht es danach weiter.
$('#detail').addEventListener('close', () => {
  if (S.sicht === 'hoeren' && S.dran != null && mine.rate[S.dran]) { hoerenZeichnen(); $('#tab-offen').textContent = zaehlen(S.data, mine).offen || ''; }
  // Eine neue Note aendert, was in der Leiste steht und wo - die Stelle bleibt.
  if (S.sicht === 'zeit') { const y = scrollY; zeitZeichnen(); scrollTo({ top: y, behavior: 'instant' }); }
  if (S.sicht === 'karte') karteZeichnen();
});

// Eigenes Etikett: anlegen und gleich vergeben.
$('#detail').addEventListener('submit', (e) => {
  if (e.target.id !== 'wort-neu') return;
  e.preventDefault();
  const w = $('#wort-feld').value.trim();
  if (!w) return;
  const id = +$('#detail').dataset.id;
  if (!ETIKETTEN.some((x) => x[0] === w) && !eigeneWoerter.includes(w)) { eigeneWoerter.push(w); store.set('woerter', eigeneWoerter); }
  mine.tags[id] = [...new Set([...(mine.tags[id] || []), w])];
  store.set('tags', mine.tags); abgleichBald();
  detail(id); actNeu(id);
});
// Nach dem Rueckblick stimmen Zahlen und Hinweis nicht mehr - neu zeichnen.
$('#wahl').addEventListener('close', () => { if (S.data) { const y = scrollY; zeichnen(); scrollTo({ top: y, behavior: 'instant' }); } });

$('#hoeren').addEventListener('change', (e) => {
  if (e.target.id !== 'hoer-genre') return;
  S.hoerGenre = e.target.value === '' ? null : +e.target.value;
  S.dran = null; hoerenZeichnen();
});

let notizZeit = null;
$('#detail').addEventListener('input', (e) => {
  if (e.target.id !== 'd-notiz') return;
  const id = +$('#detail').dataset.id;
  clearTimeout(notizZeit);
  notizZeit = setTimeout(() => {
    const text = e.target.value.trim();
    if (text) mine.note[id] = text; else delete mine.note[id];
    store.set('note', mine.note);      // Notizen bleiben auf dem Geraet, sie gehen nicht ins Team
    actNeu(id);                        // die Notiz steht auch an der Karte
  }, 400);
});

/* ---------- Menue, Sichern, Laden ---------- */

$('#btn-menu').addEventListener('click', () => {
  const c = team.config;
  $('#team-lage').textContent = c
    ? `Im Team als „${c.name || 'ohne Namen'}“${andere.length ? ', mit ' + andere.map((o) => o.name || 'Team').join(', ') : ''}. `
      + (letzterAbgleich ? `Zuletzt abgeglichen ${letzterAbgleich}.` : 'Noch nicht abgeglichen.')
    : 'Kein Team. Mit einem Team seht ihr gegenseitig eure Noten und Favoriten, Ende zu Ende verschlüsselt.';
  $('#team-jetzt').hidden = $('#team-raus').hidden = $('#team-link').hidden = !c;
  $('#team-neu').hidden = $('#team-bei').hidden = !!c;
  $('#team-form').hidden = true; $('#team-teilen').hidden = true;
  $('#bilanz').textContent = `${Object.keys(mine.rate).length} bewertet · ${mine.fav.size} Favoriten · ${Object.keys(mine.note).length} Notizen`;
  ansichtSetzen();
  $('#start-wahl').value = store.get('start', 'zuletzt');
  $('#toleranz').value = String(toleranz());
  $('#menu').showModal();
});
$('#team-jetzt').addEventListener('click', () => { $('#menu').close(); abgleich(true); });
$('#team-raus').addEventListener('click', () => {
  if (!confirm('Team verlassen? Deine Bewertungen bleiben auf diesem Gerät.')) return;
  team.verlassen(); andere = []; store.set('andere', []);
  $('#menu').close(); zeichnen();
});

/* Team einrichten, beitreten, Link zeigen. */
let teamArt = 'neu', umzug = null;
function teamFormular(art, kennung = '') {
  teamArt = art;
  $('#tf-link-zeile').hidden = art === 'neu';
  $('#tf-link').value = kennung;
  $('#tf-fehler').hidden = true;
  $('#team-form').hidden = false;
  (art === 'bei' && !kennung ? $('#tf-link') : $('#tf-name')).focus();
}
$('#team-neu').addEventListener('click', () => teamFormular('neu'));
$('#team-bei').addEventListener('click', () => teamFormular('bei'));
$('#tf-zu').addEventListener('click', () => { $('#team-form').hidden = true; });
$('#team-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const fehler = (text) => { $('#tf-fehler').textContent = text; $('#tf-fehler').hidden = false; };
  const name = $('#tf-name').value.trim(), pass = $('#tf-pass').value.trim();
  const kennung = ($('#tf-link').value.trim().match(/[A-Za-z0-9_-]{16,37}$/) || [])[0];
  if (teamArt === 'bei' && !kennung) return fehler('Darin steckt keine Team-Kennung. Füge den ganzen Beitrittslink ein.');
  if (!name) return fehler('Gib einen Namen an, unter dem dich die anderen sehen.');
  if (pass.length < 12) return fehler('Die Passphrase ist zu kurz. Sie braucht mindestens 12 Zeichen.');
  if (teamArt === 'neu') team.einrichten(name, pass);
  else if (teamArt === 'umzug' && umzug && umzug.teamId === kennung) team.umziehen(kennung, umzug.memberId, name, pass);
  else team.beitreten(kennung, name, pass);
  $('#tf-pass').value = '';
  bekannte = []; store.set('mitglieder', []); letzteSuche = 0;
  $('#menu').close();
  zeichnen();
  toast(teamArt === 'neu' ? 'Team eingerichtet. Den Beitrittslink findest du im Menü.' : 'Beigetreten. Der erste Abgleich läuft.', 4500);
  abgleich(false, true);
});
$('#team-link').addEventListener('click', async () => {
  const link = `${location.origin}${location.pathname}#team=${team.config.teamId}`;
  $('#team-link-feld').value = link;
  $('#team-teilen').hidden = false;
  $('#team-link-feld').select();
  try { await navigator.clipboard.writeText(link); toast('Link kopiert.'); } catch (e) { /* dann von Hand aus dem Feld */ }
});

/* ---------- Spotify-Playlist ---------- */

const spRedirect = () => location.origin + location.pathname;
const spSitzung = { get: (k) => { try { return JSON.parse(sessionStorage.getItem('rbf27.sp.' + k)); } catch (e) { return null; } },
                    set: (k, v) => { try { if (v == null) sessionStorage.removeItem('rbf27.sp.' + k); else sessionStorage.setItem('rbf27.sp.' + k, JSON.stringify(v)); } catch (e) { /* dann eben ohne */ } } };
function spWahl() {
  const v = $('#sp-bis').value;
  return { ...spotify.wahl(S.data, mine, v === 'fav' ? { nurFav: true } : { bis: +v }),
           name: `Reeperbahn ${jahrZahl()} – ${v === 'fav' ? 'Favoriten' : 'Note bis ' + v.replace('.', ',')}` };
}
function spZeichnen() {
  if (!S.data) return;
  const w = spWahl();
  $('#sp-zahl').textContent = w.acts.length
    ? `${w.acts.length} ${w.acts.length === 1 ? 'Act' : 'Acts'}, also bis zu ${w.acts.length * 2} Stücke.${w.ohne ? ` ${w.ohne} weitere ohne Spotify-Seite bleiben draußen.` : ''}`
    : 'Dazu passt noch kein Act.';
  $('#sp-redirect').textContent = spRedirect();
  if (!$('#sp-id').value) $('#sp-id').value = store.get('spotifyClient', '');
}
const spLage = (text, fehler = false) => { $('#sp-lage').textContent = text; $('#sp-lage').classList.toggle('fehler', fehler); };
async function spBauen(acts, name) {
  $('#sp-los').disabled = true;
  try {
    const r = await spotify.playlistBauen(fetch.bind(window), spSitzung.get('token'), acts, { name,
      fortschritt: (i, n) => spLage(`Suche Stücke … ${i} von ${n}`) });
    $('#sp-lage').classList.remove('fehler');
    $('#sp-lage').innerHTML = `Fertig: „${esc(r.titel)}“ mit ${r.stuecke} Stücken. <a href="${esc(r.url)}" target="_blank" rel="noopener">In Spotify öffnen</a>`
      + (r.leer.length ? `<br>Ohne Stücke: ${r.leer.map(esc).join(', ')}` : '');
  } catch (e) {
    if (/abgelaufen/.test(e.message)) spSitzung.set('token', null);
    spLage(`${e.message} ${/abgelaufen/.test(e.message) ? 'Bitte noch einmal „Playlist anlegen“.' : ''}`.trim(), true);
  }
  $('#sp-los').disabled = false;
}
$('#sp-bis').addEventListener('change', spZeichnen);
$('#btn-menu').addEventListener('click', spZeichnen);
$('#sp-los').addEventListener('click', async () => {
  const clientId = $('#sp-id').value.trim(), w = spWahl();
  if (!spotify.clientIdGueltig(clientId)) { spLage('Die Client-ID sind 32 Zeichen aus dem Spotify-Dashboard.', true); return; }
  if (!w.acts.length) { spLage('Dazu passt noch kein Act.', true); return; }
  store.set('spotifyClient', clientId);
  const acts = w.acts.map((a) => ({ n: a.n, sp: a.sp }));
  if (spSitzung.get('token')) { spBauen(acts, w.name); return; }
  // Erst zu Spotify. Was gewuenscht war, wartet in dieser Sitzung auf die Rueckkehr.
  const verifier = spotify.zufall(), state = spotify.zufall(16);
  spSitzung.set('offen', { verifier, state, clientId, acts, name: w.name });
  location.href = await spotify.anmeldeAdresse(clientId, spRedirect(), verifier, state);
});
async function spRueckkehr() {
  const q = new URLSearchParams(location.search), offen = spSitzung.get('offen');
  if (!q.has('code') && !q.has('error')) return;
  history.replaceState(null, '', location.pathname);
  spSitzung.set('offen', null);
  $('#btn-menu').click(); $('#sp-los').scrollIntoView({ block: 'center' });
  if (q.has('error')) { spLage(`Spotify hat die Anmeldung nicht abgeschlossen (${q.get('error')}).`, true); return; }
  // Der state muss der sein, den dieses Geraet losgeschickt hat - sonst kommt die Antwort nicht von unserer Anfrage.
  if (!offen || offen.state !== q.get('state')) { spLage('Die Antwort von Spotify passt zu keiner Anfrage dieses Geräts. Bitte noch einmal.', true); return; }
  try {
    spLage('Melde bei Spotify an …');
    spSitzung.set('token', await spotify.tokenHolen(fetch.bind(window), { code: q.get('code'), clientId: offen.clientId, redirect: spRedirect(), verifier: offen.verifier }));
  } catch (e) { spLage(`Spotify: ${e.message}`, true); return; }
  spBauen(offen.acts, offen.name);
}

/* ---------- Bericht: was vom Festival bleibt ---------- */

const jahrZahl = () => (PROBE ? 2026 : S.data.edition || 2027);
const jahrName = () => jahrZahl() + (PROBE ? ' (Probe)' : '');
function berichtZeichnen() {
  const b = bilanz(S.data, mine, gesehenSids());
  const marke = (n, nach) => (n ? `<span class="note n-${stufe(n)}${nach ? ' nach' : ''}">${notenText(n)}</span>` : '<span class="note leer">–</span>');
  const zeileAct = (a, i) => `<li><span class="rang">${i + 1}</span><div><b>${esc(a.act.n)}</b>${a.mal > 1 ? ` <span class="klein inline">${a.mal}× gesehen</span>` : ''}
      ${a.etiketten.length ? `<span class="klein">${a.etiketten.map(esc).join(' · ')}</span>` : ''}
      ${a.notiz ? `<span class="klein">✎ ${esc(a.notiz)}</span>` : ''}</div>
      <span class="noten-paar">${a.erwartung && a.urteil ? `${marke(a.erwartung)}<span aria-hidden="true">→</span>` : ''}${marke(a.note, !!a.urteil)}</span></li>`;
  const sprung = (liste, titel) => (liste.length ? `<section><h3>${titel}</h3><ol class="b-liste">${liste.slice(0, 8).map(zeileAct).join('')}</ol></section>` : '');
  const kopf = `<div class="blatt-kopf b-kopf"><div><h2>Reeperbahn Festival ${esc(jahrName())}</h2>
      <p class="klein">Bericht${b.tage.length ? ` · ${b.tage.map((t) => tagName(t)).join(' · ')}` : ''}</p></div>
      <button class="icon-btn" id="bericht-zu" aria-label="Bericht schließen">✕</button></div>
    <div class="knoepfe b-knoepfe"><button type="button" id="bericht-druck">Als PDF drucken</button>
      <button type="button" data-export="xlsx">Excel-Datei</button><button type="button" data-export="json">Alles als JSON</button></div>`;
  if (!b.konzerte.length) {
    $('#bericht').innerHTML = `${kopf}<p class="leer-hinweis">Noch kein Konzert abgehakt. Der Bericht füllt sich, sobald ihr bei einem Auftritt „✓ Gesehen“ antippt — im Blatt des Acts oder im Rückblick.</p>`;
    return;
  }
  $('#bericht').innerHTML = `${kopf}
    <div class="b-zahlen">
      <div><b>${b.konzerte.length}</b><span>Konzerte</span></div><div><b>${b.acts.length}</b><span>Acts</span></div>
      <div><b>${b.spielorte.length}</b><span>Spielorte</span></div><div><b>${esc(b.dauer)}</b><span>vor der Bühne</span></div>
    </div>
    ${b.ohneUrteil ? `<p class="klein b-luecke">${b.ohneUrteil} ${b.ohneUrteil === 1 ? 'Act hat' : 'Acts haben'} noch kein Urteil nach dem Konzert — dort zählt die Erwartung. <button type="button" class="link" data-rueck>Rückblick öffnen</button></p>` : ''}
    <section><h3>Die besten Konzerte</h3><ol class="b-liste">${b.topActs.slice(0, 10).map(zeileAct).join('')}</ol></section>
    ${sprung(b.besser, 'Besser als erwartet')}${sprung(b.schlechter, 'Schwächer als erwartet')}
    <section><h3>Spielorte</h3><div class="b-tabelle"><table><thead><tr><th>Spielort</th><th>Konzerte</th><th>Ø Note</th></tr></thead><tbody>
      ${b.spielorte.map((s) => `<tr><td>${esc(s.ort.n)}</td><td>${s.konzerte}</td><td>${s.schnitt == null ? '–' : String(s.schnitt).replace('.', ',')}</td></tr>`).join('')}</tbody></table></div></section>
    ${b.etiketten.length ? `<section><h3>Etiketten</h3><p class="b-woerter">${b.etiketten.map((e) => `<span>${esc(e.wort)} <b>${e.n}</b></span>`).join('')}</p></section>` : ''}
    <section><h3>Alle Konzerte</h3>${b.tage.map((t) => `<h4>${tagName(t)}</h4><ul class="b-konzerte">${b.konzerte.filter((k) => k.sh.d === t).map((k) =>
      `<li><span class="b-uhr">${k.sh.tbd ? "" : k.sh.t.slice(11, 16)}</span><span><b>${esc(k.act.n)}</b>${k.sh.v != null && !S.data.venues[k.sh.v].offen ? ` · ${esc(S.data.venues[k.sh.v].n)}` : ''}</span>${marke(k.urteil || k.erwartung, !!k.urteil)}</li>`).join('')}</ul>`).join('')}</section>
    <p class="klein b-fuss">Note mit Pfeil: Urteil nach dem Konzert. Ohne Pfeil: die Erwartung davor.</p>`;
}
function berichtAuf(auf) {
  if (auf) { berichtZeichnen(); for (const d of document.querySelectorAll('dialog[open]')) d.close(); }
  $('#bericht').hidden = !auf;
  document.body.classList.toggle('bericht-offen', auf);
  if (auf) window.scrollTo(0, 0);
}
function herunterladen(inhalt, typ, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([inhalt], { type: typ })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function exportieren(art) {
  const b = bilanz(S.data, mine, gesehenSids()), bl = blaetter(S.data, mine, b), jahr = jahrZahl();
  if (art === 'xlsx') {
    herunterladen(xlsxBauen(bl), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `reeperbahn-${jahr}.xlsx`);
  } else {
    // Dieselben Blaetter als Liste von Zeilen mit Spaltennamen. Team und Passphrase stehen nicht darin.
    const zeilen = (rows) => rows.slice(1).map((r) => Object.fromEntries(rows[0].map((k, i) => [k, r[i]])));
    herunterladen(JSON.stringify({ kind: 'rbf27-export', version: 1, jahr, erstellt: new Date().toISOString(),
      minuten: b.minuten, blaetter: Object.fromEntries(bl.map((x) => [x.name, zeilen(x.rows)])) }, null, 1),
      'application/json', `reeperbahn-${jahr}-export.json`);
  }
  toast('Datei erstellt.');
}
$('#bericht-auf').addEventListener('click', () => berichtAuf(true));
document.addEventListener('click', (e) => {
  const ex = e.target.closest('[data-export]');
  if (ex) exportieren(ex.dataset.export);
  if (e.target.closest('#bericht-zu')) berichtAuf(false);
  if (e.target.closest('#bericht-druck')) window.print();
});

$('#sichern').addEventListener('click', () => {
  // Die Passphrase des Teams gehoert in keine Datei.
  // Version 2 nimmt alles mit, was beim Umzug auf ein neues Geraet fehlen wuerde - auch die
  // Team-Identitaet, damit das neue Geraet kein zweites Mitglied wird. Nur die Passphrase nicht.
  const c = team.config;
  const blob = new Blob([JSON.stringify({ kind: 'rbf27-auswahl', version: 2, rate: mine.rate,
    rateSeen: mine.rateSeen, fav: [...mine.fav], note: mine.note,
    fest: [...mine.fest], raus: [...mine.raus], seenShow: [...mine.seenShow], tags: mine.tags,
    spaeter: [...mine.spaeter], woerter: eigeneWoerter, aufgedeckt: [...aufgedeckt],
    team: c ? { teamId: c.teamId, memberId: c.memberId, name: c.name } : null }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'reeperbahn-2027-auswahl.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});
$('#laden').addEventListener('click', () => $('#datei').click());
$('#datei').addEventListener('change', async () => {
  const f = $('#datei').files[0];
  $('#datei').value = '';
  if (!f) return;
  let d;
  try { d = JSON.parse(await f.text()); } catch (e) { toast('Die Datei ist kein gültiges JSON.'); return; }
  if (d.kind !== 'rbf27-auswahl') { toast('Das ist keine Sicherung dieser App (2027).'); return; }
  Object.assign(mine.rate, d.rate || {}); Object.assign(mine.rateSeen, d.rateSeen || {});
  Object.assign(mine.note, d.note || {}); (d.fav || []).forEach((id) => mine.fav.add(+id));
  for (const [k, menge] of [['fest', mine.fest], ['raus', mine.raus], ['seenShow', mine.seenShow], ['spaeter', mine.spaeter]]) {
    (d[k] || []).forEach((x) => menge.add(k === 'spaeter' ? +x : String(x)));
    store.set(k, [...menge]);
  }
  for (const [id, w] of Object.entries(d.tags || {})) mine.tags[id] = [...new Set([...(mine.tags[id] || []), ...w])];
  eigeneWoerter = [...new Set([...eigeneWoerter, ...(d.woerter || [])])];
  (d.aufgedeckt || []).forEach((x) => aufgedeckt.add(+x));
  store.set('tags', mine.tags); store.set('woerter', eigeneWoerter); store.set('aufgedeckt', [...aufgedeckt]);
  store.set('rate', mine.rate); store.set('rateSeen', mine.rateSeen);
  store.set('note', mine.note); store.set('fav', [...mine.fav]);
  zeichnen(); abgleichBald();
  // Umzug: die Datei nennt das Team, aber nicht die Passphrase - die wird einmal eingegeben.
  if (d.team && d.team.teamId && d.team.memberId && !team.config) {
    umzug = d.team; teamFormular('umzug', d.team.teamId);
    $('#tf-name').value = d.team.name || 'Ich';
    toast('Sicherung übernommen. Gib jetzt die Passphrase des Teams ein, dann führt dieses Gerät dieselbe Kennung weiter.', 7000);
    return;
  }
  $('#menu').close(); toast('Sicherung übernommen.');
});

/* ---------- Team-Abgleich ----------
   Schreiben nur nach eigener Aenderung, Lesen gezielt je Mitglied: die
   Freigrenzen von Cloudflare KV sind 1.000 Schreib- und 1.000
   Verzeichnisabfragen am Tag (ERKENNTNISSE.md). */
let letzterAbgleich = '';
let bekannte = store.get('mitglieder', []);
let letzteSuche = 0, schreibZeit = null, laeuft = false;
const SUCHE_ALLE_MS = 10 * 60 * 1000;

function abgleichBald() {
  if (!team.config) return;
  clearTimeout(schreibZeit);
  schreibZeit = setTimeout(() => abgleich(false, true), 4000);
}

async function abgleich(laut, schreiben = false) {
  if (!team.config || laeuft) return;
  laeuft = true;
  try {
    if (schreiben || laut) await team.push(meinDokument(mine, team.config.name));
    // Suchen im Verzeichnis nur alle zehn Minuten oder auf Knopfdruck - auch
    // wenn noch niemand bekannt ist: wer allein im Team ist, fragte sonst alle
    // 90 Sekunden das Verzeichnis ab und verbrauchte das Tageskontingent.
    const suchen = laut || Date.now() - letzteSuche > SUCHE_ALLE_MS;
    if (!suchen && !bekannte.length) return;
    const neu = await team.pull(suchen ? null : bekannte);
    if (suchen) { letzteSuche = Date.now(); bekannte = neu.map((o) => o.id); store.set('mitglieder', bekannte); }
    const vorher = JSON.stringify(andere);
    andere = neu.map((o) => ({ id: o.id, name: o.name, rate: o.rate || {}, fav: o.fav || [], fest: o.fest || [],
                               seenShow: o.seenShow || [], rateSeen: o.rateSeen || {}, tags: o.tags || {} }));
    store.set('andere', andere);
    letzterAbgleich = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr';
    if (JSON.stringify(andere) !== vorher) zeichnen(); else $('#stand').textContent = $('#stand').textContent.replace(/( · Team.*)?$/, ` · Team-Abgleich an, ${letzterAbgleich}`);
    if (laut) toast('Abgeglichen.');
  } catch (err) {
    if (laut) toast(`Abgleich hat nicht geklappt: ${err.message}`);
  } finally { laeuft = false; }
}

/* ---------- Start ---------- */

async function laden() {
  let frisch = null;
  try {
    const res = await fetch(PROBE ? '../2026/data/lineup.json' : 'data/lineup.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const d = await res.json();
    if (!Array.isArray(d.acts) || !d.acts.length || !Array.isArray(d.shows)) throw new Error('Datei unvollständig');
    frisch = d;
  } catch (e) { /* unten: letzter guter Stand */ }
  const gemerkt = store.get('lineup', null);
  S.data = frisch || gemerkt;
  if (!S.data) {
    $('#liste').innerHTML = '<p class="leer"><b>Programm konnte nicht geladen werden.</b> Beim ersten Aufruf braucht die App einmal Netz.</p>';
    return;
  }
  if (frisch) setTimeout(() => store.set('lineup', frisch), 1200);
  // Ein alter Stand muss dranstehen, sonst haelt man ihn fuer aktuell.
  const h = $('#hinweis');
  h.hidden = !!frisch && navigator.onLine !== false;
  if (!h.hidden) h.textContent = `Kein Netz. Angezeigt wird der gespeicherte Stand vom ${new Date(S.data.generated_at).toLocaleString('de-DE')}.`;
  if (PROBE) {
    h.hidden = false;
    h.textContent = 'Probe mit dem Programm 2026. Die Noten hier sind eine Kopie deiner Noten 2026 und reine Testdaten: Sie ändern weder das Archiv noch 2027.';
  }
  zeichnen();
}

addEventListener('online', laden);
document.addEventListener('visibilitychange', () => { if (!document.hidden) abgleich(false); });
setInterval(() => { if (!document.hidden) abgleich(false); }, 90000);

laden().then(aenderungenLaden).then(() => {
  if (aenderungJe.size && S.sicht === 'liste') zeichnen();
  const link = location.hash.match(/team=([A-Za-z0-9_-]{16,37})/);
  if (link) {
    history.replaceState(null, '', location.pathname + location.search);
    if (!team.config) { $('#btn-menu').click(); teamFormular('bei', link[1]); }
    else if (team.config.teamId !== link[1]) toast('Du bist schon in einem anderen Team. Verlasse es zuerst im Menü.', 5000);
  }
  spRueckkehr();
  if (uebernommen) toast('Dein Team aus 2026 ist übernommen. Die Bewertungen 2027 beginnen leer.', 5000);
  // Beim ersten Start mit Team einmal schreiben, damit die anderen dieses Geraet finden.
  abgleich(false, uebernommen);
});

if ('serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
