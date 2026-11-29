// Chronologie : tous les succès débloqués, Steam + RetroAchievements.
//
// Fichier timeline.json (à côté de cache.json) :
//   steam   : { <appid>: { at, failed?, ach: { <apiname>: [icône, rareté %] } } } — schéma Steam mis en cache par jeu
//   raGames : { <gameId>: { at, pct: { <achievementId>: rareté % } } }            — rareté RA par jeu
//   ra      : { user, until (s), items: [{ a, t (ms), hc, n, d, b, p, g, gt, c }] } — historique RA complet
//
// Steam : les dates viennent déjà de cache.json (unlocktime) ; seuls les icônes et la rareté sont ajoutés.
// RA : historique complet récupéré une fois (API_GetAchievementsEarnedBetween), puis seulement les nouveaux.
const fs = require('fs');
const api = require('./api');

const RA_MEDIA = 'https://media.retroachievements.org';
const RA_PAGE = 500; // nombre max de résultats par requête RA
const RA_CHUNK = 180 * 86400; // tranches de 180 jours
const SCHEMA_RETRY = 7 * 86400 * 1000; // nouvel essai d'un schéma Steam introuvable après 7 jours

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

async function pool(items, size, fn) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) await fn(items[next++]);
    })
  );
}

const raKey = (x) => `${x.AchievementID}:${x.HardcoreMode ? 1 : 0}`;
const raItem = (x) => ({
  a: x.AchievementID,
  t: api.raDate(x.Date),
  hc: x.HardcoreMode ? 1 : 0,
  n: x.Title,
  d: x.Description,
  b: x.BadgeURL || (x.BadgeName ? `/Badge/${x.BadgeName}.png` : ''),
  p: x.Points,
  g: x.GameID,
  gt: x.GameTitle,
  c: x.ConsoleName,
});

