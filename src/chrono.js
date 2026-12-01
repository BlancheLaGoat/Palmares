// Chrono (source OBS) façon timer de speedrun : il s'arrête quand la run est finie.
// Run = jeu principal + subsets cochés dans la fiche (config.chronoSets) ; finie quand tout est à 100 %.
// Le temps final est figé dans cache.chronoFinal (voir live.js).

// entries : une entrée par set de la run ({ unlocked, total, lastUnlockMs }), undefined si inconnue
function runStatus(entries) {
  const done = entries.length > 0 && entries.every((e) => e && e.total > 0 && e.unlocked >= e.total);
  const lastUnlockMs = Math.max(0, ...entries.map((e) => (e && e.lastUnlockMs) || 0));
  return { done, lastUnlockMs };
}

// Temps (secondes) au moment du dernier succès ; null s'il a été obtenu avant cette session
function finalTime(session, lastUnlockMs) {
  if (!(lastUnlockMs >= session.startedAt)) return null;
  return session.base + Math.round((lastUnlockMs - session.startedAt) / 1000);
}

// État du chrono pour le jeu en cours. stored : temps final déjà figé (ou null) ;
// fallback : temps connu d'un jeu fini avant que le chrono le suive (ratimes), ou null.
// Renvoie { clock, stored } : stored = valeur à garder, null = à effacer.
function clockFor({ title, session, entries, stored, fallback }) {
  const status = runStatus(entries);
  if (!status.done) return { clock: { title, base: session.base, startedAt: session.startedAt, running: true }, stored: null };
  // Un succès plus tardif dans la session (subset fini coché après coup) recule le temps final
  const fresh = finalTime(session, status.lastUnlockMs);
  const base = stored > 0 ? Math.max(stored, fresh || 0) : fresh ?? (fallback > 0 ? fallback : session.base);
  return { clock: { title, base, running: false, done: true }, stored: base };
}

// Chrono hors jeu. last : { title, session, seenAt } de la dernière session suivie.
// Run finie : temps final (recalculé si les subsets cochés changent) ; sinon figé au dernier moment vu en jeu.
function idleClock({ last, entries, stored, fallback }) {
  const r = clockFor({ title: last.title, session: last.session, entries, stored, fallback });
  if (r.clock.done) return r;
  const base = last.session.base + Math.max(0, Math.round((last.seenAt - last.session.startedAt) / 1000));
  return { clock: { title: last.title, base, running: false }, stored: null };
}

// Choix des subsets reçu de l'interface : groupe et subsets au format 'ra:<id>'
const RA_ID = /^ra:\d+$/;
function validRunSets(group, ids) {
  return RA_ID.test(String(group)) && Array.isArray(ids) && ids.every((x) => RA_ID.test(String(x)));
}

module.exports = { runStatus, finalTime, clockFor, idleClock, validRunSets };
