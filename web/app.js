/* Reeperbahn-Timetable. Vanilla, kein Build-Schritt.
   Eigener Zustand (Favoriten, Notizen, Ampel) bleibt im Browser. */
'use strict';

const DATA_URL = 'data/lineup.json';
const KEY = 'rbf26.';
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const RATES = [[1, 'sehr gut'], [1.5, 'sehr gut bis gut'], [2, 'gut'],
               [2.5, 'gut bis geht so'], [3, 'geht so'], [4, 'eher nicht'],
               [5, 'gar nicht']];
// Bis Version 1 gab es drei Stufen. Alte Bewertungen werden auf die Skala
// abgebildet, damit auf dem Handy nichts verloren geht.
const RATE_MIGRATION = { gruen: 1, gelb: 3, rot: 5 };

/* Die Zwischennoten 1,5 und 2,5 zaehlen im FILTER zur naechstbesseren ganzen
   Note: wer "1" filtert, will 1,5 mitsehen. Deshalb gibt es zwei Ebenen -
   die Note, die man vergibt, und der Eimer, in dem sie landet. Der Eimer
   steuert Filter, Randfarbe und Abendplan; die Note steht als Zahl dran. */
const rateBucket = (r) => Math.floor(+r) || 0;
/* 1.5 als "1,5" - im Deutschen mit Komma. */
const rateText = (r) => String(r).replace('.', ',');
const NO_GENRE = -1;   // eigener Eimer: Acts ohne Genre-Angabe

/* ---------- Speicher: faellt still auf Arbeitsspeicher zurueck ---------- */

