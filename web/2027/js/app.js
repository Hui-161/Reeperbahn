/* Reeperbahn 2027 - Oberflaeche. Gerechnet wird in kern.js, gespeichert in
   speicher.js, abgeglichen in team.js. Kein Build-Schritt. */
import { NOTEN, eimer, notenText, esc, spotifyEmbed, sichtbar, zaehlen, teamZuAct,
         meinDokument, hinweisVorjahr } from './kern.js';
import { store, vorjahr, teamUebernehmen } from './speicher.js';
import { teamClient } from './team.js';

const $ = (s) => document.querySelector(s);
const S = { data: null, filter: 'alle', q: '', spielt: null,
            sicht: null,            // 'hoeren' | 'liste'; null = beim Laden entscheiden
            dran: null,             // der Act, der im Durchhoeren gerade dran ist
            spaeter: new Set(),     // "Später" gilt fuer diese Sitzung
            spotifyAn: false };     // nach dem ersten Anspielen laedt der Player von selbst
const mine = { rate: store.get('rate', {}), rateSeen: store.get('rateSeen', {}),
               fav: new Set(store.get('fav', [])), note: store.get('note', {}) };
let andere = store.get('andere', []);      // letzte bekannte Team-Dokumente, auch ohne Netz
const alt = vorjahr();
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
  ? `<span class="note note-${eimer(r)}${fremd ? ' fremd' : ''}"${
      fremd ? ` title="${esc(fremd)}"` : ' title="Meine Note"'}>${notenText(r)}</span>` : '');

function teamMarken(a) {
  const t = teamZuAct(a.id, andere, mine.rate[a.id]);
  if (!t) return '';
  if (t.verdeckt) {
    return '<span class="note fremd verdeckt" title="Das Team hat schon bewertet — sichtbar, sobald du selbst bewertest">?</span>';
  }
  return t.noten.map((n) => marke(n.note, `${n.name}: ${notenText(n.note)}`)).join('')
    + (t.favs ? '<span class="herz-fremd" title="Favorit im Team">♥</span>' : '');
}

const notenKnoepfe = (id) => NOTEN.map(([k, label]) =>
  `<button type="button" data-r="${k}" class="${Number.isInteger(k) ? '' : 'halb'}"
    aria-pressed="${+mine.rate[id] === k}" aria-label="${notenText(k)} – ${label}"><b>${notenText(k)}</b><small>${label}</small></button>`).join('');

function karte(a) {
  const hin = hinweisVorjahr(a, alt);
  const emb = spotifyEmbed(a.sp);
  const r = mine.rate[a.id];
  return `<article class="act${eimer(r) ? ' hat-' + eimer(r) : ''}" data-id="${a.id}">
    ${a.img ? `<img class="act-bild" src="${esc(a.img)}" alt="" loading="lazy" decoding="async" width="72" height="72">`
            : '<span class="act-bild act-ohne" aria-hidden="true">♪</span>'}
    <div class="act-text">
      <h2>${esc(a.n)}${marke(r)}${teamMarken(a)}</h2>
      <p>${[a.c, ...genres(a)].filter(Boolean).map(esc).join(' · ')}</p>
      ${hin ? `<p class="act-alt">${esc(hin.text)}</p>` : ''}
    </div>
    <button type="button" class="rund${S.spielt === a.id ? ' an' : ''}" data-spiel="${a.id}"
      aria-label="${emb ? 'Anspielen' : 'Bei Spotify suchen'}"
      title="${emb ? 'Anspielen' : 'Kein Spotify-Link vom Festival — öffnet die Suche bei Spotify'}">${
      S.spielt === a.id ? '❙❙' : (emb ? '▶' : '⌕')}</button>
    <button type="button" class="rund herz" data-fav="${a.id}" aria-pressed="${mine.fav.has(a.id)}"
      aria-label="Favorit">${mine.fav.has(a.id) ? '♥' : '♡'}</button>
    <div class="noten mini act-noten">${notenKnoepfe(a.id)}</div>
  </article>`;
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
  // Der Start ist das Durchhören, solange es Unbewertete gibt.
  if (!S.sicht) S.sicht = z.offen ? 'hoeren' : 'liste';
  document.body.dataset.sicht = S.sicht;
  for (const b of document.querySelectorAll('button[data-sicht]')) {
    b.setAttribute('aria-pressed', String(b.dataset.sicht === S.sicht));
  }
  $('#tab-offen').textContent = z.offen || '';
  $('#tab-alle').textContent = z.alle;
  if (S.sicht === 'hoeren') hoerenZeichnen();
  const namen = { alle: `Alle (${z.alle})`, offen: `Noch offen (${z.offen})` };
  for (const c of document.querySelectorAll('[data-filter]')) {
    c.setAttribute('aria-pressed', String(c.dataset.filter === S.filter));
    if (namen[c.dataset.filter]) c.textContent = namen[c.dataset.filter];
  }
  lage(z);
  const acts = sichtbar(S.data, S, mine);
  $('#liste').innerHTML = acts.length ? acts.map(karte).join('')
    : `<p class="leer"><b>Nichts gefunden.</b> ${S.filter === 'offen' && !S.q
        ? 'Alle angekündigten Acts sind bewertet.' : 'Filter oder Suche lockern.'}</p>`;
  const d = new Date(S.data.generated_at);
  $('#stand').textContent = `Stand ${isNaN(d) ? S.data.generated_at : d.toLocaleDateString('de-DE')}`
    + (team.config ? ` · Team-Abgleich an${letzterAbgleich ? ', ' + letzterAbgleich : ''}` : '');
}

