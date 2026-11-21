// Accès aux API Steam et RetroAchievements (exécuté dans le process principal, pas de CORS)
const STEAM = 'https://api.steampowered.com';
const RA = 'https://retroachievements.org/API';
const RA_MEDIA = 'https://media.retroachievements.org';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const enc = encodeURIComponent;

async function getJson(url, tries = 4) {
  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await fetch(url, { headers: { 'User-Agent': 'Palmares/1.0' } });
    } catch (e) {
      if (attempt >= tries) throw new Error('Réseau indisponible : ' + e.message);
      await sleep(800 * attempt);
      continue;
    }
    if ((res.status === 429 || res.status >= 500) && attempt < tries) {
      await sleep(3000 * attempt);
      continue;
    }
    if (!res.ok) {
      let body = '';
      try { body = await res.text(); } catch {}
      const m = body.match(/"error"\s*:\s*"([^"]+)"/);
      const err = new Error(`HTTP ${res.status}${m ? ' – ' + m[1] : ''}`);
      err.status = res.status;
      err.body = body;
      throw err;
    }
    return res.json();
  }
}

async function pool(items, size, fn, onProgress) {
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++];
      await fn(item);
      done++;
      if (onProgress) onProgress(done, items.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
}

// ---------- Steam ----------

async function resolveSteamId(key, input) {
  const raw = String(input || '').trim();
  if (/^\d{17}$/.test(raw)) return raw;
  const prof = raw.match(/\/profiles\/(\d{17})/);
  if (prof) return prof[1];
  const vanity = (raw.match(/\/id\/([^/?#]+)/) || [null, raw])[1];
  if (!vanity) throw new Error('SteamID vide');
  const d = await getJson(`${STEAM}/ISteamUser/ResolveVanityURL/v1/?key=${enc(key)}&vanityurl=${enc(vanity)}`);
  if (d.response && d.response.success === 1) return d.response.steamid;
  throw new Error(`Impossible de trouver le profil Steam « ${vanity} »`);
}

async function steamProfile(cfg) {
  try {
    const d = await getJson(`${STEAM}/ISteamUser/GetPlayerSummaries/v2/?key=${enc(cfg.steamKey)}&steamids=${cfg.steamId}`);
    const p = d.response.players[0];
    return p ? { name: p.personaname, avatar: p.avatarmedium, url: p.profileurl } : null;
  } catch {
    return null;
  }
}

// prev = cache Steam précédent { appid: jeu }. full = tout revérifier.
async function syncSteam(cfg, prev, full, onProgress) {
  let owned;
  try {
    owned = await getJson(
      `${STEAM}/IPlayerService/GetOwnedGames/v1/?key=${enc(cfg.steamKey)}&steamid=${cfg.steamId}&include_appinfo=1&include_played_free_games=1&include_free_sub=1&skip_unvetted_apps=false&include_extended_appinfo=1&format=json`
    );
  } catch (e) {
    if (e.status === 401 || e.status === 403) throw new Error('Clé API Steam refusée');
    throw e;
  }
  const list = owned.response && owned.response.games;
  if (!list) {
    throw new Error('Steam ne renvoie aucun jeu : mets « Détails des jeux » en Public dans la confidentialité de ton profil');
  }

  const extras = (cfg.steamExtraApps || []).filter((x) => !list.some((g) => g.appid === x.appid));
  for (const x of extras) {
    const old = prev[x.appid] || {};
    list.push({ appid: x.appid, name: x.name, img_icon_url: old.iconHash, playtime_forever: old.playtime || 0, rtime_last_played: old.lastPlayed || 0, extra: true });
  }

  const games = {};
  const todo = [];
  for (const g of list) {
    const old = prev[g.appid];
    const base = {
      appid: g.appid,
      title: g.name,
      iconHash: g.img_icon_url,
      playtime: g.playtime_forever || 0,
      lastPlayed: g.rtime_last_played || 0,
    };
    const unchanged = old && old.checked && !old.error && old.playtime === base.playtime && old.lastPlayed === base.lastPlayed;
    if (g.extra) base.extra = true;
    games[g.appid] = { ...(old || {}), ...base };
    if (full || !unchanged || g.extra) todo.push(games[g.appid]);
  }

  let privateErr = 0;
  await pool(
    todo,
    4,
    async (g) => {
      try {
        const d = await getJson(
          `${STEAM}/ISteamUserStats/GetPlayerAchievements/v1/?key=${enc(cfg.steamKey)}&steamid=${cfg.steamId}&appid=${g.appid}&l=french`
        );
        const ach = (d.playerstats && d.playerstats.achievements) || [];
        g.achievements = ach.map((a) => ({
          api: a.apiname,
          done: a.achieved === 1,
          time: a.unlocktime || 0,
          name: a.name,
          desc: a.description,
        }));
        g.total = ach.length;
        g.unlocked = g.achievements.filter((a) => a.done).length;
        g.lastUnlock = g.achievements.reduce((m, a) => Math.max(m, a.time), 0);
        delete g.error;
      } catch (e) {
        if (e.status === 400 && !(g.playtime > 0 && e.body && !/no stats/i.test(e.body))) {
          // Jeu sans succès
          g.achievements = [];
          g.total = 0;
          g.unlocked = 0;
          delete g.error;
        } else {
          if (e.status === 403) privateErr++;
          g.error = e.message;
        }
      }
      g.checked = Date.now();
    },
    (done, total) => onProgress && onProgress(done, total)
  );

  if (privateErr > 0 && privateErr === todo.length) {
    throw new Error('Steam refuse l\'accès aux succès : mets « Détails des jeux » en Public');
  }
  const failed = Object.values(games).filter((g) => g.error).length;
  return { games, failed, owned: list.length };
}

async function steamDetail(cfg, game) {
  const [schema, pct] = await Promise.all([
    getJson(`${STEAM}/ISteamUserStats/GetSchemaForGame/v2/?key=${enc(cfg.steamKey)}&appid=${game.appid}&l=french`).catch(() => null),
    getJson(`${STEAM}/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/?gameid=${game.appid}`).catch(() => null),
  ]);
  const rarity = {};
  for (const a of (pct && pct.achievementpercentages && pct.achievementpercentages.achievements) || []) {
    rarity[a.name] = Number(a.percent);
  }
  const mine = new Map((game.achievements || []).map((a) => [a.api, a]));
  const defs = (schema && schema.game && schema.game.availableGameStats && schema.game.availableGameStats.achievements) || [];

  const source = defs.length ? defs : [...mine.values()].map((a) => ({ name: a.api, displayName: a.name, description: a.desc }));
  return source.map((d) => {
    const p = mine.get(d.name) || {};
    return {
      name: d.displayName || p.name || d.name,
      desc: d.description || p.desc || (d.hidden ? 'Succès caché' : ''),
      hidden: d.hidden === 1,
      icon: d.icon || null,
      iconLocked: d.icongray || d.icon || null,
      done: !!p.done,
      time: p.time ? p.time * 1000 : 0,
      pct: rarity[d.name] != null ? rarity[d.name] : null,
    };
  });
}

// Lignes : appid, lien du magasin Steam, ou nom du jeu
async function resolveExtraApps(text, known = []) {
  const found = [];
  const missing = [];
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    const m = line.match(/app\/(\d+)/) || line.match(/^(\d+)$/);
    try {
      if (m) {
        const appid = Number(m[1]);
        const k = known.find((x) => x.appid === appid);
        if (k) { found.push(k); continue; }
        const d = await getJson(`https://store.steampowered.com/api/appdetails?appids=${appid}&filters=basic&l=french`);
        const name = d[appid] && d[appid].success ? d[appid].data.name : 'Jeu ' + appid;
        found.push({ appid, name });
      } else {
        const k = known.find((x) => x.query === line);
        if (k) { found.push(k); continue; }
        const d = await getJson(`https://store.steampowered.com/api/storesearch/?term=${enc(line)}&l=french&cc=FR`);
        const items = d.items || [];
        const hit = items.find((i) => i.name.toLowerCase() === line.toLowerCase()) || items[0];
        if (hit) found.push({ appid: hit.id, name: hit.name, query: line });
        else missing.push(line);
      }
    } catch {
      missing.push(line);
    }
  }
  const uniq = [...new Map(found.map((x) => [x.appid, x])).values()];
  return { apps: uniq, missing };
}

// ---------- RetroAchievements ----------

function raDate(s) {
  if (!s) return 0;
  const iso = /T/.test(s) ? s : s.replace(' ', 'T') + 'Z';
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
}

async function raProfile(cfg) {
  try {
    const d = await getJson(`${RA}/API_GetUserProfile.php?u=${enc(cfg.raUser)}&y=${enc(cfg.raKey)}`);
    return {
      name: d.User || cfg.raUser,
      avatar: d.UserPic ? RA_MEDIA + d.UserPic : null,
      points: d.TotalPoints || 0,
      softPoints: d.TotalSoftcorePoints || 0,
      truePoints: d.TotalTruePoints || 0,
      url: `https://retroachievements.org/user/${enc(cfg.raUser)}`,
    };
  } catch {
    return null;
  }
}

async function syncRA(cfg, onProgress) {
  const out = {};
  let offset = 0;
  let total = Infinity;
  while (offset < total) {
    let d;
    try {
      d = await getJson(`${RA}/API_GetUserCompletionProgress.php?u=${enc(cfg.raUser)}&y=${enc(cfg.raKey)}&c=500&o=${offset}`);
    } catch (e) {
      if (e.status === 401 || e.status === 403) throw new Error('Clé API RetroAchievements refusée');
      if (e.status === 404) throw new Error(`Utilisateur RetroAchievements « ${cfg.raUser} » introuvable`);
      throw e;
    }
    const results = d.Results || [];
    total = d.Total != null ? d.Total : results.length;
    for (const g of results) {
      out[g.GameID] = {
        gameId: g.GameID,
        title: g.Title,
        console: g.ConsoleName,
        icon: g.ImageIcon ? RA_MEDIA + g.ImageIcon : null,
        total: g.MaxPossible || 0,
        unlocked: g.NumAwarded || 0,
        unlockedHc: g.NumAwardedHardcore || 0,
        lastUnlock: raDate(g.MostRecentAwardedDate),
        award: g.HighestAwardKind || null,
      };
    }
    if (!results.length) break;
    offset += results.length;
    if (onProgress) onProgress(Math.min(offset, total), total);
  }
  return out;
}

async function raDetail(cfg, gameId) {
  const d = await getJson(`${RA}/API_GetGameInfoAndUserProgress.php?g=${gameId}&u=${enc(cfg.raUser)}&y=${enc(cfg.raKey)}`);
  const players = d.NumDistinctPlayers || d.NumDistinctPlayersCasual || 0;
  const list = Object.values(d.Achievements || {}).sort((a, b) => (a.DisplayOrder - b.DisplayOrder) || (a.ID - b.ID));
  return {
    boxArt: d.ImageBoxArt ? RA_MEDIA + d.ImageBoxArt : null,
    achievements: list.map((a) => ({
      name: a.Title,
      desc: a.Description,
      icon: `${RA_MEDIA}/Badge/${a.BadgeName}.png`,
      iconLocked: `${RA_MEDIA}/Badge/${a.BadgeName}_lock.png`,
      done: !!(a.DateEarned || a.DateEarnedHardcore),
      hardcore: !!a.DateEarnedHardcore,
      time: raDate(a.DateEarnedHardcore || a.DateEarned),
      pct: players ? (a.NumAwarded / players) * 100 : null,
      points: a.Points,
      type: a.type || null,
    })),
  };
}

module.exports = { resolveExtraApps, resolveSteamId, steamProfile, syncSteam, steamDetail, raProfile, syncRA, raDetail, raDate };
