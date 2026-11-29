// Données des sources OBS : jeu en cours, succès, derniers succès, stats joueur, focus, alertes.
// Écrit aussi (option) des fichiers .txt pour des sources « Texte » OBS, avec les mêmes dossiers que
// « Retro Achievement Tracker » (alerts, focus, game-info, last-five, user-info).
// Rien de secret ici : ni clé API, ni webhook, ni jeton.
const fs = require('fs');
const path = require('path');
const api = require('../api');
const { fmt, fmtPct, fmtPts, fmtProgress } = require('../renderer/format');

const USER_STATS_TTL = 10 * 60 * 1000;
const SAMPLE_MS = 30 * 1000;

// ctx : { obs() (config.obs), setObs(patch), config(), live, timeline, library(), server, onFocus(focus) }
function createObsHub(ctx) {
  let raStats = null;
  let raStatsAt = 0;
  let lastKey = null; // dernier succès débloqué (mis en évidence dans la liste)
  let sampleUntil = 0;
  let lastSent = '';
  let pushTimer = null;
  const written = new Map(); // fichier texte -> contenu déjà écrit

  // ---------- Stats joueur ----------

  function steamStats() {
    const games = ctx.library().games.filter((g) => g.source === 'steam' && !g.diag);
    const started = games.filter((g) => g.unlocked > 0);
    return {
      total: games.reduce((s, g) => s + g.unlocked, 0),
      perfect: games.filter((g) => g.award === 'perfect').length,
      avg: started.length ? (started.reduce((s, g) => s + g.unlocked / g.total, 0) / started.length) * 100 : 0,
    };
  }

  async function refreshUserStats(force) {
    const c = ctx.config();
    if (!c.raUser || !c.raKey) return (raStats = null);
    if (!force && Date.now() - raStatsAt < USER_STATS_TTL) return raStats;
    raStatsAt = Date.now();
    try {
      raStats = await api.raUserStats(c);
      schedule();
    } catch {}
    return raStats;
  }

  const userStats = () => ({
    ra: raStats ? { ...raStats, ratio: raStats.points ? raStats.truePoints / raStats.points : 0 } : null,
    steam: ctx.config().steamKey && ctx.config().steamId ? steamStats() : null,
  });

  // ---------- Instantané envoyé aux sources ----------

  // gids : identifiants acceptés (un jeu, ou les sets affichés d'un jeu RA à plusieurs sets) ; null = tous
  const lastItems = (gids) =>
    ctx.timeline
      .items()
      .filter((x) => !gids || gids.includes(x.gid))
      .slice(0, 20)
      .map((x) => ({ name: x.name, desc: x.desc, icon: x.icon, game: x.game, plat: x.plat, src: x.src, t: x.t, pts: x.pts, hc: x.hc, pct: x.pct, gid: x.gid }));

  function realSnapshot() {
    const g = ctx.live.current();
    const d = ctx.live.detail();
    return {
      game: g ? { ...g, info: (d && d.info) || {} } : null,
      achievements: (d && d.achievements) || [],
      lastKey: g && lastKey && lastKey.gid === g.id ? lastKey.key : null,
      last: lastItems(null),
      lastGame: g ? lastItems(g.setIds || [g.id]) : [],
      user: userStats(),
      focus: ctx.obs().focus || autoFocus(g, d), // le focus choisi à la main garde la priorité
      clock: ctx.live.clock(), // chrono : { title, base, startedAt, running } (le décompte se fait dans la source)
    };
  }

  // Aucun focus choisi : succès verrouillé du jeu en cours, calculé à chaque fois (jamais enregistré)
  function autoFocus(g, d) {
    const mode = (ctx.obs().modules.focus || {}).autoFocus;
    if (!g || !d || !mode || mode === 'none') return null;
    return focusOf(g.id, pickNext(d.achievements, null, mode), g.source) || null;
  }

  // Données d'exemple (réglage de la mise en page) : tirées du dernier jeu joué
  function sampleSnapshot() {
    const items = ctx.timeline.items();
    const first = items[0];
    const lib = ctx.library().games;
    const g = (first && lib.find((x) => x.id === first.gid)) || lib.find((x) => !x.diag) || null;
    const gameItems = items.filter((x) => g && x.gid === g.id).slice(0, 24);
    const achievements = gameItems.map((x, i) => ({
      key: 'ex' + i, name: x.name, desc: x.desc, icon: x.icon, iconLocked: x.icon, done: i % 3 !== 2, hc: x.hc, time: x.t, pct: x.pct, points: x.pts, trueRatio: x.pts ? x.pts * 3 : null,
    }));
    const done = achievements.filter((a) => a.done);
    const game = g && {
      ...g,
      unlocked: done.length,
      total: achievements.length,
      pct: achievements.length ? (done.length / achievements.length) * 100 : 0,
      points: done.reduce((s, a) => s + (a.points || 0), 0),
      pointsTotal: achievements.reduce((s, a) => s + (a.points || 0), 0),
      truePoints: done.reduce((s, a) => s + (a.trueRatio || 0), 0),
      truePointsTotal: achievements.reduce((s, a) => s + (a.trueRatio || 0), 0),
      unlockedHc: done.filter((a) => a.hc).length,
      info: { developer: 'Studio Exemple', publisher: 'Éditeur Exemple', genre: 'Plateformes', released: '2024-05-17' },
    };
    const locked = achievements.find((a) => !a.done);
    return {
      sample: true,
      game,
      achievements,
      lastKey: done[0] ? done[0].key : null,
      last: lastItems(null),
      lastGame: g ? lastItems([g.id]) : [],
      user: userStats(),
      focus: ctx.obs().focus || (locked ? { ...locked, gameId: g.id } : null),
      clock: g ? { title: g.baseTitle || g.title, base: 12 * 3600 + 34 * 60 + 56, startedAt: Date.now(), running: true } : null,
    };
  }

  const snapshot = () => (Date.now() < sampleUntil ? sampleSnapshot() : realSnapshot());

  // Envoi groupé (plusieurs changements rapprochés = un seul envoi)
  function schedule() {
    clearTimeout(pushTimer);
    pushTimer = setTimeout(push, 250);
  }
  function push() {
    const s = snapshot();
    const json = JSON.stringify(s);
    if (json === lastSent) return;
    lastSent = json;
    ctx.server.broadcast('state', s);
    writeTexts(s);
  }

  // ---------- Focus ----------

  function setFocus(focus) {
    ctx.setObs({ focus: null }); // remplacé en entier (sinon un ancien setId resterait collé)
    if (focus) ctx.setObs({ focus });
    ctx.onFocus(focus || null);
    schedule();
  }

  const locked = (list) => list.filter((a) => !a.done);

  // Succès suivant après « key » (dans l'ordre du jeu, en boucle) ou le plus facile restant
  function pickNext(list, key, mode) {
    const remaining = locked(list).filter((a) => a.key !== key);
    if (!remaining.length) return null;
    if (mode === 'easiest') return remaining.slice().sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1))[0];
    const idx = list.findIndex((a) => a.key === key);
    return list.slice(idx + 1).find((a) => !a.done && a.key !== key) || remaining[0];
  }

  // setId / set : set RA du succès (null pour Steam) ; « Principal » n'est pas affiché
  const focusOf = (gameId, a, source) =>
    a && {
      gameId,
      key: a.key,
      name: a.name,
      desc: a.desc,
      icon: a.icon,
      points: a.points,
      pct: a.pct,
      setId: a.setId || null,
      set: a.set && a.set !== 'Principal' ? a.set : null,
      source: source || (a.setId ? 'ra' : null),
    };

  // Raccourci : succès verrouillé suivant du jeu en cours
  function focusNext() {
    const g = ctx.live.current();
    const d = ctx.live.detail();
    if (!g || !d) return false;
    const f = ctx.obs().focus;
    const cur = f && f.gameId === g.id ? f : null;
    // Focus dans un set précis : on cherche d'abord le suivant dans ce set
    if (cur && cur.setId && d.achievements.some((a) => a.setId === cur.setId)) {
      const inSet = pickNext(d.achievements.filter((a) => a.setId === cur.setId), cur.key, 'next');
      if (inSet) {
        setFocus(focusOf(g.id, inSet, g.source));
        return true;
      }
    }
    const next = pickNext(d.achievements, cur ? cur.key : null, 'next');
    setFocus(focusOf(g.id, next, g.source));
    return !!next;
  }

  // ---------- Alertes (événements de live.js) ----------

  function alertGame(g) {
    const d = ctx.live.detail();
    const header = d && g && d.id === g.id && d.info && d.info.header;
    return g && { title: g.baseTitle || g.title, platform: g.platform, source: g.source, image: header || g.image, fallback: g.fallback, total: g.total, pointsTotal: g.pointsTotal || null, award: g.award };
  }

  function onUnlock(evt) {
    const m = ctx.obs().modules.alerts;
    const game = alertGame(evt.game);
    for (const a of evt.achievements) {
      if (m.achievementEnabled) ctx.server.broadcast('alert', { kind: 'achievement', source: evt.game && evt.game.source, achievement: a, game, set: evt.set || null }, 'alerts');
      writeAlertTexts(a);
    }
    // Maîtrise d'un subset : alerte à part, avec les totaux de ce set
    const setGame = evt.set && game ? { ...game, total: evt.set.total, pointsTotal: evt.set.pointsTotal || game.pointsTotal } : game;
    if (evt.complete && m.masteryEnabled) ctx.server.broadcast('alert', { kind: 'mastery', award: evt.complete, source: evt.game && evt.game.source, game: setGame, set: evt.set || null }, 'alerts');
    const lastA = evt.achievements[evt.achievements.length - 1];
    if (evt.game && lastA) lastKey = { gid: evt.game.id, key: lastA.key };

    // Le succès en focus vient d'être débloqué (dans le jeu affiché, ou dans son set même s'il n'est pas affiché)
    const f = ctx.obs().focus;
    const evtSetId = evt.set ? evt.set.id : null;
    const sameGame = !!(evt.game && f && f.gameId === evt.game.id);
    const sameSet = !!(f && f.setId && f.setId === evtSetId);
    if (f && (sameGame || sameSet) && evt.achievements.some((a) => a.key === f.key)) {
      const mode = ctx.obs().modules.focus.refocus;
      let base = [];
      if (sameSet && evt.set.achievements) base = evt.set.achievements; // reste dans le même subset
      else {
        const d = ctx.live.detail();
        base = d && d.id === f.gameId ? d.achievements : [];
      }
      const got = new Set(evt.achievements.map((a) => a.key)); // tout ce qui vient d'être débloqué
      const list = base.map((a) => (got.has(a.key) ? { ...a, done: true } : a));
      setFocus(mode === 'none' ? null : focusOf(f.gameId, pickNext(list, f.key, mode), f.source));
    }
    refreshUserStats(true);
    schedule();
  }

  // ---------- Tests ----------

  function test(module, kind) {
    if (module === 'alerts') {
      const s = sampleSnapshot();
      const x = ctx.timeline.items()[0];
      const a = x
        ? { key: 'test', name: x.name, desc: x.desc, icon: x.icon, pct: x.pct, points: x.pts, hc: x.hc }
        : { key: 'test', name: 'Succès de test', desc: 'Ceci est une alerte de test de Palmarès.', icon: null, pct: 4.2, points: 10, hc: true };
      if (kind === 'mastery') {
        const done = ctx.library().games.filter((g) => g.award).sort((p, q) => q.last - p.last)[0];
        ctx.server.broadcast('alert', { kind: 'mastery', test: true, award: (done && done.award) || 'mastered', source: done ? done.source : 'ra', game: alertGame(done || s.game) }, 'alerts');
      } else {
        ctx.server.broadcast('alert', { kind: 'achievement', test: true, source: x ? x.src : 'ra', achievement: a, game: alertGame(s.game) }, 'alerts');
      }
    } else {
      sampleUntil = Date.now() + SAMPLE_MS;
      schedule();
      setTimeout(schedule, SAMPLE_MS + 100); // retour aux vraies données
    }
    const st = ctx.server.status().clients;
    return module === 'alerts' ? st.alerts || 0 : Object.values(st).reduce((s, n) => s + n, 0);
  }

  // ---------- Fichiers texte ----------

  function write(rel, value) {
    const tf = ctx.obs().textFiles;
    if (!tf.enabled || !tf.dir) return;
    const file = path.join(tf.dir, rel);
    const text = value == null ? '' : String(value);
    if (written.get(file) === text) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text, 'utf8');
      written.set(file, text);
    } catch {}
  }

  const ptsText = (a) => (a.points != null ? fmtPts(a.points) : a.pct != null ? fmtPct(a.pct) : '');

  function writeAlertTexts(a) {
    write('alerts/title.txt', a.name);
    write('alerts/description.txt', a.desc);
    write('alerts/points.txt', ptsText(a));
  }

  function writeTexts(s) {
    if (s.sample) return;
    const tf = ctx.obs().textFiles;
    if (!tf.enabled || !tf.dir) return;
    const g = s.game;
    const info = (g && g.info) || {};
    write('game-info/title.txt', g ? g.title : '');
    write('game-info/console.txt', g ? g.platform : '');
    write('game-info/developer.txt', info.developer);
    write('game-info/publisher.txt', info.publisher);
    write('game-info/genre.txt', info.genre);
    write('game-info/released.txt', info.released);
    write('game-info/achievements.txt', g ? `${fmt(g.unlocked)} / ${fmt(g.total)}` : '');
    write('game-info/completed.txt', g ? fmtProgress(g.unlocked, g.total) : '');
    write('game-info/points.txt', g && g.pointsTotal ? `${fmt(g.points)} / ${fmtPts(g.pointsTotal)}` : '');
    write('game-info/true-points.txt', g && g.truePointsTotal ? `${fmt(g.truePoints)} / ${fmt(g.truePointsTotal)}` : '');
    write('game-info/ratio.txt', g && g.pointsTotal ? (g.truePointsTotal / g.pointsTotal).toLocaleString('fr-FR', { maximumFractionDigits: 2 }) : '');
    const f = s.focus;
    write('focus/title.txt', f ? f.name : '');
    write('focus/description.txt', f ? f.desc : '');
    write('focus/points.txt', f ? ptsText(f) : '');
    for (let i = 0; i < 5; i++) {
      const x = s.last[i];
      write(`last-five/last-${i + 1}-title.txt`, x ? x.name : '');
      write(`last-five/last-${i + 1}-description.txt`, x ? x.desc : '');
      write(`last-five/last-${i + 1}-points.txt`, x ? (x.pts != null ? fmtPts(x.pts) : x.pct != null ? fmtPct(x.pct) : '') : '');
    }
    const ra = s.user.ra;
    write('user-info/rank.txt', ra && ra.rank ? fmt(ra.rank) : '');
    write('user-info/points.txt', ra ? fmt(ra.points) : '');
    write('user-info/true-points.txt', ra ? fmt(ra.truePoints) : '');
    write('user-info/ratio.txt', ra ? ra.ratio.toLocaleString('fr-FR', { maximumFractionDigits: 2 }) : '');
    write('user-info/awards.txt', ra ? fmt(ra.awards) : '');
  }

  // Dossier changé ou option activée : tout réécrire
  function rewriteTexts() {
    written.clear();
    writeTexts(realSnapshot());
  }

  return { snapshot, schedule, onUnlock, setFocus, focusNext, test, refreshUserStats, rewriteTexts };
}

module.exports = { createObsHub };
