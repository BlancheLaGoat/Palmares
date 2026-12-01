// Détection en direct : jeu en cours + nouveaux succès (Steam et RetroAchievements).
// Sert aux sources OBS, aux commandes Twitch et aux annonces de jeux terminés (completion.js).
//
// Rythme : 20 s quand une source OBS est connectée, 60 s sinon ; rien du tout si personne n'en a besoin.
// Steam : GetPlayerSummaries à chaque relevé ; les succès du jeu ne sont rechargés que si on est en jeu.
// RA : API_GetUserSummary à chaque relevé ; les succès récents et le détail du jeu seulement si on est en jeu.
// Si les deux sont actifs : le jeu lancé le plus récemment l'emporte (ou la source forcée dans les réglages).
// RA à plusieurs sets : le jeu suivi est le jeu principal + ses subsets ; l'affichage suit le set choisi
// (ou tous les sets combinés) et un succès débloqué dans n'importe quel set est détecté.
const api = require('./api');
const { parseTitle } = require('./sets');
const { clockFor, idleClock } = require('./chrono');

const FAST = 20 * 1000;
const SLOW = 60 * 1000;
const RECENT = 15 * 60 * 1000; // un succès plus vieux que ça n'est pas montré en alerte
const RA_DETAIL_TTL = 10 * 60 * 1000;
const STEAM_SETTLE = 10 * 60 * 1000; // délai après la fin d'une session Steam avant de relever le temps d'un 100 %
const STEAM_SCHEMA_TTL = 6 * 60 * 60 * 1000;
const RANK = { 'beaten-softcore': 1, 'beaten-hardcore': 1, completed: 2, mastered: 3, perfect: 3 };

