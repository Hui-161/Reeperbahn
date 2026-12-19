/* Die gut Bewerteten als Spotify-Playlist. Anmeldung wie auf der
   Einstellungsseite der Uhr: Authorization Code mit PKCE, also OHNE
   Client-Secret - im Browser gaebe es keinen Ort, an dem es geheim bliebe.
   Die Client-ID ist kein Geheimnis, steht aber trotzdem nicht im Repository:
   jede Person traegt die ihrer eigenen Spotify-App ein.
   Der Zugang lebt nur fuer diese Sitzung (sessionStorage), ein dauerhaftes
   Token wird nicht aufbewahrt.

   NICHT gegen das echte Spotify geprueft (von der Entwicklungsumgebung aus
   nicht erreichbar). Spotify hat seine Schnittstelle mehrfach umgebaut; wo
   es zwei bekannte Wege gibt, wird der neue versucht und bei 403/404/410 der
   alte genommen. */
export const SCOPE = 'playlist-modify-private';
const KONTO = 'https://accounts.spotify.com', API = 'https://api.spotify.com/v1';

export const clientIdGueltig = (s) => /^[0-9a-f]{32}$/i.test(String(s || '').trim());
export function artistId(url) {
  const m = String(url || '').match(/spotify\.com\/(?:intl-[a-z]+\/)?artist\/([A-Za-z0-9]{22})/);
  return m ? m[1] : null;
}
export function b64url(buf) {
  let s = '';
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function zufall(n = 64) {
  const b = new Uint8Array(n); crypto.getRandomValues(b);
  return b64url(b).slice(0, 96);
}
export async function anmeldeAdresse(clientId, redirect, verifier, state) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return `${KONTO}/authorize?` + new URLSearchParams({ response_type: 'code', client_id: clientId, scope: SCOPE,
    redirect_uri: redirect, state, code_challenge_method: 'S256', code_challenge: b64url(digest) });
}
export async function tokenHolen(holen, { code, clientId, redirect, verifier }) {
  const res = await holen(`${KONTO}/api/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: clientId, code_verifier: verifier }) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.access_token) throw new Error(d.error_description || d.error || `HTTP ${res.status}`);
  return d.access_token;
}

/* Welche Acts in die Playlist kommen: Note bis zur Grenze (kleiner ist
   besser) oder nur Favoriten; die besten zuerst. Ohne Spotify-Kennung
   faellt ein Act heraus und wird gezaehlt. */
export function wahl(data, mine, { bis = 2, nurFav = false } = {}) {
  const passend = data.acts.filter((a) => (nurFav ? mine.fav.has(a.id) : (+mine.rate[a.id] || 9) <= bis))
    .sort((x, y) => ((+mine.rate[x.id] || 9) - (+mine.rate[y.id] || 9)) || x.n.localeCompare(y.n, 'de'));
  const acts = passend.filter((a) => artistId(a.sp));
  return { acts, ohne: passend.length - acts.length };
}

const ALT = new Set([403, 404, 405, 410]);
/* Legt die Playlist an. `fortschritt(i, n)` meldet sich je Act. Liefert
   { url, titel, stuecke, leer } - leer sind Acts, zu denen nichts kam. */
export async function playlistBauen(holen, token, acts, { name, jeAct = 2, fortschritt = () => {} }) {
  const ruf = async (pfad, opt = {}) => {
    for (let versuch = 0; ; versuch++) {
      const res = await holen(pfad.startsWith('http') ? pfad : API + pfad, { ...opt,
        headers: { Authorization: `Bearer ${token}`, ...(opt.body ? { 'Content-Type': 'application/json' } : {}) } });
      if (res.status === 429 && versuch < 3) {      // Spotify bremst: so lange warten, wie es verlangt (hoechstens 10 s)
        await new Promise((r) => setTimeout(r, Math.min(10, +res.headers.get('Retry-After') || 1) * 1000));
        continue;
      }
      return res;
    }
  };
  const json = async (res) => { if (!res.ok) throw new Error(`Spotify antwortet mit ${res.status}`); return res.json(); };
  const uris = [], leer = [];
  let suchen = false;      // einmal abgelehnt, dann gleich der andere Weg
  for (let i = 0; i < acts.length; i++) {
    fortschritt(i, acts.length);
    const id = artistId(acts[i].sp);
    let stuecke = [];
    if (!suchen) {
      const res = await ruf(`/artists/${id}/top-tracks?market=DE`);
      if (res.status === 401) throw new Error('Die Anmeldung ist abgelaufen.');
      if (ALT.has(res.status)) suchen = true; else stuecke = (await json(res)).tracks || [];
    }
    if (suchen) {
      const d = await json(await ruf(`/search?type=track&limit=10&market=DE&q=${encodeURIComponent(`artist:"${acts[i].n}"`)}`));
      stuecke = ((d.tracks && d.tracks.items) || []).filter((t) => (t.artists || []).some((x) => x.id === id));
    }
    const neu = stuecke.slice(0, jeAct).map((t) => t.uri).filter(Boolean);
    if (neu.length) uris.push(...neu); else leer.push(acts[i].n);
  }
  fortschritt(acts.length, acts.length);
  if (!uris.length) throw new Error('Zu keinem der Acts hat Spotify Stücke geliefert.');
  const rumpf = JSON.stringify({ name, public: false, description: 'Aus der Reeperbahn-App' });
  let res = await ruf('/me/playlists', { method: 'POST', body: rumpf });
  if (ALT.has(res.status)) {
    const ich = await json(await ruf('/me'));
    res = await ruf(`/users/${encodeURIComponent(ich.id)}/playlists`, { method: 'POST', body: rumpf });
  }
  const liste = await json(res);
  let weg = 'items';
  for (let i = 0; i < uris.length; i += 100) {
    const body = JSON.stringify({ uris: uris.slice(i, i + 100) });
    res = await ruf(`/playlists/${liste.id}/${weg}`, { method: 'POST', body });
    if (ALT.has(res.status) && weg === 'items') { weg = 'tracks'; res = await ruf(`/playlists/${liste.id}/${weg}`, { method: 'POST', body }); }
    await json(res);
  }
  return { url: (liste.external_urls && liste.external_urls.spotify) || `https://open.spotify.com/playlist/${liste.id}`,
           titel: name, stuecke: uris.length, leer };
}