const mem = {};
const store = {
  get(k, fallback) {
    try {
      const raw = localStorage.getItem(KEY + k);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (e) { return k in mem ? mem[k] : fallback; }
  },
  set(k, v) {
    mem[k] = v;
    try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch (e) { /* privater Modus */ }
  },
};

const fav = new Set(store.get('fav', []));
/* Zwei Ebenen von "gesehen", und der Unterschied ist der Punkt:

   seen      - der KUENSTLER wurde gesehen. Das ist die Frage "kennen wir
               die schon?" und die Antwort auf "wen haben wir dieses Jahr
               alles gesehen?".
   seenShow  - dieser eine AUFTRITT wurde gesehen. Daraus wird "wir haben
               sie zweimal gesehen" - und genau das will man am Ende sehen.

   Die Mengen haengen zusammen, aber nicht andersherum: einen Auftritt
   abhaken heisst immer auch, den Kuenstler gesehen zu haben, also wandert
   der Act mit in seen. Den letzten abgehakten Auftritt zurueckziehen nimmt
   den Act wieder heraus. Umgekehrt gilt es nicht: ein Act darf in seen
   stehen, ohne dass ein Auftritt benannt ist - so sehen alle Haken aus, die
   vor dieser Unterscheidung gesetzt wurden, und so sieht auch der Haken auf
   der Kuenstlerkarte aus ("irgendwann mal gesehen"). Das bleibt eine
   ehrliche Aussage und wird nicht heimlich einem Termin zugeordnet. */
const seen = new Set(store.get('seen', []));
const seenShow = new Set((store.get('seenshow', []) || []).map(String));
const saveSeenShow = () => store.set('seenshow', [...seenShow]);
/* Acts, bei denen die Team-Meinung bewusst aufgedeckt wurde, obwohl man
   selbst noch nicht bewertet hat - siehe teamRowMark(). */
const revealed = new Set(store.get('revealed', []));
const saveRevealed = () => store.set('revealed', [...revealed]);
/* Acts, die durch eine eigene Aenderung (Note, Favorit, Gesehen) gerade aus
   dem aktiven Filter fallen wuerden, aber bewusst noch nicht verschwinden -
   siehe refreshAct(). NICHT gespeichert: das ist Sitzungszustand, keine
   Auswahl, und beim naechsten Filterwechsel sowieso wieder leer. */
let filterKeep = new Set();
let note = store.get('note', {});
let rate = store.get('rate', {});
(() => {
  let touched = false;
  for (const [id, v] of Object.entries(rate)) {
    if (typeof v === 'string' && v in RATE_MIGRATION) { rate[id] = RATE_MIGRATION[v]; touched = true; }
  }
  if (touched) store.set('rate', rate);
})();
const anchor = store.get('anchor', {});
/* Vorschlaege aus taste.py. Getrennt von "rate": die eigene Bewertung
   gewinnt immer, der Vorschlag ist nur eine Vorbelegung. */
let hint = store.get('hint', {});
/* Auswahl der Partner:in - nur gelesen, niemals veraendert. Getrennt zu
   halten ist der ganze Trick: jede Seite schreibt ausschliesslich ihre eigene
   Datei, damit kann beim Zusammenfuehren nichts kollidieren. */
let partner = store.get('partner', null);
// Wann der letzte Abgleich durchlief - steht in der Fusszeile und im
// Menue. Weit oben deklariert, weil metaLine() und teamInfo() es lesen.
let lastSyncAt = store.get('lastsync', null);
/* Gespeicherte Filtersaetze. Die Suche gehoert absichtlich NICHT dazu: ein
   gespeicherter Filter soll eine Sicht sein, kein eingefrorener Suchbegriff. */
let savedFilters = store.get('filters', []);
const team = window.RBFTeam ? window.RBFTeam.createTeamClient(store) : null;
let syncing = false;

const saveFav = () => store.set('fav', [...fav]);
const saveSeen = () => store.set('seen', [...seen]);

/* ---------- Ansicht hell/dunkel ----------
   Drei Zustaende: Systemvorgabe, immer hell, immer dunkel. Die Wahl steht in
   localStorage und wird als data-theme auf <html> gesetzt; das CSS entscheidet
   den Rest. */

const THEMES = ['system', 'light', 'dark'];
// Gleiche Strichstaerke und Groesse wie die uebrigen Kopf-Icons, damit der
// Schalter nicht wie ein Textzeichen zwischen SVGs sitzt.
const THEME_ICON = {
  system: '<circle cx="12" cy="12" r="8"/><path d="M12 4v16" />'
        + '<path d="M12 6a6 6 0 0 0 0 12z" fill="currentColor" stroke="none"/>',
  light: '<circle cx="12" cy="12" r="4.2"/>'
       + '<path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2'
       + 'M5.2 5.2l1.4 1.4M17.4 17.4l1.4 1.4M18.8 5.2l-1.4 1.4M6.6 17.4l-1.4 1.4"/>',
  dark: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a7.5 7.5 0 1 0 10.5 10.5z"/>',
};
const THEME_LABEL = { system: 'Systemvorgabe', light: 'hell', dark: 'dunkel' };
let theme = store.get('theme', 'system');

function applyTheme() {
  if (theme === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', theme);
  const icon = document.getElementById('theme-icon');
  if (icon) icon.innerHTML = THEME_ICON[theme];
  const btn = document.getElementById('btn-theme');
  if (btn) btn.title = `Ansicht: ${THEME_LABEL[theme]}`;
  for (const b of document.querySelectorAll('[data-theme-set]')) {
    b.setAttribute('aria-pressed', String(b.dataset.themeSet === theme));
  }
  /* Die Browser- und in der installierten App die STATUSLEISTE ziehen mit.
     Die Farbe wird nicht noch einmal hingeschrieben, sondern aus --bg-top
     gelesen - das ist derselbe Wert, den die Kopfleiste traegt. Zwei
     getrennte Stellen waren genau das Problem: die Statusleiste stand auf
     fast demselben Weiss wie die App, und man sah nicht mehr, wo das
     Telefon aufhoert. Eine Quelle kann nicht auseinanderlaufen. */
  const dark = theme === 'dark' || (theme === 'system'
    && matchMedia('(prefers-color-scheme: dark)').matches);
  const band = getComputedStyle(document.documentElement)
    .getPropertyValue('--bg-top').trim();
  for (const m of document.querySelectorAll('meta[name="theme-color"]')) m.remove();
  const meta = document.createElement('meta');
  meta.name = 'theme-color';
  meta.content = band || (dark ? '#1c1a2b' : '#e0d8f4');
  document.head.appendChild(meta);
}

function setTheme(next) {
  theme = THEMES.includes(next) ? next : 'system';
  store.set('theme', theme);
  applyTheme();
}

applyTheme();

/* ---------- Zustand ---------- */

const S = {
  data: null,
  day: null,
  q: '',
  favOnly: false,
  rates: new Set(),
  genres: new Set(),
  venues: new Set(),
  seenOnly: false,
  teamOnly: false,
  mapOn: false,
  planOn: false,
  // Karte: Spielorte nach Bewertung zu einem Zeitpunkt einfaerben. mapLive
  // folgt der echten Uhrzeit, mapMin haelt die von Hand gewaehlte fest -
  // in Festivalminuten, siehe festMin().
  mapLive: true,
  mapMin: null,
  /* Archiv-Modus: bleibt gespeichert - nach dem Festival will man ihn nicht
     bei jedem Oeffnen neu einschalten. Siehe den Abschnitt "Archiv". */
  archiveOn: !!store.get('archive', false),
  archTab: store.get('archtab', 'ueberblick'),
};

const MAP_DETAIL_ZOOM = 17;
let map = null, cluster = null;
let venueCode = [];             // Index des Spielorts -> zwei Buchstaben
const markers = [];

const $ = (sel) => document.querySelector(sel);
const el = {
  status: $('#status'), list: $('#list'), mapBox: $('#map'), days: $('#days'),
  filters: $('.filters'),
  genrebox: $('#genrebox'), venuebox: $('#venuebox'),
  ratebox: $('#ratebox'), filterbox: $('#filterbox'),
  plan: $('#plan'), planBody: $('#plan-body'),
  news: $('#news'), newsBody: $('#news-body'),
  detail: $('#detail'), menu: $('#menu'), meta: $('#meta'),
  filePartner: $('#file-partner'),
  q: $('#q'), searchbar: $('#searchbar'), file: $('#file'),
  player: $('#player'), toast: $('#toast'),
  quick: $('#quick'), swipe: $('#swipe'), tlmenu: $('#tlmenu'),
  swapPeek: $('#swap-peek'),
  archive: $('#archive'),
};

/* Kurze Rueckmeldung ohne Dialog - fuer Dinge, die keine Bestaetigung
   brauchen, aber sichtbar sein muessen. Mit undo bekommt sie einen Knopf:
   eine Wischgeste passiert leicht versehentlich, und ohne Ruecknahme muesste
   man den Act erst wieder suchen. */
let toastTimer = null;
let toastFade = null;
function hideToast() {
  clearTimeout(toastTimer); clearTimeout(toastFade);
  el.toast.classList.remove('is-on');
  toastFade = setTimeout(() => { el.toast.hidden = true; }, 200);
}
function toast(text, ms = 2400, undo = null) {
  clearTimeout(toastTimer); clearTimeout(toastFade);
  el.toast.textContent = text;
  if (undo) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'toast-undo';
    b.textContent = 'Zurücknehmen';
    b.addEventListener('click', () => { undo(); hideToast(); });
    el.toast.append(b);
  }
  // Ohne Knopf darf die Meldung keine Tipper abfangen.
  el.toast.style.pointerEvents = undo ? 'auto' : 'none';
  el.toast.hidden = false;
  el.toast.classList.add('is-on');
  toastTimer = setTimeout(hideToast, ms);
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const hhmm = (iso) => iso ? iso.slice(11, 16) : '';

/* ---------- Die tatsaechliche Spielzeit ----------

   Die Quelle hat ein Feld fuer die Endzeit und laesst es leer, schreibt sie
   aber im Titel des Auftritts aus. build_web.py liest sie dort heraus (siehe
   end_from_title in rbf_core.py) und legt sie als "e" ab - fuer 568 der 575
   Auftritte; die sieben ohne sind genau die, deren Uhrzeit noch offen ist.

   Gerechnet und gezeichnet wird ab jetzt damit. Die eingestellte "Spielzeit"
   im Abendplan ist nur noch der Ersatzwert fuer Auftritte ohne Endzeit. */
const showLen = (sh) => {
  if (!sh || !sh.t || !sh.e) return null;
  const n = Math.round((new Date(sh.e) - new Date(sh.t)) / 60000);
  return n > 0 ? n : null;
};
/* "21:00–21:45" wenn die Endzeit bekannt ist, sonst nur der Beginn. */
const timeSpan = (sh) => (showLen(sh) ? `${hhmm(sh.t)}–${hhmm(sh.e)}` : hhmm(sh.t));
const lenText = (sh) => {
  const n = showLen(sh);
  return n ? `${n} min` : '';
};
const pRate = (id) => (partner && partner.rate ? +partner.rate[id] || 0 : 0);
const pFav = (id) => !!(partner && partner.fav && partner.fav.includes(id));
const pSeen = (id) => !!(partner && partner.seen && partner.seen.includes(id));
/* "Gesehen" gilt fuers ganze Team: wer zusammen hingeht, hakt es einmal ab,
   und es steht bei allen. Die eigene Menge bleibt aber die eigene - ein
   Haken der Gegenseite wird NICHT in sie hineingeschrieben.

   Der Unterschied zaehlt: waere er es, kaeme ein zurueckgenommener Haken
   beim naechsten Abgleich aus dem Dokument der anderen zurueck, und man
   bekaeme ihn nie wieder weg. Genau diese Falle steckt schon in der
   Zusammenfassung der Noten (dort gewinnt die beste), und sie soll sich
   nicht wiederholen. Geteilt ist also die ANSICHT, nicht der Speicher. */
const seenAny = (id) => seen.has(id) || pSeen(id);

/* Dieselbe Regel eine Ebene tiefer, fuer den einzelnen Auftritt. */
const pSeenShow = (sid) =>
  !!(partner && partner.seenShow && partner.seenShow.includes(String(sid)));
const seenShowAny = (sid) => seenShow.has(String(sid)) || pSeenShow(sid);

/* Welche Auftritte dieses Acts sind abgehakt - eigene und die des Teams
   zusammen, weil "wir" die Frage ist. Nach Zeit geordnet, damit "der erste"
   auch der erste ist. */
function seenShowsOf(actId) {
  if (!S.data) return [];
  return S.data.shows.filter((s) =>
    S.data.acts[s.a].id === actId && seenShowAny(s.id))
    .sort((a, b) => String(a.t || '').localeCompare(String(b.t || '')));
}
/* Wie oft gesehen. 0 heisst auch dann 0, wenn der Act in seen steht - dann
   ist er gesehen, aber ohne benannten Termin, und das ist keine Zahl. */
const seenTimes = (actId) => seenShowsOf(actId).length;

/* Denselben Kuenstler schon gesehen - nur eben nicht HIER, sondern zu einer
   anderen Zeit. 62 Acts spielen mehrfach; wer einen davon am Mittwoch
   gesehen hat, will das am Freitag wissen, bevor er sich wieder hinstellt.
   Die Frage ist eine andere als "war ich bei DIESEM Konzert" - deshalb eine
   eigene Marke und nicht dieselbe Schraffur. */
function seenOther(showId, actId) {
  return seenShowsOf(actId).filter((x) => String(x.id) !== String(showId));
}
/* Kurzfassung fuers Draufzeigen: "Do 15:15 · FF". */
function seenOtherTitle(andere) {
  return 'Schon gesehen: ' + andere.map((x) => {
    const v = x.v != null ? S.data.venues[x.v] : null;
    return dayLabel(x) + (x.tbd ? '' : ' ' + hhmm(x.t))
      + (v ? ' · ' + v.n : '');
  }).join(', ');
}

/* Traegt diese ZEILE eine Gesehen-Marke? Der abgehakte Auftritt auf jeden
   Fall. Ein Act, der nur pauschal als gesehen gilt (Altbestand oder der
   Haken auf der Kuenstlerkarte), traegt sie auf allen seinen Zeilen - sonst
   verschwaende die Unterscheidung rueckwirkend Haken, die jemand gesetzt
   hat. Sobald aber EIN Termin benannt ist, tragen nur noch die benannten
   die Marke: dann weiss die App es genauer. */
function seenHere(sh, actId) {
  if (seenShowAny(sh.id)) return true;
  return seenAny(actId) && seenTimes(actId) === 0;
}
/* Acts, nicht Auftritte: wer zweimal spielt, zaehlt einmal. Ohne Tagesfilter
   ueber das ganze Festival. */
function seenActCount(day = S.day) {
  if (!S.data) return 0;
  const ids = new Set();
  for (const sh of S.data.shows) {
    if (day && sh.d !== day) continue;
    const id = S.data.acts[sh.a].id;
    if (seenAny(id)) ids.add(id);
  }
  return ids.size;
}
/* Und dieselbe Zaehlung eine Ebene tiefer: wie viele KONZERTE an diesem Tag
   abgehakt sind. Das ist die Zahl der Zeilen, die der Filter zeigt. */
function seenShowCount(day = S.day) {
  if (!S.data) return 0;
  let n = 0;
  for (const sh of S.data.shows) {
    if (day && sh.d !== day) continue;
    if (seenHere(sh, S.data.acts[sh.a].id)) n++;
  }
  return n;
}

function seenWhoTitle(id) {
  const wer = seen.has(id)
    ? (pSeen(id) ? `Gesehen — von dir und ${partnerName()}` : 'Gesehen')
    : `Gesehen von ${partnerName()}`;
  const n = seenTimes(id);
  if (n > 1) return `${wer} — ${n}× beim Festival`;
  return wer;
}

/* Einen AUFTRITT abhaken. Der Act geht dabei mit in die Kuenstlerliste; wird
   der letzte benannte Auftritt zurueckgezogen, geht er wieder heraus - auch
   dann, wenn vorher einmal der pauschale Haken auf der Kuenstlerkarte
   gesetzt war. Die letzte Aussage gilt; ein Haken, den man nicht mehr
   wegbekommt, waere schlimmer als einer, der zu viel verschwindet. */
function toggleSeenShow(sid, actId) {
  const key = String(sid);
  const war = seenShow.has(key);
  if (war) seenShow.delete(key); else seenShow.add(key);
  if (!war) seen.add(actId);
  else if (!mineSeenShows(actId).length) seen.delete(actId);
  saveSeenShow(); saveSeen();
  return !war;
}
/* Nur die EIGENEN abgehakten Auftritte - fuer die Frage, ob der eigene Haken
   am Act noch getragen wird. Die des Teams duerfen ihn nicht halten, sonst
   kaeme ein zurueckgezogener Haken beim naechsten Abgleich zurueck. */
function mineSeenShows(actId) {
  if (!S.data) return [];
  return S.data.shows.filter((s) =>
    S.data.acts[s.a].id === actId && seenShow.has(String(s.id)));
}
/* "Beide": ein Act, den beide als Favorit haben oder beide mit 1-2 bewerten.
   Das ist die Frage, die ein Team wirklich hat - wo wollen wir zusammen hin.
   Ueber den Eimer gerechnet, damit 1,5 und 2,5 mitzaehlen. */
const bothWant = (id) => {
  const mine = fav.has(id) || (rateBucket(rate[id]) > 0 && rateBucket(rate[id]) <= 2);
  const theirs = pFav(id) || (rateBucket(pRate(id)) > 0 && rateBucket(pRate(id)) <= 2);
  return mine && theirs;
};

/* Die vier Filterachsen, die durch eine eigene Aenderung am Act selbst
   wackeln koennen (Note, Favorit, Gesehen, Team) - getrennt von Tag/Suche/
   Genre/Spielort, die sich nur durch einen Klick auf den Filter aendern.
   Fuer filterKeep() muss klar sein, WELCHE Aenderung einen Act zum
   Verschwinden bringen wuerde. */
function matchesUserFilters(id) {
  if (S.favOnly && !fav.has(id)) return false;
  if (S.rates.size && !S.rates.has(rateBucket(rate[id]))) return false;
  if (S.seenOnly && !seenAny(id)) return false;
  if (S.teamOnly && !bothWant(id)) return false;
  return true;
}

/* Ob es zu einem Act ueberhaupt eine Team-Meinung gibt (Note oder Favorit -
   "gesehen" allein zaehlt nicht, das ist keine Wertung). */
const teamHasOpinion = (id) => rateBucket(pRate(id)) > 0 || pFav(id);

/* Durchschnitt ueber das ganze Team, die eigene Note eingerechnet.

   Dafuer braucht es die Noten der EINZELNEN Mitglieder. Die Partneransicht
   fuehrt sie nicht: adoptOthers() fasst alle zu EINER Note zusammen, und
   zwar zur besten - richtig fuer "wollen wir da hin?", aber aus einer
   besten Note laesst sich kein Mittel zurueckrechnen. Deshalb liegen die
   Einzelnoten seit dieser Fassung zusaetzlich in partner.members.

   Aeltere gespeicherte Partnerdaten haben das Feld nicht. Dann gibt es eben
   keinen Durchschnitt, bis einmal abgeglichen wurde - lieber nichts als
   eine Zahl, die etwas anderes bedeutet, als sie behauptet.

   Gemittelt werden nur abgegebene Noten: wer nichts gesagt hat, zieht den
   Schnitt nicht nach unten. */
function teamAvg(id) {
  const members = (partner && partner.members) || [];
  const votes = [];
  let others = 0;
  for (const m of members) {
    const v = +((m.rate || {})[id]) || 0;
    if (v > 0) { votes.push(v); others++; }
  }
  if (!others) return null;
  if (rateBucket(rate[id]) > 0) votes.push(+rate[id]);
  const sum = votes.reduce((a, b) => a + b, 0);
  return { avg: Math.round((sum / votes.length) * 10) / 10, n: votes.length,
           others };
}

/* Erst zeigen, wenn man selbst bewertet hat, sonst faerbt die fremde Note die
   eigene ein, bevor sie entsteht - oder wenn bewusst aufgedeckt wurde. */
const teamOpinionShown = (id) => rateBucket(rate[id]) > 0 || revealed.has(id);
/* Beim eigenen Bewerten festhalten, dass die Team-Meinung damit sichtbar
   wurde. Sonst verschwaende sie wieder hinter dem "?", wenn man die eigene
   Note spaeter loescht - obwohl man sie laengst gesehen hat. */
function noteOwnRating(id) {
  if (rateBucket(rate[id]) > 0 && teamHasOpinion(id) && !revealed.has(id)) {
    revealed.add(id);
    saveRevealed();
  }
}

/* In der Zeile: solange verdeckt, dieselbe Marke wie eine echte Note -
   nur mit "?" statt Zahl und ohne Farbe nach Note, damit die Farbe selbst
   nichts verraet. Gleiche Form wie .grade-p, bewusst kein eigenes Symbol,
   sonst faellt es visuell aus der Zeile statt als "eine Note" erkannt zu
   werden. */
function teamRowMark(id, rb) {
  if (!teamHasOpinion(id)) return '';
  if (rb <= 0 && !teamOpinionShown(id)) {
    return `<span class="grade grade-p team-hidden"
      title="${esc(partnerName())} hat schon bewertet — sichtbar, sobald du selbst bewertest"
      >?</span>`;
  }
  const pb = rateBucket(pRate(id));
  return `${pb ? `<span class="grade grade-p grade-p-${pb}"
      title="${esc(partnerName())}: Note ${rateText(pRate(id))}">${
      rateText(pRate(id))}</span>` : ''}${
    pFav(id) ? `<span class="heart-p" title="${esc(partnerName())}: Favorit">♥</span>` : ''}`;
}

/* In der Detailansicht: derselbe Schutz, aber mit Knopf zum bewussten
   Aufdecken statt nur dem stummen Punkt. */
function teamSuggestion(id) {
  const seenNote = pSeen(id) ? ' · gesehen' : '';
  if (!teamHasOpinion(id)) {
    return `<span>${esc(partnerName())}: noch keine Angabe${seenNote}</span>`;
  }
  if (!teamOpinionShown(id)) {
    return `<span>${esc(partnerName())} hat schon bewertet — noch nicht sichtbar,
      damit deine eigene Einschätzung unvoreingenommen bleibt.${seenNote}</span>
      <button type="button" class="chip chip-ghost" data-reveal="${id}"
        >Trotzdem anzeigen</button>`;
  }
  return `<span>${esc(partnerName())}:
    ${pRate(id) ? `<b>Note ${rateText(pRate(id))}</b>` : 'keine Note'}${
      pFav(id) ? ' · <b>Favorit</b>' : ''}${seenNote}${
      bothWant(id) ? ' — <b>ihr wollt beide hin</b>' : ''}</span>`;
}

/* Zieht das Team-Feld im offenen Detaildialog nach, falls er gerade genau
   diesen Act zeigt - etwa wenn die eigene Note eben erst die Ansicht
   freigeschaltet hat. */
function refreshTeamBox(ai) {
  const box = document.getElementById('d-team');
  if (!box || +el.detail.dataset.ai !== ai) return;
  const act = S.data.acts[ai];
  const inner = box.querySelector('.suggestion');
  if (inner && act) inner.innerHTML = teamSuggestion(act.id);
}
const fold = (s) => String(s ?? '').toLowerCase()
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/ø/g, 'o').replace(/ß/g, 'ss');

/* ---------- Laden ---------- */

/* ---------- Aenderungen am Programm ----------
   Uhrzeiten verschieben sich beim Reeperbahn Festival dauernd: sie stehen
   zuerst als Platzhalter im System und werden spaeter praezisiert. Wer sich
   einen Abend gebaut hat, muss das mitbekommen - sonst steht er vor der
   falschen Tuer.

   build_changes.py vergleicht die Snapshots und legt web/data/changes.json
   ab. Fehlt die Datei, laeuft die App normal weiter: sie ist eine Zugabe,
   keine Voraussetzung. */
let changes = { entries: [] };
let changeByShow = new Map();

async function loadChanges() {
  try {
    const res = await fetch('data/changes.json', { cache: 'no-cache' });
    if (!res.ok) return;
    const d = await res.json();
    if (!d || !Array.isArray(d.entries)) return;
    changes = d;
    changeByShow = new Map();
    for (const e of d.entries) {
      if (!e.show) continue;
      const key = String(e.show);
      if (!changeByShow.has(key)) changeByShow.set(key, []);
      changeByShow.get(key).push(e);
    }
  } catch (e) { /* ohne Aenderungsliste laeuft die App genauso */ }
}

const CHANGE_KIND = { moved: 'verschoben', added: 'neu',
                      removed: 'gestrichen' };

function changeNote(showId) {
  const list = changeByShow.get(String(showId));
  if (!list || !list.length) return null;
  const e = list[0];
  const when = new Date(e.at);
  const day = isNaN(when) ? e.at : when.toLocaleDateString('de-DE');
  return {
    kind: e.kind,
    text: e.kind === 'moved'
      ? `${e.what}: ${e.from} → ${e.to} (bemerkt am ${day})`
      : `${e.what} (bemerkt am ${day})`,
  };
}

/* Der letzte brauchbare Stand, im Browser abgelegt.

   Der Service Worker hat schon einen Zwischenspeicher, und offline
   funktioniert die App damit auch (gemessen: 406 Zeilen nach dem Neuladen
   ohne Netz). Er deckt aber zwei Faelle NICHT ab: der Browser kann seinen
   Zwischenspeicher unter Platzmangel wegwerfen, und wenn der Server mit 200
   antwortet, aber Unsinn liefert - ein kaputter Build zum Beispiel -, wird
   der gute Stand vom schlechten ueberschrieben.

   Deshalb hier eine zweite, unabhaengige Kopie plus eine Plausibilitaets-
   pruefung: was keine Acts und keine Auftritte hat, wird nicht uebernommen.
   370 KB sind viel fuer localStorage, passen aber in die ueblichen 5 MB. */
const LAST_GOOD = 'lineup';

function looksUsable(d) {
  return !!(d && Array.isArray(d.acts) && d.acts.length
            && Array.isArray(d.shows) && d.shows.length
            && Array.isArray(d.days) && Array.isArray(d.venues));
}

let usingFallback = null;   // Datum des angezeigten Standes, falls Notkopie

async function load() {
  let fresh = null;
  let why = '';
  try {
    const res = await fetch(DATA_URL, { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const parsed = await res.json();
    if (!looksUsable(parsed)) throw new Error('Datei unvollständig');
    fresh = parsed;
  } catch (err) {
    why = err.message;
  }

  if (fresh) {
    S.data = fresh;
    usingFallback = null;
    // Nach dem ersten Zeichnen ablegen, damit der Start nicht warten muss.
    setTimeout(() => {
      try { store.set(LAST_GOOD, fresh); } catch (e) { /* Speicher voll */ }
    }, 1200);
  } else {
    const kept = store.get(LAST_GOOD, null);
    if (looksUsable(kept)) {
      S.data = kept;
      usingFallback = kept.generated_at || null;
    } else {
      el.status.innerHTML = '<b>Programm konnte nicht geladen werden.</b><br>'
        + esc(why) + '<br><small>Und es gibt noch keinen gespeicherten Stand — '
        + 'beim ersten Aufruf braucht die App einmal Netz.</small>';
      return;
    }
  }
  // Waehrend des Festivals der laufende Abend, sonst alles - vorher will man
  // stoebern, waehrenddessen den Abend. Um 00:30 ist das noch der Vortag.
  S.day = festDayNow();
  // Vor dem ersten render(): die Kuerzel stehen auch in der Liste, nicht nur
  // auf der Karte - sonst muesste man die Zuordnung jedes Mal neu suchen.
  venueCode = venueCodes(S.data.venues);
  el.status.hidden = true;
  renderDays();
  renderGenres();
  renderVenues();
  renderRates();
  renderSavedFilters();
  render();
  metaLine();
  showStaleBanner();
}

/* Ein alter Stand muss dranstehen. Sonst plant man den Abend nach Daten von
   letzter Woche und merkt es nicht.

   Zwei Faelle, und der zweite war beim ersten Versuch nicht abgedeckt:

   1. Der Abruf ist gescheitert und die eigene Notkopie hat uebernommen.
   2. Der Abruf hat GEKLAPPT, aber der Service Worker hat aus seinem
      Zwischenspeicher geantwortet, weil kein Netz da ist. Dann kommt gueltig
      aussehende Ware an, die beliebig alt sein kann - der Grund, warum die
      Liste ohne Netz ueberhaupt noch da ist. Ohne Hinweis haelt man sie fuer
      aktuell. Erkannt an navigator.onLine: ist das falsch, kann nichts
      frisch sein, egal wer geantwortet hat. */
function showStaleBanner() {
  const bar = $('#stale');
  if (!bar) return;
  const offline = navigator.onLine === false;
  const stamp = usingFallback || (offline && S.data ? S.data.generated_at : null);
  if (!stamp) { bar.hidden = true; return; }
  const d = new Date(stamp);
  bar.innerHTML = '<b>Kein Netz.</b> Angezeigt wird der gespeicherte Stand vom '
    + esc(isNaN(d) ? String(stamp) : d.toLocaleString('de-DE'))
    + '. Verschiebungen danach fehlen.';
  bar.hidden = false;
}

/* Kommt das Netz zurueck, muss der Hinweis weg - und der frische Stand her. */
addEventListener('online', () => {
  showStaleBanner();
  load().then(loadChanges).then(() => { if (S.data) render(); });
});
addEventListener('offline', showStaleBanner);

/* Die Fusszeile sagt jetzt auch, ob der Team-Abgleich laeuft. Vorher stand das
   nur im Menue - man musste es aufklappen, um zu sehen, dass gar kein Team
   eingerichtet war. */
function metaLine() {
  if (!S.data) return;
  const d = new Date(S.data.generated_at);
  let t = `${S.data.acts.length} Acts · ${S.data.shows.length} Auftritte · `
    + `Stand ${isNaN(d) ? S.data.generated_at : d.toLocaleDateString('de-DE')}`;
  if (team && team.config) {
    t += ` · Team-Abgleich an${lastSyncAt ? ', ' + relTime(lastSyncAt) : ''}`;
  }
  el.meta.textContent = t;
}

const todayISO = () => new Date().toISOString().slice(0, 10);

/* Welcher FESTIVALTAG gerade laeuft - null, wenn keiner.

   Nicht der Kalendertag: um 00:30 am Donnerstag laeuft noch der
   Mittwochabend, und genau den will man dann sehen. Die Karte rechnet das
   seit jeher so (mapEvalDay), die Tagesauswahl nicht - sie nahm todayISO(),
   und das ist der Tag in UTC. In Hamburg stimmte das zwischen Mitternacht
   und zwei Uhr zufaellig, danach nicht mehr. Jetzt steht die Regel an
   einer Stelle. */
function festDayNow() {
  if (!S.data || !S.data.days) return null;
  const jetzt = new Date();
  const vorSechs = jetzt.getHours() * 60 + jetzt.getMinutes() < MAP_NIGHT_END_MIN;
  const ref = new Date(jetzt.getTime() - (vorSechs ? 24 * 3600 * 1000 : 0));
  const pad = (n) => String(n).padStart(2, '0');
  const tag = `${ref.getFullYear()}-${pad(ref.getMonth() + 1)}-${pad(ref.getDate())}`;
  return S.data.days.includes(tag) ? tag : null;
}

/* ---------- Kopfbereich ---------- */

function renderDays() {
  const all = `<button class="day" role="tab" data-day=""
    aria-selected="${S.day === null}">Alle
    <small>${S.data.days.length} Tage</small></button>`;
  /* "Jetzt" klebt am rechten Rand der Tagesleiste. Es ist kein Tag, also
     kein role="tab" - es setzt den Tag und springt an die Uhrzeit. */
  const now = `<button type="button" id="btn-now" class="day day-now"
    title="Zum jetzigen Zeitpunkt springen">Jetzt<small>${
      localHHMM(new Date())}</small></button>`;
  el.days.innerHTML = all + S.data.days.map((d) => {
    const dt = new Date(d + 'T12:00:00');
    return `<button class="day" role="tab" data-day="${d}"
      aria-selected="${d === S.day}">${WD[dt.getDay()]}
      <small>${dt.getDate()}.${dt.getMonth() + 1}.</small></button>`;
  }).join('') + now;
}

/* ---------- "Jetzt" ----------

   Festivalzeit ist nur die Zeit, in der auch gespielt wird. Wer um halb
   drei nachmittags auf "Jetzt" tippt, obwohl der Abend erst um 18 Uhr
   anfaengt, soll nicht ins Leere springen, sondern an den Anfang des Tages.

   Ist heute gar kein Festivaltag, wird KEIN Tag gewaehlt - es gibt ja
   keinen laufenden. Gesprungen wird trotzdem an die jetzige Uhrzeit, und
   zwar im ersten Festivaltag; das ist die Stelle, an der man an einem
   gewoehnlichen Dienstag um 21 Uhr nachschauen wuerde, was dann laeuft. */
function nowTarget() {
  if (!S.data) return null;
  const tag = festDayNow();
  const ref = tag || S.data.days[0];
  if (!ref) return null;
  const shows = S.data.shows
    .filter((sh) => sh.d === ref && sh.t && !sh.tbd)
    .sort((a, b) => festMin(hhmm(a.t)) - festMin(hhmm(b.t)));
  if (!shows.length) return { day: tag, show: null };
  const jetzt = festMin(localHHMM(new Date()));
  const anfang = festMin(hhmm(shows[0].t));
  const ende = festMin(hhmm(shows[shows.length - 1].t)) + 40;
  const laeuft = jetzt >= anfang && jetzt <= ende;
  const show = laeuft
    ? (shows.find((sh) => festMin(hhmm(sh.t)) >= jetzt) || shows[shows.length - 1])
    : shows[0];
  return { day: tag, show, laeuft };
}

function jumpToNow() {
  const z = nowTarget();
  if (!z) return;
  S.day = z.day;
  S.q = ''; el.q.value = '';
  filterKeep.clear();
  renderDays();
  render();
  if (S.planOn) {
    // In der Zeitleiste steht der rote Strich fuer jetzt - dorthin.
    const line = $('#plan-time .tl-now');
    const sc = $('#plan-time .tl-scroll');
    if (line && sc && !$('#plan-time').hidden) {
      const y = line.getBoundingClientRect().top + scrollY
        - document.querySelector('.top').offsetHeight - 120;
      scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
      return;
    }
  }
  if (!z.show) { scrollTo({ top: 0, behavior: 'smooth' }); return; }
  const node = el.list.querySelector(
    `.row[data-show="${CSS.escape(String(z.show.id))}"]`);
  if (!node) { scrollTo({ top: 0, behavior: 'smooth' }); return; }
  const top = document.querySelector('.top').offsetHeight;
  requestAnimationFrame(() => {
    const y = node.getBoundingClientRect().top + scrollY - top - 8;
    scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
    node.classList.add('flash');
    setTimeout(() => node.classList.remove('flash'), 1600);
  });
  if (!z.laeuft) {
    toast(z.day ? 'Gerade spielt nichts — Anfang des Tages.'
                : 'Heute ist kein Festivaltag — die Uhrzeit im ersten Tag.', 3200);
  }
}

function renderGenres() {
  const counts = new Map();
  for (const sh of S.data.shows) {
    const g = S.data.acts[sh.a].g;
    if (!g.length) counts.set(NO_GENRE, (counts.get(NO_GENRE) || 0) + 1);
    for (const i of g) counts.set(i, (counts.get(i) || 0) + 1);
  }
  const entries = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
  el.genrebox.innerHTML = entries.map(([i, n]) => {
    const label = i === NO_GENRE ? 'ohne Angabe' : S.data.genres[i];
    return `<button class="chip" data-genre="${i}"
      aria-pressed="${S.genres.has(i)}">${esc(label)} <span class="tag">${n}</span></button>`;
  }).join('');
}

function renderVenues() {
  const counts = new Map();
  for (const sh of S.data.shows) {
    if (sh.v != null) counts.set(sh.v, (counts.get(sh.v) || 0) + 1);
  }
  // Nach Anzahl sortiert: die grossen Haeuser zuerst, danach alphabetisch.
  const entries = [...counts.entries()].sort((a, b) =>
    b[1] - a[1] || S.data.venues[a[0]].n.localeCompare(S.data.venues[b[0]].n, 'de'));
  // Das Kuerzel steht HIER, nicht in jeder Programmzeile: in der Zeile stand
  // es direkt neben dem vollen Namen und las sich doppelt ("25  25 Club").
  // Dieser Kasten ist die Stelle, an der man die Zuordnung nachschaut.
  el.venuebox.innerHTML = entries.map(([i, n]) =>
    `<button class="chip" data-venuefilter="${i}" aria-pressed="${S.venues.has(i)}"
      ><span class="vcode">${esc(venueCode[i] || '')}</span>${
      esc(S.data.venues[i].n)} <span class="tag">${n}</span></button>`).join('');
}

/* Genau ein Kasten offen. Paarweise Verdrahtung war bei zwei Kaesten noch
   uebersichtlich, bei vier ist sie eine Fehlerquelle. */
const BOXES = ['genrebox', 'ratebox', 'venuebox', 'filterbox'];

function openBox(which) {
  const wasOpen = which && !el[which].hidden;
  for (const name of BOXES) el[name].hidden = true;
  if (which && !wasOpen) el[which].hidden = false;
  $('#btn-filters').setAttribute('aria-pressed', String(!el.filterbox.hidden));
  sizeMap();
}

/* Der Filter hat fuenf Stufen, nicht sieben: 1,5 wird unter 1 mitgezaehlt
   und 2,5 unter 2. Die Zahl am Chip zaehlt beide Noten zusammen, sonst
   passt sie nicht zu dem, was der Filter dann zeigt. */
function renderRates() {
  const counts = new Map();
  let unrated = 0;
  for (const a of S.data.acts) {
    const b = rateBucket(rate[a.id]);
    if (b) counts.set(b, (counts.get(b) || 0) + 1);
    else unrated++;
  }
  const halves = new Map();
  for (const [n] of RATES) if (!Number.isInteger(n)) halves.set(rateBucket(n), n);
  const numbered = RATES.filter(([n]) => Number.isInteger(n))
    .map(([n, label]) => {
      const half = halves.get(n);
      return `<button class="chip" data-rate="${n}" aria-pressed="${S.rates.has(n)}"
        >${n}${half ? ` und ${rateText(half)}` : ''} ${esc(label)}
        <span class="tag">${counts.get(n) || 0}</span></button>`;
    }).join('');
  // Eigener Eimer 0: Acts ohne eigene Note. Kein regulaerer RATES-Wert, weil
  // 0 keine Note ist, sondern ihr Fehlen - filtert aber ueber denselben
  // rateBucket()-Vergleich mit, der fuer unbewertete Acts ohnehin 0 liefert.
  const none = `<button class="chip chip-ghost" data-rate="0" aria-pressed="${S.rates.has(0)}"
    >noch nicht bewertet
    <span class="tag">${unrated}</span></button>`;
  el.ratebox.innerHTML = numbered + none;
}

/* ---------- Filterspeicher ---------- */

function currentFilter() {
  return {
    day: S.day,
    fav: S.favOnly,
    seen: S.seenOnly,
    team: S.teamOnly,
    rates: [...S.rates],
    genres: [...S.genres],
    venues: [...S.venues],
  };
}

function describeFilter(f) {
  const bits = [];
  if (f.day) bits.push(dayLabel(f.day));
  else bits.push('alle Tage');
  if (f.fav) bits.push('Favoriten');
  if (f.seen) bits.push('gesehen');
  if (f.team) bits.push('beide');
  if (f.rates && f.rates.length) {
    const nums = f.rates.filter((n) => n !== 0);
    const parts = [];
    if (nums.length) parts.push('Note ' + nums.join('/'));
    if (f.rates.includes(0)) parts.push('unbewertet');
    bits.push(parts.join(' + '));
  }
  if (f.genres && f.genres.length) {
    bits.push(f.genres.map((i) => i === NO_GENRE ? 'ohne Angabe' : S.data.genres[i]).join(', '));
  }
  if (f.venues && f.venues.length) {
    bits.push(f.venues.map((i) => (S.data.venues[i] || {}).n || '?').join(', '));
  }
  return bits.join(' · ');
}

function applyFilter(f) {
  filterKeep.clear();
  S.day = f.day ?? null;
  S.favOnly = !!f.fav;
  S.seenOnly = !!f.seen;
  S.teamOnly = !!f.team;
  S.rates = new Set((f.rates || []).map(Number));
  S.genres = new Set((f.genres || []).map(Number));
  S.venues = new Set((f.venues || []).map(Number));
  S.q = '';
  el.q.value = '';
  el.searchbar.hidden = true;
  for (const [id, on] of [['f-fav', S.favOnly], ['f-seen', S.seenOnly],
                          ['f-team', S.teamOnly]]) {
    $('#' + id).setAttribute('aria-pressed', String(on));
  }
  renderDays();
  renderGenres();
  renderVenues();
  renderRates();
  render();
}

function renderSavedFilters() {
  const list = $('#filterlist');
  const hint = $('#filterhint');
  if (!list) return;
  if (!savedFilters.length) {
    list.innerHTML = '<span class="menu-note">Noch nichts gespeichert. '
      + 'Filter einstellen, unten benennen, speichern.</span>';
  } else {
    list.innerHTML = savedFilters.map((f, i) =>
      `<span class="saved">
         <button class="saved-use" data-usefilter="${i}"
           title="${esc(describeFilter(f.f))}">${esc(f.name)}</button>
         <button class="saved-del" data-delfilter="${i}"
           aria-label="${esc(f.name)} löschen">✕</button>
       </span>`).join('');
  }
  if (hint) hint.textContent = 'Gespeichert werden Tag, Genres, Spielorte, Noten '
    + 'und die Schalter — der Suchbegriff nicht.';
}

/* ---------- Auswahl ---------- */

function visibleShows() {
  const q = fold(S.q.trim());
  const searching = q.length > 0;
  const spanAll = searching || S.day === null;
  const out = [];

  for (const sh of S.data.shows) {
    const act = S.data.acts[sh.a];

    // Ueber alle Tage: bei aktiver Suche und wenn "Alle" gewaehlt ist.
    if (!spanAll && sh.d && sh.d !== S.day) continue;

    // filterKeep: ein Act, der GERADE durch eine eigene Note/Favorit/Gesehen
    // aus dem Filter gefallen ist, bleibt bis zum naechsten Filterwechsel
    // sichtbar - sonst verschwindet er beim Bewerten unter der Hand.
    if (!matchesUserFilters(act.id) && !filterKeep.has(act.id)) continue;

    /* "Gesehen" fragt den AUFTRITT, nicht den Act - alles andere fragt den
       Act. Der Unterschied faellt nur bei den 62 mehrfach spielenden Acts
       auf, und genau dort faellt er auf: wer einen von zwei Terminen
       besucht hat, bekam beide Zeilen, eine schraffiert und eine nicht.
       Der Filter heisst aber "gesehen" und nicht "von diesen Kuenstlern
       schon mal etwas gesehen".

       seenHere() nimmt den Altbestand mit: ein Haken am Act ohne benannten
       Termin gilt weiter fuer alle seine Zeilen. */
    if (S.seenOnly && !seenHere(sh, act.id) && !filterKeep.has(act.id)) continue;

    if (S.venues.size && (sh.v == null || !S.venues.has(sh.v))) continue;

    if (S.genres.size) {
      const g = act.g;
      const hit = g.length
        ? g.some((i) => S.genres.has(i))
        : S.genres.has(NO_GENRE);
      if (!hit) continue;
    }

    if (searching) {
      const venue = sh.v != null ? S.data.venues[sh.v].n : '';
      const hay = fold([act.n, act.c, venue, ...act.g.map((i) => S.data.genres[i])].join(' '));
      if (!hay.includes(q)) continue;
    }

    out.push(sh);
  }
  return out;
}

/* ---------- Liste ---------- */

/* ---------- Nur das Noetige neu zeichnen ----------
   render() baut die ganze Liste neu: 406 Zeilen, 285 KB HTML, auf einem
   gebremsten Handy 111 ms gemessen. Nach jedem Tippen auf eine Note fuehlt
   sich das an wie Haengen.

   Aendert sich nur der Zustand EINES Acts, werden deshalb nur dessen Zeilen
   ersetzt. Voll neu gebaut wird nur, wenn die Aenderung entscheidet, WELCHE
   Zeilen sichtbar sind - dann muss die Zeile ja verschwinden oder
   auftauchen. */
let showById = null;
function showMap() {
  if (!showById) showById = new Map(S.data.shows.map((s) => [String(s.id), s]));
  return showById;
}

/* Wie oft ein Act ueberhaupt spielt. 62 der 342 Acts treten mehrfach auf
   (60 zweimal, 2 dreimal) - ohne Hinweis in der Liste plant man den falschen
   Termin ein oder haelt einen fuer verpasst, den man noch sehen kann. */
let showsPerAct = null;
function actShowCount(ai) {
  if (!showsPerAct) {
    showsPerAct = new Map();
    for (const s of S.data.shows) {
      showsPerAct.set(s.a, (showsPerAct.get(s.a) || 0) + 1);
    }
  }
  return showsPerAct.get(ai) || 1;
}

/* Der wievielte Auftritt dieses Acts ist das? Nach Zeit sortiert, damit
   "2 von 2" auch stimmt. */
let showOrdinal = null;
function actShowOrdinal(sh) {
  if (!showOrdinal) {
    showOrdinal = new Map();
    const byAct = new Map();
    for (const s of S.data.shows) {
      if (!byAct.has(s.a)) byAct.set(s.a, []);
      byAct.get(s.a).push(s);
    }
    for (const list of byAct.values()) {
      list.sort((a, b) => String(a.t || '').localeCompare(String(b.t || '')));
      list.forEach((s, i) => showOrdinal.set(String(s.id), i + 1));
    }
  }
  return showOrdinal.get(String(sh.id)) || 1;
}

function refreshAct(ai) {
  if (!Number.isFinite(ai) || !S.data) { render(); return; }
  /* Im Archiv haengt an jeder Note eine Zahl und eine Rangfolge - also
     neu bauen, aber die Stelle halten, an der man gerade liest. */
  if (S.archiveOn) {
    const y = scrollY;
    renderArchive();
    scrollTo({ top: y, behavior: 'instant' });
    return;
  }
  // Auf der Karte gibt es keine Zeilen zu flicken - dort aendert eine neue
  // Note die Farbe des Spielorts, und zwar sofort.
  if (S.mapOn) { scheduleMapColors(); return; }
  const act = S.data.acts[ai];
  const rows = el.list.querySelectorAll(`.row[data-act="${ai}"]`);

  /* Bei aktivem Noten-, Favoriten-, Gesehen- oder Team-Filter entscheidet die
     Aenderung mit ueber die Sichtbarkeit. Frueher wurde deshalb die ganze
     Liste neu gebaut - und weil der Neuaufbau restoreAnchor() ruft, das
     direkt danach mit den GESCHAETZTEN Zeilenhoehen von content-visibility
     rechnet, sprang die Liste bei jeder Note ein Stueck weiter nach unten
     (gemessen 582, dann je rund 315 px).

     Noetig ist der Neuaufbau nicht mehr: faellt der Act durch die eigene
     Aenderung aus dem Filter, bleibt er dank filterKeep ohnehin bis zum
     naechsten Filterwechsel stehen. Die Zeilenmenge aendert sich also gar
     nicht, und Flicken genuegt. Nur wenn der Act GAR NICHT in der Liste
     steht, kann er durch die Aenderung neu hineinpassen - dann muss neu
     gebaut werden. */
  if (act && (S.rates.size || S.favOnly || S.seenOnly || S.teamOnly)) {
    if (!rows.length) { render(); return; }
    if (!matchesUserFilters(act.id)) filterKeep.add(act.id);
  }
  if (!rows.length) return;
  const map = showMap();
  for (const node of rows) {
    const sh = map.get(node.dataset.show);
    if (sh) node.outerHTML = row(sh, act);
  }
}

let renderPending = false;

function render() {
  /* Nicht mitten in einer Wischgeste neu bauen: der Neuaufbau ersetzt genau
     die Zeile, an der der Finger haengt. Danach zeigte die Anzeige auf eine
     Zeile, die es nicht mehr gab - so entstand das Bild mit dem Feld an der
     falschen Stelle. Nachgeholt wird es beim Loslassen. */
  if (sw && sw.active) { renderPending = true; return; }
  renderPending = false;
  // Auf der Karte wirken die Filter nicht - dort ersteht statt ihrer die
  // Zeitwahl. Steht vor der Verzweigung, damit es in jedem Zweig stimmt.
  renderMapTime();
  const anyFilter = S.favOnly || S.rates.size > 0 || S.seenOnly || S.teamOnly
    || S.genres.size > 0 || S.venues.size > 0 || S.q.trim() !== '';
  $('#f-reset').hidden = !anyFilter;
  /* Wie viele ACTS - nicht Konzerte - an diesem Tag schon abgehakt sind.
     Die Zahl steht nur am laufenden Filter: sonst waere sie eine staendige
     Bilanz ueber etwas, das man gerade nicht anschaut. Gezaehlt wird ueber
     die Acts des gewaehlten Tages, ohne Doppelzaehlung bei zwei Auftritten
     - genau das ist der Unterschied, den die Zahl behauptet. */
  $('#f-seen').textContent = S.seenOnly
    ? `✓ Gesehen (${seenActCount()})` : '✓ Gesehen';
  /* Die Zeilen darunter sind KONZERTE, die Zahl am Chip zaehlt ACTS. Bei
     einem doppelt gesehenen Act gehen beide auseinander - dann sagt der
     Titel, welche Zahl was ist, statt dass man Zeilen nachzaehlt. */
  if (S.seenOnly) {
    const acts = seenActCount();
    const konzerte = seenShowCount();
    $('#f-seen').title = konzerte > acts
      ? `${acts} Acts, in ${konzerte} Konzerten gesehen`
      : 'Zeigt die besuchten Konzerte';
  } else {
    $('#f-seen').removeAttribute('title');
  }
  $('#f-genre').classList.toggle('on', S.genres.size > 0);
  $('#f-genre').textContent = S.genres.size ? `Genres (${S.genres.size})` : 'Genres';
  $('#f-rate').classList.toggle('on', S.rates.size > 0);
  // "Bewertet (1)" waere irrefuehrend, wenn genau der Eimer "noch nicht
  // bewertet" gewaehlt ist - dann steht das auch so am Chip.
  const onlyUnrated = S.rates.size === 1 && S.rates.has(0);
  $('#f-rate').textContent = onlyUnrated ? 'Unbewertet'
    : S.rates.size ? `Bewertet (${S.rates.size})` : 'Bewertet';
  $('#f-team').hidden = !partner;
  $('#f-venue').classList.toggle('on', S.venues.size > 0);
  $('#f-venue').textContent = S.venues.size ? `Spielorte (${S.venues.size})` : 'Spielorte';

  if (S.archiveOn) {
    el.list.hidden = true; el.mapBox.hidden = true;
    el.plan.hidden = true; el.news.hidden = true;
    el.archive.hidden = false;
    renderArchive();
    return;
  }
  el.archive.hidden = true;
  if (S.newsOn) {
    el.list.hidden = true; el.mapBox.hidden = true;
    el.plan.hidden = true; el.news.hidden = false;
    renderNews();
    return;
  }
  el.news.hidden = true;
  $('#btn-plan').setAttribute('aria-pressed', String(S.planOn));
  if (S.planOn) {
    el.list.hidden = true; el.mapBox.hidden = true; el.plan.hidden = false;
    renderPlan();
    return;
  }
  el.plan.hidden = true;
  if (S.mapOn) { el.list.hidden = true; el.mapBox.hidden = false; sizeMap(); return; }
  el.mapBox.hidden = true;
  el.list.hidden = false;

  const shows = visibleShows();
  if (!shows.length) {
    el.list.innerHTML = `<p class="empty"><b>Nichts gefunden.</b>
      ${anyFilter ? 'Vielleicht ist ein Filter zu eng.' : ''}</p>`;
    return;
  }

  const spanAll = S.q.trim() !== '' || S.day === null;
  let html = '', head = '';
  for (const sh of shows) {
    const act = S.data.acts[sh.a];
    const group = sh.tbd
      ? (spanAll ? dayLabel(sh) + ' - Uhrzeit noch offen' : 'Uhrzeit noch offen')
      : (spanAll ? dayLabel(sh) + ' ' + hhmm(sh.t).slice(0, 2) + ' Uhr'
                 : hhmm(sh.t).slice(0, 2) + ' Uhr');
    if (group !== head) { head = group; html += `<div class="slot-head">${esc(head)}</div>`; }
    html += row(sh, act);
  }
  el.list.innerHTML = html;
  restoreAnchor();
}

/* Label immer aus dem Festivaltag, nicht aus dem Kalendertag: ein Auftritt um
   00:30 gehoert zur Nacht des Vortags. */
function dayLabel(sh) {
  const d = typeof sh === 'string' ? sh : (sh.d || (sh.t || '').slice(0, 10));
  if (!d) return '';
  return WD[new Date(d + 'T12:00:00').getDay()];
}

function row(sh, act) {
  const venue = sh.v != null ? S.data.venues[sh.v] : null;
  const r = rate[act.id];
  // Randfarbe und Notenfarbe folgen dem Eimer, weil es fuer 1,5 keine eigene
  // Farbe gibt und braucht: die genaue Note steht als Zahl daneben.
  const rb = rateBucket(r);
  const tags = act.g.map((i) => `<span class="tag">${esc(S.data.genres[i])}</span>`).join('');
  const chg = changeNote(sh.id);
  const changeMark = chg
    ? `<span class="chg chg-${chg.kind}" title="${esc(chg.text)}">⟳</span>`
    : '';
  // Nicht act.sp fragen, sondern ob daraus ein Player wird: vier Acts tragen
  // ein "…/artist/" ohne Kennung, einer eine YouTube-Adresse im
  // Spotify-Feld. Die sahen bisher spielbar aus und taten nichts.
  const emb = spotifyEmbed(act.sp);
  const total = actShowCount(sh.a);
  const nth = total > 1 ? actShowOrdinal(sh) : 1;
  const multi = total > 1
    ? `<span class="multi" title="Spielt ${total}× beim Festival — das hier ist Auftritt ${nth}">×${total}</span>`
    : '';
  /* Die Marke haengt an DIESEM Auftritt, nicht mehr am Act: wer zweimal
     spielt und einmal gesehen wurde, hat eine abgehakte und eine offene
     Zeile - sonst sieht der zweite Termin aus wie erledigt. */
  const gesehen = seenHere(sh, act.id);
  return `<button class="row${rb ? ' rated-' + rb : ''}${
    gesehen ? ' is-seen' : ''}" data-show="${esc(sh.id)}" data-act="${sh.a}">
    <span class="row-time${sh.tbd ? ' tbd' : ''}"${
      showLen(sh) ? ` title="${hhmm(sh.t)} bis ${hhmm(sh.e)} — ${lenText(sh)}"` : ''
      }>${sh.tbd ? 'Zeit<br>offen' : hhmm(sh.t)}${changeMark}${
      /* Die Endzeit klein darunter. Sie steht nicht neben dem Beginn,
         sondern unter ihm: die Spalte ist 3,4 rem breit, und der Beginn
         soll die Zahl bleiben, die man beim Ueberfliegen liest. */
      showLen(sh) ? `<small class="row-bis">–${hhmm(sh.e)}</small>` : ''}</span>
    <span class="row-main">
      <span class="row-name${note[act.id] ? ' has-note' : ''}${
        gesehen ? ' seen-mark' : ''}"${
        gesehen ? ` title="${esc(seenWhoTitle(act.id))}"` : ''
        }>${esc(act.n)}${multi}${
        rb ? `<span class="grade grade-${rb}${Number.isInteger(+r) ? '' : ' grade-half'}"
              title="Meine Note: ${rateText(r)}">${rateText(r)}</span>`
          : (hint[act.id] ? `<span class="hint hint-${hint[act.id].v}"
              title="Vorschlag: ${esc(hint[act.id].v)}"></span>` : '')}${
        teamRowMark(act.id, rb)}</span>
      <span class="row-sub">${venue
        ? `<span class="venue" data-venue="${sh.v}">${esc(venue.n)}</span>`
        : 'Spielort offen'}
        ${act.c ? ' · ' + esc(act.c) : ''}</span>
      ${tags ? `<span class="row-tags">${tags}</span>` : ''}
    </span>
    <span class="row-play${playingAct === act.id ? ' is-playing' : ''}${
      emb ? '' : ' is-search'}"
      role="button" ${emb
        ? `data-quickplay="${esc(emb)}"`
        : `data-spsearch="${esc(spotifySearch(act.n))}"`}
      data-playname="${esc(act.n)}"
      aria-label="${emb ? 'Anspielen' : 'Bei Spotify suchen'}"
      title="${emb ? '30 Sekunden anspielen'
        : 'Das Festival nennt keinen Spotify-Link — öffnet die Suche bei Spotify'}"
      >${playingAct === act.id ? '❙❙' : '▶'}</span>
    <span class="row-fav" role="button" aria-pressed="${fav.has(act.id)}"
      data-fav="${act.id}" aria-label="Favorit">${fav.has(act.id) ? '♥' : '♡'}</span>
  </button>`;
}

/* ---------- Anspielen direkt aus der Liste ----------
   Der Player sitzt als Leiste UNTER der Liste, nicht in der Zeile: eine
   Zeile aufzuklappen verschiebt alles darunter, und beim naechsten render()
   waere der Player wieder weg. So laeuft er weiter, waehrend man scrollt,
   filtert oder einen anderen Act oeffnet. */
let playingAct = null;

/* Die Skala in der Anspielleiste. Rund und ohne Beschriftung - in der Leiste
   ist kein Platz fuer "sehr gut", der Text steht im aria-label. */
function renderPlayerRate(ai) {
  const act = S.data && S.data.acts[ai];
  if (!act) { $('#player-rate').innerHTML = ''; return; }
  el.player.dataset.ai = ai;
  $('#player-rate').innerHTML = RATES.map(([k, label]) =>
    `<button data-r="${k}"${Number.isInteger(k) ? '' : ' class="is-half"'}
      aria-pressed="${+rate[act.id] === k}"
      title="${rateText(k)} — ${esc(label)}"
      aria-label="Note ${rateText(k)} — ${esc(label)}">${rateText(k)}</button>`).join('');
}

/* Nur die Play-Symbole nachziehen, sonst nichts.

   Anspielen aendert an keiner Zeile etwas, was ein Filter bewerten wuerde -
   refreshAct() weiss das nicht und baut bei aktivem Noten-, Favoriten-,
   Gesehen- oder Team-Filter die ganze Liste neu. Der Neuaufbau ruft
   restoreAnchor(), und genau daran sprang die Liste beim Weiterspringen
   zum naechsten Act. Nebenbei behebt das eine zweite Kleinigkeit: vorher
   bekam nur die NEUE Zeile ihr Symbol, die vorher spielende behielt das
   Pausenzeichen. */
function refreshPlayIcons() {
  if (!S.data) return;
  for (const node of el.list.querySelectorAll('.row-play')) {
    const row = node.closest('.row');
    const act = row && S.data.acts[+row.dataset.act];
    if (!act) continue;
    const on = playingAct === act.id;
    node.classList.toggle('is-playing', on);
    node.textContent = on ? '❙❙' : '▶';
  }
}

function openPlayer(src, name, actId, ai) {
  playingAct = actId;
  $('#player-name').textContent = name;
  renderPlayerRate(ai);
  // Nur neu setzen, wenn sich die Adresse aendert - sonst startet der
  // Player bei jedem Tippen von vorn.
  const slot = $('#player-slot');
  if (slot.dataset.src !== src) {
    slot.dataset.src = src;
    slot.innerHTML = `<iframe src="${esc(src)}" title="Spotify-Player"
      loading="lazy" allow="encrypted-media; clipboard-write"
      referrerpolicy="no-referrer"></iframe>`;
  }
  el.player.hidden = false;
  document.body.classList.add('has-player');
  /* NUR die Symbole, kein render(). Ein voller Neuaufbau ruft
     restoreAnchor(), und das rechnet direkt nach dem Aufbau mit den
     geschaetzten Zeilenhoehen von content-visibility - gemessen sprang die
     Liste dadurch um 719 Pixel. */
  refreshPlayIcons();
}

function closePlayer() {
  playingAct = null;
  $('#player-rate').innerHTML = '';
  delete el.player.dataset.ai;
  const slot = $('#player-slot');
  slot.innerHTML = '';
  delete slot.dataset.src;
  el.player.hidden = true;
  document.body.classList.remove('has-player');
  // Auch hier nur die Symbole: sonst springt die Liste beim Schliessen.
  refreshPlayIcons();
  // Kam man aus den Griffen der Zeitleiste, geht es dorthin zurueck.
  tlComeBack();
}

/* ---------- Scrollposition halten (Wunsch 2) ---------- */

let scrollTimer = null;
addEventListener('scroll', () => {
  if (S.mapOn || S.q.trim()) return;
  clearTimeout(scrollTimer);
  scrollTimer = setTimeout(() => {
    const rows = el.list.querySelectorAll('.row');
    const top = document.querySelector('.top').offsetHeight;
    for (const r of rows) {
      if (r.getBoundingClientRect().bottom > top) {
        anchor[S.day || 'alle'] = r.dataset.show;
        store.set('anchor', anchor);
        break;
      }
    }
  }, 150);
}, { passive: true });

function restoreAnchor() {
  const id = anchor[S.day || 'alle'];
  if (!id || S.q.trim()) return;
  const target = el.list.querySelector(`.row[data-show="${CSS.escape(id)}"]`);
  if (!target) return;
  const top = document.querySelector('.top').offsetHeight;
  requestAnimationFrame(() => {
    const y = target.getBoundingClientRect().top + scrollY - top - 8;
    scrollTo({ top: Math.max(0, y), behavior: 'instant' });
  });
}

/* ---------- Abendplan ---------- */

/* Wert eines Auftritts. Note 1 zaehlt am meisten, 5 am wenigsten; ein
   Favorit ohne Note liegt in der Mitte. Der Team-Bonus ist absichtlich hoch:
   ein Konzert, das beide wollen, ist mehr wert als zwei einzelne Wuensche. */
function planValue(actId, opts) {
  const r = +rate[actId] || 0;
  let v = 0;
  if (r) v = 6 - r;
  else if (opts.withFav && fav.has(actId)) v = 3;
  if (!v) return 0;
  if (opts.teamBonus && bothWant(actId)) v += 3;
  return v;
}

/* ---------- Abendplan von Hand nachjustieren ----------
   Der Vorschlag rechnet mit Noten, aber der Abend gehoert dem Nutzer: ein
   Act, den man trotz mittlerer Note sehen will, muss rein; ein anderer raus.
   Zwei Mengen von Auftritts-Kennungen reichen dafuer.

   Feste Termine kommen mit einem sehr hohen Wert in die Rechnung - dann nimmt
   sie die Optimierung von selbst, solange sie ueberhaupt zusammenpassen.
   Widersprechen sich zwei feste Termine, faellt einer heraus, und das wird
   gemeldet statt verschwiegen. */
let planPin = new Set(store.get('planpin', []) || []);
let planSkip = new Set(store.get('planskip', []) || []);
const PIN_VALUE = 1000;

function savePlanChoice() {
  store.set('planpin', [...planPin]);
  store.set('planskip', [...planSkip]);
}

/* Die Ersatzwerte gelten nur, wenn die Auswahlfelder (noch) nicht da sind -
   die sichtbare Voreinstellung steht im HTML und ist dieselbe: Note bis 3,
   30 Minuten, 10 Minuten Ueberschneidung. Beim Ueberschneiden bleibt die
   Null stehen: "aus" ist eine gueltige Wahl, und +"0" || 10 waere 10. */
function planOptions() {
  return {
    maxNote: +($('#plan-max') || {}).value || 3,
    setMinutes: +($('#plan-set') || {}).value || 30,
    overlapMinutes: +($('#plan-ovl') || {}).value || 0,
    withFav: !!($('#plan-fav') || {}).checked,
    teamBonus: !!($('#plan-team') || {}).checked && !!partner,
  };
}

let lastPlan = null;
let lastItems = null;

function collectPlanItems(opts) {
  const items = [];
  /* Von Hand ausgeschlossene Termine gehoeren nicht in die Rechnung, aber
     sehr wohl ins Bild: in der Zeitleiste bleiben sie grau stehen, statt
     spurlos zu verschwinden. Sonst sucht man den Act, den man eben
     weggetan hat, und weiss nicht mehr, ob er je da war. */
  const skipped = [];
  let undated = 0;
  for (const sh of S.data.shows) {
    if (!sh.t) continue;
    if (sh.tbd) {
      // Ohne Uhrzeit nicht planbar - aber zaehlen, sonst wundert man sich,
      // warum ein bewerteter Act fehlt.
      const a = S.data.acts[sh.a];
      // Eimer, nicht Rohnote: "bis Note 1" soll 1,5 einschliessen, genau wie
      // der Filter es tut.
      const r = rateBucket(rate[a.id]);
      if ((!S.day || sh.d === S.day)
          && ((r && r <= opts.maxNote) || (opts.withFav && fav.has(a.id)))) undated++;
      continue;
    }
    if (S.day && sh.d !== S.day) continue;
    const act = S.data.acts[sh.a];
    const r = rateBucket(rate[act.id]);
    const pinned = planPin.has(sh.id);
    // Ein fester Termin braucht keine gute Note - genau darum geht es.
    const eligible = pinned || (r && r <= opts.maxNote)
      || (opts.withFav && fav.has(act.id));
    if (!eligible) continue;
    const value = pinned ? PIN_VALUE : planValue(act.id, opts);
    if (value <= 0) continue;
    const v = sh.v != null ? S.data.venues[sh.v] : null;
    const eintrag = {
      id: sh.id, actIdx: sh.a, actId: act.id, name: act.n,
      // Die echte Endzeit, wenn die Quelle sie hergibt. Fehlt sie, rechnet
      // plan.js mit der eingestellten Ersatz-Spielzeit weiter.
      startIso: sh.t, endIso: sh.e || null, value,
      venue: v ? { lat: v.lat, lng: v.lng, name: v.n } : null,
      venueIdx: sh.v,
      pinned,
      note: +rate[act.id] || 0,     // die echte Note, auch 1,5
    };
    if (planSkip.has(sh.id)) {
      eintrag.skipped = true;
      skipped.push(eintrag);
    } else {
      items.push(eintrag);
    }
  }
  items.undatedCount = undated;
  items.skipped = skipped;
  return items;
}

function renderPlan() {
  const opts = planOptions();
  $('#plan-team-wrap').hidden = !partner;
  const items = collectPlanItems(opts);

  if (!S.day) {
    el.planBody.innerHTML = '<p class="empty"><b>Erst einen Tag wählen.</b>'
      + 'Ein Abendplan gilt für einen Abend — oben auf Mi, Do, Fr oder Sa tippen.</p>';
    lastPlan = null; lastItems = null; renderTimeline(null, null, opts);
    return;
  }
  if (!items.length) {
    el.planBody.innerHTML = `<p class="empty"><b>Nichts zu planen.</b>
      Für ${esc(dayLabel(S.day))} gibt es keine Acts mit Note bis ${opts.maxNote}
      ${opts.withFav ? 'und keine Favoriten' : ''}.
      ${items.undatedCount
        ? `${items.undatedCount} passende Acts haben noch keine Uhrzeit und
           lassen sich deshalb nicht einplanen.`
        : 'Bewerte erst ein paar Acts.'}</p>`;
    lastPlan = null; lastItems = null;
    // Auch ohne planbare Acts kann die Leiste etwas zeigen: die von Hand
    // ausgeschlossenen stehen dort grau.
    renderTimeline(null, items, opts);
    return;
  }

  const plan = window.RBFPlan.buildPlan(items, {
    setMinutes: opts.setMinutes, overlapMinutes: opts.overlapMinutes });
  lastPlan = plan;
  lastItems = items;
  const pinnedOut = items.filter((x) => x.pinned)
    .filter((x) => !plan.stops.some((s) => s.id === x.id));

  /* Wann der Abend zu Ende ist. Gerechnet mit der ECHTEN Spielzeit des
     letzten Konzerts; nur wo die Quelle keine nennt, bleibt es ein "etwa"
     aus der eingestellten Ersatzzeit. */
  const last = plan.stops[plan.stops.length - 1];
  const genau = !!(last && last.endIso);
  const end = last
    ? window.RBFPlan.clockInSourceZone(last.startIso,
        last.lengthMinutes || opts.setMinutes)
    : '';
  let html = `<p class="plan-sum"><b>${plan.stops.length} Konzerte</b> aus
    ${items.length} in Frage kommenden · ${plan.walkTotal} min Fußweg gesamt
    ${plan.stops.length ? `· bis ${genau ? '' : 'etwa '}${esc(end)}` : ''}
    ${items.undatedCount ? `<br>${items.undatedCount} passende Acts haben noch
      keine Uhrzeit und fehlen deshalb.` : ''}</p>`;

  // Ein fester Termin, der trotzdem nicht reinpasst, muss auffallen - sonst
  // sucht man ihn im Plan und wundert sich.
  if (pinnedOut.length) {
    html += `<p class="plan-warn"><b>Nicht alle festen Termine passen
      zusammen.</b> Draußen bleibt: ${pinnedOut.map((x) =>
        `${esc(x.name)} ${hhmm(x.startIso)}`).join(', ')}. Einen davon lösen,
      dann rechnet der Plan neu.</p>`;
  }
  if (plan.dedupedActs && plan.dedupedActs.length) {
    html += `<p class="plan-note">${plan.dedupedActs.map((d) =>
      `${esc(d.name)} spielt mehrfach — eingeplant ist der andere Termin`)
      .join('. ')}.</p>`;
  }
  if (planPin.size || planSkip.size) {
    html += `<p class="plan-note">Von Hand gesetzt:
      ${planPin.size} fest, ${planSkip.size} ausgeschlossen ·
      <button type="button" class="linkish" id="plan-reset-manual">alles
      zurücknehmen</button></p>`;
  }

  const inPlanIds = new Set(plan.stops.map((s) => String(s.id)));
  plan.stops.forEach((s, i) => {
    if (i > 0) {
      const over = s.overlapBefore > 0;
      const tight = !over && s.idleBefore <= 5;
      const gap = s.idleBefore >= 60;
      const wait = s.idleBefore >= 60
        ? `${Math.floor(s.idleBefore / 60)} h ${s.idleBefore % 60} min`
        : `${s.idleBefore} min`;
      /* "Überschneidung" passt als Wort nicht in eine Etappenzeile neben
         Fußweg und Luft. Das Ungleichzeichen steht dafür - mit Titel, damit
         es nicht geraten werden muss. */
      const overTxt = over
        ? ` · <b class="leg-ovl" title="${s.overlapBefore} Minuten Überschneidung`
          + ` — so viel vom vorherigen Konzert fällt weg">≠ ${s.overlapBefore} min</b>`
        : '';
      html += `<div class="leg${tight ? ' tight' : ''}${gap ? ' gap' : ''}${
        over ? ' over' : ''}">
        ${s.walkFromPrev} min Fußweg${over ? '' : (s.idleBefore > 0
          ? ` · ${wait} Luft` : ' · direkt anschließend')}${overTxt}
        ${tight ? ' — knapp' : ''}${gap ? ' — große Lücke, da passt noch was rein'
          : ''}</div>`;
    }
    const sh = showMap().get(String(s.id));
    const total = actShowCount(s.actIdx);
    const alts = window.RBFPlan.parallelTo(items, s, opts)
      .filter((x) => !inPlanIds.has(String(x.id)));
    html += `<div class="stop" data-stop="${esc(s.id)}">
      <span class="stop-no">${i + 1}</span>
      ${row(sh, S.data.acts[s.actIdx])}
      <span class="stop-acts">
        <button type="button" class="pill${planPin.has(s.id) ? ' on' : ''}"
          data-pin="${esc(s.id)}" aria-pressed="${planPin.has(s.id)}"
          title="Diesen Termin festhalten">📌</button>
        <button type="button" class="pill" data-skip="${esc(s.id)}"
          title="${total > 1 ? 'Diesen Termin nicht — der andere darf rein'
                             : 'Diesen Auftritt heute nicht'}">✕</button>
        ${alts.length ? `<button type="button" class="pill alt-count"
          data-alt="${esc(s.id)}" title="${alts.length} ${
          alts.length === 1 ? 'anderer Act läuft' : 'andere Acts laufen'
          } zur selben Zeit — tippen oder wischen wechselt durch: ${
          esc(alts.slice(0, 4).map((x) => x.name).join(', '))}${
          alts.length > 4 ? ' …' : ''}">+${alts.length}</button>` : ''}
      </span></div>`;
  });

  if (plan.dropped.length) {
    const inPlan = new Set(plan.stops.map((s) => s.actId));
    // Mit einem Griff hereinholen: DAS ist "doch den anderen waehlen".
    html += `<div class="plan-drop"><h3>Passt nicht mehr rein
      (${plan.dropped.length})</h3><ul>${plan.dropped.slice(0, 20).map((d) =>
        `<li><button type="button" class="pill${planPin.has(d.id) ? ' on' : ''}"
            data-pin="${esc(d.id)}" aria-pressed="${planPin.has(d.id)}"
            title="Diesen Termin festhalten — der Plan rechnet neu">📌</button>
          ${esc(d.name)} — ${hhmm(d.startIso)}${
          inPlan.has(d.actId) ? ' (spielt mehrfach, ein Termin steht schon im Plan)'
            : (d.clashesWith ? `, überschneidet sich mit ${esc(d.clashesWith)}` : '')
        }</li>`).join('')}
      </ul>
      <p class="menu-note">Auf 📌 tippen heißt: dieser Termin muss rein. Der
      Plan rechnet dann alles andere darum herum neu.</p></div>`;
  }
  el.planBody.innerHTML = html;
  renderTimeline(plan, items, opts);
}

/* ---------- Parallel laufende Acts durchwechseln ----------

   "Oft guckt man nur kurz vorbei und geht gleich zum naechsten": dafuer muss
   der Tausch schneller gehen als ueber die Liste "Passt nicht mehr rein".
   Der Zaehler +N an der Station sagt, wie viele Acts zur selben Zeit laufen;
   Tippen oder Wischen geht sie durch.

   Umgesetzt ueber die festen Termine, nicht ueber eine eigene Auswahl: wer
   einen davon setzt, bekommt den ganzen Abend darum herum neu gerechnet -
   sonst waere der Tausch zwar schnell, aber der Rest des Plans falsch. */
function planRing(stopId) {
  if (!lastPlan || !lastItems) return null;
  const stop = lastPlan.stops.find((s) => String(s.id) === String(stopId));
  if (!stop) return null;
  const inPlan = new Set(lastPlan.stops.map((s) => String(s.id)));
  const alts = window.RBFPlan.parallelTo(lastItems, stop, planOptions())
    .filter((x) => !inPlan.has(String(x.id)));
  return alts.length ? { stop, ring: [stop, ...alts] } : null;
}

function planSwap(stopId, dir) {
  const r = planRing(stopId);
  if (!r) return;
  const { stop, ring } = r;
  const next = ring[((dir % ring.length) + ring.length) % ring.length];
  if (String(next.id) === String(stop.id)) return;
  const before = [...planPin];
  for (const x of ring) planPin.delete(String(x.id));
  planPin.add(String(next.id));
  savePlanChoice();
  renderPlan();
  toast(`Stattdessen: ${next.name}, ${hhmm(next.startIso)}`, 3600, () => {
    planPin = new Set(before);
    savePlanChoice();
    renderPlan();
  });
}

/* ---------- Zeitleiste ----------

   Die Liste beantwortet "was mache ich wann". Was sie NICHT zeigt: wie viel
   gleichzeitig laeuft und wie gut das Parallele ist - genau das, was man
   braucht, um sich fuer einen Abstecher zu entscheiden.

   Deshalb: Zeit laeuft nach unten, Gleichzeitiges steht nebeneinander. Die
   Spalte (Spur) ist nicht der Spielort, sondern nur eine freie Bahn - mit
   Spielorten als Spalten waeren es 43 Spalten, fast alle leer.

   Gefaerbt wird nach der eigenen Note, gerahmt, was im Plan steht. */
const TL_PX_PER_MIN = 1.9;
const TL_LANE = 126;   // Note, Team-Schnitt, ×N und Kuerzel muessen nebeneinander
const TL_LANE_SCHMAL = 104;
const TL_GUTTER = 48;   // Platz fuer die Uhrzeiten links, siehe .tl-acts

/* Auf schmalen Telefonen eine schmalere Spur. Bei 360 Pixeln Bildschirm
   bleiben nach der Uhrzeitenspalte 312 uebrig - das sind mit 126 gerade
   zwei Spalten, und ausgerechnet das Nebeneinander ist der Sinn dieser
   Ansicht. Mit 104 sind es drei. Die Schrift geht in derselben Breite mit
   (siehe die Medienabfrage in style.css); dass dabei nichts abgeschnitten
   wird, prueft test_e2e.py dauerhaft nach. */
const tlLane = () => (innerWidth <= 416 ? TL_LANE_SCHMAL : TL_LANE);

function renderTimeline(plan, items, opts) {
  const box = $('#plan-time');
  if (!box) return;

  /* ---------- Der Blick bleibt, wo er ist ----------

     Diese Ansicht wird bei jeder Kleinigkeit neu gebaut - eine Prioritaet
     umgestellt, eine Note vergeben, ein Auftritt abgehakt. Dabei wird
     box.innerHTML ersetzt, und fuer einen Augenblick ist die Leiste weg:
     das Dokument schrumpft unter die Scrollposition, und der Browser klemmt
     sie. Gemessen auf Telefongroesse (360x740): vor dem Umstellen stand die
     Seite bei 1123 Pixeln, nach dem ersten Tipper bei 0 - und bei jedem
     weiteren wieder. Man landet also immer am Anfang der Leiste.

     Gemerkt wird deshalb nicht der Scrollwert, sondern die UHRZEIT am
     oberen Bildrand. Danach wird hinterher wieder ausgerichtet. Das haelt
     auch dann, wenn sich der Anfang der Leiste verschiebt, weil ein
     frueherer Auftritt dazukommt oder wegfaellt - eine Zahl waere dann
     falsch, die Uhrzeit stimmt weiter. */
  const vorher = (() => {
    const sc = box.querySelector('.tl-scroll');
    if (!sc || box.hidden || sc.offsetParent === null) return null;
    const oben = sc.getBoundingClientRect().top + scrollY;   // im Dokument
    // Nur wenn die Leiste ueberhaupt angeschnitten ist - sonst gehoert der
    // Blick woanders hin und darf nicht angefasst werden.
    if (scrollY <= oben) return null;
    return { minute: tlT0 + (scrollY - oben) / TL_PX_PER_MIN };
  })();
  /* Die Leiste zeigt MEHR als die Rechnung kennt: auch die von Hand
     ausgeschlossenen Termine. Die Liste laesst sie zu Recht weg - sie
     stehen nicht im Plan -, aber hier sollen sie grau stehenbleiben, damit
     man sieht, was man weggetan hat, und es mit einem Tipper
     zurueckholen kann. */
  const alle = items ? [...items, ...(items.skipped || [])] : [];
  if (!alle.length) {
    box.innerHTML = '<p class="empty">Nichts zu zeigen — erst einen Tag wählen '
      + 'und ein paar Acts bewerten.</p>';
    return;
  }
  const set = opts.setMinutes;
  const mins = (iso) => Math.round(new Date(iso).getTime() / 60000);
  /* Wie lange ein Auftritt WIRKLICH dauert. Die Ersatz-Spielzeit greift nur
     noch, wo die Quelle keine Endzeit nennt - das sind sieben Auftritte,
     und die haben ohnehin keine Uhrzeit. Vorher war jeder Kasten gleich
     hoch, und ein 15-Minuten-Set sah aus wie ein Konzert von einer Stunde. */
  const laenge = (s) => {
    if (!s.endIso) return set;
    const n = mins(s.endIso) - mins(s.startIso);
    return n > 0 ? n : set;
  };
  const sorted = [...alle].sort((a, b) => mins(a.startIso) - mins(b.startIso));
  const t0 = mins(sorted[0].startIso);
  const t1 = Math.max(...sorted.map((s) => mins(s.startIso) + laenge(s)));
  const inPlan = new Map((plan ? plan.stops : [])
    .map((s, i) => [String(s.id), i + 1]));

  /* ---------- Welcher Auftritt in welche Spalte ----------

     Vorher: in die ERSTE freie Spur. Das war reine Buchhaltung - links
     stand, wer zufaellig zuerst dran war, aus der Spalte liess sich nichts
     ablesen. Jetzt gilt: je weiter RECHTS, desto besser bewertet.

     Zwei Durchgaenge, weil beides zusammen nicht geht:

     (1) Wie viele Spuren braucht es ueberhaupt? Gierig nach Startzeit ist
         fuer Intervalle nachweislich optimal und liefert genau die groesste
         Zahl gleichzeitig laufender Acts. Das ist die Untergrenze.

     (2) Verteilen, das Beste zuerst, und jedem die am weitesten rechts
         liegende freie Spur geben. Diese Reihenfolge ist nicht mehr
         optimal - reicht es nicht, kommt links eine Spur DAZU und alles
         bisher Gesetzte rueckt nach rechts. So bleibt "gut steht rechts"
         auch dann wahr, wenn es eng wird. */
  /* Geordnet wird nach der DURCHSCHNITTSNOTE des Teams - das ist die Zahl,
     um die es beim Aussuchen geht. Nur wo es keine gibt (niemand sonst hat
     bewertet, oder der Schnitt ist noch verdeckt, weil man selbst nichts
     gesagt hat), zaehlt die eigene Note. Was gar keine Note hat, steht ganz
     links. */
  const rankOf = (s) => {
    // Ausgeschlossene ganz nach links, egal wie gut sie bewertet sind:
    // "nicht heute" ist die Aussage, nicht die Note.
    if (s.skipped) return 99;
    const t = teamOpinionShown(s.actId) ? teamAvg(s.actId) : null;
    if (t) return t.avg;
    return (rateBucket(rate[s.actId]) > 0 ? +rate[s.actId] : 0) || 9;
  };

  const probe = [];
  for (const s of sorted) {
    const a = mins(s.startIso);
    let i = probe.findIndex((end) => end <= a);
    if (i < 0) { i = probe.length; probe.push(0); }
    probe[i] = a + laenge(s);
  }

  const laneSlots = Array.from({ length: Math.max(1, probe.length) }, () => []);
  const frei = (slots, a, b) => slots.every(([x, y]) => b <= x || a >= y);
  const placed = [];
  // Kleine Zahl = gute Note = zuerst dran, damit sie sich die rechte Spur
  // nehmen kann, bevor eine schlechtere sie belegt.
  const byRank = [...alle].sort((x, y) =>
    rankOf(x) - rankOf(y) || mins(x.startIso) - mins(y.startIso));
  for (const s of byRank) {
    const a = mins(s.startIso);
    const b = a + laenge(s);
    let lane = -1;
    /* "Nicht heute" sucht von LINKS, alles andere von rechts. Vorher ergab
       sich das von selbst: alle Kaesten waren gleich lang, die Rangfolge
       setzte die Ausgeschlossenen zuletzt, und rechts war dann nichts mehr
       frei. Seit die Kaesten so lang sind wie ihr Konzert, stimmt das nicht
       mehr - ein kurzes ausgeschlossenes Set findet rechts eine Luecke und
       stand dann mitten zwischen dem, was zaehlt. Jetzt steht es links,
       weil es links hingehoert, und nicht, weil es sich so ergibt. */
    if (s.skipped) {
      for (let i = 0; i < laneSlots.length; i++) {
        if (frei(laneSlots[i], a, b)) { lane = i; break; }
      }
    } else {
      for (let i = laneSlots.length - 1; i >= 0; i--) {
        if (frei(laneSlots[i], a, b)) { lane = i; break; }
      }
    }
    if (lane < 0) {
      laneSlots.unshift([]);
      for (const p of placed) p.lane++;
      lane = 0;
    }
    laneSlots[lane].push([a, b]);
    placed.push({ s, a, lane, dauer: b - a });
  }

  /* Was das NICHT leistet: eine perfekte Ordnung. Ein Kasten haelt seine
     Spalte ueber seine ganze Laenge, also kann ein spaeter beginnender,
     besserer Act die rechte Spalte schon belegt vorfinden - und das laesst
     sich nicht durch Tauschen heilen, weil dazwischen ein dritter Kasten
     haengt. Am echten Programm gemessen: 2 von 97 gleichzeitigen Paaren
     stehen verkehrt herum, und es kostet hoechstens eine Spalte mehr als
     die optimale Packung (13 statt 12 am dichtesten Abend). Wonach man
     wirklich schaut, stimmt aber: an allen 30 gemessenen Zeitpunkten stand
     ganz rechts das Beste, was gerade lief. */
  const lanes = Math.max(1, laneSlots.length);

  // Stundenlinien, am Stundenanfang ausgerichtet.
  let marks = '';
  for (let m = Math.ceil(t0 / 60) * 60; m <= t1; m += 60) {
    marks += `<div class="tl-hour" data-top="${(m - t0) * TL_PX_PER_MIN}">
      <span>${window.RBFPlan.clockInSourceZone(sorted[0].startIso, m - t0)}</span>
      </div>`;
  }
  /* Roter Strich fuer JETZT - aber nur, wenn "jetzt" ueberhaupt in dieser
     Leiste liegt. Wer am Dienstag den Samstag plant, braucht keinen Strich
     am oberen Rand, der so tut, als liefe schon etwas. Gerechnet wird in
     Epochenminuten, damit keine Zeitzone dazwischenkommt. */
  tlT0 = t0; tlT1 = t1;
  /* Der Strich fuer JETZT steht immer da, auch wenn "jetzt" ausserhalb
     dieses Abends liegt - dann klebt er an der Kante, die naeher dran ist,
     und traegt dieselbe Uhrzeit vom Telefon. So ist er ein Anker, keine
     Behauptung: die Zeit stimmt in jedem Fall, die Lage sagt "davor" oder
     "danach". */
  const nowMin = Math.round(Date.now() / 60000);
  const drin = nowMin >= t0 && nowMin <= t1;
  const nowMark = `<div class="tl-now${drin ? '' : ' off'}" data-top="${
    Math.min(Math.max(nowMin - t0, 0), t1 - t0) * TL_PX_PER_MIN}"
    title="${drin ? 'Jetzt' : 'Jetzt — außerhalb dieses Abends'}"><span>${
    localHHMM(new Date())}</span></div>`;

  const blocks = placed.map(({ s, a, lane, dauer }) => {
    const rb = rateBucket(rate[s.actId]);
    const no = inPlan.get(String(s.id));
    const code = venueCode[s.venueIdx] || '';
    const total = actShowCount(s.actIdx);
    /* Schraffiert, was schon abgehakt ist - waehrend des Abends die
       schnellste Auskunft darueber, wo man schon war. Gefragt wird ueber
       seenHere, also mit derselben Regel wie in der Liste: ein alter Haken
       am Act ohne benannten Termin zaehlt fuer alle seine Auftritte.

       Und wenn NICHT hier, aber anderswo: eine eigene Marke am Namen. */
    const shObj = showMap().get(String(s.id));
    const hier = shObj ? seenHere(shObj, s.actId) : seenShowAny(s.id);
    const andere = hier ? [] : seenOther(s.id, s.actId);
    return `<button type="button" class="tl-act${rb ? ' rated-' + rb : ''}${
      no ? ' in-plan' : ''}${s.skipped ? ' skipped' : ''}${
      hier ? ' is-seen' : ''}${andere.length ? ' seen-else' : ''}"
      data-tlshow="${esc(s.id)}"
      data-top="${(a - t0) * TL_PX_PER_MIN}" data-lane="${lane}"
      data-dauer="${dauer}"
      title="${esc(s.name)} — ${hhmm(s.startIso)}${
        s.endIso ? '–' + hhmm(s.endIso) + ` (${dauer} min)` : ''}${
        s.venue && s.venue.name ? ', ' + esc(s.venue.name) : ''}${
        total > 1 ? `, spielt ${total}× beim Festival` : ''}${
        andere.length ? ' — ' + esc(seenOtherTitle(andere)) : ''}${
        s.skipped ? ' — heute nicht; tippen holt ihn zurück' : ''}">
      ${no ? `<span class="tl-no">${no}</span>` : ''}
      <span class="tl-time">${hhmm(s.startIso)}${
        s.endIso ? `<small class="tl-bis">–${hhmm(s.endIso)}</small>` : ''}${
        s.skipped ? '<span class="tl-out" aria-hidden="true">✕</span>' : ''}</span>
      <span class="tl-name">${esc(s.name)}${
        total > 1 ? `<span class="multi">×${total}</span>` : ''}</span>
      <span class="tl-foot">${
        rb ? `<span class="grade grade-${rb}">${rateText(rate[s.actId])}</span>` : ''}${
        teamAvgMark(s.actId)}${
        code ? `<span class="vcode" title="${esc(s.venue ? s.venue.name : '')}"
          >${esc(code)}</span>` : ''}</span>
    </button>`;
  }).join('');

  box.innerHTML = `<p class="menu-note">Zeit läuft nach unten, Gleichzeitiges
    steht nebeneinander — <b>je weiter rechts, desto besser bewertet</b>
    (die eigene Note, sonst der Team-Schnitt). Umrandet und numeriert ist,
    was im Plan steht, mit der Laufzeit an der Verbindung. Ein Tipper öffnet
    die Griffe für diesen Auftritt.</p>
    <div class="tl-scroll"><div class="tl-canvas">
      <div class="tl-marks">${marks}${nowMark}</div>
      <svg class="tl-links" aria-hidden="true"></svg>
      <div class="tl-acts">${blocks}</div>
    </div></div>`;

  /* Die Masse kommen ueber das Objektmodell, NICHT als style="…" im Markup:
     style-src 'self' verwirft Inline-Stile, und zwar lautlos - die Leinwand
     waere 0 Pixel hoch und alle Bloecke laegen aufeinander. Genau so ist es
     beim ersten Versuch passiert. Ueber element.style greift die Regel
     nicht, das ist kein Inline-Stil im Sinne der CSP. */
  const canvas = box.querySelector('.tl-canvas');
  const lane = tlLane();
  const height = (t1 - t0) * TL_PX_PER_MIN + 16;
  const width = lanes * lane + TL_GUTTER;
  canvas.style.height = `${height}px`;
  canvas.style.width = `${width}px`;
  for (const m of box.querySelectorAll('.tl-hour, .tl-now')) {
    m.style.top = `${m.dataset.top}px`;
  }
  const blockW = lane - 6;
  /* Jeder Kasten so hoch, wie sein Konzert dauert. Kurze Sets werden dabei
     eng: 15 Minuten sind 15 * 1.9 = 28 Pixel, und darin steht keine Zeile
     mehr lesbar. Solche Kaesten bekommen deshalb eine knappe Fassung
     (.kurz), die die Schrift verkleinert und die Endzeit weglaesst - die
     Lage am Raster sagt sie ohnehin. Groesser als die eigene Dauer darf
     kein Kasten werden, sonst ueberdeckt er den naechsten in derselben
     Spur. */
  for (const b of box.querySelectorAll('.tl-act')) {
    const h = Math.max(18, (+b.dataset.dauer || set) * TL_PX_PER_MIN - 3);
    b.style.top = `${b.dataset.top}px`;
    b.style.left = `${+b.dataset.lane * lane}px`;
    b.style.height = `${h}px`;
    b.style.width = `${blockW}px`;
    b.classList.toggle('kurz', h < 52);
    b.classList.toggle('winzig', h < 34);
  }

  /* Weil das Beste rechts steht, sind zu ruhigen Stunden die linken Spalten
     leer - dort laufen einfach nicht neun Acts gleichzeitig. Wer die Leiste
     oeffnet und links anfaengt, saehe also erst einmal ein leeres Raster.
     Deshalb steht der Blick beim Oeffnen am rechten Rand; was man danach
     selbst verschiebt, ueberlebt jeden Neuaufbau. */
  const sc = box.querySelector('.tl-scroll');
  sc.addEventListener('scroll',
    () => { tlScrollLeft = sc.scrollLeft; }, { passive: true });
  tlPlaceScroll(sc);

  // Und wieder auf dieselbe Uhrzeit ausrichten (siehe oben). Nach dem
  // Setzen der Leinwandhoehe, sonst ist das Dokument noch zu kurz dafuer.
  if (vorher) {
    const oben = sc.getBoundingClientRect().top + scrollY;
    const ziel = oben + (vorher.minute - t0) * TL_PX_PER_MIN;
    if (Math.abs(ziel - scrollY) > 1) scrollTo({ top: Math.max(0, ziel), behavior: 'instant' });
  }

  /* Die Verbindung von Station zu Station mit der Laufzeit daran. Als SVG,
     weil eine schraege duenne Linie mit gedrehten Kaesten nur haesslich
     wird - und weil x1/y1/x2/y2 Praesentationsattribute sind, keine Stile:
     die CSP laesst sie durch. */
  const svg = box.querySelector('.tl-links');
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  const pos = new Map(placed.map(({ s, a, lane: spur, dauer }) =>
    [String(s.id), { x: TL_GUTTER + spur * lane + blockW / 2,
                     y: (a - t0) * TL_PX_PER_MIN,
                     h: Math.max(18, dauer * TL_PX_PER_MIN - 3) }]));
  const NS = 'http://www.w3.org/2000/svg';
  const stops = plan ? plan.stops : [];
  for (let i = 1; i < stops.length; i++) {
    const from = pos.get(String(stops[i - 1].id));
    const to = pos.get(String(stops[i].id));
    if (!from || !to) continue;
    const y1 = from.y + from.h;
    const line = document.createElementNS(NS, 'line');
    line.setAttribute('class', 'tl-link');
    line.setAttribute('x1', String(from.x)); line.setAttribute('y1', String(y1));
    line.setAttribute('x2', String(to.x));   line.setAttribute('y2', String(to.y));
    svg.appendChild(line);
    const label = document.createElementNS(NS, 'text');
    label.setAttribute('class', 'tl-link-label');
    label.setAttribute('x', String((from.x + to.x) / 2));
    label.setAttribute('y', String((y1 + to.y) / 2));
    label.setAttribute('text-anchor', 'middle');
    label.setAttribute('dominant-baseline', 'middle');
    label.textContent = `${stops[i].walkFromPrev} min`;
    svg.appendChild(label);
  }
}

/* Der rote Strich muss weiterwandern, auch wenn niemand etwas antippt -
   sonst steht er nach einer Stunde Konzert eine Stunde falsch. Ein Neuaufbau
   der ganzen Leiste dafuer waere Verschwendung; es reicht, ihn zu schieben.
   Laeuft nur, solange die Leiste ueberhaupt sichtbar ist. */
let tlT0 = null;
let tlT1 = null;
setInterval(() => {
  // Die Uhrzeit am "Jetzt"-Knopf muss mitlaufen - ein Knopf, der "Jetzt"
  // sagt und eine alte Zeit zeigt, ist eine kleine Luege.
  const nun = $('#btn-now small');
  if (nun) nun.textContent = localHHMM(new Date());
  const box = $('#plan-time');
  if (!box || box.hidden || tlT0 == null) return;
  const line = box.querySelector('.tl-now');
  if (!line) return;
  const jetzt = Math.round(Date.now() / 60000);
  const drin = jetzt >= tlT0 && jetzt <= tlT1;
  line.classList.toggle('off', !drin);
  line.style.top = `${Math.min(Math.max(jetzt - tlT0, 0), tlT1 - tlT0)
    * TL_PX_PER_MIN}px`;
  const lab = line.querySelector('span');
  if (lab) lab.textContent = localHHMM(new Date());
}, 60000);

/* Der Team-Schnitt am Block der Zeitleiste.

   Derselbe Schutz wie ueberall sonst: solange man selbst nicht bewertet hat
   (und nichts bewusst aufgedeckt hat), steht dort ein "?" statt der Zahl.
   Der Sinn der Verdeckung ist ja, dass die fremde Einschaetzung die eigene
   nicht einfaerbt, bevor sie entsteht - eine Zeitleiste, die den Schnitt
   trotzdem hinschreibt, waere ein Hintertuerchen in genau diese Falle.
   Bewertet man im Auftrittsmenue, deckt sich der Schnitt sofort auf: der
   Plan wird danach ohnehin neu gezeichnet. */
function teamAvgMark(id) {
  if (!teamHasOpinion(id)) return '';
  if (!teamOpinionShown(id)) {
    return `<span class="grade grade-p team-hidden"
      title="Das Team hat schon bewertet — sichtbar, sobald du selbst bewertest"
      >?</span>`;
  }
  const t = teamAvg(id);
  if (!t) {
    return pFav(id)
      ? `<span class="heart-p" title="${esc(partnerName())}: Favorit">♥</span>` : '';
  }
  return `<span class="grade grade-p grade-p-${rateBucket(t.avg)}"
    title="Team-Durchschnitt ${rateText(t.avg)} aus ${t.n} ${
      t.n === 1 ? 'Stimme' : 'Stimmen'}${
      rateBucket(rate[id]) > 0 ? ' (deine mitgezählt)' : ''}"
    >Ø${rateText(t.avg)}</span>`;
}

/* Ein verstecktes Element hat keine Breite - scrollWidth waere 0 und der
   Sprung an den rechten Rand ginge ins Leere. Deshalb wird er erst gesetzt,
   wenn die Leiste wirklich sichtbar ist. */
let tlScrollLeft = null;
function tlPlaceScroll(sc) {
  if (!sc || sc.offsetParent === null) return;
  sc.scrollLeft = tlScrollLeft == null ? sc.scrollWidth : tlScrollLeft;
}

function showTimeline(on) {
  const btn = $('#plan-timeline');
  if (btn) btn.setAttribute('aria-pressed', String(on));
  el.planBody.hidden = on;
  $('#plan-time').hidden = !on;
  // Jedes Oeffnen faengt rechts an, beim Besten.
  if (on) { tlScrollLeft = null; tlPlaceScroll($('#plan-time .tl-scroll')); }
}

/* ---------- Die Griffe zu einem Auftritt ----------

   Aus der Zeitleiste geht bewusst NICHT die Detailkarte auf. Die ist zum
   Stoebern gemacht - Bild, Biografie, Team, alle Termine. Wer mitten im
   Abend auf einen Kasten tippt, will vier Dinge: kurz reinhoeren, abhaken,
   benoten und sagen, ob das in den Plan soll.

   Die Auswahl "Im Abendplan" haengt am AUFTRITT, nicht am Act: wer zweimal
   spielt, hat zwei Termine, und genau die Wahl zwischen ihnen ist der Punkt.
   Daraus entsteht die eigene Reihenfolge - der Plan ordnet nach Uhrzeit,
   aber WAS drinsteht, bestimmt hier die Hand. */
let tlShow = null;                 // die Kennung des offenen Auftritts

function openTlMenu(showId) {
  const sh = showMap().get(String(showId));
  if (!sh) return;
  tlShow = String(showId);
  renderTlMenu();
  if (!el.tlmenu.open) { el.tlmenu.showModal(); syncDialogCount(); }
}

function renderTlMenu() {
  const sh = tlShow && showMap().get(tlShow);
  if (!sh) return;
  const act = S.data.acts[sh.a];
  const v = sh.v != null ? S.data.venues[sh.v] : null;
  const total = actShowCount(sh.a);
  const emb = spotifyEmbed(act.sp);
  const pinned = planPin.has(tlShow);
  const skipped = planSkip.has(tlShow);

  el.tlmenu.dataset.ai = sh.a;          // der gemeinsame data-r-Zuhoerer liest das
  el.tlmenu.dataset.show = tlShow;
  $('#tl-name').textContent = act.n;
  // Der Team-Schnitt gehoert auch hierhin: das ist der Ort, an dem man
  // entscheidet - und wer hier bewertet, deckt ihn im selben Griff auf.
  const teamMark = teamAvgMark(act.id);
  // Denselben Act schon gesehen, nur zu einer anderen Zeit? Das gehoert in
  // die Zeile, in der man entscheidet.
  const sonst = seenHere(sh, act.id) ? [] : seenOther(tlShow, act.id);
  $('#tl-when').innerHTML = esc([
    dayLabel(sh) + (sh.tbd ? ', Zeit offen' : ' ' + timeSpan(sh)),
    lenText(sh),
    v ? `${venueCode[sh.v] || ''} ${v.n}`.trim() : 'Spielort offen',
    total > 1 ? `spielt ${total}× beim Festival` : '',
  ].filter(Boolean).join(' · ')) + (teamMark ? ' · Team ' + teamMark : '')
    + (sonst.length
       ? ` · <span class="seen-o-text">${esc(seenOtherTitle(sonst))}</span>`
       : '');

  $('#tl-top').innerHTML = `
    ${emb ? `<button type="button" class="chip" data-tlplay="${esc(emb)}"
        >▶ Anspielen</button>`
      : `<a class="chip" href="${esc(spotifySearch(act.n))}" target="_blank"
        rel="noopener noreferrer">Bei Spotify suchen</a>`}
    <button type="button" class="chip" id="tl-seen"
      aria-pressed="${seenShow.has(tlShow)}"
      title="${seenShow.has(tlShow) ? 'Diesen Auftritt hast du abgehakt'
        : 'Diesen Auftritt noch nicht abgehakt'}${
        pSeenShow(tlShow) ? ` — ${esc(partnerName())} war da` : ''}"
      >✓ Gesehen</button>
    <button type="button" class="chip" id="tl-fav"
      aria-pressed="${fav.has(act.id)}"><span class="heart"
      aria-hidden="true">♥</span> Favorit</button>
    <button type="button" class="chip chip-ghost" id="tl-detail"
      >Künstlerkarte →</button>`;

  /* Dieselbe Skala wie ueberall - was man nach dem Zuschauen vergibt, ist
     dieselbe Note wie die davor. Zwei Skalen nebeneinander waeren nur
     Buchhaltung. */
  $('#tl-rate').innerHTML = RATES.map(([k, label]) =>
    `<button data-r="${k}" class="${Number.isInteger(k) ? '' : 'is-half'}"
      aria-pressed="${+rate[act.id] === k}"
      aria-label="${rateText(k)} - ${label}"><b>${rateText(k)}</b><small
      >${esc(label)}</small></button>`).join('');

  const mode = pinned ? 'fest' : skipped ? 'raus' : 'auto';
  $('#tl-plan').innerHTML = [
    ['fest', '📌 Muss rein'],
    ['auto', 'Wenn es passt'],
    ['raus', '✕ Nicht heute'],
  ].map(([k, label]) => `<button type="button" data-tlplan="${k}"
      aria-pressed="${mode === k}">${label}</button>`).join('');
  $('#tl-plan-note').textContent = {
    fest: 'Dieser Termin steht fest. Der Abend wird darum herum gerechnet.',
    auto: 'Die Rechnung entscheidet — nach Note, Fußweg und Überschneidung.',
    raus: 'Bleibt heute draußen. Ein anderer Termin desselben Acts darf rein.',
  }[mode];

  /* Die anderen Termine desselben Acts - mit Spielort, und zwar zum
     Anspringen. "Spielt 2×" allein nuetzt nichts, wenn man dann sucht, wo
     der zweite Termin steckt; und oft ist genau der die bessere Wahl, weil
     er woanders oder zu einer freieren Stunde liegt. */
  const others = S.data.shows
    .filter((s) => s.a === sh.a && String(s.id) !== tlShow)
    .sort((a, b) => String(a.t || '').localeCompare(String(b.t || '')));
  const box = $('#tl-more');
  box.hidden = !others.length;
  box.innerHTML = !others.length ? '' : `<h4 class="tl-h">Spielt außerdem</h4>
    <div class="tl-alts">${others.map((o) => {
      const ov = o.v != null ? S.data.venues[o.v] : null;
      const hin = seenShowAny(o.id);
      return `<button type="button" class="tl-alt" data-tljump="${esc(o.id)}"
        title="Zu diesem Auftritt springen">
        <span class="tl-alt-when">${esc(dayLabel(o))}${
          o.tbd ? ', Zeit offen' : ' ' + hhmm(o.t)}</span>
        <span class="tl-alt-where">${ov
          ? `<b>${esc(venueCode[o.v] || '')}</b> ${esc(ov.n)}`
          : 'Spielort offen'}</span>
        ${hin ? '<span class="tl-alt-seen" title="Diesen Auftritt habt ihr gesehen">✓</span>' : ''}
        <span class="tl-alt-go" aria-hidden="true">→</span>
      </button>`;
    }).join('')}</div>`;
}

/* Zum anderen Auftritt desselben Acts springen. Liegt er an einem anderen
   Abend, muss auch die Zeitleiste dahinter mitgehen - sonst stuende der
   Dialog vor einem Abend, zu dem er nicht gehoert. */
function tlJump(sid) {
  const ziel = showMap().get(String(sid));
  if (!ziel) return;
  if ((ziel.d || null) !== S.day) {
    S.day = ziel.d || null;
    renderDays();
    render();
  }
  // Der Blick in der Leiste soll bei dem neuen Auftritt landen, nicht dort
  // stehenbleiben, wo der alte war. Steht der Auftritt gar nicht in der
  // Leiste (zu schlecht bewertet fuer die Vorauswahl), bleibt der Blick, wo
  // er ist - der Dialog zeigt ja alles Noetige.
  const blk = $(`#plan-time .tl-act[data-tlshow="${CSS.escape(String(sid))}"]`);
  if (blk) {
    blk.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    // NACH scrollIntoView: das verschiebt die Leiste sonst selbst noch.
    const sc = $('#plan-time .tl-scroll');
    if (sc) {
      sc.scrollLeft = Math.max(0, blk.offsetLeft - (sc.clientWidth - blk.offsetWidth) / 2);
      tlScrollLeft = sc.scrollLeft;
    }
  }
  openTlMenu(String(sid));
}