// ctx : { config(), cache(), saveCache(), isSyncing(), library(), changed(id), timeline, completion, sets,
//         setChoice(group), chooseSet(group, value), autoSwitchSet(), obsClients(), twitchActive(), sourceMode(),
//         chronoSets(group) → ['ra:<idSubset>'], onState(now), onUnlock({ game, set, achievements, complete }) }
function createLive(ctx) {
  const cfg = () => ctx.config();
  const startedAt = Date.now();
  let timer = null;
  let running = false;
  let lastRun = 0;
  let current = null; // jeu en cours (format bibliothèque + points RA)
  let detail = null; // { id, achievements, info } du jeu en cours
  const now = { steam: null, ra: null }; // { state, detail, since }
  const raSeen = new Set();
  const raDetails = new Map(); // gameId -> { at, d }
  const steamSchemas = new Map(); // appid -> { at, schema }
  const steamStores = new Map(); // appid -> infos du magasin

  const steamReady = () => cfg().steamKey && cfg().steamId;
  const raReady = () => cfg().raUser && cfg().raKey;
  const active = () => ctx.completion.announcing() || ctx.obsClients() > 0 || ctx.twitchActive();
  const libGame = (id) => ctx.library().games.find((g) => g.id === id) || null;

  function gameState(id, extra) {
    const g = libGame(id);
    if (!g || g.diag) return null;
    return { ...g, pct: g.total ? (g.unlocked / g.total) * 100 : 0, ...extra };
  }

  // ---------- Steam ----------

  async function steamSchema(appid) {
    const hit = steamSchemas.get(appid);
    if (hit && Date.now() - hit.at < STEAM_SCHEMA_TTL) return hit.schema;
    const schema = await api.steamSchema(cfg(), appid);
    steamSchemas.set(appid, { at: Date.now(), schema });
    return schema;
  }

  async function steamInfo(appid) {
    if (!steamStores.has(appid)) steamStores.set(appid, await api.steamStore(appid).catch(() => ({})));
    return steamStores.get(appid);
  }

  async function steamDetail(g) {
    const schema = await steamSchema(g.appid).catch(() => ({ defs: [], rarity: {} }));
    const achievements = api.steamMerge(g, schema).map((a) => ({
      key: a.api,
      name: a.name,
      desc: a.desc,
      icon: a.icon,
      iconLocked: a.iconLocked,
      done: a.done,
      hc: false,
      time: a.time,
      pct: a.pct,
      points: null,
      trueRatio: null,
    }));
    return { id: 'steam:' + g.appid, achievements, info: await steamInfo(g.appid) };
  }

  // Jeux finis à 100 % en attente de leur temps de jeu (completion.js) : relevé 10 min après la fin
  // de la session, le temps que Steam mette son compteur à jour
  const steamSeen = new Map(); // appid -> dernière fois qu'on y jouait (ms)
  async function settleSteamTimes(playing) {
    if (playing) steamSeen.set(playing, Date.now());
    for (const appid of ctx.completion.steamPending()) {
      if (appid === playing || Date.now() - (steamSeen.get(appid) || 0) < STEAM_SETTLE) continue;
      const minutes = await api.steamPlaytime(cfg(), appid).catch(() => null);
      if (ctx.completion.settleSteam(appid, minutes)) ctx.changed('steam:' + appid);
    }
  }

  async function steamStep() {
    let np;
    try {
      np = await api.steamNowPlaying(cfg());
    } catch {
      return now.steam; // erreur réseau : on garde l'état précédent
    }
    await settleSteamTimes(np ? np.appid : null);
    if (!np) return null;
    const cache = ctx.cache();
    let g = cache.steam[np.appid];
    if (!g) g = cache.steam[np.appid] = { appid: np.appid, title: np.name || 'Jeu ' + np.appid, playtime: 0, lastPlayed: 0 };
    const noAch = g.checked && !g.error && g.total === 0;
    if (noAch) return null;
    const full = g.total && g.unlocked === g.total;
    let fresh = [];
    if (!full) {
      const hadData = !!g.achievements;
      const before = new Set((g.achievements || []).filter((a) => a.done).map((a) => a.api));
      const prevUnlocked = g.unlocked;
      try {
        await api.steamAchievements(cfg(), g, 2);
      } catch {
        return now.steam;
      }
      if (g.unlocked !== prevUnlocked) {
        ctx.changed('steam:' + g.appid);
        ctx.saveCache();
      }
      fresh = hadData ? g.achievements.filter((a) => a.done && !before.has(a.api) && a.time * 1000 > Date.now() - RECENT) : [];
    }
    const d = await steamDetail(g);
    const state = gameState('steam:' + g.appid);
    if (fresh.length) {
      ctx.timeline.steamMeta(g.appid, fresh.map((a) => a.api)).catch(() => {});
      const byKey = new Map(d.achievements.map((a) => [a.key, a]));
      ctx.onUnlock({
        game: state,
        achievements: fresh
          .sort((a, b) => a.time - b.time)
          .map((a) => {
            const x = byKey.get(a.api) || {};
            return { key: a.api, name: x.name || a.name || a.api, desc: x.desc || a.desc || '', icon: x.icon || null, pct: x.pct ?? null, points: null, hc: false };
          }),
        complete: g.total > 0 && g.unlocked === g.total ? 'perfect' : null,
      });
    }
    if (!full) ctx.completion.checkGame('steam', g);
    return state && { state, detail: d };
  }

  // ---------- RetroAchievements ----------

  async function raDetail(gameId, fresh) {
    const hit = raDetails.get(gameId);
    if (!fresh && hit && Date.now() - hit.at < RA_DETAIL_TTL) return hit.d;
    const d = await api.raDetail(cfg(), gameId);
    raDetails.set(gameId, { at: Date.now(), d });
    ctx.timeline.setRaGame(gameId, d.achievements);
    const cache = ctx.cache();
    const prev = cache.ra[gameId] || {};
    cache.ra[gameId] = { ...prev, ...d.summary };
    if (prev.unlocked !== d.summary.unlocked || prev.unlockedHc !== d.summary.unlockedHc || prev.award !== d.summary.award) {
      ctx.changed('ra:' + gameId);
      ctx.saveCache();
    }
    return d;
  }

  const raAch = (a, setId, label) => ({
    key: String(a.id),
    name: a.name,
    desc: a.desc,
    icon: a.icon,
    iconLocked: a.iconLocked,
    done: a.done,
    hc: a.hardcore,
    time: a.time,
    pct: a.pct,
    points: a.points,
    trueRatio: a.trueRatio,
    setId,
    set: label,
  });

  // Vue d'un jeu RA : le set choisi pour ce jeu (par défaut le principal) ou tous ses sets combinés.
  // playingId : set auquel RA dit qu'on joue (peut être un subset)
  async function raView(playingId) {
    const dp = await raDetail(playingId, false);
    const group = dp.summary.parentId || ctx.sets.groupOf(playingId);
    const base = parseTitle(dp.summary.title).base;
    const ids = await ctx.sets.setsOf(group, { title: base, consoleId: dp.summary.consoleId });
    const gid = 'ra:' + group;
    let choice = ctx.setChoice(gid) || gid;
    if (choice !== 'all' && !ids.includes(Number(choice.slice(3)))) choice = gid;
    const shown = choice === 'all' ? ids : [Number(choice.slice(3))];
    const details = [];
    for (const id of shown) {
      try {
        details.push([id, id === Number(playingId) ? dp : await raDetail(id, false)]);
      } catch {}
    }
    if (!details.length) return null;
    const labels = new Map(ids.map((id) => [id, ctx.sets.labelOf(id)]));
    for (const [id, d] of details) labels.set(id, parseTitle(d.summary.title).label || 'Principal');
    const achievements = details.flatMap(([id, d]) => d.achievements.map((a) => raAch(a, 'ra:' + id, labels.get(id))));
    const sum = (list, f) => list.reduce((t, a) => t + (a[f] || 0), 0);
    const done = achievements.filter((a) => a.done);
    const hc = achievements.filter((a) => a.hc);
    const first = details[0][1];
    const single = details.length === 1 ? first.summary : null;
    // Subset affiché sans jaquette ou sans fiche : on complète avec le jeu principal
    let main = null;
    if (shown[0] !== group && (!first.boxArt || !(first.info || {}).developer)) {
      try {
        main = await raDetail(group, false);
      } catch {}
    }
    const mainInfo = (main && main.info) || {};
    const info = {};
    for (const k of ['developer', 'publisher', 'genre', 'released']) info[k] = (first.info || {})[k] || mainInfo[k] || '';
    const state = {
      id: gid,
      group: gid,
      source: 'ra',
      title: single ? single.title : base,
      baseTitle: base,
      platform: first.summary.console || 'RetroAchievements',
      image: first.boxArt || (main && main.boxArt) || first.summary.icon,
      fallback: null,
      unlocked: done.length,
      total: achievements.length,
      unlockedHc: hc.length,
      pct: achievements.length ? (done.length / achievements.length) * 100 : 0,
      points: sum(done, 'points'),
      pointsHc: sum(hc, 'points'),
      pointsTotal: sum(achievements, 'points'),
      truePoints: sum(hc, 'trueRatio'),
      truePointsTotal: sum(achievements, 'trueRatio'),
      award: single ? single.award : null,
      setChoice: choice,
      setLabel: choice === 'all' ? 'Tous les sets combinés' : labels.get(shown[0]),
      sets: ids.map((id) => ({ id: 'ra:' + id, label: labels.get(id) || 'Principal' })),
      setIds: shown.map((id) => 'ra:' + id),
    };
    return { state, detail: { id: gid, achievements, info, combined: details.length > 1 } };
  }

  async function raStep() {
    let np;
    try {
      np = await api.raNowPlaying(cfg());
    } catch {
      return now.ra;
    }
    if (!np) return null;
    let recent = [];
    try {
      recent = await api.raRecent(cfg(), 10);
    } catch {}
    const fresh = [];
    for (const a of recent) {
      const k = `${a.AchievementID}:${a.HardcoreMode}`;
      if (raSeen.has(k)) continue;
      raSeen.add(k);
      // Au démarrage de l'appli, on ne remontre pas les succès déjà obtenus avant
      if (api.raDate(a.Date) > startedAt - 60 * 1000) fresh.push(a);
    }
    if (raSeen.size > 1000) raSeen.clear();
    if (fresh.length) ctx.timeline.addRA(fresh);

    const byGame = new Map();
    for (const a of fresh) byGame.set(a.GameID, [...(byGame.get(a.GameID) || []), a]);
    for (const [gameId, list] of byGame) {
      const before = (ctx.cache().ra[gameId] || {}).award;
      let d;
      try {
        d = await raDetail(gameId, true);
      } catch {
        continue;
      }
      const byId = new Map(d.achievements.map((a) => [a.id, a]));
      const award = d.summary.award;
      const complete = (RANK[award] || 0) >= 2 && (RANK[award] || 0) > (RANK[before] || 0) ? award : null;
      const group = d.summary.parentId || ctx.sets.groupOf(gameId);
      const setLabel = parseTitle(d.summary.title).label;
      // Option : l'affichage bascule sur le set où l'on vient de débloquer un succès
      if (ctx.autoSwitchSet()) {
        const gid = 'ra:' + group;
        const cur = ctx.setChoice(gid) || gid;
        if (cur !== 'all' && cur !== 'ra:' + gameId) ctx.chooseSet(gid, 'ra:' + gameId);
      }
      const view = await raView(gameId).catch(() => null);
      ctx.onUnlock({
        game: view && view.state,
        set: {
          id: 'ra:' + gameId,
          label: setLabel || 'Principal',
          subset: !!setLabel,
          title: d.summary.title,
          total: d.summary.total,
          pointsTotal: d.achievements.reduce((t, a) => t + (a.points || 0), 0),
          achievements: d.achievements.map((a) => raAch(a, 'ra:' + gameId, setLabel || 'Principal')),
        },
        achievements: list
          .sort((a, b) => api.raDate(a.Date) - api.raDate(b.Date))
          .map((a) => {
            const full = byId.get(a.AchievementID) || {};
            return { key: String(a.AchievementID), name: a.Title, desc: a.Description, icon: full.icon || null, pct: full.pct ?? null, points: a.Points, hc: !!a.HardcoreMode, set: setLabel || null };
          }),
        complete,
      });
      ctx.completion.checkGame('ra', ctx.cache().ra[gameId]);
    }
    try {
      const view = await raView(np.gameId);
      return view && { ...view, ping: np.ping }; // ping : dernier envoi de l'émulateur (fige le chrono à l'arrêt)
    } catch {
      return now.ra;
    }
  }

  // ---------- Boucle ----------

  // ---------- Chrono (source OBS « Chrono ») ----------
  // Temps de jeu total connu au début de la session (secondes) ; fixé pour toute la session, car RA et
  // Steam mettent parfois leur compteur à jour en cours de partie (sinon le temps serait compté deux fois)
  function basePlaytime(source, state) {
    const cache = ctx.cache();
    if (source === 'steam') return ((cache.steam[String(state.id).split(':')[1]] || {}).playtime || 0) * 60;
    const ids = state.setIds || [state.id];
    return Math.max(0, ...ids.map((id) => (cache.ra[String(id).split(':')[1]] || {}).playtime || 0));
  }
  let lastSession = null; // { title, state, session: { base, startedAt }, seenAt } : dernier jeu suivi (chrono figé après la session)

  function track(source, next) {
    const prev = now[source];
    if (!next) return (now[source] = null);
    // « since » : moment où ce jeu a commencé à être détecté (sert à départager Steam et RA)
    const same = prev && prev.state && prev.state.id === next.state.id;
    const since = same ? prev.since : Date.now();
    const session = same && prev.session ? prev.session : { base: basePlaytime(source, next.state), startedAt: Date.now() };
    // seenAt : dernier moment où l'on jouait (RA : dernier envoi de l'émulateur, plus juste que l'heure du relevé)
    now[source] = { ...next, since, session, seenAt: next.ping ? Math.min(Date.now(), next.ping) : Date.now() };
  }

  // Sets de la run (voir chrono.js) : Steam = le jeu ; RA = jeu principal + subsets cochés dans la fiche.
  // fallback : temps figé par ratimes d'un jeu fini avant que le chrono le suive
  function runOf(state) {
    const cache = ctx.cache();
    const id = String(state.id);
    if (id.startsWith('steam:')) {
      const appid = id.split(':')[1];
      const g = cache.steam[appid];
      return { key: id, entries: [g && { ...g, lastUnlockMs: (g.lastUnlock || 0) * 1000 }], fallback: ((cache.steamTimes || {})[appid] || {}).perfect || null };
    }
    const group = String(state.group || id);
    const subsets = ctx.chronoSets ? ctx.chronoSets(group) : [];
    const ids = [group, ...subsets].map((x) => String(x).split(':')[1]);
    const entries = ids.map((x) => cache.ra[x] && { ...cache.ra[x], lastUnlockMs: cache.ra[x].lastUnlock || 0 });
    const t = (cache.raTimes || {})[ids[0]] || {};
    return { key: group, entries, fallback: subsets.length ? null : t.mastered || t.completed || null };
  }

  // Chrono du jeu affiché : running = en jeu, jusqu'à la fin de la run (figé sur le temps final) ;
  // hors jeu, figé au dernier moment où on l'a vu en jeu (ou sur le temps final)
  // Les cases « Chrono » de la fiche sont relues à chaque appel : cocher un subset (même hors jeu)
  // relance ou recalcule le chrono
  function clock() {
    const chosen = pick();
    if (chosen && chosen.session) lastSession = { title: chosen.state.baseTitle || chosen.state.title, state: chosen.state, session: chosen.session, seenAt: chosen.seenAt };
    else if (!lastSession) return null;
    const run = runOf(lastSession.state);
    const finals = ctx.cache().chronoFinal || {};
    const input = { entries: run.entries, stored: finals[run.key] ?? null, fallback: run.fallback };
    const r = chosen && chosen.session ? clockFor({ title: lastSession.title, session: lastSession.session, ...input }) : idleClock({ last: lastSession, ...input });
    if ((finals[run.key] ?? null) !== r.stored) {
      const c = ctx.cache();
      c.chronoFinal = { ...finals };
      if (r.stored === null) delete c.chronoFinal[run.key];
      else c.chronoFinal[run.key] = r.stored;
      ctx.saveCache();
    }
    return r.clock;
  }

  function pick() {
    const mode = ctx.sourceMode();
    if (mode === 'steam' || mode === 'ra') return now[mode];
    const list = [now.steam, now.ra].filter(Boolean);
    return list.sort((a, b) => b.since - a.since)[0] || null;
  }

  function publish() {
    const chosen = pick();
    const next = chosen ? chosen.state : null;
    const nextDetail = chosen ? chosen.detail : null;
    const changedState = JSON.stringify(next) !== JSON.stringify(current) || JSON.stringify(nextDetail) !== JSON.stringify(detail);
    current = next;
    detail = nextDetail;
    if (changedState) ctx.onState(current);
  }

  async function run() {
    if (running || ctx.isSyncing()) return;
    running = true;
    lastRun = Date.now();
    try {
      track('steam', steamReady() ? await steamStep() : null);
      track('ra', raReady() ? await raStep() : null);
      publish();
    } finally {
      running = false;
    }
  }

  function loop() {
    clearTimeout(timer);
    const fast = ctx.obsClients() > 0;
    if (!active()) {
      now.steam = now.ra = null;
      publish();
    } else if (Date.now() - lastRun >= (fast ? FAST : SLOW) - 500) {
      run().catch(() => {});
    }
    timer = setTimeout(loop, 5000);
  }

  // Relevé immédiat (ex. une source OBS vient de se connecter)
  function kick() {
    lastRun = 0;
    loop();
  }

  // appid du jeu Steam en cours (même si l'affichage suit RA), sinon null
  const steamAppid = () => (now.steam && now.steam.state ? Number(String(now.steam.state.id).split(':')[1]) || null : null);

  return { start: loop, kick, current: () => current, detail: () => detail, reselect: publish, steamAppid, clock };
}

module.exports = { createLive };