/* Nach einer Note nur die eine Karte tauschen: ein Neuaufbau der Liste liess
   2026 die Ansicht springen. Ausnahme: der Filter "Noch offen" - dort bleibt
   die Karte bis zum naechsten Filterwechsel stehen, damit sie nicht unter
   dem Finger verschwindet. */
function actNeu(id) {
  const knoten = document.querySelector(`.act[data-id="${id}"]`);
  if (knoten) knoten.outerHTML = karte(actVon(id));
  const z = zaehlen(S.data, mine);
  const offen = document.querySelector('[data-filter="offen"]');
  if (offen) offen.textContent = `Noch offen (${z.offen})`;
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
  const t = teamZuAct(a.id, andere, mine.rate[a.id]);
  if (!t) return 'Vom Team hat noch niemand bewertet.';
  if (t.verdeckt) return 'Das Team hat schon bewertet. Die Noten siehst du, sobald du selbst bewertet hast.';
  return t.noten.map((n) => `${esc(n.name)} ${marke(n.note, n.name)}`).join(' · ')
    + (t.schnitt ? ` · Schnitt mit dir ${notenText(t.schnitt)}` : '')
    + (t.favs ? ` · ${t.favs}× Favorit` : '');
}

/* ---------- Durchhören ----------
   Der kurze Weg: App auf, anspielen, eine Note tippen, naechster Act. Keine
   Liste, kein Dialog dazwischen. */

function naechsterOffener(nach) {
  const alle = sichtbar(S.data, {}, mine);
  const start = alle.findIndex((a) => a.id === nach);      // -1: von vorn
  for (let i = 1; i <= alle.length; i++) {
    const a = alle[(start + i + alle.length) % alle.length];
    if (!mine.rate[a.id] && !S.spaeter.has(a.id)) return a.id;
  }
  return null;
}

function hoerenZeichnen() {
  const h = $('#hoeren');
  const z = zaehlen(S.data, mine);
  let a = S.dran != null ? actVon(S.dran) : null;
  if (!a || mine.rate[a.id] || S.spaeter.has(a.id)) {
    let id = naechsterOffener(S.dran);
    // Nur noch Zurueckgestellte uebrig: dann sind die jetzt dran.
    if (id == null && S.spaeter.size) { S.spaeter.clear(); id = naechsterOffener(S.dran); }
    a = id != null ? actVon(id) : null;
  }
  const stand = `<div class="hoer-stand"><span>${z.alle - z.offen} von ${z.alle} bewertet</span>
    <progress max="${z.alle}" value="${z.alle - z.offen}"></progress></div>`;
  if (!a) {
    S.dran = null; delete h.dataset.id;
    h.innerHTML = `${stand}<p class="leer"><b>Alle ${z.alle} angekündigten Acts sind bewertet.</b>
      Neue erscheinen hier, sobald das Festival sie ankündigt.</p>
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
    </div>`;
}

const playerHtml = (emb) => `<iframe src="${esc(emb)}" title="Spotify-Player" loading="lazy"
  allow="encrypted-media; clipboard-write" referrerpolicy="no-referrer"></iframe>`;

/* Nach einer Note im Durchhören: weiter, mit der Moeglichkeit zurueckzunehmen -
   ein Tipp daneben passiert schnell, und der Act waere sonst schon weg. */
function weiter(id, note) {
  const a = actVon(id);
  S.dran = naechsterOffener(id);
  hoerenZeichnen();
  scrollTo({ top: 0, behavior: 'instant' });
  toast(`${a.n}: Note ${notenText(note)}`, 5000, { name: 'Zurücknehmen', tun() {
    delete mine.rate[id]; store.set('rate', mine.rate);
    S.dran = id; zeichnen(); abgleichBald();
  } });
}

/* ---------- Detail ---------- */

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
    if (S.sicht === 'liste' && S.filter === 'fav') zeichnen(); else actNeu(id);
    abgleichBald();
    return;
  }
  const si = t.closest('button[data-sicht]');       // body traegt data-sicht auch
  if (si) {
    S.sicht = si.dataset.sicht;
    if (S.sicht === 'hoeren') playerZu();
    zeichnen(); scrollTo({ top: 0, behavior: 'instant' });
    return;
  }
  if (t.closest('[data-hoerspiel]')) {
    S.spotifyAn = true;
    $('#hoer-platz').innerHTML = playerHtml(spotifyEmbed(actVon(S.dran).sp));
    return;
  }
  const spaeter = t.closest('[data-spaeter]');
  if (spaeter) { S.spaeter.add(+spaeter.dataset.spaeter); hoerenZeichnen(); scrollTo({ top: 0, behavior: 'instant' }); return; }
  const mehr = t.closest('[data-mehr]');
  if (mehr) { detail(mehr.dataset.mehr); return; }
  const sp = t.closest('[data-spiel]');
  if (sp) { spielen(+sp.dataset.spiel); return; }
  const f = t.closest('[data-filter]');
  if (f) { S.filter = f.dataset.filter; zeichnen(); scrollTo({ top: 0, behavior: 'instant' }); return; }
  const an = t.closest('[data-ansicht]');
  if (an) { ansichtSetzen(an.dataset.ansicht); return; }
  const k = t.closest('.act');
  if (k) detail(k.dataset.id);
});