function setTlPlan(mode) {
  if (!tlShow) return;
  planPin.delete(tlShow); planSkip.delete(tlShow);
  if (mode === 'fest') planPin.add(tlShow);
  if (mode === 'raus') planSkip.add(tlShow);
  savePlanChoice();
  renderPlan();
  renderTlMenu();
}

el.tlmenu.addEventListener('click', (e) => {
  const sh = tlShow && showMap().get(tlShow);
  if (!sh) return;
  const act = S.data.acts[sh.a];
  const play = e.target.closest('[data-tlplay]');
  if (play) {
    // Der Player sitzt unten am Bildschirm - hinter dem Dialog waere er
    // nicht zu bedienen, also macht der Griff den Dialog zu. Beim
    // Schliessen der Leiste geht es hierher zurueck.
    tlReturn = tlShow;
    el.tlmenu.close();
    openPlayer(play.dataset.tlplay, act.n, act.id, sh.a);
    return;
  }
  /* Der Weg zur ausfuehrlichen Karte. Die Griffe hier sind fuers Entscheiden
     gemacht - Bild, Biografie, Team und alle Termine stehen weiter drueben,
     und manchmal will man genau die sehen. Zwei modale Dialoge
     uebereinander waeren eine Ebene zu viel zum Zurueckgehen, also macht
     dieser Griff seinen eigenen zu. */
  if (e.target.closest('#tl-detail')) {
    tlReturn = tlShow;
    el.tlmenu.close();
    openDetail(sh.a);
    return;
  }
  if (e.target.closest('#tl-seen')) {
    // Abgehakt wird DIESER Auftritt. Wer denselben Act zweimal sieht, hakt
    // zweimal ab - und genau daraus entsteht spaeter das "2×".
    const jetzt = toggleSeenShow(tlShow, act.id);
    scheduleSync(); refreshAct(sh.a); renderPlan(); renderTlMenu();
    if (jetzt) openQuick(sh.a, true);
    return;
  }
  const jump = e.target.closest('[data-tljump]');
  if (jump) { tlJump(jump.dataset.tljump); return; }
  if (e.target.closest('#tl-fav')) {
    fav.has(act.id) ? fav.delete(act.id) : fav.add(act.id);
    saveFav(); scheduleSync(); refreshAct(sh.a); renderPlan(); renderTlMenu();
    return;
  }
  const planBtn = e.target.closest('[data-tlplan]');
  if (planBtn) { setTlPlan(planBtn.dataset.tlplan); return; }
});

