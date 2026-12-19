/* Prueft die Spotify-Playlist gegen ein nachgebildetes Spotify - das echte
   ist von hier nicht erreichbar.  node tests27/test_spotify.mjs */
import { wahl, artistId, clientIdGueltig, anmeldeAdresse, tokenHolen, playlistBauen, zufall, SCOPE } from '../web/2027/js/spotify.js';

let fails = 0;
const ok = (name, cond, extra = '') => { console.log((cond ? '  OK   ' : '  FAIL ') + name + (extra ? '  ' + extra : '')); if (!cond) fails++; };
const sp = (c) => `https://open.spotify.com/intl-de/artist/${String(c).repeat(22)}?si=x`;
const data = { acts: [{ id: 1, n: 'Alpha', sp: sp('a') }, { id: 2, n: 'Beta', sp: sp('b') }, { id: 3, n: 'Gamma', sp: 'https://youtube.com/x' },
                      { id: 4, n: 'Delta', sp: sp('d') }, { id: 5, n: 'Echo', sp: sp('e') }] };
const mine = { rate: { 1: 2, 2: 1, 3: 1.5, 4: 3 }, fav: new Set([4, 5]) };

ok('Kennung aus der Adresse, auch mit intl-de; YouTube ergibt keine', artistId(sp('a')) === 'a'.repeat(22) && artistId('https://youtube.com/x') === null);
ok('Client-ID: genau 32 Hex-Zeichen', clientIdGueltig('0123456789abcdef0123456789ABCDEF') && !clientIdGueltig('abc') && !clientIdGueltig(''));
let w = wahl(data, mine, { bis: 2 });
ok('Note bis 2: Beta (1) vor Alpha (2); Gamma hat keine Spotify-Kennung und wird gezählt', w.acts.map((a) => a.n).join() === 'Beta,Alpha' && w.ohne === 1);
ok('Note bis 1: nur Beta', wahl(data, mine, { bis: 1 }).acts.map((a) => a.n).join() === 'Beta');
ok('Nur Favoriten: Delta (bewertet) vor Echo (unbewertet)', wahl(data, mine, { nurFav: true }).acts.map((a) => a.n).join() === 'Delta,Echo');

const v = zufall(), adr = new URL(await anmeldeAdresse('c'.repeat(32), 'https://x.test/2027/', v, 'st1'));
ok('Anmeldeadresse: PKCE mit S256, nur das Recht für private Playlists, kein Secret',
   adr.origin === 'https://accounts.spotify.com' && adr.searchParams.get('code_challenge_method') === 'S256'
   && adr.searchParams.get('scope') === SCOPE && SCOPE === 'playlist-modify-private' && adr.searchParams.get('state') === 'st1'
   && adr.searchParams.get('code_challenge').length === 43 && !adr.search.includes('secret') && !adr.search.includes(v));
ok('Der Verifier ist lang genug (43–128 Zeichen)', v.length >= 43 && v.length <= 128);

const antwort = (status, obj, kopf = {}) => ({ ok: status < 300, status, json: async () => obj, headers: { get: (k) => kopf[k] ?? null } });
let rufe = [];
const tok = await tokenHolen(async (u, o) => { rufe.push([u, String(o.body)]); return antwort(200, { access_token: 'T1' }); },
  { code: 'C', clientId: 'c'.repeat(32), redirect: 'https://x.test/2027/', verifier: v });
ok('Tausch gegen das Token: mit Verifier, ohne Secret', tok === 'T1' && rufe[0][1].includes('code_verifier=') && !rufe[0][1].includes('secret'));
let abgelehnt = null;
try { await tokenHolen(async () => antwort(400, { error: 'invalid_grant', error_description: 'Falscher Code' }), { code: 'x', clientId: 'c', redirect: 'r', verifier: 'v' }); }
catch (e) { abgelehnt = e.message; }
ok('Lehnt Spotify ab, kommt dessen Begründung an', abgelehnt === 'Falscher Code');