let qZeit = null;
$('#q').addEventListener('input', () => {
  clearTimeout(qZeit);
  qZeit = setTimeout(() => { S.q = $('#q').value; zeichnen(); }, 120);
});
$('#player-zu').addEventListener('click', playerZu);

// "Mehr zum Act" aus dem Durchhören: wurde dort bewertet, geht es danach weiter.
$('#detail').addEventListener('close', () => {
  if (S.sicht === 'hoeren' && S.dran != null && mine.rate[S.dran]) { hoerenZeichnen(); $('#tab-offen').textContent = zaehlen(S.data, mine).offen || ''; }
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
  }, 400);
});

/* ---------- Menue, Sichern, Laden ---------- */

$('#btn-menu').addEventListener('click', () => {
  const c = team.config;
  $('#team-lage').textContent = c
    ? `Im Team als „${c.name || 'ohne Namen'}“${andere.length ? ', mit ' + andere.map((o) => o.name || 'Team').join(', ') : ''}. `
      + (letzterAbgleich ? `Zuletzt abgeglichen ${letzterAbgleich}.` : 'Noch nicht abgeglichen.')
    : 'Kein Team. Einrichten und Beitreten folgen in einer späteren Ausbaustufe; ein Team aus 2026 wird beim ersten Start übernommen.';
  $('#team-jetzt').hidden = $('#team-raus').hidden = !c;
  $('#bilanz').textContent = `${Object.keys(mine.rate).length} bewertet · ${mine.fav.size} Favoriten · ${Object.keys(mine.note).length} Notizen`;
  ansichtSetzen();
  $('#menu').showModal();
});
$('#team-jetzt').addEventListener('click', () => { $('#menu').close(); abgleich(true); });
$('#team-raus').addEventListener('click', () => {
  if (!confirm('Team verlassen? Deine Bewertungen bleiben auf diesem Gerät.')) return;
  team.verlassen(); andere = []; store.set('andere', []);
  $('#menu').close(); zeichnen();
});

$('#sichern').addEventListener('click', () => {
  // Die Passphrase des Teams gehoert in keine Datei.
  const blob = new Blob([JSON.stringify({ kind: 'rbf27-auswahl', version: 1, rate: mine.rate,
    rateSeen: mine.rateSeen, fav: [...mine.fav], note: mine.note }, null, 1)], { type: 'application/json' });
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
  store.set('rate', mine.rate); store.set('rateSeen', mine.rateSeen);
  store.set('note', mine.note); store.set('fav', [...mine.fav]);
  $('#menu').close(); zeichnen(); abgleichBald(); toast('Sicherung übernommen.');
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
    andere = neu.map((o) => ({ id: o.id, name: o.name, rate: o.rate || {}, fav: o.fav || [] }));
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
    const res = await fetch('data/lineup.json', { cache: 'no-cache' });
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
  zeichnen();
}

addEventListener('online', laden);
document.addEventListener('visibilitychange', () => { if (!document.hidden) abgleich(false); });
setInterval(() => { if (!document.hidden) abgleich(false); }, 90000);

laden().then(() => {
  if (uebernommen) toast('Dein Team aus 2026 ist übernommen. Die Bewertungen 2027 beginnen leer.', 5000);
  // Beim ersten Start mit Team einmal schreiben, damit die anderen dieses Geraet finden.
  abgleich(false, uebernommen);
});

if ('serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
