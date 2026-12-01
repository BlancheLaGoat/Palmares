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
        await steamAchievements(cfg, g);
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
        g.checked = Date.now();
      }
    },
    (done, total) => onProgress && onProgress(done, total)
  );

  if (privateErr > 0 && privateErr === todo.length) {
    throw new Error('Steam refuse l\'accès aux succès : mets « Détails des jeux » en Public');
  }
  const failed = Object.values(games).filter((g) => g.error).length;
  return { games, failed };
}

// Recharge les succès d'un jeu Steam (modifie g)
async function steamAchievements(cfg, g, tries) {
  const d = await getJson(
    `${STEAM}/ISteamUserStats/GetPlayerAchievements/v1/?key=${enc(cfg.steamKey)}&steamid=${cfg.steamId}&appid=${g.appid}&l=french`,
    tries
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
  g.checked = Date.now();
  delete g.error;
}

// Jeu Steam en cours (null si pas en jeu)
async function steamNowPlaying(cfg) {
  const d = await getJson(`${STEAM}/ISteamUser/GetPlayerSummaries/v2/?key=${enc(cfg.steamKey)}&steamids=${cfg.steamId}`, 2);
  const p = d.response && d.response.players && d.response.players[0];
  const appid = p && Number(p.gameid);
  // Les raccourcis « jeu non-Steam » ont un gameid 64 bits sans succès
  if (!appid || appid > 0xffffffff) return null;
  return { appid, name: p.gameextrainfo || null };
}

// Définitions des succès d'un jeu (nom, icônes) + rareté globale ; ok = false si Steam n'a rien répondu
async function steamSchema(cfg, appid) {
  const [schema, pct] = await Promise.all([
    getJson(`${STEAM}/ISteamUserStats/GetSchemaForGame/v2/?key=${enc(cfg.steamKey)}&appid=${appid}&l=french`).catch(() => null),
    getJson(`${STEAM}/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/?gameid=${appid}`).catch(() => null),
  ]);
  const rarity = {};
  for (const a of (pct && pct.achievementpercentages && pct.achievementpercentages.achievements) || []) {
    rarity[a.name] = Number(a.percent);
  }
  const defs = (schema && schema.game && schema.game.availableGameStats && schema.game.availableGameStats.achievements) || [];
  return { defs, rarity, ok: !!schema };
}

async function steamDetail(cfg, game) {
  return steamMerge(game, await steamSchema(cfg, game.appid));
}

// Liste complète des succès d'un jeu Steam : schéma (déjà téléchargé) + progression du joueur
function steamMerge(game, { defs, rarity }) {
  const mine = new Map((game.achievements || []).map((a) => [a.api, a]));

  const source = defs.length ? defs : [...mine.values()].map((a) => ({ name: a.api, displayName: a.name, description: a.desc }));
  return source.map((d) => {
    const p = mine.get(d.name) || {};
    return {
      api: d.name,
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

// Infos du magasin Steam (développeur, éditeur, genre, date de sortie)
async function steamStore(appid) {
  const d = await getJson(`https://store.steampowered.com/api/appdetails?appids=${appid}&l=french&cc=FR`, 2);
  const x = d[appid] && d[appid].success ? d[appid].data : null;
  if (!x) return {};
  return {
    developer: (x.developers || []).join(', '),
    publisher: (x.publishers || []).join(', '),
    genre: (x.genres || []).map((g) => g.description).join(', '),
    released: (x.release_date && x.release_date.date) || '',
    header: x.header_image || null, // l'URL « header.jpg » devinée ne marche pas pour tous les jeux récents
  };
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
      // Même adresse quand on change d'image, et RA la laisse en cache 31 jours : ?v= force le rechargement
      avatar: d.UserPic ? `${RA_MEDIA}${d.UserPic}?v=${Date.now()}` : null,
      points: d.TotalPoints || 0,
      softPoints: d.TotalSoftcorePoints || 0,
      truePoints: d.TotalTruePoints || 0,
      memberSince: raDate(d.MemberSince),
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
        consoleId: g.ConsoleID || null,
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
  // RA renvoie parfois 0 succès (MaxPossible) pour un jeu pourtant joué (constaté sur un jeu tout juste
  // battu) : le jeu disparaîtrait de la bibliothèque. On relit alors sa fiche, qui donne les bons chiffres.
  for (const g of Object.values(out)) {
    if (g.total || !(g.award || g.lastUnlock)) continue;
    try {
      Object.assign(g, (await raDetail(cfg, g.gameId)).summary);
    } catch {} // on réessaiera à la prochaine synchro
  }
  return out;
}

const AWARD_RANK = { 'beaten-softcore': 1, 'beaten-hardcore': 1, completed: 2, mastered: 3 };

// Image RA : null si le chemin est vide ou pointe vers l'image par défaut « No Screenshot Found »
// (RA la renvoie comme jaquette pour les subsets : /Images/000002.png, parfois 000001.png)
const raImage = (p) => (!p || /^\/Images\/00000[0-2]\.png$/i.test(p) ? null : RA_MEDIA + p);

async function raDetail(cfg, gameId) {
  const d = await getJson(`${RA}/API_GetGameInfoAndUserProgress.php?g=${enc(gameId)}&u=${enc(cfg.raUser)}&y=${enc(cfg.raKey)}&a=1`);
  const players = d.NumDistinctPlayers || d.NumDistinctPlayersCasual || 0;
  const list = Object.values(d.Achievements || {}).sort((a, b) => (a.DisplayOrder - b.DisplayOrder) || (a.ID - b.ID));
  const achievements = list.map((a) => ({
    id: a.ID,
    name: a.Title,
    desc: a.Description,
    icon: `${RA_MEDIA}/Badge/${a.BadgeName}.png`,
    iconLocked: `${RA_MEDIA}/Badge/${a.BadgeName}_lock.png`,
    done: !!(a.DateEarned || a.DateEarnedHardcore),
    hardcore: !!a.DateEarnedHardcore,
    time: raDate(a.DateEarnedHardcore || a.DateEarned),
    pct: players ? (a.NumAwarded / players) * 100 : null,
    points: a.Points,
    trueRatio: a.TrueRatio || 0,
    type: a.type || a.Type || null,
  }));
  const total = d.NumAchievements || achievements.length;
  const unlocked = d.NumAwardedToUser != null ? d.NumAwardedToUser : achievements.filter((a) => a.done).length;
  const unlockedHc = d.NumAwardedToUserHardcore != null ? d.NumAwardedToUserHardcore : achievements.filter((a) => a.hardcore).length;
  // Le badge peut arriver avec un léger retard côté RA : on le déduit aussi des compteurs
  let award = d.HighestAwardKind || null;
  const computed = total && unlockedHc === total ? 'mastered' : total && unlocked === total ? 'completed' : null;
  if (computed && (AWARD_RANK[computed] || 0) > (AWARD_RANK[award] || 0)) award = computed;
  return {
    boxArt: raImage(d.ImageBoxArt),
    achievements,
    info: { developer: d.Developer || '', publisher: d.Publisher || '', genre: d.Genre || '', released: d.Released || '' },
    summary: {
      gameId: Number(gameId),
      title: d.Title,
      console: d.ConsoleName,
      consoleId: d.ConsoleID || null,
      parentId: d.ParentGameID || null, // subset : identifiant du jeu principal
      icon: d.ImageIcon ? RA_MEDIA + d.ImageIcon : null,
      total,
      unlocked,
      unlockedHc,
      lastUnlock: achievements.reduce((m, a) => Math.max(m, a.time), 0),
      award,
      playtime: d.UserTotalPlaytime > 0 ? d.UserTotalPlaytime : null, // temps de jeu total RA, en secondes
    },
  };
}

// Temps médians de tous les joueurs pour battre / compléter / maîtriser un jeu RA (secondes)
// count : nombre de joueurs pris en compte dans la médiane
const parseMedians = (d) => {
  const m = (median, count) => ({ median: Number((d || {})[median]) || 0, count: Number((d || {})[count]) || 0 });
  return {
    beaten: m('MedianTimeToBeat', 'TimesUsedInBeatMedian'),
    beatenHc: m('MedianTimeToBeatHardcore', 'TimesUsedInHardcoreBeatMedian'),
    completed: m('MedianTimeToComplete', 'TimesUsedInCompletionMedian'),
    mastered: m('MedianTimeToMaster', 'TimesUsedInMasteryMedian'),
  };
};

async function raMedians(cfg, gameId) {
  return parseMedians(await getJson(`${RA}/API_GetGameProgression.php?i=${enc(gameId)}&y=${enc(cfg.raKey)}`, 2));
}

// Temps de jeu Steam d'un jeu (minutes, playtime_forever) ; null si Steam ne le connaît pas
async function steamPlaytime(cfg, appid) {
  const d = await getJson(
    `${STEAM}/IPlayerService/GetOwnedGames/v1/?key=${enc(cfg.steamKey)}&steamid=${cfg.steamId}&include_played_free_games=1&include_free_sub=1&skip_unvetted_apps=false&format=json`,
    2
  );
  const g = ((d.response && d.response.games) || []).find((x) => x.appid === Number(appid));
  return g ? g.playtime_forever || 0 : null;
}

// Stats du joueur RA : rang, points, true points, récompenses
async function raUserStats(cfg) {
  const [s, aw] = await Promise.all([
    getJson(`${RA}/API_GetUserSummary.php?u=${enc(cfg.raUser)}&y=${enc(cfg.raKey)}&g=0&a=0`, 2),
    getJson(`${RA}/API_GetUserAwards.php?u=${enc(cfg.raUser)}&y=${enc(cfg.raKey)}`, 2).catch(() => ({})),
  ]);
  return {
    rank: s.Rank || null,
    ranked: s.TotalRanked || null,
    points: s.TotalPoints || 0,
    softPoints: s.TotalSoftcorePoints || 0,
    truePoints: s.TotalTruePoints || 0,
    awards: aw.TotalAwardsCount || 0,
    mastered: aw.MasteryAwardsCount || 0,
    beaten: (aw.BeatenHardcoreAwardsCount || 0) + (aw.BeatenSoftcoreAwardsCount || 0),
  };
}

// Succès RA obtenus ces dernières minutes
async function raRecent(cfg, minutes = 5) {
  const d = await getJson(`${RA}/API_GetUserRecentAchievements.php?u=${enc(cfg.raUser)}&y=${enc(cfg.raKey)}&m=${minutes}`, 2);
  return Array.isArray(d) ? d : [];
}

// Jeux d'une console (sert à trouver les subsets d'un jeu principal, qui ne les liste pas)
async function raConsoleGames(cfg, consoleId) {
  const d = await getJson(`${RA}/API_GetGameList.php?u=${enc(cfg.raUser)}&y=${enc(cfg.raKey)}&i=${enc(consoleId)}`);
  return Array.isArray(d) ? d.map((g) => ({ id: g.ID, title: g.Title, total: g.NumAchievements || 0 })) : [];
}

// Jeu RA en cours : présence riche mise à jour il y a moins de 5 min (null si pas en jeu)
// L'émulateur envoie sa présence à RA toutes les 2 min environ : sans nouvel envoi depuis 3 min, on ne joue plus.
// ping : heure du dernier envoi (ms), sert à figer le chrono au vrai moment de l'arrêt ; null si inconnue.
// « Status » ne compte que s'il n'y a aucune présence (il peut rester « Online » après l'arrêt).
const RA_PING_TIMEOUT = 3 * 60 * 1000;
function raPlaying(d, now = Date.now()) {
  if (!d || !Number(d.LastGameID)) return null;
  const rp = raDate(d.RichPresenceMsgDate);
  const playing = rp ? now - rp < RA_PING_TIMEOUT : d.Status === 'Online';
  return playing ? { gameId: Number(d.LastGameID), ping: rp || null } : null;
}

async function raNowPlaying(cfg) {
  return raPlaying(await getJson(`${RA}/API_GetUserSummary.php?u=${enc(cfg.raUser)}&y=${enc(cfg.raKey)}&g=0&a=0`, 2));
}

// Succès RA obtenus entre deux dates (secondes) ; l'API renvoie 500 résultats au maximum
async function raEarnedBetween(cfg, from, to) {
  const d = await getJson(`${RA}/API_GetAchievementsEarnedBetween.php?u=${enc(cfg.raUser)}&y=${enc(cfg.raKey)}&f=${from}&t=${to}`);
  return Array.isArray(d) ? d : [];
}

module.exports = {
  resolveExtraApps,
  resolveSteamId,
  steamProfile,
  syncSteam,
  steamAchievements,
  steamNowPlaying,
  steamPlaytime,
  steamDetail,
  parseMedians,
  raMedians,
  raProfile,
  syncRA,
  raDetail,
  raRecent,
  raConsoleGames,
  raNowPlaying,
  raPlaying,
  raEarnedBetween,
  raDate,
  raUserStats,
  steamSchema,
  steamMerge,
  steamStore,
};