/* ---------- Der Rueckweg in die Griffe ----------

   Von den Griffen fuehren zwei Abstecher weg: die ausfuehrliche
   Kuenstlerkarte und die Anspielleiste. Beide machen die Griffe zu - zwei
   modale Dialoge uebereinander waeren eine Ebene zu viel, und die Leiste
   sitzt unten am Bildschirm, hinter einem Dialog waere sie nicht zu
   bedienen.

   Wer von dort zurueckkommt, will aber nicht draussen in der Zeitleiste
   stehen, sondern wieder bei dem Auftritt, bei dem er war. Also merken,
   wohin zurueck - und nur dann zurueck, wenn man ueberhaupt noch in der
   Zeitleiste ist. Wer von der Kuenstlerkarte aus auf die Karte springt,
   soll dort bleiben. */
let tlReturn = null;

function tlComeBack() {
  const ziel = tlReturn;
  tlReturn = null;
  if (!ziel || !S.planOn || S.mapOn || S.newsOn || $('#plan-time').hidden) return;
  if (el.detail.open || !el.player.hidden) return;   // noch mitten im Abstecher
  openTlMenu(ziel);
}

el.detail.addEventListener('close', () => {
  syncDialogCount();
  // Verzoegert: schliesst der Spieler-Knopf gerade die Karte, damit die
  // Leiste aufgeht, soll nicht sofort der Dialog darueberklappen.
  setTimeout(tlComeBack, 0);
});

el.tlmenu.addEventListener('close', () => { tlShow = null; syncDialogCount(); });

function renderNews() {
  const n = changes.entries.length;
  const from = changes.generated_from
    ? new Date(changes.generated_from) : null;
  $('#news-meta').textContent = n
    ? `${changes.total || n} Änderungen seit Beginn der Beobachtung, `
      + `${changes.compared || 0} Stände verglichen. Stand `
      + (from && !isNaN(from) ? from.toLocaleString('de-DE')
                              : String(changes.generated_from))
    : 'Noch keine Änderungen bemerkt. Die App vergleicht das Programm täglich.';

  if (!n) {
    el.newsBody.innerHTML = `<p class="empty"><b>Alles unverändert.</b>
      Sobald ein Konzert verschoben, verlegt oder gestrichen wird, steht es
      hier — und an der betroffenen Zeile in der Liste.</p>`;
    return;
  }
  // Nach Tag gruppieren: "was kam heute dazu" ist die Frage.
  let html = '';
  let head = '';
  for (const e of changes.entries) {
    const when = new Date(e.at);
    const day = isNaN(when) ? e.at : when.toLocaleDateString('de-DE');
    if (day !== head) {
      head = day;
      html += `<div class="slot-head">bemerkt am ${esc(day)}</div>`;
    }
    const arrow = e.kind === 'moved'
      ? `${esc(e.from)} <b>→ ${esc(e.to)}</b>`
      : esc(e.to || e.from || '');
    html += `<div class="news-row news-${esc(e.kind)}">
      <span class="news-kind">${esc(CHANGE_KIND[e.kind] || e.kind)}</span>
      <span class="news-main"><b>${esc(e.act)}</b><br>
        <span class="news-what">${esc(e.what)}: ${arrow}</span></span>
      ${e.show && e.kind !== 'removed' ? `<button type="button" class="pill"
        data-findshow="${esc(e.show)}" title="In der Liste zeigen">→</button>` : ''}
    </div>`;
  }
  el.newsBody.innerHTML = html;
}

function showNews(on) {
  S.newsOn = on;
  if (on) { S.planOn = false; mapOffQuiet(); archiveOff(); }
  openBox(null);
  render();
  scrollTo({ top: 0, behavior: 'instant' });
}

function showPlan(on) {
  S.planOn = on;
  if (on) { S.newsOn = false; mapOffQuiet(); archiveOff(); }
  openBox(null);
  render();
  /* Der Abendplan geht mit der ZEITLEISTE auf, nicht mit der Liste. Die
     Liste sagt, was die Rechnung ausgewaehlt hat; die Leiste zeigt daneben,
     was sonst noch liefe, und genau das ist die Frage, mit der man den Plan
     oeffnet. Der Knopf "Zeitleiste" schaltet weiter hin und her.

     Nach render(), nicht davor: erst dann steht die Leiste ueberhaupt da,
     und showTimeline richtet ihren Blick aus. */
  if (on) showTimeline(true);
  scrollTo({ top: 0, behavior: 'instant' });
}

/* Route auf der Karte: Linie durch die Stationen plus numerierte Marker.
   Die Cluster bleiben aus, sonst verschwindet die Route in den Buendeln. */
let routeLayer = null;

function showRoute() {
  if (!lastPlan || !lastPlan.stops.length) { alert('Es gibt noch keinen Plan.'); return; }
  const pts = lastPlan.stops.filter((s) => s.venue && s.venue.lat != null);
  if (!pts.length) { alert('Zu den Stationen fehlen Koordinaten.'); return; }
  S.planOn = false;
  S.mapOn = true;
  $('#btn-map').setAttribute('aria-pressed', 'true');
  render();
  const m = ensureMap();
  setTimeout(() => {
    m.invalidateSize();
    if (routeLayer) m.removeLayer(routeLayer);
    routeLayer = L.layerGroup().addTo(m);
    // Die Spielort-Marker treten zurueck, solange eine Route liegt. Sonst
    // stehen 34 Kuerzel gleich stark neben den Stationen der Route.
    document.getElementById('map').classList.add('route-on');
    const latlngs = pts.map((s) => [s.venue.lat, s.venue.lng]);

    /* Mehrere Konzerte im selben Haus liegen auf derselben Koordinate - dann
       verdeckt eine Nadel die andere vollstaendig, und verdeckt war
       ausgerechnet der Start. Die Nadeln werden deshalb aufgefaechert, aber
       in BILDSCHIRM-Pixeln: ein Versatz in Koordinaten waere beim
       Hineinzoomen riesig und beim Herauszoomen unsichtbar. Der erste Versuch
       mit 12 m Abstand ergab bei diesem Zoom 6 Pixel - zu wenig.
       Die Linie behaelt die echten Koordinaten, es wird nichts verschoben,
       was auf der Karte etwas bedeutet. */
    const fanIndex = [];
    const seenAt = new Map();
    latlngs.forEach(([lat, lng], i) => {
      const key = lat.toFixed(5) + ',' + lng.toFixed(5);
      const n = seenAt.get(key) || 0;
      seenAt.set(key, n + 1);
      fanIndex[i] = n;
    });
    const fanShift = (n) => {
      if (!n) return [0, 0];
      const a = -Math.PI / 2 + n * (Math.PI / 3);      // 60 Grad je Schritt
      const r = 30;                                     // Pixel
      return [Math.round(r * Math.cos(a)), Math.round(r * Math.sin(a))];
    };

    // Leaflet will einen Farbwert, keine CSS-Variable - also den aktuellen
    // Akzent auslesen, damit die Linie in beiden Ansichten passt.
    const accent = getComputedStyle(document.documentElement)
      .getPropertyValue('--accent').trim() || '#b197fc';
    L.polyline(latlngs, { color: accent, weight: 4, opacity: .9,
                          dashArray: '1 8', lineCap: 'round' }).addTo(routeLayer);

    // Richtungspfeile in der Mitte jeder Teilstrecke: die Nummern allein
    // sagen nicht, in welche Richtung es weitergeht.
    for (let i = 0; i + 1 < latlngs.length; i++) {
      const [a, b] = [latlngs[i], latlngs[i + 1]];
      // Gleiches Haus: es gibt keine Strecke und damit keine Richtung.
      if (a[0] === b[0] && a[1] === b[1]) continue;
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      // Bildschirmwinkel: Laengengrade mit dem Kosinus der Breite stauchen,
      // sonst zeigt der Pfeil auf dieser Breite gut 30 Grad daneben.
      const k = Math.cos(a[0] * Math.PI / 180);
      const deg = Math.atan2((b[1] - a[1]) * k, b[0] - a[0]) * 180 / Math.PI;
      /* Die Drehung kommt ueber das Objektmodell, NICHT als style="…" im
         Markup. style-src 'self' verwirft Inline-Stile, und zwar lautlos:
         die Pfeile standen deshalb alle unverdreht da und zeigten nach
         rechts statt in die Laufrichtung. Dieselbe Falle wie damals bei der
         Zeitleiste - und aufgefallen ist sie erst, als eine Pruefung die
         CSP-Meldung nicht mehr wegfilterte. */
      const marker = L.marker(mid, {
        interactive: false,
        icon: L.divIcon({
          className: '', iconSize: [16, 16], iconAnchor: [8, 8],
          html: '<span class="route-arrow">➤</span>',
        }),
      }).addTo(routeLayer);
      const el = marker.getElement();
      const pfeil = el && el.querySelector('.route-arrow');
      if (pfeil) pfeil.style.transform = `rotate(${(90 - deg).toFixed(1)}deg)`;
    }

    pts.forEach((s, i) => {
      const first = i === 0;
      const last = i === pts.length - 1;
      // Start und Ziel sind beschriftet, nicht nur numeriert: die reine Zahl
      // war von der Zahl in einer Cluster-Blase nicht zu unterscheiden.
      const badge = first ? 'START' : last ? 'ZIEL' : '';
      const [fx, fy] = fanShift(fanIndex[i]);
      L.marker(latlngs[i], {
        icon: L.divIcon({
          // Der Faecher steckt im iconAnchor, nicht in der Koordinate: so
          // bleibt der Marker geografisch dort, wo das Haus steht.
          className: '', iconSize: [44, 52],
          iconAnchor: [22 - fx, 40 - fy],
          popupAnchor: [fx, fy - 40],
          // Die Beschriftung liegt AUSSERHALB der gedrehten Nadel, sonst
          // dreht sie mit und schiebt sich ueber die Zahl.
          html: `<span class="route-stop">
                   <span class="route-pin${first ? ' is-first' : ''}${
                     last && !first ? ' is-last' : ''}"
                     ><span class="route-pin-no">${i + 1}</span></span>
                   ${badge ? `<span class="route-pin-tag">${badge}</span>` : ''}
                 </span>`,
        }),
        // Rueckwaerts: die fruehere Station liegt oben, der Start ganz oben.
        // Vorher lag die spaetere obendrauf und hat den Start verdeckt.
        zIndexOffset: 1000 + (pts.length - i) + (first ? 100 : 0),
      }).addTo(routeLayer).bindPopup(
        `<div class="pop-title">${first ? 'Start: ' : last ? 'Zuletzt: ' : i + 1 + '. '}${
          esc(s.name)}</div>
         <div class="pop-meta">${hhmm(s.startIso)} · ${
           esc(venueCode[s.venueIdx] || '')} ${esc(s.venue.name)}</div>`);
    });
    m.fitBounds(latlngs, { padding: [46, 46] });
  }, 80);
}

/* Die Route wieder abraeumen - sonst bleibt sie liegen, wenn man die Karte
   fuer etwas anderes benutzt, und die Spielorte bleiben blass. */
function clearRoute() {
  if (routeLayer && map) map.removeLayer(routeLayer);
  routeLayer = null;
  const box = document.getElementById('map');
  if (box) box.classList.remove('route-on');
}

/* ---------- Detailansicht ---------- */

function openDetail(ai) {
  const act = S.data.acts[ai];
  const slots = S.data.shows.filter((s) => s.a === ai);
  const emb = spotifyEmbed(act.sp);
  const links = [
    usableLink(act.sp) && ['Spotify', act.sp],
    usableLink(act.yt) && ['YouTube', act.yt],
    usableLink(act.web) && ['Website', act.web],
    act.url && ['Festivalseite', 'https://www.reeperbahnfestival.com' + act.url],
  ].filter(Boolean);

  el.detail.innerHTML = `<div class="d-wrap">
    <div class="d-head">
      <div>
        <h2 class="d-title">${esc(act.n)}</h2>
        <div class="d-sub">${[act.c, act.g.map((i) => S.data.genres[i]).join(', ')]
          .filter(Boolean).map(esc).join(' · ')}</div>
      </div>
      <button class="icon-btn d-close" data-close aria-label="Schließen">✕</button>
    </div>

    ${partner ? `<div class="d-section" id="d-team">
      <h3>Team</h3>
      <div class="suggestion">${teamSuggestion(act.id)}</div>
    </div>` : ''}

    ${hint[act.id] ? `<div class="d-section">
      <div class="suggestion">
        <span class="hint hint-${hint[act.id].v}"></span>
        <span><b>Vorschlag: ${hint[act.id].v === 'ja' ? 'eher ja' : 'eher nein'}</b> —
        ${esc(hint[act.id].why)}. Deine Einschätzung unten überschreibt das.</span>
      </div>
    </div>` : ''}

    <div class="d-section">
      <h3>Meine Einschätzung</h3>
      <div class="rate">${RATES.map(([k, label]) =>
        `<button data-r="${k}"
          class="${Number.isInteger(k) ? '' : 'is-half'}"
          aria-pressed="${+rate[act.id] === k}"
          aria-label="${rateText(k)} - ${label}"><b>${rateText(k)}</b><small
          >${label}</small></button>`).join('')}
      </div>
      <p class="rate-note">1,5 und 2,5 liegen dazwischen. Im Filter zählen sie
      zu 1 beziehungsweise 2.</p>
    </div>

    <div class="d-section">
      <h3>Notiz <span class="tag">privat</span></h3>
      <textarea id="d-note" placeholder="Warum hin? Wer kommt mit? Konflikt mit…"
        >${esc(note[act.id] || '')}</textarea>
      <div class="saved" id="d-saved" role="status"></div>
    </div>

    <div class="d-section">
      <h3>Auftritte${seenTimes(act.id) > 1
        ? ` <span class="tag">${seenTimes(act.id)}× gesehen</span>` : ''}</h3>
      <!-- Abgehakt wird hier je AUFTRITT. Wer denselben Act zweimal sieht,
           hakt zweimal ab; daraus entsteht das "2× gesehen" oben und die
           Zeile je Konzert in der Mitschrift. -->
      <ul class="slots">${slots.map((s) => {
        const v = s.v != null ? S.data.venues[s.v] : null;
        const hin = seenShow.has(String(s.id));
        const teamHin = pSeenShow(s.id);
        return `<li>
          <time>${s.tbd ? dayLabel(s) + ', Zeit offen'
            : dayLabel(s) + ' ' + timeSpan(s)}</time>
          ${lenText(s) ? `<span class="slot-len">${lenText(s)}</span>` : ''}
          <span>${v ? esc(v.n) : 'Spielort offen'}</span>
          <span class="slot-marks">${
            /* Der Haken des Teams steht NEBEN dem eigenen, nicht in ihm.
               Vorher trug der Knopf beide - er sah dann abgehakt aus,
               liess sich aber nur fuer einen von beiden umschalten. Wer
               darauf tippte, sah nichts passieren und musste glauben, der
               Haken lasse sich nicht mehr entfernen. Umrandet statt
               gefuellt ist dieselbe Sprache wie bei Note und Favorit des
               Teams. */
            teamHin ? `<span class="slot-seen-p"
              title="Abgehakt von ${esc(partnerName())} — das kannst nur ${
                esc(partnerName())} zurücknehmen">✓</span>` : ''}
            <button class="slot-seen${hin ? ' on' : ''}"
              data-seenshow="${esc(s.id)}" aria-pressed="${hin}"
              title="${hin ? 'Von dir abgehakt — tippen nimmt es zurück'
                : 'Diesen Auftritt als gesehen abhaken'}">✓</button>
          </span>
          ${v && v.lat ? `<button data-venue="${s.v}">Karte</button>` : ''}
        </li>`;
      }).join('')}</ul>
    </div>

    <div class="d-section"><h3>Anhören</h3>
      ${emb ? `<div class="embed-wrap" id="embed-slot">
        <button class="chip" data-play="${esc(emb)}">
          ▶ 30 Sekunden anspielen</button>
        <p class="embed-note">Lädt den Spotify-Player erst auf Tippen — vorher
        wird nichts zu Spotify übertragen.</p>
      </div>` : `<div class="embed-wrap">
        <a class="chip" href="${esc(spotifySearch(act.n))}"
           target="_blank" rel="noopener noreferrer">Bei Spotify suchen</a>
        <p class="embed-note">Das Festival nennt für diesen Act keinen
        Spotify-Link — die Suche öffnet sich in Spotify. Vorher geht nichts
        dorthin.</p>
      </div>`}
      ${links.length ? `<div class="links">${links.map(([n, u]) =>
        `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${n}</a>`).join('')}
      </div>` : ''}</div>

    ${act.img ? `<div class="d-section">
      <img class="d-img" src="${esc(act.img)}" alt="${esc(act.n)}"
           decoding="async" width="900" height="600">
    </div>` : ''}

    ${act.bio ? `<div class="d-section"><h3>Über</h3>
      <p class="bio">${esc(act.bio)}</p></div>` : ''}

    <div class="d-section">
      <div class="filters">
        <button class="chip" data-fav="${act.id}" aria-pressed="${fav.has(act.id)}">
          <span class="heart">${fav.has(act.id) ? '♥' : '♡'}</span>
          ${fav.has(act.id) ? 'Favorit' : 'Als Favorit merken'}
        </button>
        <!-- Gilt dem KUENSTLER, nicht einem Konzert: "kennen wir schon".
             Einzelne Abende hakt man oben bei den Auftritten ab. -->
        <button class="chip" data-seen="${act.id}" aria-pressed="${seen.has(act.id)}"
          title="Gilt dem Künstler. Einzelne Konzerte hakst du oben bei den Auftritten ab.">
          ${seen.has(act.id) ? '✓ Gesehen' : 'Als gesehen markieren'}
        </button>
      </div>
    </div>
  </div>`;

  el.detail.dataset.act = act.id;
  el.detail.dataset.ai = ai;
  if (!el.detail.open) el.detail.showModal();
  syncDialogCount();
}

