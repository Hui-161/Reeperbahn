/* Team-Abgleich, Ende zu Ende verschluesselt - dasselbe Verfahren wie 2026.
   Der Server sieht nie Klartext; jede Person schreibt nur ihr eigenes
   Dokument. Neu: das Jahr haengt an der Team-Kennung, sonst ueberschrieben
   sich das Archiv 2026 und diese App gegenseitig (DATENVERTRAG.md). */
const API = '/api/team';
const RUNDEN = 210000;   // PBKDF2-SHA256, OWASP-Empfehlung
const JAHR = '-27';
const b64 = {
  enc: (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))),
  dec: (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0)),
};

const zufall = (bytes) => b64.enc(crypto.getRandomValues(new Uint8Array(bytes)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function schluessel(teamId, pass) {
  const te = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', te.encode(pass), 'PBKDF2', false, ['deriveBits']);
  const raw = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: te.encode(teamId), iterations: RUNDEN, hash: 'SHA-256' }, base, 512));
  const key = await crypto.subtle.importKey('raw', raw.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { key, token: b64.enc(raw.slice(32)) };
}

async function ruf(path, token, options = {}) {
  const res = await fetch(`${API}/${path}`, {
    ...options, cache: 'no-store',
    headers: { ...(options.headers || {}), 'X-Team-Token': token },
  });
  let data = null;
  try { data = await res.json(); } catch (e) { /* leere Antwort */ }
  if (!res.ok) throw Object.assign(new Error((data && data.error) || `HTTP ${res.status}`), { status: res.status });
  return data;
}

export function teamClient(store) {
  let keys = null, fuer = null;
  const conf = () => store.get('team', null);
  async function bereit() {
    const c = conf();
    if (!c) throw new Error('kein Team');
    const id = c.teamId + JAHR;
    if (!keys || fuer !== `${id}|${c.pass}`) { keys = await schluessel(id, c.pass); fuer = `${id}|${c.pass}`; }
    return { id, c, ...keys };
  }
  return {
    get config() { return conf(); },
    verlassen() { store.set('team', null); keys = null; },
    /* Neues Team: die Kennung entsteht hier, der Server erfaehrt sie beim ersten Schreiben. */
    einrichten(name, pass) {
      store.set('team', { teamId: zufall(16), memberId: zufall(9), name, pass });
      keys = null;
    },
    /* Umzug auf ein neues Geraet: dieselbe Mitgliedskennung weiterfuehren. Mit
       einer neuen waere das Geraet ein zweites Mitglied, und das alte Dokument
       spukte weiter durch die Sicht der anderen. */
    umziehen(teamId, memberId, name, pass) {
      store.set('team', { teamId, memberId, name, pass });
      keys = null;
    },
    beitreten(teamId, name, pass) {
      store.set('team', { teamId, memberId: zufall(9), name, pass });
      keys = null;
    },
    /* Nur nach eigenen Aenderungen: der Freibetrag sind 1.000 Schreibzugriffe am Tag. */
    async push(doc) {
      const { id, c, key, token } = await bereit();
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key,
        new TextEncoder().encode(JSON.stringify(doc)));
      await ruf(`${id}/${c.memberId}`, token, { method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ iv: b64.enc(iv), ct: b64.enc(ct) }) });
    },
    /* Mit bekannten Kennungen holt der Server gezielt; ohne sucht er im
       Verzeichnis - das ist die knappe Abfrage (1.000 am Tag), also selten. */
    async pull(bekannte) {
      const { id, c, key, token } = await bereit();
      const data = await ruf(bekannte && bekannte.length
        ? `${id}?members=${encodeURIComponent(bekannte.join(','))}` : id, token);
      const andere = [];
      for (const m of data.members || []) {
        if (m.id === c.memberId) continue;
        try {
          const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64.dec(m.iv) }, key, b64.dec(m.ct));
          andere.push({ id: m.id, ...JSON.parse(new TextDecoder().decode(plain)) });
        } catch (e) { /* falsche Passphrase oder fremdes Team: ueberspringen */ }
      }
      return andere;
    },
  };
}
