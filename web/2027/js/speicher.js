/* Eigener Zustand im Browser, unter rbf27. - getrennt vom Archiv (rbf26.). */
const KEY = 'rbf27.';
const mem = {};
const lies = (voll, fallback) => {
  try {
    const raw = localStorage.getItem(voll);
    return raw === null ? fallback : JSON.parse(raw);
  } catch (e) { return voll in mem ? mem[voll] : fallback; }
};
export const store = {
  get: (k, fallback) => lies(KEY + k, fallback),
  set(k, v) {
    mem[KEY + k] = v;
    try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch (e) { /* privater Modus */ }
  },
};

/* Das Vorjahr wird nur GELESEN - fuer den Hinweis bei Wiederkehrern. */
export const vorjahr = () => ({ rate: lies('rbf26.rate', {}), commit: lies('rbf26.commit', {}),
                                seen: lies('rbf26.seen', []) });

/* Einmal: die Team-Zugehoerigkeit aus 2026 uebernehmen, damit niemand neu
   beitreten muss. Danach nie wieder - wer 2027 das Team verlaesst, soll
   nicht beim naechsten Start wieder drin sein. */
export function teamUebernehmen() {
  if (store.get('teamgeprueft', false)) return false;
  store.set('teamgeprueft', true);
  const alt = lies('rbf26.team', null);
  if (!alt || !alt.teamId || !alt.pass || store.get('team', null)) return false;
  store.set('team', { teamId: alt.teamId, memberId: alt.memberId, name: alt.name, pass: alt.pass });
  return true;
}