/* Notiz: verzoegert speichern, damit nicht bei jedem Tastendruck geschrieben wird. */
let noteTimer = null;
el.detail.addEventListener('input', (e) => {
  if (e.target.id !== 'd-note') return;
  const id = el.detail.dataset.act;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => {
    const text = e.target.value.trim();
    if (text) note[id] = text; else delete note[id];
    store.set('note', note);
    const saved = $('#d-saved');
    if (saved) {
      saved.textContent = 'Gespeichert';
      setTimeout(() => { if (saved) saved.textContent = ''; }, 1400);
    }
    markNote(id, !!text);
  }, 400);
});

function markNote(actId, has) {
  for (const r of el.list.querySelectorAll('.row')) {
    if (S.data.acts[+r.dataset.act].id === +actId) {
      r.querySelector('.row-name').classList.toggle('has-note', has);
    }
  }
}

/* Spotify-Künstlerlink in eine Embed-Adresse umschreiben.
   Der offizielle Embed-Player braucht keinen API-Schlüssel und spielt für
   alle 30 Sekunden an; volle Titel gibt es nur im Desktop-Browser mit
   eingeloggtem Premium-Konto - auf dem Handy hat Spotify das
   Drittanbieter-Streaming eingestellt. Die preview_url der Web-API ist fuer
   neue Anwendungen seit Ende 2024 nicht mehr verfuegbar. */
function spotifyEmbed(url) {
  const m = String(url || '').match(/spotify\.com\/(?:intl-[a-z]+\/)?(artist|track|album)\/([A-Za-z0-9]+)/);
  return m ? `https://open.spotify.com/embed/${m[1]}/${m[2]}` : null;
}

/* Bei knapp jedem zehnten Act nennt das Festival keinen Spotify-Link - auch
   wenn es den Act dort laengst gibt. Dann bleibt die Suche: sie oeffnet auf
   dem Handy die Spotify-App beim Namen. Kein Schluessel, kein Abruf im
   Voraus; es geht erst etwas dorthin, wenn man tippt. */
const spotifySearch = (name) =>
  'https://open.spotify.com/search/' + encodeURIComponent(name);

/* Die Quelle liefert gelegentlich einen Link, der nur bis zum Behaelter
   reicht: "…/artist/" ohne Kennung, "…/channel/" ohne Kanal. Der fuehrt ins
   Leere, und ein kaputter Link ist schlechter als keiner - er sieht aus wie
   ein Angebot. Ein Link, der seine Kennung in der Query traegt
   (…/playlist?list=…), bleibt natuerlich. */
const LINK_BEHAELTER = new Set(
  ['artist', 'album', 'track', 'playlist', 'channel', 'user', 'c', 'profile']);
function usableLink(url) {
  if (!url) return null;
  let u;
  try { u = new URL(url); } catch (e) { return null; }
  const seg = u.pathname.split('/').filter(Boolean);
  if (seg.length && !u.search
      && LINK_BEHAELTER.has(seg[seg.length - 1].toLowerCase())) return null;
  return url;
}

/* ---------- Ortskuerzel ----------
   Zwei Buchstaben pro Spielort, aus dem Namen abgeleitet. Auf der Karte
   liegen 34 Haeuser dicht beieinander; nackte Nadeln sind nicht
   unterscheidbar, und eine Nummer waere mit den Zahlen der Cluster und der
   Route verwechselbar. Buchstaben sind es nicht.

   Woerter wie "Club" oder "Theater" fliegen raus, weil sie in mehreren Namen
   stehen und deshalb nicht unterscheiden. */
const CODE_SKIP = new Set([
  'club', 'bar', 'hall', 'halle', 'theater', 'kirche', 'saal', 'haus',
  'restaurant', 'cafe', 'café', 'kiez', 'hamburg', 'st', 'der', 'die', 'das',
  'den', 'dem', 'und', 'im', 'am', 'an', 'in', 'zur', 'zum', 'auf', 'the',
  'of', 'bei', 'beim', 'von', 'vor', 'kleine', 'grosse', 'große', 'neue',
]);

function venueCodes(venues) {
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

/* ---------- Karte (Wunsch 3 und 7) ---------- */

/* Wie "HH:MM" jetzt aussieht, in der Zeitzone des Geraets - fuer die
   Anzeige, nicht fuer den Vergleich mit den Daten. Die Daten selbst werden
   wie ueberall im Code als naiver String gelesen (hhmm(), todayISO()),
   nicht ueber Date-Arithmetik, damit keine Zeitzonen-Verschiebung
   dazwischenfunkt. */
const localHHMM = (d) => String(d.getHours()).padStart(2, '0')
  + ':' + String(d.getMinutes()).padStart(2, '0');
const minutesOfDay = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

/* Es gibt keine echten Enduhrzeiten in den Daten - derselbe Notbehelf wie im
   Abendplan (Standard dort: 40 Minuten). */
const MAP_SHOW_LEN_MIN = 40;

/* Ein FESTIVALTAG endet nicht um Mitternacht. In den Daten steht das schon
   richtig: sh.d ist der Festivaltag, sh.t das echte Datum - der Auftritt um
   00:15 "am 16." traegt in t den 17. Damit die Nacht chronologisch HINTER
   den Abend rutscht (und nicht an den Anfang des Tages), wird in
   Festivalminuten gerechnet: alles vor 6 Uhr morgens zaehlt als
   Vortagsabend plus 24 Stunden. 6 Uhr, weil zwischen 1 und 12 Uhr im
   Programm ohnehin nichts liegt. */
const MAP_NIGHT_END_MIN = 6 * 60;
const festMin = (t) => {
  const m = minutesOfDay(t);
  return m < MAP_NIGHT_END_MIN ? m + 24 * 60 : m;
};
const hhmmOfFest = (min) => {
  const m = ((min % (24 * 60)) + 24 * 60) % (24 * 60);
  return String(Math.floor(m / 60)).padStart(2, '0') + ':'
    + String(m % 60).padStart(2, '0');
};

/* Welcher Festivaltag fuer die Kartenfarben gilt: der gewaehlte Tag, sonst -
   bei "Alle Tage" - der gerade laufende. Um 00:30 laeuft noch der Abend von
   gestern, deshalb der Rueckgriff auf den Vortag. Ausserhalb des Festivals
   der erste Tag, damit sich die Funktion auch vorher durchspielen laesst. */
function mapEvalDay() {
  if (S.day) return S.day;
  const now = new Date();
  const ref = new Date(now.getTime()
    - (now.getHours() * 60 + now.getMinutes() < MAP_NIGHT_END_MIN ? 24 * 3600 * 1000 : 0));
  const running = ref.toISOString().slice(0, 10);
  if (S.data.days.includes(running)) return running;
  return S.data.days[0] || null;
}
const mapEvalMin = () => (S.mapLive || !Number.isFinite(S.mapMin))
  ? festMin(localHHMM(new Date())) : S.mapMin;

/* Von wann bis wann an einem Festivaltag ueberhaupt gespielt wird - die
   Spanne des Faders. */
function mapDayRange(day) {
  let lo = null, hi = null;
  for (const sh of S.data.shows) {
    if (sh.tbd || !sh.t || sh.d !== day) continue;
    const m = festMin(hhmm(sh.t));
    if (lo === null || m < lo) lo = m;
    if (hi === null || m > hi) hi = m;
  }
  if (lo === null) return null;
  return { lo, hi: hi + MAP_SHOW_LEN_MIN };
}

/* Fuer jeden Spielort zu einem Zeitpunkt: was dort laeuft, die beste eigene
   Note darunter (kleinste Zahl gewinnt - die Karte soll zeigen, wo es sich
   lohnt, nicht wo gerade das Schlimmste laeuft) und ob ein Favorit dabei
   ist. Acts ohne eigene Note zaehlen als "laeuft, aber unbewertet". */
function venueRatingAt(day, min) {
  const info = new Map();
  if (!day || !Number.isFinite(min)) return info;
  for (const sh of S.data.shows) {
    if (sh.v == null || sh.tbd || sh.d !== day) continue;
    const start = festMin(hhmm(sh.t));
    if (min < start || min >= start + MAP_SHOW_LEN_MIN) continue;
    const act = S.data.acts[sh.a];
    const cur = info.get(sh.v) || { bucket: 0, fav: false, acts: [] };
    const b = rateBucket(rate[act.id]);
    if (b && (!cur.bucket || b < cur.bucket)) cur.bucket = b;
    if (fav.has(act.id)) cur.fav = true;
    cur.acts.push({ ai: sh.a, name: act.n, r: rate[act.id], fav: fav.has(act.id), start });
    info.set(sh.v, cur);
  }
  for (const cur of info.values()) cur.acts.sort((a, b) => a.start - b.start);
  return info;
}

/* Was der letzte applyMapColors() ausgerechnet hat. Die Cluster-Symbole
   entstehen in einem Rueckruf von Leaflet, der keine Argumente von uns
   bekommt - deshalb liegt das Ergebnis hier. */
let mapInfo = new Map();

const MAP_STATE_CLASS = (cur) => !cur ? 'off' : cur.bucket ? 'r' + cur.bucket : 'unrated';

/* Marker nach der aktuellen Kartenzeit einfaerben - oder, wenn die Funktion
   aus ist, auf die neutrale Grundfarbe zurueck. Setzt nur setIcon() auf
   bestehende Marker, baut die Karte nicht neu auf. */
function applyMapColors() {
  const on = S.mapOn;
  const day = on ? mapEvalDay() : null;
  const min = on ? mapEvalMin() : null;
  mapInfo = on ? venueRatingAt(day, min) : new Map();

  // Kopfzeile und Fader zuerst, unabhaengig von den Markern: beim ersten
  // Oeffnen gibt es die Karte noch nicht, aber sizeMap() muss die Hoehe der
  // Faderleiste schon kennen.
  let live = 0, unrated = 0, favs = 0;
  for (const cur of mapInfo.values()) {
    if (cur.bucket) live++; else unrated++;
    if (cur.fav) favs++;
  }
  const placed = S.data.venues.filter((v) => v && v.lat != null).length;
  // Tag und Uhrzeit stehen unten an der Faderleiste - hier nur die Zahlen,
  // sonst schiebt die Wiederholung das Wesentliche aus der Zeile heraus.
  const legend = $('#maptime-legend');
  if (legend) {
    legend.textContent = (!on || !day) ? ''
      : `${live} bewertet${favs ? `, ${favs}× Favorit` : ''} · `
        + `${unrated} unbewertet · ${Math.max(0, placed - mapInfo.size)} nichts los`;
  }
  renderMapFader(day, min);

  if (!map) return;
  const codes = venueCode.length ? venueCode : venueCodes(S.data.venues);
  S.data.venues.forEach((v, i) => {
    const m = markers[i];
    if (!m || v.lat == null) return;
    const cur = on ? mapInfo.get(i) : null;
    const cls = 'venue-code' + (on ? ' venue-code-' + MAP_STATE_CLASS(cur) : '');
    const heart = cur && cur.fav ? '<i class="venue-fav" aria-hidden="true">♥</i>' : '';
    m.setIcon(L.divIcon({
      className: '', iconSize: [30, 30], iconAnchor: [15, 15], popupAnchor: [0, -14],
      html: `<span class="${cls}" title="${esc(v.n)}">${esc(codes[i])}${heart}</span>`,
    }));
  });
  // Die Buendel tragen die Farbe ihres besten Kindes - sonst sieht man bei
  // dicht liegenden Haeusern nur einen neutralen Kreis und muesste erst
  // hineinzoomen, um zu erkennen, ob sich das lohnt.
  if (cluster && cluster.refreshClusters) cluster.refreshClusters();
  // Ein offenes Popup zeigt sonst die Besetzung von vorhin, waehrend die
  // Farben ringsum schon der neuen Uhrzeit folgen.
  if (on && popupVenue != null && popupRef && popupRef.isOpen()) {
    popupRef.setContent(venuePopup(popupVenue));
  }
}

/* Symbol fuer ein Buendel: Anzahl wie gehabt, Farbe nach dem besten Kind. */
function clusterIcon(c) {
  const kids = c.getAllChildMarkers();
  let best = null, fav = false, playing = false;
  for (const k of kids) {
    const cur = mapInfo.get(k.venueIndex);
    if (!cur) continue;
    playing = true;
    if (cur.fav) fav = true;
    if (cur.bucket && (best === null || cur.bucket < best)) best = cur.bucket;
  }
  const size = kids.length < 10 ? 'small' : kids.length < 100 ? 'medium' : 'large';
  const state = !S.mapOn ? '' : ' mc-' + (best ? 'r' + best : playing ? 'unrated' : 'off');
  return L.divIcon({
    html: `<div><span>${kids.length}</span>${
      S.mapOn && fav ? '<i class="venue-fav" aria-hidden="true">♥</i>' : ''}</div>`,
    className: 'marker-cluster marker-cluster-' + size + state,
    iconSize: L.point(40, 40),
  });
}

let mapLiveTimer = null;
function stopMapLive() { clearInterval(mapLiveTimer); mapLiveTimer = null; }
function startMapLive() {
  stopMapLive();
  // Alle 30 s reicht: die Minute allein wandert nicht schneller, und ein
  // Auftritt beginnt nie sekundengenau.
  mapLiveTimer = setInterval(() => { if (S.mapOn) applyMapColors(); }, 30000);
}

/* Beim Ziehen am Fader feuert input() im Dutzend. Einfaerben ist billig
   (35 Marker), refreshClusters() nicht - also hoechstens einmal pro Bild. */
let colorPending = false;
function scheduleMapColors() {
  if (colorPending) return;
  colorPending = true;
  requestAnimationFrame(() => { colorPending = false; applyMapColors(); });
}

/* Der Fader unten: eine Fahrt durch den ganzen Festivalabend. Grenzen kommen
   aus dem Programm des Tages, nicht aus der Uhr - ein Tag, an dem erst um
   19 Uhr etwas losgeht, verschenkt sonst die halbe Strecke. */
function renderMapFader(day, min) {
  const bar = $('#mapbar');
  if (!bar) return;
  bar.hidden = !S.mapOn;
  if (!S.mapOn) return;
  const fader = $('#mapfader');
  const range = day ? mapDayRange(day) : null;
  if (!range) {
    fader.disabled = true;
    $('#mapbar-time').textContent = '—';
    $('#mapbar-day').textContent = day ? dayLabel(day) : 'kein Programm';
    return;
  }
  fader.disabled = false;
  fader.min = String(range.lo);
  fader.max = String(range.hi);
  fader.step = '5';
  const shown = Math.min(range.hi, Math.max(range.lo, Number.isFinite(min) ? min : range.lo));
  if (document.activeElement !== fader) fader.value = String(shown);
  fader.setAttribute('aria-valuetext', hhmmOfFest(shown) + ' Uhr');
  $('#mapbar-time').textContent = hhmmOfFest(shown);
  $('#mapbar-day').textContent = dayLabel(day);
}

/* Zeigt die Kopfzeile ueber der Karte: entweder die normalen Filter (Liste)
   oder die Zeitwahl fuer die Kartenfarben - beide gleichzeitig ergaeben
   keinen Sinn, die Filter wirken sich auf die Karte ohnehin nicht aus. */
function renderMapTime() {
  const box = $('#maptime');
  if (!box) return;
  box.hidden = !S.mapOn;
  el.filters.hidden = S.mapOn;
  if (!S.mapOn) { const bar = $('#mapbar'); if (bar) bar.hidden = true; return; }
  $('#maptime-now').setAttribute('aria-pressed', String(S.mapLive));
  const t = $('#maptime-time');
  const min = mapEvalMin();
  if (document.activeElement !== t && Number.isFinite(min)) t.value = hhmmOfFest(min);
  applyMapColors();
}

/* Die Uhrzeit von Hand setzen - aus dem Zeitfeld oben oder vom Fader. */
function setMapMin(min) {
  S.mapLive = false;
  stopMapLive();
  S.mapMin = min;
  $('#maptime-now').setAttribute('aria-pressed', 'false');
  const t = $('#maptime-time');
  if (document.activeElement !== t) t.value = hhmmOfFest(min);
  scheduleMapColors();
}

/* Was an einem Spielort an diesem Festivaltag laeuft: gerade, und was als
   Naechstes kommt. Eigener Durchlauf statt Rueckgriff auf mapInfo - der
   laeuft nur bei einem Klick und darf nicht von einem Zwischenspeicher
   abhaengen, der vielleicht aelter ist als die Uhrzeit im Fader. */
function venueAgenda(i, day, min) {
  const now = [], later = [];
  if (!day || !Number.isFinite(min)) return { now, next: null };
  for (const sh of S.data.shows) {
    if (sh.v !== i || sh.tbd || sh.d !== day) continue;
    const act = S.data.acts[sh.a];
    const entry = { ai: sh.a, id: act.id, name: act.n, start: festMin(hhmm(sh.t)) };
    if (min >= entry.start && min < entry.start + MAP_SHOW_LEN_MIN) now.push(entry);
    else if (entry.start > min) later.push(entry);
  }
  now.sort((a, b) => a.start - b.start);
  later.sort((a, b) => a.start - b.start);
  return { now, next: later[0] || null };
}

function popActRow(a) {
  const rb = rateBucket(rate[a.id]);
  return `<button class="pop-act" data-popact="${a.ai}">
    <span class="pop-act-time">${hhmmOfFest(a.start)}</span>
    <span class="pop-act-name">${esc(a.name)}</span>
    ${rb ? `<span class="grade grade-${rb}${Number.isInteger(+rate[a.id]) ? '' : ' grade-half'}"
        >${rateText(rate[a.id])}</span>` : ''}
    ${fav.has(a.id) ? '<span class="pop-act-fav" aria-hidden="true">♥</span>' : ''}
  </button>`;
}

/* Das Popup entsteht bei jedem Oeffnen neu, weil "wer spielt hier" von der
   gewaehlten Uhrzeit abhaengt. */
function venuePopup(i) {
  const v = S.data.venues[i];
  if (!v) return '';
  const codes = venueCode.length ? venueCode : venueCodes(S.data.venues);
  const bits = [
    v.addr && esc(v.addr),
    v.cap && `Kapazität ${v.cap}`,
    v.acc && v.acc.length && esc(v.acc.join(', ')),
    v.inherited && v.parent && `Koordinaten von ${esc(v.parent)}`,
  ].filter(Boolean);

  let nowBlock = '';
  if (S.mapOn) {
    const day = mapEvalDay();
    const min = mapEvalMin();
    const { now, next } = venueAgenda(i, day, min);
    const head = `${dayLabel(day)} ${hhmmOfFest(min)} Uhr`;
    nowBlock = `<div class="pop-now">
      <div class="pop-now-head">${esc(head)}</div>
      ${now.length ? now.map(popActRow).join('')
        : `<div class="pop-none">Hier läuft gerade nichts.${next
            ? ` Als Nächstes:` : ''}</div>${next ? popActRow(next) : ''}`}
    </div>`;
  }

  return `<div class="pop-title"><span class="pop-code">${esc(codes[i])}</span>
      ${esc(v.n)}</div>
    ${nowBlock}
    <div class="pop-meta">${venueShowCount.get(i) || 0} Auftritte${
      bits.length ? '<br>' + bits.join('<br>') : ''}</div>
    <div class="pop-actions">
      <button data-onlyvenue="${i}">Nur dieses Haus zeigen</button>
    </div>`;
}

let venueShowCount = new Map();
let popupVenue = null;         // welcher Spielort gerade offen ist
let popupRef = null;           // und die zugehoerige Popup-Instanz

function ensureMap() {
  if (map) return map;
  map = L.map('map', { scrollWheelZoom: true })
    .setView([53.5503, 9.9637], 15);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);

  venueShowCount = new Map();
  for (const s of S.data.shows) {
    if (s.v != null) venueShowCount.set(s.v, (venueShowCount.get(s.v) || 0) + 1);
  }

  // Clustering: 34 Haeuser auf engem Raum verdecken sich sonst gegenseitig.
  cluster = L.markerClusterGroup({
    maxClusterRadius: 38,
    showCoverageOnHover: false,
    spiderfyOnMaxZoom: true,
    iconCreateFunction: clusterIcon,
    // Ab dieser Zoomstufe keine Cluster mehr. Damit ist "Spielort anzeigen"
    // deterministisch: hinzoomen, Marker ist einzeln, Popup auf. Ohne das
    // muesste man sich auf zoomToShowLayer und dessen Animation verlassen -
    // die laeuft nicht zuverlaessig, wenn die Karte gerade erst sichtbar
    // wurde und ihre Groesse noch stale ist.
    disableClusteringAtZoom: MAP_DETAIL_ZOOM,
  });
  const pts = [];
  const codes = venueCode.length ? venueCode : venueCodes(S.data.venues);
  S.data.venues.forEach((v, i) => {
    if (v.lat == null) return;
    const m = L.marker([v.lat, v.lng], {
      icon: L.divIcon({
        className: '', iconSize: [30, 30], iconAnchor: [15, 15],
        popupAnchor: [0, -14],
        html: `<span class="venue-code" title="${esc(v.n)}">${esc(codes[i])}</span>`,
      }),
    }).bindPopup(() => venuePopup(i));
    m.venueIndex = i;           // fuer clusterIcon(): welches Haus haengt dran
    m.on('popupopen', () => { popupVenue = i; });
    cluster.addLayer(m);
    markers[i] = m;
    pts.push([v.lat, v.lng]);
  });
  // Auf Kartenebene, damit es auch das Popup erfasst, das showVenue() direkt
  // an eine Koordinate haengt (der Marker steckt dann evtl. noch im Buendel).
  map.on('popupopen', (e) => { popupRef = e.popup; });
  map.on('popupclose', (e) => {
    if (popupRef === e.popup) { popupRef = null; popupVenue = null; }
  });
  map.addLayer(cluster);
  if (pts.length) map.fitBounds(pts, { padding: [30, 30] });
  return map;
}

function showVenue(i) {
  const v = S.data.venues[i];
  if (!v) return;
  // Ein Haus ohne Koordinaten laesst sich nicht zeigen - das aber stumm zu
  // verschlucken sieht aus, als haette man danebengetippt.
  if (v.lat == null) {
    toast(`Für „${v.n}“ liefert das Festival keine Koordinaten — das Haus fehlt auf der Karte.`, 4000);
    return;
  }
  if (el.detail.open) el.detail.close();
  clearRoute();               // sonst bleiben die Spielorte blass
  openBox(null);
  S.mapOn = true;
  $('#btn-map').setAttribute('aria-pressed', 'true');
  render();
  const m = ensureMap();
  applyMapColors();
  if (S.mapLive) startMapLive();
  setTimeout(() => {
    m.invalidateSize();
    m.setView([v.lat, v.lng], MAP_DETAIL_ZOOM, { animate: false });
    // Popup direkt an der Koordinate statt am Marker: der Marker kann in
    // diesem Moment noch im Cluster stecken (die Gruppe baut erst bei
    // zoomend um), und dann haengt ein Marker-Popup an einem Element, das
    // gar nicht auf der Karte liegt.
    popupVenue = i;
    m.openPopup(venuePopup(i), [v.lat, v.lng], { offset: [0, -12] });
  }, 80);
}

/* ---------- Ereignisse ---------- */

document.addEventListener('click', (e) => {
  const t = e.target;

  // Aus der Karte heraus auf genau dieses Haus filtern - und ueber alle Tage,
  // sonst sieht man nur den Bruchteil des gewaehlten Tages.
  const only = t.closest('[data-onlyvenue]');
  if (only) {
    e.preventDefault(); e.stopPropagation();
    const i = +only.dataset.onlyvenue;
    S.venues.clear(); S.venues.add(i);
    S.day = null;
    mapOffQuiet();
    renderDays();
    renderVenues();
    render();
    scrollTo({ top: 0, behavior: 'instant' });
    return;
  }

  // Act aus dem Kartenpopup heraus oeffnen - von dort aus laesst er sich
  // gleich bewerten, und die Farbe unter dem Finger zieht mit.
  const popAct = t.closest('[data-popact]');
  if (popAct) {
    e.preventDefault(); e.stopPropagation();
    openDetail(+popAct.dataset.popact);
    return;
  }

  /* Abendplan von Hand: festhalten, ausschliessen, zuruecknehmen. Muss VOR
     dem Spielort- und dem Zeilen-Handler stehen, weil die Knoepfe innerhalb
     einer Zeile im Plan sitzen. */
  const pinBtn = t.closest('[data-pin]');
  if (pinBtn) {
    e.preventDefault(); e.stopPropagation();
    const id = pinBtn.dataset.pin;
    if (planPin.has(id)) planPin.delete(id); else { planPin.add(id); planSkip.delete(id); }
    savePlanChoice();
    renderPlan();
    return;
  }
  /* Der Zaehler an der Station: einmal tippen heisst "der naechste parallele
     Act". Dieselbe Bewegung wie das Wischen, nur mit dem Finger auf dem
     Knopf - auf dem Rechner gibt es keine Wischgeste. */
  const altBtn = t.closest('[data-alt]');
  if (altBtn) {
    e.preventDefault(); e.stopPropagation();
    planSwap(altBtn.dataset.alt, 1);
    return;
  }
  const tlAct = t.closest('[data-tlshow]');
  if (tlAct) {
    e.preventDefault(); e.stopPropagation();
    openTlMenu(tlAct.dataset.tlshow);
    return;
  }
  const skipBtn = t.closest('[data-skip]');
  if (skipBtn) {
    e.preventDefault(); e.stopPropagation();
    const id = skipBtn.dataset.skip;
    planSkip.add(id); planPin.delete(id);
    savePlanChoice();
    renderPlan();
    return;
  }
  if (t.closest('#plan-reset-manual')) {
    e.preventDefault(); e.stopPropagation();
    planPin.clear(); planSkip.clear();
    savePlanChoice();
    renderPlan();
    return;
  }

  const findShow = t.closest('[data-findshow]');
  if (findShow) {
    e.preventDefault(); e.stopPropagation();
    const id = findShow.dataset.findshow;
    const sh = showMap().get(String(id));
    // Filter aufheben, sonst sucht man eine Zeile, die gerade weggefiltert ist.
    S.newsOn = false;
    S.day = sh ? (sh.d || null) : null;
    S.q = ''; el.q.value = '';
    S.favOnly = false; S.seenOnly = false; S.teamOnly = false;
    S.rates.clear(); S.genres.clear(); S.venues.clear();
    filterKeep.clear();
    renderDays(); renderGenres(); renderVenues(); renderRates();
    render();
    const node = el.list.querySelector(`.row[data-show="${CSS.escape(String(id))}"]`);
    if (node) {
      const top = document.querySelector('.top').offsetHeight;
      requestAnimationFrame(() => {
        const y = node.getBoundingClientRect().top + scrollY - top - 8;
        scrollTo({ top: Math.max(0, y), behavior: 'instant' });
        node.classList.add('flash');
        setTimeout(() => node.classList.remove('flash'), 1600);
      });
    } else {
      // Der Knopf fehlt zwar planmaessig bei gestrichenen Auftritten (siehe
      // renderNews), aber eine aeltere Verschiebung kann auf einen Auftritt
      // zeigen, der seither aus anderem Grund verschwunden ist - dann lieber
      // sagen, dass er weg ist, als stumm nichts zu tun.
      toast('Dieser Auftritt steht nicht mehr im aktuellen Programm.');
    }
    return;
  }

  const venue = t.closest('[data-venue]');
  if (venue) { e.preventDefault(); e.stopPropagation(); showVenue(+venue.dataset.venue); return; }

  // Kein eigener Link im Programm: statt eines toten Knopfes die Suche bei
  // Spotify. Muss wie das Anspielen VOR der Zeile stehen, sonst oeffnet der
  // Klick zusaetzlich den Detaildialog.
  const sps = t.closest('[data-spsearch]');
  if (sps) {
    e.preventDefault(); e.stopPropagation();
    window.open(sps.dataset.spsearch, '_blank', 'noopener');
    return;
  }

  // Muss VOR der Zeile stehen, sonst oeffnet der Klick den Detaildialog.
  const qp = t.closest('[data-quickplay]');
  if (qp) {
    e.preventDefault(); e.stopPropagation();
    if (!qp.dataset.quickplay) return;            // kein Spotify-Link
    const ai = +qp.closest('.row').dataset.act;
    const actId = S.data.acts[ai].id;
    if (playingAct === actId) closePlayer();
    else openPlayer(qp.dataset.quickplay, qp.dataset.playname, actId, ai);
    return;
  }

  const favBtn = t.closest('[data-fav]');
  if (favBtn) {
    e.preventDefault(); e.stopPropagation();
    const id = +favBtn.dataset.fav;
    fav.has(id) ? fav.delete(id) : fav.add(id);
    saveFav();
    scheduleSync();
    const on = fav.has(id);
    // An Ort und Stelle aktualisieren, damit die Liste nicht springt.
    for (const n of document.querySelectorAll(`[data-fav="${id}"]`)) {
      n.setAttribute('aria-pressed', String(on));
      const heart = n.querySelector('.heart');
      if (heart) { heart.textContent = on ? '♥' : '♡'; n.lastChild.textContent =
        on ? ' Favorit' : ' Als Favorit merken'; }
      else n.textContent = on ? '♥' : '♡';
    }
    if (S.favOnly) {
      // Dieselbe Ausnahme wie in refreshAct(): entfavorisiert man einen Act,
      // der gerade im Favoriten-Filter steht, bleibt er bis zum naechsten
      // Filterwechsel stehen statt sofort zu verschwinden.
      if (!matchesUserFilters(id)) filterKeep.add(id);
      render();
    }
    // Auf der Karte haengt am Favoriten das Herz an der Spielort-Blase.
    if (S.mapOn) scheduleMapColors();
    return;
  }

  const play = t.closest('[data-play]');
  if (play && play.dataset.play) {
    const slot = document.getElementById('embed-slot');
    if (slot) {
      slot.innerHTML = `<iframe src="${esc(play.dataset.play)}"
        title="Spotify-Player" loading="lazy" allow="encrypted-media; clipboard-write"
        referrerpolicy="no-referrer"></iframe>
        <p class="embed-note">Volle Titel nur im Desktop-Browser mit
        eingeloggtem Spotify-Premium-Konto.</p>`;
    }
    return;
  }

  /* Einen einzelnen AUFTRITT abhaken - in der Auftrittsliste der
     Kuenstlerkarte. Das ist der Ort, an dem "zweimal gesehen" entsteht. */
  const slotBtn = t.closest('[data-seenshow]');
  if (slotBtn) {
    e.preventDefault(); e.stopPropagation();
    const ai = +el.detail.dataset.ai;
    const id = +el.detail.dataset.act;
    const jetzt = toggleSeenShow(slotBtn.dataset.seenshow, id);
    scheduleSync();
    refreshAct(ai);
    openDetail(ai);            // Zaehler und Haken neu zeichnen
    if (jetzt) openQuick(ai, true);
    return;
  }

  const seenBtn = t.closest('[data-seen]');
  if (seenBtn) {
    e.preventDefault(); e.stopPropagation();
    const id = +seenBtn.dataset.seen;
    const war = seen.has(id);
    if (war) {
      /* Den Haken am KUENSTLER zurueckziehen nimmt auch die abgehakten
         Auftritte mit. Sonst bliebe "nicht gesehen" neben "am Donnerstag
         gesehen" stehen, und niemand koennte sagen, was nun gilt. */
      seen.delete(id);
      for (const s of mineSeenShows(id)) seenShow.delete(String(s.id));
      saveSeenShow();
    } else {
      seen.add(id);
    }
    saveSeen();
    scheduleSync();
    const on = seen.has(id);
    for (const n of document.querySelectorAll(`[data-seen="${id}"]`)) {
      n.setAttribute('aria-pressed', String(on));
      n.textContent = on ? '✓ Gesehen' : 'Als gesehen markieren';
    }
    const ai = +el.detail.dataset.ai;
    refreshAct(ai);
    if (el.detail.open) openDetail(ai);     // die Haken an den Auftritten
    // Abhaken und benoten gehoeren zusammen: wer gerade herauskommt, hat
    // eine Meinung. Nur beim Setzen, nicht beim Zuruecknehmen.
    if (on) openQuick(ai, true);
    return;
  }

  const rateBtn = t.closest('[data-r]');
  if (rateBtn) {
    /* EIN Zuhoerer fuer alle drei Orte, an denen bewertet wird: Detailansicht,
       Schnellbewertung und Anspielleiste. Welcher Act gemeint ist, steht am
       naechstgelegenen data-ai - nicht fest am Detaildialog. (Zeilen tragen
       data-act, nicht data-ai, koennen hier also nicht dazwischenkommen.)

       Vorher hatte die Schnellbewertung eigene data-qr-Knoepfe, damit dieser
       Zuhoerer sie nicht faengt. Weil das CSS aber auf data-r zielt, war eine
       gesetzte Note dort unsichtbar: dunkle Schrift auf dunklem Grund. */
    const host = rateBtn.closest('[data-ai]') || el.detail;
    const ai = +host.dataset.ai;
    const act = S.data && S.data.acts[ai];
    if (!act) return;
    const id = act.id;
    const val = +rateBtn.dataset.r;
    if (+rate[id] === val) delete rate[id]; else rate[id] = val;
    store.set('rate', rate);
    noteOwnRating(id);
    scheduleSync();
    /* Dieselbe Note kann an mehreren Stellen GLEICHZEITIG sichtbar sein.
       Seit die Skala nach dem Abhaken ueber der Detailkarte aufgeht, ist das
       der Normalfall: man benotet oben, und darunter stand weiter die alte
       Note - bis man den Act neu oeffnete. Also alle Stellen nachziehen, die
       denselben Act zeigen, nicht nur die angefasste. */
    for (const h of [el.detail, el.quick, el.tlmenu]) {
      if (+h.dataset.ai !== ai) continue;
      for (const b of h.querySelectorAll('[data-r]')) {
        b.setAttribute('aria-pressed', String(+rate[id] === +b.dataset.r));
      }
    }
    /* Die Anspielleiste baut ihre Knoepfe selbst auf (der Punkt daneben
       traegt die Farbe der Note), also nicht ueber die Schleife oben,
       sondern ueber ihren eigenen Aufbau - und IMMER, wenn sie denselben
       Act zeigt. Vorher stand hier "host !== el.player"; seit die Schleife
       den Player nicht mehr mitnimmt, blieb sein Punkt sonst ungefaerbt,
       wenn man in der Leiste selbst benotet. */
    if (+el.player.dataset.ai === ai) renderPlayerRate(ai);
    // Die Schnellbewertung ist genau fuer diesen einen Griff da.
    if (host === el.quick) el.quick.close();
    // Eine Note aendert, was im Plan steht - also dort neu rechnen. Hier und
    // nicht in einem eigenen Zuhoerer am Dialog: der liefe VOR diesem.
    if (host === el.tlmenu) { renderPlan(); renderTlMenu(); }
    refreshAct(ai);
    refreshTeamBox(ai);
    return;
  }

  const revealBtn = t.closest('[data-reveal]');
  if (revealBtn) {
    // Bewusstes Aufdecken der Team-Meinung, obwohl noch keine eigene Note
    // steht - der Ausweg fuer "ich will es trotzdem wissen".
    const id = +revealBtn.dataset.reveal;
    revealed.add(id);
    saveRevealed();
    const host = revealBtn.closest('[data-ai]');
    const ai = host ? +host.dataset.ai : NaN;
    if (Number.isFinite(ai)) { refreshTeamBox(ai); refreshAct(ai); }
    return;
  }

  // Den Dialog schliessen, IN DEM der Knopf steckt. Vorher stand hier
  // el.detail.close(), deshalb war das ✕ im Menue wirkungslos: es hat den
  // Detaildialog geschlossen, der ohnehin schon zu war.
  const closer = t.closest('[data-close]');
  if (closer) {
    const dlg = closer.closest('dialog');
    (dlg || el.detail).close();
    return;
  }

  if (t.closest('#btn-now')) {
    e.preventDefault(); e.stopPropagation();
    jumpToNow();
    return;
  }

  const day = t.closest('.day');
  if (day) {
    S.day = day.dataset.day || null;
    for (const b of el.days.children) b.setAttribute('aria-selected', String(b === day));
    // Auf der Karte heisst ein anderer Tag: andere Farben, NICHT zurueck zur
    // Liste. Vorher stand hier mapOffQuiet() - damals hing an der Karte
    // nichts vom Tag ab, jetzt schon. Eine liegende Route gehoert aber zum
    // alten Tag und muss weg.
    if (S.mapOn) clearRoute(); else mapOffQuiet();
    render();
    return;
  }

  const rateChip = t.closest('[data-rate]');
  if (rateChip) {
    const n = +rateChip.dataset.rate;
    S.rates.has(n) ? S.rates.delete(n) : S.rates.add(n);
    rateChip.setAttribute('aria-pressed', String(S.rates.has(n)));
    filterKeep.clear();
    render();
    return;
  }

  const useFilter = t.closest('[data-usefilter]');
  if (useFilter) {
    const f = savedFilters[+useFilter.dataset.usefilter];
    if (f) { applyFilter(f.f); openBox(null); }
    return;
  }

  const delFilter = t.closest('[data-delfilter]');
  if (delFilter) {
    const i = +delFilter.dataset.delfilter;
    savedFilters.splice(i, 1);
    store.set('filters', savedFilters);
    scheduleSync();
    renderSavedFilters();
    return;
  }

  const venueFilter = t.closest('[data-venuefilter]');
  if (venueFilter) {
    const i = +venueFilter.dataset.venuefilter;
    S.venues.has(i) ? S.venues.delete(i) : S.venues.add(i);
    venueFilter.setAttribute('aria-pressed', String(S.venues.has(i)));
    render();
    return;
  }

  const genre = t.closest('[data-genre]');
  if (genre) {
    const i = +genre.dataset.genre;
    S.genres.has(i) ? S.genres.delete(i) : S.genres.add(i);
    genre.setAttribute('aria-pressed', String(S.genres.has(i)));
    render();
    return;
  }

  const rowEl = t.closest('.row');
  if (rowEl) { openDetail(+rowEl.dataset.act); return; }
});