// ctx : { file, config(), cache() }
function createTimeline(ctx) {
  const cfg = () => ctx.config();
  let state = readJson(ctx.file, null) || {};
  state.steam = state.steam || {};
  state.raGames = state.raGames || {};
  state.ra = state.ra || { user: '', until: 0, items: [] };
  let memo = null;

  function save() {
    const tmp = ctx.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state));
    fs.renameSync(tmp, ctx.file);
  }
  const touch = () => (memo = null);

  // ---------- Steam ----------

  function storeSteamMeta(appid, r) {
    const ach = {};
    for (const d of r.defs) ach[d.name] = [d.icon || null, r.rarity[d.name] != null ? r.rarity[d.name] : null];
    state.steam[appid] = { at: Date.now(), ach, ...(r.ok ? {} : { failed: true }) };
  }

  // Icône + rareté des succès d'un jeu (retéléchargées seulement si un des succès demandés est inconnu)
  async function steamMeta(appid, apis = []) {
    const m = state.steam[appid];
    if (!m || apis.some((a) => !(a in m.ach))) {
      storeSteamMeta(appid, await api.steamSchema(cfg(), appid));
      save();
      touch();
    }
    return state.steam[appid].ach;
  }

  async function syncSteam(onProgress) {
    const games = Object.values(ctx.cache().steam || {}).filter((g) => g.unlocked > 0 && g.achievements);
    const todo = games.filter((g) => {
      const m = state.steam[g.appid];
      if (!m) return true;
      if (m.failed) return Date.now() - m.at > SCHEMA_RETRY;
      return g.achievements.some((a) => a.done && !(a.api in m.ach)); // nouveaux succès ajoutés au jeu
    });
    let done = 0;
    await pool(todo, 4, async (g) => {
      storeSteamMeta(g.appid, await api.steamSchema(cfg(), g.appid));
      onProgress && onProgress(++done, todo.length);
    });
    if (todo.length) save();
  }

  // ---------- RetroAchievements ----------

  async function fetchRange(from, to) {
    const list = await api.raEarnedBetween(cfg(), from, to);
    if (list.length < RA_PAGE || to - from < 60) return list;
    const mid = Math.floor((from + to) / 2); // trop de résultats : on coupe la plage en deux
    return [...(await fetchRange(from, mid)), ...(await fetchRange(mid + 1, to))];
  }

  function mergeRA(list) {
    const known = new Set(state.ra.items.map((x) => `${x.a}:${x.hc}`));
    let added = 0;
    for (const x of list) {
      if (known.has(raKey(x))) continue;
      known.add(raKey(x));
      state.ra.items.push(raItem(x));
      added++;
    }
    if (added) touch();
    return added;
  }

  async function syncRA(onProgress) {
    const user = (cfg().raUser || '').toLowerCase();
    if (state.ra.user !== user) state.ra = { user, until: 0, items: [] }; // autre compte
    const profile = (ctx.cache().profiles || {}).ra || {};
    const now = Math.floor(Date.now() / 1000);
    // 1 jour de recouvrement pour ne rien rater ; première fois : depuis la création du compte
    let from = state.ra.until ? state.ra.until - 86400 : Math.floor((profile.memberSince || Date.UTC(2012, 0, 1)) / 1000);
    const chunks = Math.max(1, Math.ceil((now - from) / RA_CHUNK));
    for (let i = 0; from < now; i++) {
      const to = Math.min(now, from + RA_CHUNK);
      mergeRA(await fetchRange(from, to));
      from = to + 1;
      onProgress && onProgress(i + 1, chunks);
    }
    state.ra.until = now;

    // Rareté : une requête par jeu, seulement pour les jeux pas encore vus ou avec des succès inconnus
    const games = new Map();
    for (const x of state.ra.items) {
      const m = state.raGames[x.g];
      if (!m || !(x.a in m.pct)) games.set(x.g, true);
    }
    const todo = [...games.keys()];
    let done = 0;
    await pool(todo, 2, async (g) => {
      try {
        setRaGame(g, (await api.raDetail(cfg(), g)).achievements);
      } catch {
        state.raGames[g] = { at: Date.now(), pct: {} };
      }
      onProgress && onProgress(chunks + ++done, chunks + todo.length);
    });
    save();
    touch();
  }

  // Rareté d'un jeu RA à partir de son détail (api.raDetail)
  function setRaGame(gameId, achievements) {
    const pct = {};
    for (const a of achievements) if (a.id != null) pct[a.id] = a.pct;
    state.raGames[gameId] = { at: Date.now(), pct };
    touch();
  }

  // Succès RA détectés en direct (API_GetUserRecentAchievements)
  function addRA(list) {
    if (mergeRA(list)) save();
  }

  async function sync(onProgress) {
    const c = cfg();
    if (c.steamKey && c.steamId) await syncSteam((d, t) => onProgress && onProgress('Steam', d, t));
    if (c.raUser && c.raKey) await syncRA((d, t) => onProgress && onProgress('RA', d, t));
    touch();
  }

  // ---------- Liste complète (du plus récent au plus ancien) ----------

  function items() {
    if (memo) return memo;
    const out = [];
    for (const g of Object.values(ctx.cache().steam || {})) {
      const meta = (state.steam[g.appid] || {}).ach || {};
      for (const a of g.achievements || []) {
        if (!a.done || !a.time) continue;
        const m = meta[a.api] || [];
        out.push({
          src: 'steam',
          gid: 'steam:' + g.appid,
          game: g.title,
          plat: 'Steam',
          name: a.name || a.api,
          desc: a.desc || '',
          icon: m[0] || null,
          pct: m[1] != null ? m[1] : null,
          pts: null,
          hc: false,
          t: a.time * 1000,
        });
      }
    }
    // RA : un succès obtenu en softcore puis en hardcore n'apparaît qu'une fois (date hardcore)
    const best = new Map();
    for (const x of state.ra.items) {
      const prev = best.get(x.a);
      if (!prev || (x.hc && !prev.hc)) best.set(x.a, x);
    }
    for (const x of best.values()) {
      const rar = (state.raGames[x.g] || {}).pct || {};
      out.push({
        src: 'ra',
        gid: 'ra:' + x.g,
        game: x.gt,
        plat: x.c,
        name: x.n,
        desc: x.d,
        icon: x.b ? RA_MEDIA + x.b : null,
        pct: rar[x.a] != null ? rar[x.a] : null,
        pts: x.p,
        hc: !!x.hc,
        t: x.t,
      });
    }
    memo = out.sort((a, b) => b.t - a.t);
    return memo;
  }

  const last = () => items()[0] || null;
  function rarest() {
    let best = null;
    for (const x of items()) if (x.pct != null && x.pct > 0 && (!best || x.pct < best.pct)) best = x;
    return best;
  }

  return { sync, items, last, rarest, steamMeta, setRaGame, addRA, touch };
}

module.exports = { createTimeline };