/* Ein Spotify mit der neuen Schnittstelle. */
const spotify = (alt) => {
  const log = [];
  const holen = async (u, o = {}) => {
    const pfad = u.replace('https://api.spotify.com/v1', ''), m = o.method || 'GET';
    log.push(`${m} ${pfad.split('?')[0]}`);
    if (o.headers.Authorization !== 'Bearer T1') return antwort(401, {});
    if (pfad.startsWith('/artists/')) {
      if (alt === 'suche') return antwort(403, {});
      const id = pfad.split('/')[2];
      return antwort(200, { tracks: id.startsWith('b') ? [] : [1, 2, 3].map((n) => ({ uri: `spotify:track:${id[0]}${n}` })) });
    }
    if (pfad.startsWith('/search')) return antwort(200, { tracks: { items: [
      { uri: 'spotify:track:fremd', artists: [{ id: 'z'.repeat(22) }] },
      { uri: 'spotify:track:richtig', artists: [{ id: 'a'.repeat(22) }] }] } });
    if (pfad === '/me/playlists' && m === 'POST') return alt === 'alt' ? antwort(404, {}) : antwort(201, { id: 'PL', external_urls: { spotify: 'https://open.spotify.com/playlist/PL' } });
    if (pfad === '/me') return antwort(200, { id: 'ich' });
    if (pfad === '/users/ich/playlists') return antwort(201, { id: 'PL' });
    if (pfad === '/playlists/PL/items') return alt === 'alt' ? antwort(404, {}) : antwort(201, { body: o.body });
    if (pfad === '/playlists/PL/tracks') return antwort(201, {});
    return antwort(500, {});
  };
  return { log, holen };
};
let s = spotify();
let schritte = [];
let r = await playlistBauen(s.holen, 'T1', w.acts, { name: 'Test', fortschritt: (i, n) => schritte.push(`${i}/${n}`) });
ok('Neue Schnittstelle: zwei Stücke je Act, Beta ohne Stücke wird genannt',
   r.stuecke === 2 && r.leer.join() === 'Beta' && r.url.endsWith('/playlist/PL') && s.log.includes('POST /me/playlists') && s.log.includes('POST /playlists/PL/items'), JSON.stringify(r));
ok('Der Fortschritt läuft bis zum Ende', schritte.join() === '0/2,1/2,2/2');
s = spotify('alt');
r = await playlistBauen(s.holen, 'T1', w.acts, { name: 'Test' });
ok('Alte Schnittstelle: weicht auf /users/…/playlists und …/tracks aus',
   r.stuecke === 2 && s.log.includes('POST /users/ich/playlists') && s.log.includes('POST /playlists/PL/tracks') && r.url === 'https://open.spotify.com/playlist/PL');
s = spotify('suche');
r = await playlistBauen(s.holen, 'T1', [data.acts[0]], { name: 'Test' });
ok('Sind die Top-Stücke gesperrt, sucht es - und nimmt nur Stücke genau dieses Acts',
   r.stuecke === 1 && s.log.filter((x) => x.startsWith('GET /artists')).length === 1 && s.log.includes('GET /search'));
let fehler = null;
try { await playlistBauen(spotify().holen, 'FALSCH', w.acts, { name: 'x' }); } catch (e) { fehler = e.message; }
ok('Abgelaufene Anmeldung wird als solche gemeldet, keine Playlist entsteht', fehler === 'Die Anmeldung ist abgelaufen.');
let n429 = 0;
const brems = spotify();
r = await playlistBauen(async (u, o) => (u.includes('/artists/') && n429++ === 0 ? antwort(429, {}, { 'Retry-After': '0' }) : brems.holen(u, o)), 'T1', [data.acts[0]], { name: 'x' });
ok('Bremst Spotify (429), wird gewartet und wiederholt', r.stuecke === 2 && n429 === 2);
const viele = Array.from({ length: 60 }, (_, i) => ({ n: `A${i}`, sp: sp('a') }));
s = spotify(); r = await playlistBauen(s.holen, 'T1', viele, { name: 'x' });
ok('Mehr als 100 Stücke gehen in Hunderter-Paketen', r.stuecke === 120 && s.log.filter((x) => x === 'POST /playlists/PL/items').length === 2);

console.log('\n' + (fails ? `FEHLGESCHLAGEN: ${fails}` : 'ALLE PRUEFUNGEN BESTANDEN'));
process.exit(fails ? 1 : 0);