/* Wunsch 4: Tastatur muss sich oeffnen. Auf iOS darf focus() nur INNERHALB
   der Nutzergeste passieren - kein await, kein Timeout davor. Deshalb steht
   das Feld schon im DOM und wird hier direkt fokussiert. */
$('#btn-search').addEventListener('click', () => setSearch(el.searchbar.hidden));

$('#q-clear').addEventListener('click', () => setSearch(false));
// Statt onsubmit="…" im Markup: Inline-Handler verwirft die CSP (script-src 'self').
for (const f of document.forms) f.addEventListener('submit', (e) => e.preventDefault());

let qTimer = null;
el.q.addEventListener('input', () => {
  clearTimeout(qTimer);
  qTimer = setTimeout(() => { S.q = el.q.value; render(); }, 120);
});

$('#f-fav').addEventListener('click', (e) => {
  S.favOnly = !S.favOnly;
  e.currentTarget.setAttribute('aria-pressed', String(S.favOnly));
  filterKeep.clear();
  render();
});

$('#f-rate').addEventListener('click', () => { renderRates(); openBox('ratebox'); });

$('#f-seen').addEventListener('click', (e) => {
  S.seenOnly = !S.seenOnly;
  e.currentTarget.setAttribute('aria-pressed', String(S.seenOnly));
  filterKeep.clear();
  render();
});

$('#f-team').addEventListener('click', (e) => {
  S.teamOnly = !S.teamOnly;
  e.currentTarget.setAttribute('aria-pressed', String(S.teamOnly));
  filterKeep.clear();
  render();
});

$('#f-genre').addEventListener('click', () => openBox('genrebox'));
$('#f-venue').addEventListener('click', () => openBox('venuebox'));

$('#btn-filters').addEventListener('click', () => {
  renderSavedFilters();
  openBox('filterbox');
});

$('#filtersave-go').addEventListener('click', () => {
  const input = $('#filtername');
  const name = input.value.trim().slice(0, 32);
  if (!name) { input.focus(); return; }
  const f = currentFilter();
  const empty = !f.fav && !f.seen && !f.team && !f.rates.length
    && !f.genres.length && !f.venues.length && f.day === null;
  if (empty && !confirm('Es ist gerade kein Filter gesetzt. Trotzdem speichern?')) return;
  const at = savedFilters.findIndex((x) => x.name === name);
  if (at >= 0) savedFilters[at] = { name, f }; else savedFilters.push({ name, f });
  store.set('filters', savedFilters);
  input.value = '';
  renderSavedFilters();
  // Damit der neue Satz auch drueben ankommt: die Uhr liest ihn aus dem
  // Team-Dokument, und das geht nur mit einem Abgleich raus.
  scheduleSync();
});

$('#filtername').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); $('#filtersave-go').click(); }
});

$('#f-reset').addEventListener('click', () => {
  S.favOnly = S.seenOnly = S.teamOnly = false;
  S.rates.clear(); S.genres.clear(); S.venues.clear(); S.q = '';
  filterKeep.clear();
  el.q.value = ''; el.searchbar.hidden = true;
  $('#f-fav').setAttribute('aria-pressed', 'false');
  $('#f-seen').setAttribute('aria-pressed', 'false');
  $('#f-team').setAttribute('aria-pressed', 'false');
  renderGenres();
  renderVenues();
  renderRates();
  render();
});

/* Karte und Suche als Funktion, nicht als Knopfdruck. Der Zurueck-Handler
   hat vorher $('#btn-map').click() aufgerufen - das laeuft durch den ganzen
   Klick-Verteiler und zeichnet die Liste neu, mitten in einer laufenden
   Verlaufsnavigation. Firefox fuer Android hat das mit einer leeren Seite
   quittiert. */
function setMap(on) {
  if (on && S.planOn) S.planOn = false;
  if (on) archiveOff();
  S.mapOn = on;
  if (!on) clearRoute();
  $('#btn-map').setAttribute('aria-pressed', String(on));
  // Eine von Hand gewaehlte Uhrzeit UEBERLEBT das Schliessen. Erst hiess es
  // "jedes Oeffnen faengt bei Jetzt an" - das macht die Funktion aber
  // unbrauchbar, sobald man vorausplant: ausserhalb des Festivals zeigt
  // "Jetzt" nichts, und jeder Abstecher in die Liste haette die eingestellte
  // Zeit weggeworfen. Zurueck zur echten Uhr fuehrt der Knopf "Jetzt".
  if (on) openBox(null);
  render();
  if (on) {
    const m = ensureMap();
    applyMapColors();      // die eben erst gebauten Marker sofort einfaerben
    if (S.mapLive) startMapLive();
    setTimeout(() => m.invalidateSize(), 60);
  } else {
    stopMapLive();
  }
}

/* Karte aus, ohne selbst neu zu zeichnen - fuer Stellen, die gleich danach
   ohnehin rendern. Wichtig ist das clearRoute(): ohne das blieb die Klasse
   route-on stehen, und beim naechsten Oeffnen lagen die Ortsmarker mit 38 %
   Deckkraft unter einer alten Route. */
function mapOffQuiet() {
  if (!S.mapOn) return;
  S.mapOn = false;
  stopMapLive();
  clearRoute();
  $('#btn-map').setAttribute('aria-pressed', 'false');
}

function setSearch(on) {
  el.searchbar.hidden = !on;
  if (on) { el.q.focus({ preventScroll: true }); return; }
  el.q.value = '';
  if (S.q) { S.q = ''; render(); }
}

$('#btn-map').addEventListener('click', () => setMap(!S.mapOn));
/* Der Abendplan lag nur im Menue - drei Griffe fuer die Ansicht, die man am
   Festivalabend am oeftesten braucht. Jetzt oben neben Karte und Suche. */
$('#btn-plan').addEventListener('click', () => showPlan(!S.planOn));

$('#maptime-now').addEventListener('click', () => {
  S.mapLive = !S.mapLive;
  if (S.mapLive) startMapLive(); else {
    stopMapLive();
    // Ohne "Jetzt" braucht es einen festen Wert - der zuletzt gezeigte.
    if (!Number.isFinite(S.mapMin)) S.mapMin = festMin(localHHMM(new Date()));
  }
  renderMapTime();
});
// Eigene Uhrzeit setzen heisst "Jetzt" verlassen - sonst ueberschreibt der
// naechste Tick die gerade erst gewaehlte Zeit wieder.
$('#maptime-time').addEventListener('input', (e) => {
  if (!e.target.value) return;
  setMapMin(festMin(e.target.value));
});
$('#mapfader').addEventListener('input', (e) => setMapMin(+e.target.value));

/* Die Kopfhoehe schwankt (Suchleiste, Genre-Kaesten), und unter der Karte
   liegt in der Kartenansicht der Fader. Statt das in CSS zu raten, wird
   gemessen. */
function sizeMap() {
  if (!S.mapOn) return;
  const top = document.querySelector('.top').getBoundingClientRect().height;
  const foot = document.querySelector('.foot').getBoundingClientRect().height;
  const bar = $('#mapbar');
  const barH = bar && !bar.hidden ? bar.getBoundingClientRect().height : 0;
  el.mapBox.style.height = Math.max(220, innerHeight - top - foot - barH) + 'px';
  if (map) map.invalidateSize();
}
addEventListener('resize', sizeMap);
addEventListener('orientationchange', sizeMap);

el.detail.addEventListener('click', (e) => {
  if (e.target === el.detail) el.detail.close();   // Klick auf den Hintergrund
});

/* Inhalt beim Schliessen verwerfen: ein geschlossenes <dialog> behaelt sonst
   sein Markup, und veraltete Elemente zaehlen bei Selektoren mit. */
el.detail.addEventListener('close', () => {
  clearTimeout(noteTimer);
  el.detail.innerHTML = '';
  delete el.detail.dataset.act;
});

/* ---------- Archiv ----------
   Nach dem Festival kippt die Frage: nicht mehr "wohin heute Abend", sondern
   "was war das eigentlich". Der Archiv-Modus ist dieselbe App mit anderem
   Gesicht - Liste, Karte und Plan bleiben darunter erhalten, der Schalter
   blendet nur um. Gerechnet wird in archive.js, damit jede Zahl ohne Browser
   nachpruefbar ist; hier steht nur, wie sie aussieht. */

const ARCH = window.RBFArchive || null;
/* Was man fuer den Act zu TUN bereit ist - Abendkasse, Vorverkauf, Spotify,
   Niedlichkeitsbonus, Konzert in Berlin, und bis zu welchem Ticketpreis.
   Eigener Speicher neben der Note: die Note sagt "sehr gut", das hier sagt
   "dafuer kaufe ich ein Ticket". Bewusst NICHT im Team-Abgleich - es ist die
   persoenlichste Aussage der ganzen App. */
let commit = store.get('commit', {}) || {};
const saveCommit = () => store.set('commit', commit);
const archCtx = () => ({ data: S.data, seen, seenShow, rate, fav, note, commit, partner });
const ARCH_TABS = ['ueberblick', 'nach', 'bericht'];
/* "Nur offene" in der Nachbewertung - Sitzungszustand, wie filterKeep. */
let archNachOffen = false;

/* Kopfzeile und Menue auf den Modus stellen, ohne zu zeichnen. */
function syncArchiveChrome() {
  document.body.classList.toggle('archive', S.archiveOn);
  $('#arch-tabs').hidden = !S.archiveOn;
  $('#top-archive').hidden = !S.archiveOn;
  const sw = $('#arch-on');
  if (sw) sw.checked = S.archiveOn;
}

function setArchive(on) {
  S.archiveOn = !!on;
  store.set('archive', S.archiveOn);
  if (S.archiveOn) {
    S.planOn = false; S.newsOn = false;
    mapOffQuiet();
    openBox(null);
    if (!el.searchbar.hidden) setSearch(false);
  }
  syncArchiveChrome();
  render();
  scrollTo({ top: 0, behavior: 'instant' });
}

/* Liste, Karte, Plan oder Aenderungen aus dem Menue heraus oeffnen heisst:
   raus aus dem Archiv. Sonst gewinnt der Archiv-Zweig in render() und der
   Knopf taete scheinbar nichts. */
function archiveOff() {
  if (!S.archiveOn) return;
  S.archiveOn = false;
  store.set('archive', false);
  syncArchiveChrome();
}

function setArchTab(tab) {
  S.archTab = ARCH_TABS.includes(tab) ? tab : 'ueberblick';
  store.set('archtab', S.archTab);
  renderArchive();
  scrollTo({ top: 0, behavior: 'instant' });
}

/* Ein Balken als SVG: die Breite steht als Attribut am Rechteck, nicht als
   style="" - das wuerde die CSP (style-src 'self') stumm verwerfen. */
function bar(label, n, max, cls = '') {
  const pct = max > 0 ? Math.max(1.5, Math.round(n / max * 1000) / 10) : 0;
  return `<div class="bar">
    <span class="bar-l">${esc(label)}</span>
    <svg class="bar-svg${cls ? ' ' + cls : ''}" viewBox="0 0 100 10"
      preserveAspectRatio="none" aria-hidden="true"><rect x="0" y="0"
      width="${pct}" height="10" rx="1.5"/></svg>
    <span class="bar-n">${esc(String(n))}</span>
  </div>`;
}

const gradeBadge = (r) => {
  const rb = rateBucket(r);
  return rb ? `<span class="grade grade-${rb}${Number.isInteger(+r) ? '' : ' grade-half'}"
    title="Meine Note: ${rateText(r)}">${rateText(r)}</span>` : '';
};
const archWhen = (sh) => `${dayLabel(sh)} ${sh.tbd ? '' : hhmm(sh.t)} ${
  sh.v != null ? esc(S.data.venues[sh.v].n) : ''}`.replace(/\s+/g, ' ').trim();
const actLink = (ai, name) =>
  `<button type="button" class="arch-act" data-openact="${ai}">${esc(name)}</button>`;
const commitTags = (c) => {
  if (!c) return '';
  const t = ARCH.COMMITS.filter((x) => c[x.k]).map((x) =>
    `<span class="tag tag-c" title="${esc(x.label)}">${esc(x.label)}</span>`);
  if (c.price) t.push(`<span class="tag tag-c tag-p">bis ${c.price} €</span>`);
  return t.join('');
};

function renderArchive() {
  if (!S.data || !ARCH) return;
  for (const b of document.querySelectorAll('#arch-tabs [data-atab]')) {
    b.setAttribute('aria-selected', String(b.dataset.atab === S.archTab));
  }
  const st = ARCH.stats(archCtx());
  const acts = ARCH.rankActs(archCtx());
  const orte = ARCH.rankVenues(archCtx());
  $('#arch-ueberblick').innerHTML = archOverviewHtml(st, acts, orte);
  $('#arch-nach').innerHTML = archNachHtml(st, acts);
  $('#arch-bericht').innerHTML = archReportHtml(st, acts, orte);
  for (const t of ARCH_TABS) $(`#arch-${t}`).hidden = t !== S.archTab;
}

/* Nichts abgehakt: sagen, woher das Archiv seine Daten nimmt, statt leere
   Kacheln mit Nullen zu zeigen. */
function archEmptyHtml() {
  return `<p class="empty"><b>Noch nichts im Archiv.</b>
    Hier landet, was du als gesehen abgehakt hast — den Haken setzt du auf der
    Künstlerkarte bei den Auftritten. Der Schalter unten bringt dich zur Liste.
    <br><br><button type="button" class="chip" data-archoff>Zurück zur Liste</button></p>`;
}

function archOverviewHtml(st, acts, orte) {
  if (!st.acts) return archEmptyHtml();
  const maxTag = Math.max(...st.tage.map((t) => t.konzerte), 1);
  const maxGenre = Math.max(...st.genres.map((g) => g.n), 1);
  const maxNote = Math.max(...[1, 2, 3, 4, 5].map((b) => st.noten[b]), 1);
  const maxEin = Math.max(...ARCH.COMMITS.map((x) => st.einsatz[x.k]),
                          ...ARCH.PRICES.map((p) => st.einsatz.price[p]), 1);
  /* Woerter statt Zahlen ("12 h 45 min") brauchen eine kleinere Schrift,
     sonst laufen sie auf 320 px aus der Kachel. */
  const tile = (v, l, title = '') =>
    `<div class="tile${/[a-z]/.test(String(v)) ? ' tile-text' : ''}"${
      title ? ` title="${esc(title)}"` : ''}><b>${v}</b><span>${l}</span></div>`;
  const namen = (arr, extra = () => '') => arr.length
    ? `<p class="arch-names">${arr.map((a) => actLink(a.ai, a.name) + extra(a)).join(' ')}</p>`
    : '<p class="menu-note">—</p>';
  return `
    <div class="arch-tiles">
      ${tile(st.konzerte, 'Konzerte')}
      ${tile(st.acts, 'Acts gesehen')}
      ${tile(st.mehrfach.length, 'davon mehrfach')}
      ${tile(st.spielorte, 'Spielorte')}
      ${tile(esc(st.minutenText), 'Musik' + (st.geschaetzt ? ' *' : ''),
             st.geschaetzt ? `${st.geschaetzt} Auftritt(e) ohne Endzeit mit ${ARCH.FALLBACK_MIN} min gerechnet` : '')}
      ${tile(st.bewertet, 'bewertet')}
      ${tile(`${st.favGesehen}<small>/${st.favoriten}</small>`, 'Favoriten gesehen')}
      ${tile(`${st.nachbewertet}<small>/${st.acts}</small>`, 'nachbewertet')}
    </div>
    ${st.geschaetzt ? `<p class="menu-note">* ${st.geschaetzt} Auftritt${st.geschaetzt > 1 ? 'e' : ''}
      ohne Endzeit, mit ${ARCH.FALLBACK_MIN} Minuten gerechnet.</p>` : ''}

    <div class="arch-grid">
      <section class="arch-box"><h3 class="arch-h">Nach Tagen</h3>
        ${st.tage.map((t) => bar(`${t.wd} ${t.d.slice(8)}.${t.d.slice(5, 7)}. · ${t.minutenText}`,
                                 t.konzerte, maxTag)).join('')}
      </section>
      <section class="arch-box"><h3 class="arch-h">Noten der gesehenen Acts</h3>
        ${[1, 2, 3, 4, 5].map((b) => bar(`Note ${b} — ${RATES.find((r) => r[0] === b)[1]}`,
                                        st.noten[b], maxNote, 'r' + b)).join('')}
        ${st.noten[0] ? `<p class="menu-note">${st.noten[0]} ohne Note.</p>` : ''}
      </section>
      <section class="arch-box"><h3 class="arch-h">Genres</h3>
        ${st.genres.slice(0, 10).map((g) => bar(g.name, g.n, maxGenre)).join('')}
      </section>
      <section class="arch-box"><h3 class="arch-h">Spielorte</h3>
        ${orte.slice(0, 10).map((v) => bar(v.venue.n + (v.avg != null ? ` · Ø ${rateText(v.avg)}` : ''),
                                           v.konzerte, orte[0].konzerte)).join('')}
      </section>
      <section class="arch-box"><h3 class="arch-h">Länder</h3>
        <p class="arch-names">${st.laender.map((l) =>
          `<span class="tag">${esc(l.name)} <b>${l.n}</b></span>`).join(' ')}</p>
      </section>
      <section class="arch-box"><h3 class="arch-h">Einsatz</h3>
        ${st.nachbewertet ? ARCH.COMMITS.map((x) => bar(x.label, st.einsatz[x.k], maxEin)).join('')
          + ARCH.PRICES.map((p) => bar(`Ticket bis ${p} €`, st.einsatz.price[p], maxEin)).join('')
          : '<p class="menu-note">Noch keine Nachbewertung — der Reiter oben.</p>'}
      </section>
      <section class="arch-box"><h3 class="arch-h">Mehrfach gesehen</h3>
        ${namen(st.mehrfach, (a) => ` <span class="multi">×${a.times}</span>`)}
      </section>
      <section class="arch-box"><h3 class="arch-h">Entdeckungen</h3>
        <p class="menu-note">Kein Favorit vorher, danach Note 1 oder 2 — die Ausbeute des Festivals.</p>
        ${namen(st.entdeckungen, (a) => gradeBadge(a.rate))}
      </section>
      <section class="arch-box"><h3 class="arch-h">Verpasste Favoriten</h3>
        ${namen(st.favVerpasst)}
      </section>
      ${st.team ? `<section class="arch-box"><h3 class="arch-h">Team</h3>
        <p class="menu-note">Gesehen habt ihr alles zusammen — die Haken von
        ${esc(st.team.name)} zählen hier mit. Abgehakt hast du ${st.team.ich},
        ${esc(st.team.name)} ${st.team.du}, beide ${st.team.beide}.</p>
      </section>` : ''}
    </div>
    <div class="plan-actions arch-tools">
      <button type="button" class="chip" data-archjson>Archiv sichern (JSON)</button>
      <button type="button" class="chip" data-archxlsx>Excel-Datei</button>
      <button type="button" class="chip" data-archprint>Bericht als PDF</button>
      <button type="button" class="chip chip-ghost" data-archoff>Zurück zur Liste</button>
    </div>`;
}

/* Die Nachbewertung: je gesehenem Act eine Karte mit den Haken. Reihenfolge
   wie die Rangliste - wer oben steht, ist die interessantere Entscheidung. */
function archNachHtml(st, acts) {
  if (!st.acts) return archEmptyHtml();
  const offen = acts.filter((a) => !a.commit);
  const list = archNachOffen ? offen : acts;
  return `
    <div class="plan-head">
      <p class="arch-lead"><b>${st.nachbewertet} von ${st.acts}</b> gesehenen Acts nachbewertet.
        Nicht „wie gut“ — das sagt die Note —, sondern: <b>was würde ich für diesen Act tun?</b></p>
      <div class="plan-actions">
        <button type="button" class="chip" data-nachfilter="alle"
          aria-pressed="${!archNachOffen}">Alle (${acts.length})</button>
        <button type="button" class="chip" data-nachfilter="offen"
          aria-pressed="${archNachOffen}">Noch offen (${offen.length})</button>
      </div>
    </div>
    <div class="nach-list">${list.length ? list.map((a) => archNachCard(a)).join('')
      : '<p class="empty"><b>Alles nachbewertet.</b> Der Bericht wartet im dritten Reiter.</p>'}</div>`;
}

function archNachCard(a) {
  const c = a.commit || {};
  const g = (a.act.g || []).map((i) => S.data.genres[i]).join(', ');
  return `<article class="nach${a.commit ? ' done' : ''}" data-ai="${a.ai}" data-act="${a.act.id}">
    <div class="nach-head">
      <span class="nach-name">${actLink(a.ai, a.act.n)}${gradeBadge(a.rate)}${
        a.times > 1 ? `<span class="multi" title="${a.times}× gesehen">×${a.times}</span>` : ''}${
        a.fav ? '<span class="heart nach-heart" title="Favorit">♥</span>' : ''}</span>
      <span class="nach-sub">${[a.act.c, g].filter(Boolean).map(esc).join(' · ')}</span>
      <span class="nach-when">${a.shows.length ? a.shows.map((sh) => archWhen(sh)
        + (partner && ARCH.wer(archCtx(), sh) !== 'ich' && ARCH.wer(archCtx(), sh) !== 'beide'
           ? ` <small class="nach-wer">(abgehakt von ${esc(partnerName())})</small>` : '')).join(' · ')
        : 'ohne Termin abgehakt'}</span>
    </div>
    <div class="nach-opts">
      ${ARCH.COMMITS.map((x) => `<label class="ck" title="${esc(x.hint)}">
        <input type="checkbox" data-commit="${x.k}" data-act="${a.act.id}"${c[x.k] ? ' checked' : ''}>
        <span>${esc(x.label)}</span></label>`).join('')}
    </div>
    <div class="nach-price" role="group" aria-label="Ticketpreis"
      title="Bis zu welchem Preis kaufst du ein Ticket? Nochmal tippen nimmt es zurück.">
      <span class="nach-price-l">Ticket bis</span>
      ${ARCH.PRICES.map((p) => `<button type="button" class="chip chip-price"
        data-price="${p}" data-act="${a.act.id}"
        aria-pressed="${+c.price === p}">${p} €</button>`).join('')}
    </div>
  </article>`;
}

/* Eine Aenderung an den Haken: Eintrag bereinigen, speichern, nur die Karte
   und die Kopfzeile nachziehen. Kein renderArchive() - das baute die Liste
   neu und man verloere die Stelle, an der man gerade ist. */
function setCommit(actId, patch) {
  const cur = Object.assign({}, commit[actId] || {}, patch);
  const clean = ARCH.cleanCommit(cur);
  if (clean) commit[actId] = clean; else delete commit[actId];
  saveCommit();
  const card = document.querySelector(`.nach[data-act="${actId}"]`);
  if (card) {
    card.classList.toggle('done', !!clean);
    for (const b of card.querySelectorAll('[data-price]')) {
      b.setAttribute('aria-pressed', String(!!clean && +clean.price === +b.dataset.price));
    }
  }
  const lead = document.querySelector('#arch-nach .arch-lead b');
  if (lead) {
    const st = ARCH.stats(archCtx());
    lead.textContent = `${st.nachbewertet} von ${st.acts}`;
    const offen = document.querySelector('[data-nachfilter="offen"]');
    if (offen) offen.textContent = `Noch offen (${st.acts - st.nachbewertet})`;
  }
  // Der Bericht haengt an denselben Zahlen - still nachbauen, er ist verborgen.
  const acts = ARCH.rankActs(archCtx());
  $('#arch-bericht').innerHTML = archReportHtml(ARCH.stats(archCtx()), acts, ARCH.rankVenues(archCtx()));
}

/* Der Bericht: was man ausdruckt. Auf dem Bildschirm ein Blatt mit Rand,
   im Druck dasselbe ohne den Rest der App - siehe @media print. */
function archReportHtml(st, acts, orte) {
  if (!st.acts) return archEmptyHtml();
  const stand = new Date();
  const datum = stand.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
  const top = acts.slice(0, 10);
  const geld = acts.filter((a) => a.einsatz > 0)
    .sort((x, y) => (y.einsatz - x.einsatz) || ((x.rate || 6) - (y.rate || 6))).slice(0, 12);
  // Aus den Acts, nicht aus seenShow: gesehen gilt fuer beide, siehe norm() in archive.js.
  const konzerte = acts.flatMap((a) => a.shows.map((sh) => [sh, a]))
    .sort((x, y) => String(x[0].t || '').localeCompare(String(y[0].t || '')));
  const maxGenre = Math.max(...st.genres.map((g) => g.n), 1);
  return `
    <div class="plan-actions arch-tools">
      <button type="button" class="chip" data-archprint>Als PDF drucken</button>
      <button type="button" class="chip" data-archxlsx>Excel-Datei</button>
      <button type="button" class="chip" data-archjson>JSON</button>
    </div>
    <div class="report" id="report">
      <header class="rep-head">
        <p class="rep-kicker">Mein Archiv</p>
        <h2>Reeperbahn Festival 2026</h2>
        <p class="rep-sub">${st.konzerte} Konzerte · ${st.acts} Acts · ${st.spielorte} Spielorte ·
          ${esc(st.minutenText)} Musik · ${st.tage.map((t) => t.wd).join(', ')}</p>
      </header>

      <section class="rep-sec">
        <h3>Top-Acts</h3>
        <ol class="rep-top">${top.map((a) => `<li>
          <span class="rep-name">${esc(a.act.n)}${a.act.c ? ` <small>${esc(a.act.c)}</small>` : ''}</span>
          <span class="rep-grade">${gradeBadge(a.rate) || '<span class="grade grade-0">–</span>'}</span>
          <span class="rep-meta">${a.shows.map(archWhen).join(' · ') || 'ohne Termin'}${
            a.times > 1 ? ` · ${a.times}× gesehen` : ''}</span>
          ${a.commit ? `<span class="rep-commit">${commitTags(a.commit)}</span>` : ''}
          ${a.note.trim() ? `<span class="rep-note">${esc(a.note.trim())}</span>` : ''}
        </li>`).join('')}</ol>
      </section>

      <section class="rep-sec rep-two">
        <div>
          <h3>Top-Spielorte</h3>
          <ol class="rep-list">${orte.slice(0, 8).map((v) => `<li>
            <span class="rep-name">${esc(v.venue.n)}</span>
            <span class="rep-meta">${v.konzerte} Konzert${v.konzerte > 1 ? 'e' : ''}${
              v.avg != null ? ` · Ø Note ${rateText(v.avg)}` : ''}${
              v.venue.cap ? ` · ${v.venue.cap} Plätze` : ''}</span></li>`).join('')}</ol>
        </div>
        <div>
          <h3>Genres</h3>
          ${st.genres.slice(0, 8).map((g) => bar(g.name, g.n, maxGenre)).join('')}
        </div>
      </section>

      ${geld.length ? `<section class="rep-sec">
        <h3>Wofür ich Geld ausgeben würde</h3>
        <ol class="rep-list">${geld.map((a) => `<li>
          <span class="rep-name">${esc(a.act.n)}</span>
          <span class="rep-commit">${commitTags(a.commit)}</span></li>`).join('')}</ol>
      </section>` : ''}

      ${st.entdeckungen.length ? `<section class="rep-sec">
        <h3>Entdeckungen</h3>
        <p class="rep-meta">Vorher kein Favorit, danach Note 1 oder 2.</p>
        <p class="rep-names">${st.entdeckungen.map((a) =>
          `<span>${esc(a.name)} ${gradeBadge(a.rate)}</span>`).join(' ')}</p>
      </section>` : ''}

      <section class="rep-sec">
        <h3>Alle besuchten Konzerte</h3>
        <table class="rep-table">
          <thead><tr><th>Tag</th><th>Zeit</th><th>Act</th><th>Spielort</th><th>Note</th></tr></thead>
          <tbody>${konzerte.map(([sh, a]) =>
            `<tr><td>${dayLabel(sh)}</td><td>${sh.tbd ? '–' : timeSpan(sh)}</td>
              <td>${esc(a.act.n)}</td><td>${sh.v != null ? esc(S.data.venues[sh.v].n) : '–'}</td>
              <td>${a.rate ? rateText(a.rate) : ''}</td></tr>`).join('')}</tbody>
        </table>
      </section>

      ${st.favVerpasst.length ? `<section class="rep-sec">
        <h3>Verpasst</h3>
        <p class="rep-meta">Favoriten, die nicht mehr in den Abend gepasst haben:
          ${st.favVerpasst.map((a) => esc(a.name)).join(', ')}.</p>
      </section>` : ''}

      <footer class="rep-foot">Erstellt am ${esc(datum)} mit der eigenen Reeperbahn-App ·
        Programmstand ${esc(new Date(S.data.generated_at).toLocaleDateString('de-DE'))}</footer>
    </div>`;
}

/* ---------- Archiv sichern ----------
   Zwei Dateien fuer zwei Zwecke: die JSON ist vollstaendig und liest sich
   wieder ein (auch als Umzug auf ein neues Geraet), die Excel-Datei ist zum
   Anschauen und Weiterrechnen. Beide entstehen im Browser - der Server sieht
   nichts davon, wie bei jeder anderen Sicherung hier. */
function archiveExtra() {
  const c = team && team.config;
  return { hint, revealed: [...revealed], filters: savedFilters,
           planPin: [...planPin], planSkip: [...planSkip],
           team: c ? { teamId: c.teamId, memberId: c.memberId, name: c.name } : null };
}

function exportArchiveJson() {
  if (!S.data || !ARCH) return;
  download('reeperbahn-2026-archiv.json',
           JSON.stringify(ARCH.archiveDoc(archCtx(), archiveExtra()), null, 1),
           'application/json');
}

function exportArchiveXlsx() {
  if (!S.data || !ARCH || !window.RBFXlsx) return;
  const bytes = window.RBFXlsx.build(ARCH.sheets(archCtx()));
  download('reeperbahn-2026-archiv.xlsx', bytes,
           'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}

/* Drucken heisst: Archiv an, Bericht gebaut, Druckdialog. Der Reiter darf
   dabei bleiben, wo er ist - @media print zeigt ohnehin nur den Bericht. */
function printReport() {
  if (!S.data) return;
  if (!S.archiveOn) setArchive(true); else renderArchive();
  if (!ARCH || !ARCH.stats(archCtx()).acts) {
    toast('Noch nichts im Archiv — erst Konzerte abhaken, dann drucken.', 3600);
    return;
  }
  setTimeout(() => window.print(), 50);
}

$('#arch-on').addEventListener('change', (e) => {
  el.menu.close();
  setArchive(e.target.checked);
});
$('#m-arch-json').addEventListener('click', () => { el.menu.close(); exportArchiveJson(); });
$('#m-arch-xlsx').addEventListener('click', () => { el.menu.close(); exportArchiveXlsx(); });
$('#m-arch-print').addEventListener('click', () => { el.menu.close(); printReport(); });

$('#arch-tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-atab]');
  if (b) setArchTab(b.dataset.atab);
});

el.archive.addEventListener('change', (e) => {
  const ck = e.target.closest('[data-commit]');
  if (!ck) return;
  setCommit(+ck.dataset.act, { [ck.dataset.commit]: ck.checked });
});

el.archive.addEventListener('click', (e) => {
  const t = e.target;
  const price = t.closest('[data-price]');
  if (price) {
    const id = +price.dataset.act;
    const p = +price.dataset.price;
    const cur = commit[id] && +commit[id].price;
    setCommit(id, { price: cur === p ? null : p });
    return;
  }
  const open = t.closest('[data-openact]');
  if (open) { openDetail(+open.dataset.openact); return; }
  const filt = t.closest('[data-nachfilter]');
  if (filt) {
    archNachOffen = filt.dataset.nachfilter === 'offen';
    const y = scrollY;
    renderArchive();
    scrollTo({ top: y, behavior: 'instant' });
    return;
  }
  if (t.closest('[data-archjson]')) { exportArchiveJson(); return; }
  if (t.closest('[data-archxlsx]')) { exportArchiveXlsx(); return; }
  if (t.closest('[data-archprint]')) { printReport(); return; }
  if (t.closest('[data-archoff]')) { setArchive(false); return; }
});

syncArchiveChrome();

/* ---------- Sichern und Laden ----------
   Bewusst als Datei und nicht ueber einen Server: Geschmacksdaten sind
   persoenlich, das Repository ist oeffentlich. So bleiben sie auf dem Geraet
   und lassen sich trotzdem zwischen Handy und Laptop bewegen. */

function download(name, text, type) {
  const a = document.createElement('a');
  // text darf auch ein Uint8Array sein - Blob nimmt beides.
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* Alles, was beim Wechsel auf ein neues Geraet mitmuss.

   Version 4 nimmt drei Dinge dazu, die vorher fehlten und die man auf dem
   neuen Geraet von Hand nie wieder hinbekommt: die gespeicherten Filter, die
   Handauswahl im Abendplan und - der eigentliche Grund - die
   MITGLIEDSKENNUNG des Teams. Ohne sie zieht das neue Geraet beim Beitreten
   eine neue, und das alte Dokument spukt monatelang weiter durch die Sicht
   der anderen (siehe team.restore).

   Die Passphrase ist ABSICHTLICH nicht dabei. Sie entschluesselt alles, was
   das Team austauscht; in einer Datei, die per Mail oder Cloud wandert, hat
   sie nichts zu suchen. Beim Einlesen wird sie einmal abgefragt.

   Version 6 nimmt die Nachbewertung aus dem Archiv mit (commit). */
function exportChoice() {
  const c = team && team.config;
  download('reeperbahn-auswahl.json', JSON.stringify({
    kind: 'rbf26-auswahl', version: 6,
    fav: [...fav], seen: [...seen], seenShow: [...seenShow], note, rate, hint, commit,
    revealed: [...revealed],
    filters: savedFilters,
    planPin: [...planPin], planSkip: [...planSkip],
    team: c ? { teamId: c.teamId, memberId: c.memberId, name: c.name } : null,
  }, null, 2), 'application/json');
}

/* Die Team-Identitaet aus einer Sicherung uebernehmen - der Umzugsschritt.

   Bewusst mit Rueckfragen statt stillschweigend: die Datei kann alt sein oder
   von jemand anderem stammen, und ein falsch uebernommenes Team schreibt in
   ein fremdes Dokument. Die Passphrase steht nicht in der Datei (siehe
   exportChoice), sie wird hier einmal eingegeben. */
function restoreTeam(t) {
  if (!t || !t.teamId || !t.memberId || !team) return;
  const now = team.config;
  if (now && now.teamId === t.teamId && now.memberId === t.memberId) return;
  if (now && !confirm(`Dieses Gerät gehört schon zu einem Team (${now.name}). `
      + 'Durch die Sicherung ersetzen?')) return;
  const pass = (prompt('Passphrase des Teams — sie steht aus gutem Grund '
    + 'nicht in der Sicherungsdatei:') || '').trim();
  if (pass.length < 12) {
    alert('Ohne Passphrase kein Team. Die Auswahl ist trotzdem übernommen — '
      + 'das Team lässt sich später über „Einem Team beitreten“ nachholen.');
    return;
  }
  team.restore(t, pass);
  teamInfo();
  runSync(false);
  startPulling();
  alert(`Team übernommen: ${t.name || 'unbenannt'}. Dieses Gerät führt dieselbe `
    + 'Kennung weiter wie das alte — auf der anderen Seite taucht also kein '
    + 'zweiter Eintrag auf. Das alte Gerät sollte jetzt nichts mehr abgleichen: '
    + 'dort „Team verlassen“ drücken.');
}

/* Gesehen-Liste als CSV: das ist die Mitschrift des Festivals, also mit Tag,
   Zeit, Spielort, eigener Note und Notiz - nicht nur Namen. */
function exportSeen() {
  if (!seen.size && !seenShow.size) {
    alert('Noch nichts als gesehen markiert.'); return;
  }
  const rows = [];
  /* Eine Zeile je abgehaktem KONZERT. Wer denselben Act zweimal gesehen hat,
     steht zweimal drin - das ist der Punkt der Mitschrift, und die Spalte
     "Wie oft" sagt es noch einmal in einer Zahl. */
  for (const sh of S.data.shows) {
    const act = S.data.acts[sh.a];
    if (!seenShow.has(String(sh.id))) continue;
    rows.push([
      sh.d || '', sh.tbd ? '' : hhmm(sh.t), act.n,
      sh.v != null ? S.data.venues[sh.v].n : '',
      (act.g || []).map((i) => S.data.genres[i]).join('; '),
      act.c || '', rate[act.id] || '', mineSeenShows(act.id).length,
      (note[act.id] || '').replace(/\s+/g, ' '),
    ]);
  }
  /* Acts, die als gesehen gelten, ohne dass ein Termin benannt ist - der
     Haken auf der Kuenstlerkarte und alles, was vor der Unterscheidung
     gesetzt wurde. Die gehoeren in die Mitschrift, nur eben ohne Tag und
     Uhrzeit: behaupten wuerde die App sonst etwas, das niemand gesagt hat. */
  for (const act of S.data.acts) {
    if (seen.has(act.id) && !mineSeenShows(act.id).length) {
      rows.push(['', '', act.n, '', '', act.c || '', rate[act.id] || '', '',
                 (note[act.id] || '').replace(/\s+/g, ' ')]);
    }
  }
  rows.sort((a, b) => (a[0] + a[1]).localeCompare(b[0] + b[1]) || a[2].localeCompare(b[2]));
  const head = ['Tag', 'Zeit', 'Act', 'Spielort', 'Genres', 'Land', 'Note',
                'Wie oft', 'Notiz'];
  const q = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const csv = '\uFEFF' + [head, ...rows].map((r) => r.map(q).join(';')).join('\r\n');
  download('reeperbahn-gesehen.csv', csv, 'text/csv;charset=utf-8');
}

el.file.addEventListener('change', async () => {
  const f = el.file.files && el.file.files[0];
  if (!f) return;
  let data;
  try { data = JSON.parse(await f.text()); }
  catch (e) { alert('Die Datei ist kein gültiges JSON.'); return; }
  el.file.value = '';

  /* Die Archivdatei traegt alles Eigene unter "mine" - dieselben Felder wie
     die Sicherung, plus das Programm obendrauf. Also auf die Sicherung
     abbilden und denselben Weg gehen. */
  if (data.kind === 'rbf26-archiv' && data.mine) {
    data = { kind: 'rbf26-auswahl', ...data.mine };
  }

  if (data.kind === 'rbf26-auswahl') {
    (data.fav || []).forEach((id) => fav.add(+id));
    (data.seen || []).forEach((id) => seen.add(+id));
    // Ab Version 5: welche EINZELNEN Auftritte abgehakt sind.
    (data.seenShow || []).forEach((id) => seenShow.add(String(id)));
    (data.revealed || []).forEach((id) => revealed.add(+id));
    Object.assign(note, data.note || {});
    Object.assign(rate, data.rate || {});
    Object.assign(hint, data.hint || {});
    // Ab Version 6: die Nachbewertung aus dem Archiv. Nur bereinigte
    // Eintraege, damit eine fremde oder alte Datei nichts Unbekanntes einschleppt.
    if (ARCH && data.commit && typeof data.commit === 'object') {
      for (const [id, c] of Object.entries(data.commit)) {
        const clean = ARCH.cleanCommit(c);
        if (clean) commit[id] = clean;
      }
      saveCommit();
    }
    saveFav(); saveSeen(); saveSeenShow(); saveRevealed();
    store.set('note', note); store.set('rate', rate); store.set('hint', hint);

    // Ab Version 4 (siehe exportChoice): Filter und Handauswahl im Abendplan.
    if (Array.isArray(data.filters) && data.filters.length) {
      const known = new Set(savedFilters.map((f) => f.name));
      for (const f of data.filters) {
        if (f && f.name && !known.has(f.name)) savedFilters.push(f);
      }
      store.set('filters', savedFilters);
      renderSavedFilters();
    }
    (data.planPin || []).forEach((id) => planPin.add(String(id)));
    (data.planSkip || []).forEach((id) => planSkip.add(String(id)));
    if (data.planPin || data.planSkip) savePlanChoice();

    alert('Auswahl übernommen.');
    restoreTeam(data.team);
  } else if (data.suggested) {
    hint = buildHints(data);
    store.set('hint', hint);
    const n = Object.keys(hint).length;
    alert(`${n} Vorschläge übernommen. Deine eigenen Bewertungen bleiben unberührt.`);
  } else {
    alert('Unbekanntes Format. Erwartet wird ein Export dieser App oder ' +
          'taste/suggestions.json.');
    return;
  }
  render();
});

/* Aus taste/suggestions.json ableiten, was in der App angezeigt wird.
   Format 2 bringt die Begruendungen schon mit - dort steht auch, was in der
   offiziellen Playlist bereits entfernt wurde. Aeltere Dateien haben nur
   Punktzahlen, die werden wie bisher umgerechnet. */
function buildHints(data) {
  if (data.hints && Object.keys(data.hints).length) {
    const out = {};
    for (const [id, h] of Object.entries(data.hints)) {
      if (h && h.v) out[id] = { v: h.v, why: String(h.why || '') };
    }
    return out;
  }
  const out = {};
  const refs = data.bio_refs || {};
  const hits = new Set((data.profile_hits || []).map(String));
  const known = data.known || {};
  const evidence = data.evidence || {};

  for (const [id, score] of Object.entries(data.suggested || {})) {
    if (known[id]) continue;                      // schon selbst entschieden
    if (hits.has(id)) {
      out[id] = { v: 'ja', why: 'steht in deiner eigenen Hörplaylist' };
    } else if (refs[id] && refs[id].length) {
      out[id] = { v: 'ja', why: 'Bio nennt ' + refs[id].join(', ') };
    } else if (score >= 0.9 && (evidence[id] || 0) >= (data.min_evidence || 3)) {
      out[id] = { v: 'nein', why: 'Genre, das du durchweg aussortiert hast' };
    }
  }
  return out;
}

$('#btn-theme').addEventListener('click', () => {
  setTheme(THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length]);
});

document.addEventListener('click', (e) => {
  const pick = e.target.closest('[data-theme-set]');
  if (pick) setTheme(pick.dataset.themeSet);
});

/* ---------- Menue ---------- */

$('#btn-menu').addEventListener('click', () => {
  const rated = Object.keys(rate).length;
  $('#m-stats').textContent =
    /* Kuenstler UND Konzerte, sobald sie auseinandergehen - der Unterschied
       ist die Antwort auf "wen haben wir doppelt gesehen". */
    `${fav.size} Favoriten · ${rated} bewertet · ${seen.size} gesehen`
    + (seenShow.size > seen.size ? ` (${seenShow.size} Konzerte)` : '')
    + ` · ${Object.keys(note).length} Notizen`;
  applyTheme();
  partnerInfo();
  teamInfo();
  renderSwipeOpts();
  syncArchiveChrome();
  el.menu.showModal();
  syncDialogCount();
});

el.menu.addEventListener('click', (e) => {
  if (e.target === el.menu) el.menu.close();
});

$('#m-export').addEventListener('click', () => { el.menu.close(); exportChoice(); });
$('#m-import').addEventListener('click', () => { el.menu.close(); el.file.click(); });
$('#m-seen').addEventListener('click', () => { el.menu.close(); exportSeen(); });
/* ---------- Team online ---------- */

function teamInfo() {
  const note = $('#m-team-note');
  const c = team && team.config;
  const on = !!c;
  for (const [id, show] of [['m-sync', on], ['m-team-share', on], ['m-team-leave', on],
                            ['m-team-new', !on], ['m-team-join', !on]]) {
    const b = $('#' + id);
    if (b) b.hidden = !show;
  }
  if (!note) return;
  if (!on) {
    // Deutlich als AUS markieren. Vorher stand hier nur Prosa, und man konnte
    // nicht erkennen, dass gar nichts laeuft - der Austausch ueber Dateien
    // sah aus wie das Ganze.
    note.innerHTML = '<b class="sync-off">Kein Online-Team — es wird nichts '
      + 'abgeglichen.</b><br>„Team einrichten“ drücken und der zweiten Person '
      + 'Beitrittslink und Passphrase geben. Danach läuft der Abgleich von '
      + 'selbst, ohne Dateien.';
    return;
  }
  const ago = lastSyncAt ? relTime(lastSyncAt) : 'noch nicht';
  note.innerHTML = `<b class="sync-on">Abgleich läuft automatisch</b> — `
    + `alle ${PULL_FAST_MS / 1000} Sekunden, wenn etwas passiert, sonst `
    + `alle ${PULL_SLOW_MS / 1000}. `
    + `Letzter Abgleich: ${esc(ago)}.<br>`
    + `Du erscheinst als „${esc(c.name)}“. Ende-zu-Ende verschlüsselt — der `
    + 'Server sieht nur Chiffrat. Wer Link und Passphrase hat, ist im Team.';
}

/* "vor 12 Sekunden" ist beim Hinsehen brauchbarer als eine Uhrzeit. */
function relTime(iso) {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 10) return 'gerade eben';
  if (s < 90) return `vor ${s} Sekunden`;
  const m = Math.round(s / 60);
  if (m < 90) return `vor ${m} Minuten`;
  const h = Math.round(m / 60);
  if (h < 36) return `vor ${h} Stunden`;
  return new Date(iso).toLocaleString('de-DE');
}

/* Die gespeicherten Filter gehen mit ins Team-Dokument. Nicht, damit die
   anderen sie sehen - sondern damit die Pebble-App sie sieht: sie ist ein
   Mitglied desselben Teams und liest die Dokumente der anderen. Das ist der
   einzige Kanal, den Web-App und Uhr ohnehin gemeinsam haben, und er ist
   Ende zu Ende verschluesselt. Ein zweiter waere ein zweiter, der
   kaputtgehen kann.

   Die Suche ist absichtlich nicht Teil eines gespeicherten Filters (siehe
   savedFilters), hier geht also nichts Persoenliches mit. */
function myTeamDoc() {
  return { fav: [...fav], seen: [...seen], seenShow: [...seenShow],
           rate, filters: savedFilters, at: new Date().toISOString() };
}

/* Mehrere Mitglieder werden zu EINER Partneransicht zusammengefasst: fuer zwei
   Personen ist das genau richtig, bei mehr sieht man die Vereinigung. */
function adoptOthers(others) {
  const usable = others.filter((o) => !o.undecryptable);
  if (!usable.length) return 0;
  const merged = { name: usable.map((o) => o.name || 'Team').join(', '),
                   fav: [], seen: [], seenShow: [], rate: {}, members: [] };
  for (const o of usable) {
    for (const id of (o.fav || [])) merged.fav.push(+id);
    for (const id of (o.seen || [])) merged.seen.push(+id);
    // Auftritts-Haken ebenso: "wir waren da" ist eine Team-Aussage.
    for (const id of (o.seenShow || [])) merged.seenShow.push(String(id));
    for (const [id, v] of Object.entries(o.rate || {})) {
      // Bei mehreren Personen gewinnt die bessere Note.
      if (!merged.rate[id] || +v < +merged.rate[id]) merged.rate[id] = +v;
    }
    // Die Pebble-App fuehrt seit 1.2 zwei Noten: die Erwartung vorher und
    // das Urteil nach dem Konzert. Steht ein Urteil da, gilt das Urteil -
    // was jemand vorher erwartet hat, ist danach ohne Belang.
    for (const [id, v] of Object.entries(o.rateSeen || {})) {
      merged.rate[id] = +v;
    }
    /* Die Einzelnoten daneben aufheben. Die Zusammenfassung oben nimmt die
       BESTE Note - daraus laesst sich kein Durchschnitt zurueckrechnen, und
       genau den zeigt die Zeitleiste. Dieselbe Regel wie oben: ein Urteil
       nach dem Konzert ersticht die Erwartung davor. */
    merged.members.push({
      name: o.name || 'Team',
      rate: { ...(o.rate || {}), ...(o.rateSeen || {}) },
    });
  }
  partner = merged;
  store.set('partner', partner);
  return usable.length;
}

/* Woran man erkennt, ob sich auf der Gegenseite etwas getan hat - ohne den
   Zeitstempel, der sich bei jedem Abgleich aendert. */
function partnerSignature() {
  if (!partner) return '';
  return JSON.stringify([partner.name, (partner.fav || []).length,
                         Object.keys(partner.rate || {}).length,
                         (partner.members || []).map(
                           (m) => Object.keys(m.rate || {}).length),
                         (partner.seen || []).length,
                         (partner.seenShow || []).length]);
}

/* Automatischer Abgleich nach eigenen Aenderungen. Ohne das muesste man
   mitten im Konzert daran denken, "Jetzt abgleichen" zu druecken - und genau
   das passiert nicht. Verzoegert, damit schnelles Durchtippen nicht jedes Mal
   einen Schreibzugriff ausloest (KV erlaubt ohnehin nur einen pro Sekunde und
   Schluessel). */
const SYNC_DEBOUNCE_MS = 4000;
let syncTimer = null;

function scheduleSync() {
  if (!team || !team.config) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => runSync(true), SYNC_DEBOUNCE_MS);
}

/* Regelmaessig NUR lesen. Lesen ist billig (100.000/Tag), Schreiben nicht
   (1.000/Tag).

   Das Intervall war 90 Sekunden - und war damit der eigentliche Engpass. Gegen
   die echte API gemessen: eine AENDERUNG an einem bestehenden Eintrag ist nach
   1 Sekunde abrufbar, nur ein NEUER Eintrag braucht rund 30 Sekunden, bis er
   im Verzeichnis auftaucht. Der Speicher war also schnell, das Nachfragen war
   langsam.

   15 Sekunden im Vordergrund, nach 10 Minuten ohne Neuigkeiten auf 60
   Sekunden gedrosselt. Zwei Geraete, die den ganzen Tag offen sind, kommen
   damit auf gut 10.000 Leseanfragen - ein Zehntel des Freibetrags. */
/* Takt. 15 Sekunden waren zu dicht: zusammen mit einer Verzeichnis-Abfrage
   je Takt war der Tagesdeckel des Speichers nach vier Stunden erreicht. Die
   Abfrage ist jetzt weg (siehe runSync), und der Takt geht schneller in den
   Ruhezustand - solange nichts passiert, fragt die App nur noch alle
   anderthalb Minuten. Sobald von der Gegenseite etwas kommt, ist sie wieder
   schnell. */
const PULL_FAST_MS = 20000;
const PULL_SLOW_MS = 90000;
const IDLE_BEFORE_SLOW_MS = 2 * 60 * 1000;
let pullTimer = null;
let lastRemoteChange = 0;

function startPulling() {
  clearInterval(pullTimer);
  if (!team || !team.config) return;
  lastRemoteChange = Date.now();
  let current = PULL_FAST_MS;
  const arm = (ms) => {
    current = ms;
    clearInterval(pullTimer);
    pullTimer = setInterval(tick, ms);
  };
  const tick = () => {
    if (document.visibilityState !== 'visible') return;
    runSync(true, true);
    const idle = Date.now() - lastRemoteChange;
    const want = idle > IDLE_BEFORE_SLOW_MS ? PULL_SLOW_MS : PULL_FAST_MS;
    if (want !== current) arm(want);
  };
  arm(PULL_FAST_MS);
}

/* Ein neuer Beitritt taucht im Verzeichnis erst nach etwa 30 Sekunden auf.
   Nach dem eigenen Hochladen wird deshalb einmal verzoegert nachgefragt -
   sonst sieht man die neue Person erst beim naechsten Takt. */
let catchUpTimer = null;
function scheduleCatchUp() {
  clearTimeout(catchUpTimer);
  catchUpTimer = setTimeout(() => runSync(true, true), 35000);
}

/* Nur hochladen, wenn sich wirklich etwas geaendert hat. Sonst verbraucht
   jeder App-Start einen Schreibzugriff, und die sind knapp. */
let pushedSignature = null;

/* Wen wir schon kennen. Damit holt der Server die Dokumente einzeln statt
   ueber ein Verzeichnis - siehe die Erklaerung in team.js. */
let knownMembers = store.get('teammembers', []) || [];
let lastDiscover = 0;
const DISCOVER_EVERY_MS = 10 * 60 * 1000;

let throttledUntil = 0;

async function runSync(quiet, pullOnly) {
  if (!team || !team.config || syncing) return;
  if (Date.now() < throttledUntil && quiet) return;
  syncing = true;
  const note = $('#m-team-note');
  if (note && !quiet) note.textContent = 'Abgleich läuft …';
  try {
    const doc = myTeamDoc();
    // at ist ein Zeitstempel und aendert sich immer - fuer den Vergleich raus.
    // filters gehoert mit hinein, seit sie im Dokument stehen: sonst
    // entscheidet die Signatur "nichts Neues" und ein frisch gespeicherter
    // Filter wird nie hochgeladen - die Pebble-App saehe ihn nie.
    // seenShow gehoert dazu: den ZWEITEN Auftritt eines Acts abzuhaken
    // aendert an doc.seen nichts - der Act stand schon drin -, und ohne
    // diesen Eintrag ginge die Aenderung nie hoch.
    const sig = JSON.stringify([doc.fav, doc.seen, doc.seenShow,
                                doc.rate, doc.filters]);
    const needPush = !pullOnly && sig !== pushedSignature;
    /* Nach neuen Mitgliedern SUCHEN kostet eine Verzeichnis-Abfrage, und davon
       gibt es nur 1.000 am Tag. Also nur, wenn es einen Grund gibt: wir kennen
       noch niemanden, jemand hat von Hand angestossen, oder es ist zehn
       Minuten her. */
    const discover = !knownMembers.length || !quiet
      || Date.now() - lastDiscover > DISCOVER_EVERY_MS;
    const ids = discover ? null : knownMembers;
    if (discover) lastDiscover = Date.now();
    let others;
    if (needPush) {
      others = await team.sync(doc, ids);
      pushedSignature = sig;
      scheduleCatchUp();
    } else {
      others = await team.pull(ids);
    }
    // Nur ein echtes Suchen darf die Liste ersetzen; eine gezielte Abfrage
    // kann per Bauart niemanden Neues enthalten.
    if (others.listed) {
      const found = others.map((o) => o.id).sort();
      if (JSON.stringify(found) !== JSON.stringify([...knownMembers].sort())) {
        knownMembers = found;
        store.set('teammembers', knownMembers);
      }
    }
    const before = partnerSignature();
    const n = adoptOthers(others);
    const changed = partnerSignature() !== before;
    if (changed) lastRemoteChange = Date.now();
    const undec = others.filter((o) => o.undecryptable).length;
    lastSyncAt = new Date().toISOString();
    store.set('lastsync', lastSyncAt);
    teamInfo();
    partnerInfo();
    metaLine();
    // NUR neu zeichnen, wenn von der Gegenseite wirklich etwas Neues kam.
    // Vorher lief hier alle 15 Sekunden ein voller Neuaufbau der Liste - 111 ms
    // auf einem gebremsten Handy, fuer nichts. Genau das war die spuerbare
    // Traegheit.
    if (changed) render();
    if (!quiet) {
      // Genau sagen, was passiert ist. "Abgeglichen" allein liess offen, ob
      // etwas hochgeladen wurde und ob die Gegenseite ueberhaupt existiert.
      const sent = needPush ? 'Deine Auswahl ist hochgeladen. '
                            : 'Nichts Neues zum Hochladen. ';
      alert(sent + (n
        ? `${n} weitere Person(en) im Team gelesen.`
        + (undec ? ` ${undec} Eintrag/Einträge sind nicht lesbar — dort weicht `
                 + 'die Passphrase ab.' : '')
        : undec
          ? `${undec} Eintrag/Einträge sind nicht lesbar — dort weicht die `
            + 'Passphrase ab. Beide brauchen genau dieselbe.'
          // Nicht "niemand da" behaupten: ein neuer Eintrag taucht im
          // Verzeichnis erst nach etwa 30 Sekunden auf.
          : 'Noch niemand sonst sichtbar. Ein frischer Beitritt braucht rund '
            + 'eine halbe Minute, bis er auf der anderen Seite ankommt — die '
            + 'App fragt von selbst nach.'));
    }
    if (quiet && undec && !n && note) {
      note.textContent = 'Die Gegenseite ist nicht lesbar — dort weicht die '
        + 'Passphrase ab. Beide brauchen genau dieselbe.';
    }
  } catch (err) {
    if (err.status === 429) {
      /* Tagesbudget des Speichers erreicht. Weiter im Sekundentakt zu fragen
         macht es nur schlimmer - also lange Pause und Bescheid sagen. */
      throttledUntil = Date.now() + 30 * 60 * 1000;
      const msg = 'Der Speicher hat sein Tagesbudget erreicht. Der Abgleich '
        + 'pausiert eine halbe Stunde. Deine Auswahl bleibt auf dem Gerät.';
      if (note) note.textContent = msg;
      if (!quiet) alert(msg);
    } else {
      const msg = err.code === 'token_invalid'
        ? 'Die Passphrase passt nicht zu diesem Team.'
        : `Abgleich fehlgeschlagen: ${err.message}`;
      if (note) note.textContent = msg;
      if (!quiet) alert(msg);
    }
  } finally {
    syncing = false;
  }
}

$('#m-team-new').addEventListener('click', async () => {
  const name = (prompt('Wie sollen die anderen dich sehen?', 'Ich') || '').trim();
  if (!name) return;
  const pass = (prompt('Passphrase für das Team. Beide brauchen genau dieselbe.\n'
    + 'Mindestens 12 Zeichen, gern ein Satz.') || '').trim();
  if (pass.length < 12) { alert('Zu kurz — mindestens 12 Zeichen.'); return; }
  team.create(name, pass);
  teamInfo();
  el.menu.close();
  await runSync(false);
  startPulling();
});

$('#m-team-join').addEventListener('click', async () => {
  const raw = (prompt('Beitrittslink oder Team-ID einfügen:') || '').trim();
  const m = raw.match(/[A-Za-z0-9_-]{16,40}$/);
  if (!m) { alert('Darin steckt keine Team-ID.'); return; }
  const name = (prompt('Wie sollen die anderen dich sehen?', 'Ich') || '').trim();
  if (!name) return;
  const pass = (prompt('Passphrase des Teams:') || '').trim();
  if (pass.length < 12) { alert('Zu kurz — mindestens 12 Zeichen.'); return; }
  team.join(m[0], name, pass);
  teamInfo();
  el.menu.close();
  await runSync(false);
  startPulling();
});

$('#m-team-share').addEventListener('click', async () => {
  const c = team.config;
  const link = `${location.origin}${location.pathname}#team=${c.teamId}`;
  try {
    await navigator.clipboard.writeText(link);
    alert('Link kopiert. Die Passphrase NICHT über denselben Kanal schicken — '
        + 'sonst hat ein Mitlesender beides.');
  } catch (e) {
    prompt('Link zum Kopieren:', link);
  }
});

$('#m-team-leave').addEventListener('click', () => {
  if (!confirm('Team verlassen? Deine eigenen Daten bleiben auf diesem Gerät.')) return;
  team.leave();
  clearInterval(pullTimer);
  teamInfo();
  el.menu.close();
  alert('Team verlassen. Das Dokument auf dem Server bleibt bis zum Ablauf liegen.');
});

$('#m-sync').addEventListener('click', () => { el.menu.close(); runSync(false); });

/* ---------- Line-up von Hand abgleichen ----------

   Das Programm kommt einmal pro Nacht frisch von der Festival-Seite: ein
   Lauf holt es ueber deren GraphQL-Schnittstelle, vergleicht mit dem
   letzten Stand und legt das Ergebnis als data/lineup.json ab. Die App
   liest diese Datei.

   Dieser Knopf holt sie JETZT, an jedem Zwischenspeicher vorbei: cache
   'reload' fuer den des Browsers, und am Service Worker vorbei, indem die
   Adresse einen Zeitstempel bekommt - der Worker legt nur ab, was er
   gesehen hat, und eine neue Adresse hat er noch nie gesehen.

   Was er NICHT tut: die Festival-Seite selbst befragen. Das laeuft im
   naechtlichen Lauf und braucht den Python-Teil; aus dem Browser ginge es
   nur ueber einen eigenen Umweg im Worker, weil connect-src 'self' alles
   Fremde verwirft. Der Knopf verspricht deshalb den aktuellen VEROEFFENTLICHTEN
   Stand, nicht den der Website - und sagt das auch. */
async function refreshLineup() {
  const btn = $('#m-refresh');
  const vorher = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Wird geholt…';
  const alt = S.data
    ? { acts: S.data.acts.length, shows: S.data.shows.length,
        at: S.data.generated_at || '' }
    : null;
  try {
    const bust = `?t=${Date.now()}`;
    const res = await fetch(DATA_URL + bust, { cache: 'reload' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const frisch = await res.json();
    if (!looksUsable(frisch)) throw new Error('Die Datei ist unvollständig.');
    S.data = frisch;
    usingFallback = null;
    try { store.set(LAST_GOOD, frisch); } catch (e) { /* Speicher voll */ }
    showsPerAct = null;
    showById = null;
    venueCode = venueCodes(S.data.venues);
    try {
      const r2 = await fetch('data/changes.json' + bust, { cache: 'reload' });
      if (r2.ok) changes = await r2.json();
    } catch (e) { /* Aenderungsliste ist Beiwerk */ }
    renderDays(); renderGenres(); renderVenues(); renderRates();
    render(); metaLine(); showStaleBanner();
    const neu = { acts: S.data.acts.length, shows: S.data.shows.length,
                  at: S.data.generated_at || '' };
    const gleich = alt && alt.at === neu.at;
    el.menu.close();
    alert(gleich
      ? `Schon auf Stand. ${neu.acts} Acts, ${neu.shows} Auftritte, `
        + `Stand ${standText(neu.at)}.`
      : `Neuer Stand geholt: ${neu.acts} Acts (${zahlDiff(alt && alt.acts, neu.acts)}), `
        + `${neu.shows} Auftritte (${zahlDiff(alt && alt.shows, neu.shows)}), `
        + `Stand ${standText(neu.at)}.\n\nWas sich geaendert hat, steht unter `
        + '„Änderungen am Programm“.');
  } catch (err) {
    alert('Abgleich fehlgeschlagen: ' + err.message
      + '\nDer bisherige Stand bleibt unverändert.');
  } finally {
    btn.disabled = false;
    btn.textContent = vorher;
  }
}

const zahlDiff = (a, b) => (a == null || a === b) ? 'unverändert'
  : (b > a ? `+${b - a}` : `${b - a}`);
const standText = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !isNaN(d) ? d.toLocaleString('de-DE') : 'unbekannt';
};

$('#m-refresh').addEventListener('click', refreshLineup);

$('#m-plan').addEventListener('click', () => { el.menu.close(); showPlan(true); });
$('#m-news').addEventListener('click', () => { el.menu.close(); showNews(true); });

for (const id of ['plan-max', 'plan-set', 'plan-ovl', 'plan-fav', 'plan-team']) {
  const node = $('#' + id);
  if (node) node.addEventListener('change', renderPlan);
}
$('#plan-timeline').addEventListener('click', (e) => {
  showTimeline(e.currentTarget.getAttribute('aria-pressed') !== 'true');
});

/* ---------- Wischen im Abendplan ----------
   Eigene, immer aktive Geste - nicht die aus der Liste. Die ist abgeschaltet
   und aendert Bewertungen; hier wird nur zwischen gleichzeitig laufenden Acts
   umgeschaltet, und das ist mit einem Tipper auf den Zaehler jederzeit
   zuruecknehmbar.

   Dieselbe Richtungslogik wie in der Liste: erst ab einer klar waagerechten
   Bewegung uebernehmen, sonst verrutscht jeder Scrollversuch die Station. */
let psw = null;
const PLAN_SWIPE_DIST = 64;

el.planBody.addEventListener('touchstart', (e) => {
  if (e.touches.length !== 1) return;
  const stop = e.target.closest && e.target.closest('.stop[data-stop]');
  if (!stop || e.target.closest('.pill, .row-fav, .row-play, .venue')) return;
  psw = { stop, id: stop.dataset.stop, x0: e.touches[0].clientX,
          y0: e.touches[0].clientY, dx: 0, active: false };
}, { passive: true });

el.planBody.addEventListener('touchmove', (e) => {
  if (!psw || e.touches.length !== 1) return;
  const dx = e.touches[0].clientX - psw.x0;
  const dy = e.touches[0].clientY - psw.y0;
  if (!psw.active) {
    if (Math.abs(dy) > Math.abs(dx) || Math.abs(dx) < 12) {
      if (Math.abs(dy) > 12) planSwipeCancel();
      return;
    }
    if (!planRing(psw.id)) { planSwipeCancel(); return; }  // nichts Paralleles
    psw.active = true;
    psw.stop.classList.add('swapping');
  }
  psw.dx = dx;
  psw.stop.style.transform = `translateX(${dx}px)`;
  psw.stop.classList.toggle('armed', Math.abs(dx) >= PLAN_SWIPE_DIST);
  paintPeek(dx);
}, { passive: true });

/* Der naechste Act schiebt sich von der Seite herein, wie an einem Rad.
   Ohne das war der Wisch eine Wette: man gab die Station aus der Hand und
   sah erst nach dem Loslassen, was man bekommt.

   Als eigenes Element ueber der Liste, nicht als Geschwisterzeile: eine
   zweite Zeile im Fluss wuerde alles darunter verschieben, und der naechste
   Neuaufbau zieht sie mitten in der Geste weg. */
function paintPeek(dx) {
  const peek = el.swapPeek;
  const dir = dx < 0 ? 1 : -1;
  if (dir !== psw.dir) {
    psw.dir = dir;
    const r = planRing(psw.id);
    const next = r && r.ring[((dir % r.ring.length) + r.ring.length) % r.ring.length];
    const sh = next && showMap().get(String(next.id));
    if (!sh) { peek.hidden = true; psw.peek = false; return; }
    peek.innerHTML = `<div class="stop"><span class="stop-no">↻</span>
      ${row(sh, S.data.acts[sh.a])}<span class="stop-acts"></span></div>`;
    psw.peek = true;
  }
  if (!psw.peek) return;
  // Die eigene Verschiebung herausrechnen: die Station traegt den Versatz
  // schon, ihr Rechteck ist also mitgewandert.
  const r = psw.stop.getBoundingClientRect();
  const left = r.left - dx;
  peek.hidden = false;
  peek.style.top = `${r.top}px`;
  peek.style.width = `${r.width}px`;
  peek.style.height = `${r.height}px`;
  peek.style.left = `${left + dx + (dx < 0 ? r.width : -r.width)}px`;
}

function planSwipeCancel() {
  if (!psw) return;
  psw.stop.style.transform = '';
  psw.stop.classList.remove('swapping', 'armed');
  el.swapPeek.hidden = true;
  psw = null;
}

el.planBody.addEventListener('touchend', () => {
  if (!psw) return;
  const { dx, id, active } = psw;
  planSwipeCancel();
  if (!active || Math.abs(dx) < PLAN_SWIPE_DIST) return;
  suppressClickUntil = Date.now() + 350;
  planSwap(id, dx < 0 ? 1 : -1);
}, { passive: true });

el.planBody.addEventListener('touchcancel', planSwipeCancel, { passive: true });

/* Der Wisch endet auf der Station und waere sonst ein Tipper auf die Zeile. */
el.planBody.addEventListener('click', (e) => {
  if (Date.now() < suppressClickUntil) { e.stopPropagation(); e.preventDefault(); }
}, true);
$('#plan-map').addEventListener('click', showRoute);
$('#plan-ics').addEventListener('click', () => {
  if (!lastPlan || !lastPlan.stops.length) { alert('Es gibt noch keinen Plan.'); return; }
  const shows = lastPlan.stops.map((s) => {
    const sh = S.data.shows.find((x) => x.id === s.id);
    const act = S.data.acts[sh.a];
    return {
      artist: act.n, start: sh.t, ext_id: sh.id,
      venue: sh.v != null ? S.data.venues[sh.v].n : null,
      genres: (act.g || []).map((i) => S.data.genres[i]),
      country: act.c, url: act.url, time_tbd: false,
    };
  });
  // Der ICS-Bau steckt im Python-Teil; hier die schlanke Variante.
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = (iso) => {
    const d = new Date(iso);
    return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`
      + `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
  };
  const esc2 = (t) => String(t || '').replace(/([,;\\])/g, '\\$1');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//rbf-lineup//DE',
                 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Reeperbahn Abendplan'];
  const opts = planOptions();
  for (const s of shows) {
    const endMs = new Date(s.start).getTime() + opts.setMinutes * 60000;
    lines.push('BEGIN:VEVENT', `UID:${s.ext_id}@rbf-plan`,
      `DTSTAMP:${stamp(new Date().toISOString())}`,
      `DTSTART:${stamp(s.start)}`, `DTEND:${stamp(new Date(endMs).toISOString())}`,
      `SUMMARY:${esc2(s.artist)}`, `LOCATION:${esc2(s.venue || '')}`,
      `DESCRIPTION:${esc2((s.genres || []).join(', '))}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  download('reeperbahn-abendplan.ics', lines.join('\r\n') + '\r\n', 'text/calendar');
});

$('#m-partner').addEventListener('click', () => el.filePartner.click());
$('#m-partner-clear').addEventListener('click', () => {
  partner = null;
  store.set('partner', null);
  S.teamOnly = false;
  filterKeep.clear();
  $('#f-team').setAttribute('aria-pressed', 'false');
  partnerInfo();
  render();
});

function partnerName() {
  return (partner && partner.name) || 'Partner:in';
}

function partnerInfo() {
  const note = $('#m-partner-note');
  const clear = $('#m-partner-clear');
  if (!note) return;
  const online = !!(team && team.config);
  if (!partner) {
    clear.hidden = true;
    note.textContent = online
      ? 'Von der anderen Seite ist noch nichts angekommen. Sobald sie dem Team '
        + 'beigetreten ist und etwas bewertet, erscheint es hier von selbst — '
        + 'ohne Datei.'
      : 'Noch nichts von der anderen Seite. Mit einem Online-Team geht das von '
        + 'selbst; ohne Team über „Auswahl sichern“ und die Datei austauschen.';
    return;
  }
  clear.hidden = false;
  const both = S.data
    ? S.data.acts.filter((a) => bothWant(a.id)).length : 0;
  note.textContent = `${partnerName()}: ${(partner.fav || []).length} Favoriten, `
    + `${Object.keys(partner.rate || {}).length} bewertet, `
    + `${(partner.seen || []).length} gesehen · ${both} Acts wollt ihr beide sehen.`
    + (online && lastSyncAt ? ` · Stand ${relTime(lastSyncAt)}` : '');
}

el.filePartner.addEventListener('change', async () => {
  const f = el.filePartner.files && el.filePartner.files[0];
  if (!f) return;
  let data;
  try { data = JSON.parse(await f.text()); }
  catch (err) { alert('Die Datei ist kein gültiges JSON.'); return; }
  el.filePartner.value = '';
  if (data.kind !== 'rbf26-auswahl') {
    alert('Das ist kein Export dieser App. Die Partner:in muss im Menü '
        + '„Auswahl sichern“ verwenden.');
    return;
  }
  // Der Name wird erfragt, nicht geraten - die Datei enthaelt keinen.
  const name = (prompt('Wie soll die Person heißen?', data.name || 'Partner:in')
    || 'Partner:in').slice(0, 24);
  partner = {
    name,
    fav: (data.fav || []).map(Number),
    seen: (data.seen || []).map(Number),
    seenShow: (data.seenShow || []).map(String),
    rate: data.rate || {},
    // Auch eine einzelne Person ist ein Mitglied - sonst haette der
    // Durchschnitt in der Zeitleiste ausgerechnet im haeufigsten Fall
    // (zu zweit, per Datei) nichts zu mitteln.
    members: [{ name, rate: data.rate || {} }],
    loaded_at: new Date().toISOString().slice(0, 16).replace('T', ' '),
  };
  store.set('partner', partner);
  partnerInfo();
  render();
  alert(`${name} übernommen. Der Filter „Beide“ zeigt jetzt, wo ihr euch einig seid.`);
});

if ('serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

/* Beitrittslink: #team=... im Fragment aufgreifen, aber nichts ohne Zutun
   speichern - die Passphrase fehlt ja noch. */
(function fromLink() {
  const m = location.hash.match(/team=([A-Za-z0-9_-]{16,40})/);
  if (!m || !team || team.config) return;
  addEventListener('load', () => {
    if (!confirm('Dieser Link lädt dich in ein Team ein. Beitreten?')) return;
    history.replaceState(null, '', location.pathname);
    $('#m-team-join').click();
  });
})();

/* Wechselt man weg, bevor die Verzoegerung abgelaufen ist, waere die
   Aenderung sonst erst beim naechsten Start draussen. */
addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    // Ausstehende eigene Aenderung noch mitnehmen.
    if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; runSync(true); }
  } else {
    runSync(true, true);   // zurueck im Bild: nur lesen
  }
});

$('#player-close').addEventListener('click', closePlayer);

/* ---------- Wischen auf Kuenstlerzeilen ----------
   Nach rechts: Bewertung waehlen. Nach links: als gesehen markieren.
   Beide Richtungen sind im Menue umstellbar.

   Bewusst OHNE Huellelement pro Zeile: das haette jede CSS-Regel und jeden
   Test getroffen, der auf "#list > .row" baut. Stattdessen wird die Zeile
   selbst verschoben und EIN gemeinsames Feld dahintergelegt, positioniert
   nach der Bounding-Box der Zeile.

   Kein preventDefault noetig: "touch-action: pan-y pinch-zoom" auf der Zeile
   sagt dem Browser, dass senkrecht gescrollt und gezoomt werden darf,
   waagerecht aber nicht - er ueberlaesst uns die Richtung von selbst. Damit
   koennen alle Zuhoerer passiv bleiben, was auf schwachen Geraeten den
   Unterschied macht. */
/* Wischen ist AUSGESCHALTET. Die Mechanik bleibt vollstaendig erhalten -
   sie taugt spaeter fuer etwas anderes -, aber sie loest nichts mehr aus, bis
   man sie im Menue einschaltet. Bewertet wird jetzt in der Anspielleiste,
   dafuer braucht es keine Geste. */
const SWIPE_DEFAULTS = { on: false, left: 'seen', right: 'quick', dist: 72,
                         v: 2 };
const SWIPE_ACTIONS = {
  seen: { icon: '✓', text: 'Gesehen', cls: 'act-seen' },
  fav: { icon: '♥', text: 'Favorit', cls: 'act-fav' },
  rate1: { icon: '1', text: 'Note 1', cls: 'act-r1' },
  rate5: { icon: '5', text: 'Note 5', cls: 'act-r5' },
  quick: { icon: '★', text: 'Bewerten', cls: 'act-quick' },
  off: null,
};
let swipeCfg = Object.assign({}, SWIPE_DEFAULTS, store.get('swipe', {}) || {});
/* Einmalig abschalten, auch bei denen, die es schon eingeschaltet gespeichert
   haben. Wer es danach im Menue wieder anmacht, behaelt das - die Marke v
   verhindert, dass ihm hier ein zweites Mal dazwischengeredet wird. */
if (swipeCfg.v !== 2) {
  swipeCfg = Object.assign({}, swipeCfg, { on: false, v: 2 });
  store.set('swipe', swipeCfg);
}

/* Zeilen, deren Beruehrung auf einem eigenen Bedienelement beginnt, wischen
   nicht - sonst kaeme man an Herz und Play nicht mehr sauber heran. */
const SWIPE_SKIP = '.row-fav, .row-play, .venue, .tag';

let sw = null;                 // laufende Geste
let suppressClickUntil = 0;    // ein Wisch darf die Zeile nicht oeffnen

function swipeActionFor(dx) {
  return SWIPE_ACTIONS[dx > 0 ? swipeCfg.right : swipeCfg.left] || null;
}

function swipePaint(dx) {
  const box = el.swipe;
  const act = swipeActionFor(dx);
  const armed = Math.abs(dx) >= swipeCfg.dist;
  /* Die Position JEDES Mal neu bestimmen. Vorher wurde sie einmal beim
     Beruehren gemerkt - aber eine Geste beginnt oft senkrecht, der Browser
     scrollt noch ein Stueck, und danach klebte das Feld an einer alten
     Bildschirmposition: es lag ueber einer voelligt anderen Zeile.
     Ein getBoundingClientRect pro Bewegung ist billig, die Zeile ist ja
     schon vermessen. */
  const r = sw.row.getBoundingClientRect();
  box.style.top = `${r.top}px`;
  box.style.left = `${r.left - dx}px`;
  box.style.width = `${r.width}px`;
  box.style.height = `${r.height}px`;
  box.className = 'swipe'
    + (act ? ' ' + act.cls : ' act-none')
    + (dx > 0 ? ' from-left' : ' from-right')
    + (armed ? ' armed' : '');
  box.querySelector('.swipe-icon').textContent = act ? act.icon : '·';
  box.querySelector('.swipe-text').textContent = act ? act.text : '—';
  sw.row.style.transform = `translateX(${dx}px)`;
}

function swipeStart(row, touch) {
  // Die Zeile IST ein Auftritt - fuer "gesehen" ist genau das die Aussage,
  // nicht "diesen Kuenstler irgendwann".
  sw = { row, ai: +row.dataset.act, sid: row.dataset.show,
         x0: touch.clientX, y0: touch.clientY, dx: 0, active: false };
}

function swipeCancel() {
  if (!sw) return;
  // Die Zeile kann inzwischen ausgetauscht sein (ein Neuaufbau ersetzt das
  // Element). Dann steckt der Versatz noch an einer Zeile, die keiner mehr
  // sieht - und an der neuen darf keiner haengen. Also beides aufraeumen.
  sw.row.style.transform = '';
  sw.row.classList.remove('swiping');
  for (const stale of el.list.querySelectorAll('.row.swiping')) {
    stale.style.transform = '';
    stale.classList.remove('swiping');
  }
  el.swipe.hidden = true;
  sw = null;
  // Ein waehrend der Geste aufgeschobener Neuaufbau wird jetzt nachgeholt.
  if (renderPending) render();
}

function swipeFinish() {
  if (!sw) return;
  const { dx, ai, sid } = sw;
  const far = Math.abs(dx) >= swipeCfg.dist;
  const active = sw.active;
  swipeCancel();
  if (!active) return;
  // Nur den Klick der Geste selbst abfangen - der kommt in wenigen
  // Millisekunden. 500 ms hatten auch einen echten Tipper danach
  // verschluckt.
  suppressClickUntil = Date.now() + 350;
  if (far) runSwipeAction(dx > 0 ? swipeCfg.right : swipeCfg.left, ai, sid);
}

function runSwipeAction(key, ai, sid) {
  const act = S.data.acts[ai];
  if (!act || key === 'off') return;
  const id = act.id;
  if (key === 'quick') { openQuick(ai); return; }
  if (key === 'fav') {
    const was = fav.has(id);
    was ? fav.delete(id) : fav.add(id);
    saveFav(); scheduleSync(); refreshAct(ai);
    toast(`${act.n}: ${was ? 'kein Favorit mehr' : 'als Favorit gemerkt'}`, 3200,
          () => { was ? fav.add(id) : fav.delete(id);
                  saveFav(); scheduleSync(); refreshAct(ai); });
    return;
  }
  if (key === 'seen') {
    // Abgehakt wird dieser Auftritt. Ohne Kennung (sollte nicht vorkommen)
    // bleibt der alte Weg ueber den Act.
    if (!sid) {
      const was = seen.has(id);
      was ? seen.delete(id) : seen.add(id);
      saveSeen(); scheduleSync(); refreshAct(ai);
      return;
    }
    const jetzt = toggleSeenShow(sid, id);
    scheduleSync(); refreshAct(ai);
    const sh = showMap().get(String(sid));
    const wann = sh ? ` (${dayLabel(sh)}${sh.tbd ? '' : ' ' + hhmm(sh.t)})` : '';
    toast(`${act.n}${wann}: ${jetzt ? 'als gesehen markiert' : 'nicht mehr als gesehen'}`,
          3200,
          () => { toggleSeenShow(sid, id); scheduleSync(); refreshAct(ai); });
    return;
  }
  const want = key === 'rate1' ? 1 : 5;
  const before = rate[id];
  if (+before === want) delete rate[id]; else rate[id] = want;
  store.set('rate', rate); noteOwnRating(id); scheduleSync(); refreshAct(ai);
  toast(`${act.n}: ${rate[id] ? 'Note ' + rateText(rate[id]) : 'Note entfernt'}`, 3200,
        () => {
          if (before === undefined) delete rate[id]; else rate[id] = before;
          store.set('rate', rate); scheduleSync(); refreshAct(ai);
        });
}

el.list.addEventListener('touchstart', (e) => {
  if (!swipeCfg.on || e.touches.length !== 1) return;
  // Eine haengengebliebene Geste aufraeumen statt die neue abzulehnen. Geht
  // ein touchend verloren - Browser brechen eine Beruehrung auch mal ohne
  // Ereignis ab -, waere sonst bis zum Neuladen kein Wischen mehr moeglich.
  if (sw) swipeCancel();
  const row = e.target.closest && e.target.closest('.row');
  if (!row || e.target.closest(SWIPE_SKIP)) return;
  swipeStart(row, e.touches[0]);
}, { passive: true });

el.list.addEventListener('touchmove', (e) => {
  if (!sw || e.touches.length !== 1) return;
  const t = e.touches[0];
  const dx = t.clientX - sw.x0;
  const dy = t.clientY - sw.y0;
  if (!sw.active) {
    // Erst ab einer klar waagerechten Bewegung uebernehmen. Ohne das
    // verrutscht jeder Scrollversuch die Zeile.
    if (Math.abs(dy) > Math.abs(dx) || Math.abs(dx) < 12) {
      if (Math.abs(dy) > 12) swipeCancel();
      return;
    }
    sw.active = true;
    sw.row.classList.add('swiping');
    el.swipe.hidden = false;
  }
  sw.dx = dx;
  swipePaint(dx);
}, { passive: true });

el.list.addEventListener('touchend', swipeFinish, { passive: true });
el.list.addEventListener('touchcancel', swipeCancel, { passive: true });

/* Ein Wisch endet auf der Zeile und wuerde sonst als Tipper gelten. Der
   Abfang laeuft in der Erfassungsphase, damit er vor jedem anderen
   Zuhoerer greift. */
el.list.addEventListener('click', (e) => {
  if (Date.now() < suppressClickUntil) {
    e.stopPropagation();
    e.preventDefault();
  }
}, true);

/* ---------- Schnellbewertung ---------- */

let quickAct = null;

/* Mit danach=true ist es die Nachbetrachtung: eben gesehen, wie war es?
   Dieselbe Skala wie vorher - was man nach dem Konzert vergibt, ist die
   Note, die dann gilt; zwei Skalen nebeneinander waeren nur Buchhaltung.
   Anders ist nur der Anlass, und der gehoert drangeschrieben. */
function openQuick(ai, danach = false) {
  const act = S.data.acts[ai];
  if (!act) return;
  quickAct = ai;
  $('#quick-name').textContent = act.n;
  const sub = $('#quick-sub');
  sub.hidden = !danach;
  if (danach) {
    sub.textContent = rate[act.id]
      ? `Gesehen. Wie war es wirklich? Vorher stand hier Note ${rateText(rate[act.id])}.`
      : 'Gesehen. Wie war es?';
  }
  // Dieselben data-r-Knoepfe wie im Detaildialog. Erst hatten sie data-qr,
  // damit der gemeinsame Zuhoerer sie nicht faengt - aber das CSS zielt auf
  // data-r, also fehlte der farbige Grund und eine gesetzte Note war dunkel
  // auf dunkel, also unsichtbar. Jetzt liest der Zuhoerer den Act vom
  // Dialog, und beide benutzen dieselben Knoepfe und dasselbe CSS.
  el.quick.dataset.act = act.id;
  el.quick.dataset.ai = ai;
  $('#quick-rate').innerHTML = RATES.map(([k, label]) =>
    `<button data-r="${k}" class="${Number.isInteger(k) ? '' : 'is-half'}"
      aria-pressed="${+rate[act.id] === k}"
      aria-label="${rateText(k)} - ${label}"><b>${rateText(k)}</b><small
      >${esc(label)}</small></button>`).join('');
  $('#quick-fav').setAttribute('aria-pressed', String(fav.has(act.id)));
  $('#quick-clear').hidden = !rate[act.id];
  el.quick.showModal();
  syncDialogCount();
}

/* Die Noten selbst macht der gemeinsame data-r-Zuhoerer. Hier bleibt nur,
   was es im Detaildialog nicht gibt. */
el.quick.addEventListener('click', (e) => {
  if (quickAct == null) return;
  const id = S.data.acts[quickAct].id;
  if (e.target.closest('#quick-fav')) {
    fav.has(id) ? fav.delete(id) : fav.add(id);
    saveFav(); scheduleSync(); refreshAct(quickAct);
    $('#quick-fav').setAttribute('aria-pressed', String(fav.has(id)));
    return;
  }
  if (e.target.closest('#quick-clear')) {
    delete rate[id];
    store.set('rate', rate); scheduleSync(); refreshAct(quickAct);
    el.quick.close();
  }
});

/* ---------- Einstellungen zum Wischen ---------- */

function renderSwipeOpts() {
  $('#sw-on').checked = !!swipeCfg.on;
  $('#sw-left').value = swipeCfg.left;
  $('#sw-right').value = swipeCfg.right;
  $('#sw-dist').value = String(swipeCfg.dist);
}

for (const [id, key] of [['sw-on', 'on'], ['sw-left', 'left'],
                         ['sw-right', 'right'], ['sw-dist', 'dist']]) {
  $('#' + id).addEventListener('change', (e) => {
    swipeCfg[key] = key === 'on' ? e.target.checked
      : key === 'dist' ? +e.target.value : e.target.value;
    store.set('swipe', swipeCfg);
  });
}

/* ---------- Zurueck-Taste und Zurueck-Geste ----------
   Ohne das verlaesst ein Wisch von der Kante die App, obwohl gerade nur ein
   Dialog offen ist. Der Trick: beim Start einen Eintrag in die Historie
   legen. Jedes Zurueck poppt ihn, wir raeumen eine Ebene auf und legen ihn
   neu - erst wenn nichts mehr offen ist UND wir vorgewarnt haben, legen wir
   ihn nicht neu, und das naechste Zurueck verlaesst die App wirklich. */
let leaveArmed = false;
let leaveTimer = null;

/* Was das Zurueck der Reihe nach schliesst. Erste zutreffende Ebene gewinnt. */
function closeOneLayer() {
  if (el.quick.open) { el.quick.close(); return true; }
  if (el.tlmenu.open) { el.tlmenu.close(); return true; }
  if (el.detail.open) { el.detail.close(); return true; }
  if (el.menu.open) { el.menu.close(); return true; }
  if (!el.player.hidden) { closePlayer(); return true; }
  if (BOXES.some((n) => !el[n].hidden)) { openBox(null); return true; }
  if (S.newsOn) { showNews(false); return true; }
  if (S.planOn) { showPlan(false); return true; }
  if (S.mapOn) { setMap(false); return true; }
  if (!el.searchbar.hidden) { setSearch(false); return true; }
  return false;
}

/* Der Wachposten wird VERZOEGERT neu gelegt, nicht synchron im Handler.
   history.pushState() mitten in der Abarbeitung von popstate ist in Firefox
   fuer Android eine bekannt wacklige Stelle. Der gemeinsame Timer sorgt
   ausserdem dafuer, dass zwei Aufrufe im selben Durchlauf zu EINEM Eintrag
   werden - sonst braeuchte es hinterher zwei Zurueck fuer eine Ebene. */
let guardTimer = null;
function rearmGuard() {
  clearTimeout(guardTimer);
  guardTimer = setTimeout(() => {
    try { history.pushState({ rbf: 'guard' }, ''); } catch (e) { /* egal */ }
  }, 0);
}

/* Browser schliessen einen modalen Dialog beim Zurueck teils SELBST. Chrome
   verbraucht den Druck dabei und loest kein popstate aus, Firefox fuer
   Android loest es zusaetzlich aus. Ohne Gegenmassnahme geht dort eine Ebene
   zu viel zu.

   Erkannt wird das durch ZAEHLEN, nicht ueber das close-Ereignis. Das kommt
   erst im naechsten Durchlauf - ein Zeitstempel daraus ist zum Zeitpunkt des
   popstate noch leer. Genau daran ist mein erster Versuch gescheitert, und
   in echtem Firefox waere er genauso gescheitert. Der Vergleich unten ist
   synchron. */
const DIALOGS = [el.detail, el.menu, el.quick, el.tlmenu];
let dialogsOpen = 0;
function syncDialogCount() {
  dialogsOpen = DIALOGS.filter((d) => d.open).length;
}
for (const dlg of DIALOGS) dlg.addEventListener('close', syncDialogCount);

history.replaceState({ rbf: 'base' }, '');
history.pushState({ rbf: 'guard' }, '');

addEventListener('popstate', () => {
  // Weniger Dialoge offen als zuletzt bekannt? Dann hat der Browser selbst
  // einen geschlossen, und diese Ebene ist schon verbraucht.
  const nowOpen = DIALOGS.filter((d) => d.open).length;
  if (nowOpen < dialogsOpen) { dialogsOpen = nowOpen; rearmGuard(); return; }
  if (closeOneLayer()) { syncDialogCount(); rearmGuard(); return; }
  if (!leaveArmed) {
    leaveArmed = true;
    toast('Nochmal zurück zum Verlassen der App', 2600);
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => { leaveArmed = false; }, 2600);
    rearmGuard();
    return;
  }
  // Vorgewarnt und nichts mehr offen: nichts neu auflegen, der Browser geht.
});

/* Erst das Programm, dann die Aenderungen: die Liste soll nicht auf eine
   Zusatzdatei warten. Danach einmal neu zeichnen, damit die Marken sitzen. */
load().then(() => {
  if (team && team.config) { runSync(true); startPulling(); }
  return loadChanges();
}).then(() => {
  if (S.data && changeByShow.size) render();
});
