const { app, BrowserWindow, ipcMain, shell, Tray, Menu, clipboard, dialog, globalShortcut } = require('electron');
const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const api = require('./api');
const discord = require('./discord');
const { createCompletion } = require('./completion');
const { setupUpdater } = require('./updater');
const { summaryTime } = require('./renderer/format');
const { createTimeline } = require('./timeline');
const { createSets } = require('./sets');
const { createLive } = require('./live');
const { createObsServer } = require('./obs/server');
const { createObsHub } = require('./obs/hub');
const { OBS_DEFAULTS, MODULES, deepMerge, schema: obsSchema } = require('./obs/modules');
const { createTwitch, DEFAULT_COMMANDS, DEFAULT_ANNOUNCE } = require('./twitch');

const ICON = path.join(__dirname, 'assets', 'icon.ico');
const dataDir = () => app.getPath('userData');
const CONFIG = () => path.join(dataDir(), 'config.json');
const CACHE = () => path.join(dataDir(), 'cache.json');
const TIMELINE = () => path.join(dataDir(), 'timeline.json');

const DEFAULTS = {
  discordWebhook: '',
  discordName: 'Blanche',
  discordAuto: true,
  discordBeaten: false,
  closeToTray: false,
  openAtLogin: false,
  obs: OBS_DEFAULTS, // sources navigateur OBS (src/obs/modules.js)
  setChoice: {}, // jeux RA à plusieurs sets : { 'ra:<idPrincipal>': 'ra:<idSet>' | 'all' }
  chronoSets: {}, // subsets comptés dans le chrono : { 'ra:<idPrincipal>': ['ra:<idSubset>', …] } (src/chrono.js)
  twitchEnabled: false,
  twitchClientId: '',
  twitchMain: null, // { login, userId, access, refresh, expiresAt } — secret
  twitchBot: null, // idem, compte bot facultatif — secret
  twitchUseBot: false,
  twitchCooldown: 15,
  twitchUserCooldown: 60,
  twitchCommands: DEFAULT_COMMANDS,
  twitchAnnounce: false,
  twitchAnnounceTpl: DEFAULT_ANNOUNCE,
};
const SECRET_SLOTS = ['twitchMain', 'twitchBot'];

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}
function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file);
}

let config = { ...DEFAULTS };
let cache = { steam: {}, ra: {}, profiles: {}, lastSync: 0 };
const detailCache = new Map(); // id -> { at, data }
let mainWindow = null;
let tray = null;
let quitting = false;
let updater = null; // mises à jour automatiques (voir updater.js)
let syncing = false;

let timeline = null;
let obsServer = null;
let hub = null;
let twitch = null;
let live = null;

const steamReady = () => config.steamKey && config.steamId;
const raReady = () => config.raUser && config.raKey;
const saveCache = () => writeJson(CACHE(), cache);
const sendToUi = (channel, data) => mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.send(channel, data);

function steamImage(g) {
  return `https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/${g.appid}/header.jpg`;
}
function steamIcon(g) {
  return g.iconHash ? `https://media.steampowered.com/steamcommunity/public/images/apps/${g.appid}/${g.iconHash}.jpg` : null;
}

const sets = createSets({ config: () => config, cache: () => cache, saveCache });

// Un élément par set (Steam : un par jeu) : détection, preuves Discord, stats, Twitch
function flatGames() {
  const games = [];
  for (const g of Object.values(cache.steam || {})) {
    if (!g.total) {
      games.push({
        id: 'steam:' + g.appid, source: 'steam', title: g.title, platform: 'Steam',
        image: steamImage(g), fallback: steamIcon(g), total: 0, unlocked: 0, unlockedHc: null,
        last: (g.lastPlayed || 0) * 1000, playtime: g.playtime || 0, award: null, diag: true,
        reason: g.error ? 'Erreur Steam : ' + g.error : g.checked ? 'Steam dit : aucun succès' : 'Pas encore vérifié',
      });
      continue;
    }
    games.push({
      id: 'steam:' + g.appid,
      source: 'steam',
      title: g.title,
      platform: 'Steam',
      image: steamImage(g),
      fallback: steamIcon(g),
      total: g.total,
      unlocked: g.unlocked || 0,
      unlockedHc: null,
      last: (g.lastUnlock || 0) * 1000 || (g.lastPlayed || 0) * 1000,
      playtime: g.playtime || 0,
      times: (cache.steamTimes || {})[g.appid] || null, // { perfect } en secondes (voir ratimes.js)
      award: g.total && g.unlocked === g.total ? 'perfect' : null,
    });
  }
  for (const g of Object.values(cache.ra || {})) {
    if (!g.total) continue;
    games.push({
      id: 'ra:' + g.gameId,
      source: 'ra',
      title: g.title,
      platform: g.console || 'RetroAchievements',
      image: g.icon,
      fallback: null,
      total: g.total,
      unlocked: g.unlocked || 0,
      unlockedHc: g.unlockedHc || 0,
      last: g.lastUnlock || 0,
      playtime: null,
      times: (cache.raTimes || {})[g.gameId] || null, // temps figés en secondes (voir ratimes.js)
      award: g.award,
      group: 'ra:' + sets.groupOf(g.gameId), // jeu principal (lui-même s'il n'est pas un subset)
      setLabel: sets.labelOf(g.gameId), // « Principal » ou nom du subset
    });
  }
  return games;
}
const flatLibrary = () => ({ games: flatGames() });

// Une carte par jeu pour l'interface : un jeu RA et ses subsets n'en font qu'une (champ « sets »)
function buildLibrary() {
  const games = [];
  const groups = new Map();
  for (const g of flatGames()) {
    if (g.source !== 'ra') {
      games.push(g);
      continue;
    }
    if (!groups.has(g.group)) groups.set(g.group, []);
    groups.get(g.group).push(g);
  }
  for (const [group, list] of groups) {
    list.sort((a, b) => (a.id === group ? -1 : b.id === group ? 1 : a.setLabel.localeCompare(b.setLabel, 'fr')));
    const main = list[0];
    if (list.length === 1) games.push(main);
    else games.push({ ...main, sets: list, subsets: list.filter((x) => x.id !== group).length, last: Math.max(...list.map((x) => x.last)) });
  }
  return {
    games,
    setChoice: config.setChoice || {},
    chronoSets: config.chronoSets || {},
    profiles: cache.profiles || {},
    lastSync: cache.lastSync || 0,
    configured: { steam: !!steamReady(), ra: !!raReady(), discord: !!config.discordWebhook },
  };
}

// Stats globales (commande !palmares)
function globalStats() {
  const games = flatGames().filter((g) => !g.diag);
  const sum = (list) => list.reduce((s, g) => s + g.unlocked, 0);
  const steam = games.filter((g) => g.source === 'steam');
  const ra = games.filter((g) => g.source === 'ra');
  const steamPerfect = steam.filter((g) => g.award === 'perfect').length;
  const raFinished = ra.filter((g) => g.award === 'mastered' || g.award === 'completed').length;
  const prof = (cache.profiles || {}).ra || {};
  return {
    steamUnlocked: sum(steam),
    raUnlocked: sum(ra),
    unlocked: sum(games),
    finished: steamPerfect + raFinished,
    steamPerfect,
    raMastered: ra.filter((g) => g.award === 'mastered').length,
    raPoints: prof.points || 0,
    raSoftPoints: prof.softPoints || 0,
  };
}

// Temps médians RA des autres joueurs et temps de jeu RA, gardés 7 jours dans cache.json
// (cache.raMedians / cache.raPlaytime : { <gameId>: { at, v } }) ; null en cas d'échec
const WEEK = 7 * 24 * 60 * 60 * 1000;
const cachedFor = (store, id) => {
  const hit = (cache[store] || {})[id];
  return hit && Date.now() - hit.at < WEEK ? hit : null;
};
const remember = (store, id, v) => {
  (cache[store] || (cache[store] = {}))[id] = { at: Date.now(), v };
};

async function raMediansCached(gameId) {
  const hit = cachedFor('raMedians', gameId);
  if (hit) return hit.v;
  const m = await api.raMedians(config, gameId).catch(() => null);
  if (m) remember('raMedians', gameId, m);
  return m;
}

// Onglet « Temps » : tous les jeux terminés, ton temps et la médiane RA. Le premier chargement lit
// chaque jeu RA sur le site (temps de jeu + médianes), ensuite tout vient du cache.
async function timesList() {
  const games = flatGames().filter((g) => g.award && !g.diag);
  const todo = games.filter((g) => g.source === 'ra');
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const g = todo[next++];
      const gameId = g.id.slice(3);
      await raMediansCached(gameId);
      if (!cachedFor('raPlaytime', gameId)) {
        const d = await api.raDetail(config, gameId).catch(() => null);
        if (d) remember('raPlaytime', gameId, d.summary.playtime || 0);
      }
    }
  };
  await Promise.all([1, 2, 3, 4].map(worker));
  saveCache();
  return games
    .map((g) => {
      const gameId = g.id.split(':')[1];
      const t =
        g.source === 'ra'
          ? summaryTime(g, ((cache.raPlaytime || {})[gameId] || {}).v, ((cache.raMedians || {})[gameId] || {}).v)
          : summaryTime(g, (g.playtime || 0) * 60, null);
      return { id: g.id, title: g.title, platform: g.platform, source: g.source, award: g.award, last: g.last, ...t };
    })
    .sort((a, b) => b.last - a.last);
}

async function getDetail(id, fresh) {
  const hit = detailCache.get(id);
  if (!fresh && hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.data;
  const [source, key] = id.split(':');
  let data;
  if (source === 'steam') {
    const g = cache.steam[key];
    if (!g) throw Object.assign(new Error('Jeu introuvable'), { drop: true });
    data = {
      url: `https://steamcommunity.com/profiles/${config.steamId}/stats/${g.appid}/achievements`,
      storeUrl: `https://store.steampowered.com/app/${g.appid}`,
      achievements: await api.steamDetail(config, g),
    };
  } else {
    const d = await api.raDetail(config, key);
    let boxArt = d.boxArt;
    // Subset sans jaquette : celle du jeu principal (ne fait jamais échouer la fiche)
    if (!boxArt && d.summary.parentId) boxArt = await getDetail('ra:' + d.summary.parentId, false).then((p) => p.boxArt).catch(() => null);
    const medians = await raMediansCached(key);
    remember('raPlaytime', key, d.summary.playtime || 0);
    data = { url: `https://retroachievements.org/game/${key}`, boxArt, achievements: d.achievements, playtime: d.summary.playtime, medians };
  }
  detailCache.set(id, { at: Date.now(), data });
  return data;
}

// Tout ce dont la page de capture a besoin (src/renderer/proof.js)
async function proofPayload(id) {
  const game = flatGames().find((g) => g.id === id); // un subset a sa propre preuve (titre avec « [Subset - …] »)
  if (!game || !game.award) throw Object.assign(new Error('Jeu introuvable ou pas terminé'), { drop: true });
  const data = await getDetail(id, true);
  const profile = (cache.profiles || {})[game.source] || {};
  const last = data.achievements.reduce((m, a) => (a.done ? Math.max(m, a.time) : m), 0) || game.last;
  return {
    game,
    data,
    user: { name: profile.name || (game.source === 'ra' ? config.raUser : 'Steam'), avatar: profile.avatar || null },
    last,
    generatedAt: Date.now(),
  };
}

const notify = (msg, err) => sendToUi('notice', { msg, err: !!err });

// Un jeu a changé (détection en direct) : interface, chronologie
function changed(id) {
  detailCache.delete(id);
  if (timeline) timeline.touch();
  sendToUi('library:changed', buildLibrary());
  sendToUi('timeline:changed');
  if (hub) hub.schedule();
}

const completion = createCompletion({
  config: () => config,
  cache: () => cache,
  saveCache,
  library: flatLibrary,
  proofPayload,
  notify,
  twitchAnnounce: () => !!(config.twitchEnabled && config.twitchAnnounce && twitch && twitch.connected()),
  onTimes: (id) => changed(id),
  raPlaytime: (gameId) => api.raDetail(config, gameId).then((d) => d.summary.playtime),
  steamPlaying: () => (live ? live.steamAppid() : null),
  onCompleted: (id) => {
    const now = live && live.current();
    twitch.announce(flatGames().find((g) => g.id === id) || (now && now.id === id ? now : null));
  },
});

// ---------- Sources OBS ----------

const MEDIA_SLOTS = ['achievementBg', 'masteryBg', 'achievementSound', 'masterySound'];
const VIDEO = /\.(webm|mp4)$/i;
const AUDIO = /\.(mp3|wav|ogg|m4a)$/i;

// Fichiers perso : l'URL ne contient qu'un identifiant, jamais le chemin
function mediaUrls() {
  const out = {};
  for (const slot of MEDIA_SLOTS) {
    const m = config.obs.media[slot];
    if (m && m.path && fs.existsSync(m.path)) {
      out[slot] = { url: `/obs/media/${slot}?v=${m.mtime || 0}`, kind: VIDEO.test(m.path) ? 'video' : AUDIO.test(m.path) ? 'audio' : 'image', name: m.name };
    }
  }
  return out;
}

const moduleSettings = (m) => ({ ...config.obs.modules[m], media: m === 'alerts' ? mediaUrls() : {} });

function obsStatus() {
  const s = obsServer ? obsServer.status() : { running: false, clients: {} };
  return { ...s, base: `http://127.0.0.1:${config.obs.port}` };
}

function saveObs(patch) {
  config = { ...config, obs: deepMerge(config.obs, patch) };
  writeJson(CONFIG(), config);
}

async function startObs() {
  if (!obsServer) return;
  if (config.obs.enabled) await obsServer.start(config.obs.port);
  else obsServer.stop();
  sendToUi('obs:status', obsStatus());
}

// Raccourci global : succès verrouillé suivant en focus
function applyFocusShortcut() {
  globalShortcut.unregisterAll();
  const acc = (config.obs.focusShortcut || '').trim();
  if (!acc) return null;
  try {
    return globalShortcut.register(acc, () => hub && hub.focusNext()) ? null : `raccourci « ${acc} » déjà utilisé par un autre programme`;
  } catch {
    return `raccourci « ${acc} » invalide`;
  }
}

// Polices installées sur le PC (une seule fois)
let fontsCache = null;
function installedFonts() {
  if (fontsCache) return Promise.resolve(fontsCache);
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', 'Add-Type -AssemblyName System.Drawing; (New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name }'],
      { windowsHide: true, timeout: 20000, maxBuffer: 1024 * 1024 },
      (err, out) => {
        const list = err ? [] : String(out).split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
        fontsCache = list.length ? [...new Set(list)].sort((a, b) => a.localeCompare(b, 'fr')) : ['Arial', 'Calibri', 'Consolas', 'Georgia', 'Segoe UI', 'Tahoma', 'Trebuchet MS', 'Verdana'];
        resolve(fontsCache);
      }
    );
  });
}

// Configuration envoyée à l'interface : sans les jetons Twitch
function publicConfig() {
  const c = { ...config };
  for (const slot of SECRET_SLOTS) c[slot] = c[slot] ? { login: c[slot].login } : null;
  return c;
}

// Lancement avec Windows : en arrière-plan dans la zone de notification
function applyLoginItem() {
  if (!app.isPackaged) return;
  // Exe portable : il faut le chemin du .exe d'origine, pas celui extrait dans le dossier temporaire
  const exe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
  app.setLoginItemSettings({ openAtLogin: !!config.openAtLogin, path: exe, args: ['--hidden'] });
}

const ok = (data) => ({ ok: true, data });
const fail = (e) => ({ ok: false, error: e && e.message ? e.message : String(e) });

ipcMain.handle('config:get', () => ok(publicConfig()));

ipcMain.handle('config:save', async (_e, input) => {
  try {
    const next = {
      steamKey: (input.steamKey || '').trim(),
      steamInput: (input.steamInput || '').trim(),
      steamId: config.steamId,
      raUser: (input.raUser || '').trim(),
      raKey: (input.raKey || '').trim(),
      steamExtra: (input.steamExtra || '').trim(),
      steamExtraApps: [],
      discordWebhook: (input.discordWebhook || '').trim(),
      discordName: (input.discordName || '').trim() || DEFAULTS.discordName,
      discordAuto: !!input.discordAuto,
      discordBeaten: !!input.discordBeaten,
      closeToTray: !!input.closeToTray,
      openAtLogin: !!input.openAtLogin,
      twitchEnabled: !!input.twitchEnabled,
      twitchClientId: (input.twitchClientId || '').trim(),
      twitchUseBot: !!input.twitchUseBot,
      twitchCooldown: Math.max(0, Number(input.twitchCooldown) || 0),
      twitchUserCooldown: Math.max(0, Number(input.twitchUserCooldown) || 0),
      twitchCommands: Object.fromEntries(
        Object.entries(DEFAULT_COMMANDS).map(([k, d]) => {
          const c = (input.twitchCommands || {})[k] || {};
          return [k, { name: (c.name || '').trim() || d.name, on: !!c.on, tpl: (c.tpl || '').trim() || d.tpl }];
        })
      ),
      twitchAnnounce: !!input.twitchAnnounce,
      twitchAnnounceTpl: (input.twitchAnnounceTpl || '').trim() || DEFAULTS.twitchAnnounceTpl,
    };
    // Autre appli Twitch : les jetons de l'ancienne ne sont plus valables
    if (next.twitchClientId !== (config.twitchClientId || '')) next.twitchMain = next.twitchBot = null;
    if (next.discordWebhook && !discord.isWebhookUrl(next.discordWebhook)) {
      throw new Error('URL de webhook Discord invalide : elle doit ressembler à https://discord.com/api/webhooks/…');
    }
    let warning = null;
    if (next.steamExtra) {
      const r = await api.resolveExtraApps(next.steamExtra, config.steamExtraApps || []);
      next.steamExtraApps = r.apps;
      if (r.missing.length) warning = 'Jeux introuvables sur le magasin Steam : ' + r.missing.join(', ');
    }
    if (next.steamKey && next.steamInput) {
      next.steamId = await api.resolveSteamId(next.steamKey, next.steamInput);
    } else {
      next.steamId = '';
    }
    // Changement de compte => on vide le cache correspondant
    if (next.steamId !== config.steamId) cache.steam = {};
    if (next.raUser.toLowerCase() !== (config.raUser || '').toLowerCase()) cache.ra = {};
    // Seuls les champs du formulaire changent, appliqués sur la config du moment : ce qui a été modifié
    // ailleurs pendant les requêtes ci-dessus (onglet OBS, set choisi par jeu, jetons Twitch) est conservé
    config = { ...config, ...next };
    writeJson(CONFIG(), config);
    saveCache();
    detailCache.clear();
    applyLoginItem();
    twitch.restart();
    live.kick();
    return ok({ config: publicConfig(), warning });
  } catch (e) {
    return fail(e);
  }
});

ipcMain.handle('library:get', () => ok(buildLibrary()));

ipcMain.handle('sync', async (event, full) => {
  if (syncing) return fail(new Error('Synchronisation déjà en cours'));
  syncing = true;
  const send = (p) => !event.sender.isDestroyed() && event.sender.send('sync:progress', p);
  const errors = [];
  const synced = [];
  try {
    const jobs = [];
    if (steamReady()) {
      jobs.push(
        (async () => {
          send({ source: 'steam', done: 0, total: 0 });
          try {
            const r = await api.syncSteam(config, cache.steam || {}, !!full, (done, total) =>
              send({ source: 'steam', done, total })
            );
            cache.steam = r.games;
            synced.push('steam');
            if (r.failed) errors.push(`Steam : ${r.failed} jeu(x) non récupéré(s) (limite Steam), relance « Synchroniser » dans quelques minutes`);
            cache.profiles.steam = (await api.steamProfile(config)) || cache.profiles.steam;
          } catch (e) {
            errors.push('Steam : ' + e.message);
          }
          send({ source: 'steam', finished: true });
        })()
      );
    }
    if (raReady()) {
      jobs.push(
        (async () => {
          send({ source: 'ra', done: 0, total: 0 });
          try {
            cache.ra = await api.syncRA(config, (done, total) => send({ source: 'ra', done, total }));
            synced.push('ra');
            cache.profiles.ra = (await api.raProfile(config)) || cache.profiles.ra;
          } catch (e) {
            errors.push('RetroAchievements : ' + e.message);
          }
          send({ source: 'ra', finished: true });
        })()
      );
    }
    await Promise.all(jobs);
    if (synced.includes('ra')) await sets.link().catch(() => {}); // subsets -> jeu principal
    cache.lastSync = Date.now();
    saveCache();
    detailCache.clear();
    // Chronologie : schémas Steam et historique RA manquants seulement
    try {
      await timeline.sync((label, done, total) => send({ source: 'timeline', label, done, total }));
    } catch (e) {
      errors.push('Chronologie : ' + e.message);
    }
    send({ source: 'timeline', finished: true });
    sendToUi('timeline:changed');
    hub.refreshUserStats(true);
    hub.schedule();
    completion.afterSync(synced); // annonces et file d'attente en arrière-plan
    return ok({ errors, library: buildLibrary() });
  } catch (e) {
    return fail(e);
  } finally {
    syncing = false;
  }
});

ipcMain.handle('detail', async (_e, id) => {
  try {
    return ok(await getDetail(id, false));
  } catch (e) {
    return fail(e);
  }
});

ipcMain.handle('discord:send', async (_e, id) => {
  try {
    if (!config.discordWebhook) throw new Error('Configure d\'abord le webhook Discord dans les réglages');
    await completion.sendManual(id);
    return ok(true);
  } catch (e) {
    return fail(e);
  }
});

ipcMain.handle('discord:test', async (_e, { url, name } = {}) => {
  try {
    const target = (url || '').trim() || config.discordWebhook;
    if (!discord.isWebhookUrl(target)) throw new Error('URL de webhook Discord invalide');
    return ok(await completion.sendTest(target, (name || '').trim() || config.discordName));
  } catch (e) {
    return fail(e);
  }
});

ipcMain.handle('timeline:get', () => ok(timeline.items()));
ipcMain.handle('times:list', async () => {
  try {
    return ok(await timesList());
  } catch (e) {
    return fail(e);
  }
});

// ---------- OBS ----------

ipcMain.handle('obs:get', async () => ok({ obs: config.obs, schema: obsSchema(), media: mediaUrls(), status: obsStatus() }));
ipcMain.handle('obs:fonts', async () => ok(await installedFonts()));

// Réglages appliqués tout de suite (sans recharger les sources dans OBS)
ipcMain.handle('obs:update', async (_e, patch = {}) => {
  try {
    const before = config.obs;
    // Fichiers servis et focus : seulement via leurs boutons dédiés (sélecteur de fichier, fiche du jeu)
    delete patch.media;
    delete patch.focus;
    if (patch.port != null) {
      const port = Number(patch.port);
      if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('port invalide : choisis un nombre entre 1024 et 65535');
      patch.port = port;
    }
    saveObs(patch);
    const obs = config.obs;
    for (const m of Object.keys(patch.modules || {})) obsServer.broadcast('settings', moduleSettings(m), m);
    if (obs.port !== before.port || obs.enabled !== before.enabled) await startObs();
    if (JSON.stringify(obs.textFiles) !== JSON.stringify(before.textFiles)) hub.rewriteTexts();
    if (obs.sourceMode !== before.sourceMode) live.reselect();
    let warning = null;
    if (obs.focusShortcut !== before.focusShortcut) warning = applyFocusShortcut();
    hub.schedule();
    return ok({ obs, status: obsStatus(), warning });
  } catch (e) {
    return fail(e);
  }
});

ipcMain.handle('obs:test', (_e, { module, kind } = {}) => {
  if (!obsServer.status().running) return fail(new Error('le serveur OBS ne tourne pas'));
  return ok(hub.test(module, kind));
});

ipcMain.handle('obs:media', async (_e, { slot, clear } = {}) => {
  if (!MEDIA_SLOTS.includes(slot)) return fail(new Error('emplacement inconnu'));
  if (clear) {
    saveObs({ media: { [slot]: null } });
  } else {
    const audio = /Sound$/.test(slot);
    const r = await dialog.showOpenDialog(mainWindow, {
      title: audio ? 'Choisir un son' : 'Choisir une vidéo ou une image',
      properties: ['openFile'],
      filters: audio ? [{ name: 'Sons', extensions: ['mp3', 'wav', 'ogg', 'm4a'] }] : [{ name: 'Vidéos et images', extensions: ['webm', 'mp4', 'png', 'gif', 'jpg', 'jpeg', 'webp'] }],
    });
    if (r.canceled || !r.filePaths[0]) return ok(mediaUrls());
    const file = r.filePaths[0];
    saveObs({ media: { [slot]: { path: file, name: path.basename(file), mtime: fs.statSync(file).mtimeMs } } });
  }
  obsServer.broadcast('settings', moduleSettings('alerts'), 'alerts');
  return ok(mediaUrls());
});

ipcMain.handle('obs:pickDir', async () => {
  const r = await dialog.showOpenDialog(mainWindow, { title: 'Dossier des fichiers texte', properties: ['openDirectory', 'createDirectory'] });
  return ok(r.canceled ? null : r.filePaths[0]);
});

// Thème : export / import des réglages des modules (sans le focus en cours)
ipcMain.handle('obs:export', async () => {
  const r = await dialog.showSaveDialog(mainWindow, { title: 'Exporter mes réglages OBS', defaultPath: 'palmares-obs.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return ok(null);
  const { focus, ...theme } = config.obs;
  fs.writeFileSync(r.filePath, JSON.stringify({ palmaresObs: 1, ...theme }, null, 2), 'utf8');
  return ok(r.filePath);
});
ipcMain.handle('obs:import', async () => {
  try {
    const r = await dialog.showOpenDialog(mainWindow, { title: 'Importer des réglages OBS', properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled || !r.filePaths[0]) return ok(null);
    const data = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
    if (!data || data.palmaresObs !== 1 || typeof data.modules !== 'object') throw new Error('ce fichier n\'est pas un export de réglages OBS de Palmarès');
    const { palmaresObs, focus, port, ...theme } = data;
    saveObs(theme);
    for (const m of Object.keys(MODULES)) obsServer.broadcast('settings', moduleSettings(m), m);
    hub.rewriteTexts();
    return ok({ obs: config.obs, media: mediaUrls() });
  } catch (e) {
    return fail(e);
  }
});

// Set affiché pour un jeu RA à plusieurs sets (fiche du jeu, sources OBS, menu de la zone de notification)
function chooseSet(group, value) {
  config = { ...config, setChoice: { ...(config.setChoice || {}), [group]: value } };
  writeJson(CONFIG(), config);
  if (live) live.kick();
  updateTrayMenu();
  sendToUi('sets:changed', config.setChoice);
}
ipcMain.handle('sets:choose', (_e, { group, value } = {}) => {
  if (!/^ra:\d+$/.test(String(group)) || !(value === 'all' || /^ra:\d+$/.test(String(value)))) return fail(new Error('set inconnu'));
  chooseSet(group, value);
  return ok(config.setChoice);
});

// Subsets comptés dans le chrono d'un jeu RA (cases de la fiche ; voir src/chrono.js)
ipcMain.handle('chrono:sets', (_e, { group, ids } = {}) => {
  if (!/^ra:d+$/.test(String(group)) || !Array.isArray(ids) || !ids.every((x) => /^ra:d+$/.test(String(x)))) return fail(new Error('set inconnu'));
  const next = { ...(config.chronoSets || {}) };
  if (ids.length) next[group] = [...new Set(ids)];
  else delete next[group];
  config = { ...config, chronoSets: next };
  writeJson(CONFIG(), config);
  if (hub) hub.schedule();
  return ok(config.chronoSets);
});

// Focus choisi dans la fiche d'un jeu (bouton « Mettre en focus »)
ipcMain.handle('focus:set', (_e, focus) => {
  hub.setFocus(focus && focus.gameId && focus.key ? focus : null);
  return ok(config.obs.focus);
});

ipcMain.handle('clipboard', (_e, text) => {
  clipboard.writeText(String(text));
  return ok(true);
});

ipcMain.handle('twitch:status', () => ok(twitch.status()));
ipcMain.handle('twitch:login', async (_e, { slot, clientId } = {}) => {
  try {
    // Le Client ID tapé dans les réglages sert tout de suite, même avant « Enregistrer »
    const id = (clientId || '').trim();
    if (id && id !== config.twitchClientId) {
      config = { ...config, twitchClientId: id, twitchMain: null, twitchBot: null };
      writeJson(CONFIG(), config);
    }
    return ok(await twitch.startLogin(slot === 'bot' ? 'twitchBot' : 'twitchMain', (url) => shell.openExternal(url)));
  } catch (e) {
    return fail(e);
  }
});
ipcMain.handle('twitch:logout', (_e, slot) => {
  twitch.logout(slot === 'bot' ? 'twitchBot' : 'twitchMain');
  return ok(twitch.status());
});

ipcMain.handle('open', (_e, url) => {
  // https, ou les pages locales des sources OBS (bouton « Ouvrir » des réglages)
  if (/^https:\/\//.test(url) || /^http:\/\/127\.0\.0\.1:\d+\/obs(\/[\w-]+)?$/.test(url)) shell.openExternal(url);
});

function showWindow() {
  if (!mainWindow) return createWindow(true);
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createWindow(visible) {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    show: false,
    icon: ICON,
    backgroundColor: '#0e1016',
    autoHideMenuBar: true,
    title: 'Palmarès',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.once('ready-to-show', () => visible && mainWindow.show());
  mainWindow.on('close', (e) => {
    if (config.closeToTray && !quitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
    app.quit();
  });
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

function updateTrayMenu() {
  if (!tray) return;
  const now = live && live.current();
  const items = [
    { label: 'Ouvrir Palmarès', click: showWindow },
    { label: 'Synchroniser', click: () => sendToUi('sync:request') },
  ];
  // Jeu RA en cours à plusieurs sets : changer le set affiché sans ouvrir la fenêtre
  if (now && now.sets && now.sets.length > 1) {
    const current = (config.setChoice || {})[now.group] || now.group;
    items.push({ type: 'separator' }, {
      label: `Set affiché (${now.baseTitle || now.title})`,
      submenu: [
        ...now.sets.map((x) => ({ label: x.label, type: 'radio', checked: current === x.id, click: () => chooseSet(now.group, x.id) })),
        { type: 'separator' },
        { label: 'Tous les sets combinés', type: 'radio', checked: current === 'all', click: () => chooseSet(now.group, 'all') },
      ],
    });
  }
  if (updater && updater.ready()) {
    items.push({ type: 'separator' }, { label: `Redémarrer pour mettre à jour (${updater.ready()})`, click: () => { quitting = true; updater.install(); } });
  }
  items.push({ type: 'separator' }, { label: 'Quitter', click: () => { quitting = true; app.quit(); } });
  tray.setContextMenu(Menu.buildFromTemplate(items));
}

function createTray() {
  tray = new Tray(ICON);
  tray.setToolTip(`Palmarès ${app.getVersion()}`);
  updateTrayMenu();
  tray.on('click', showWindow);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);
  app.on('before-quit', () => { quitting = true; });
  app.whenReady().then(() => {
    const saved = readJson(CONFIG(), {});
    // v1.1 : l'ancien overlay est remplacé par les sources /obs (on garde son port)
    if (!saved.obs && saved.overlayPort) saved.obs = { port: saved.overlayPort };
    for (const k of Object.keys(saved)) if (k.startsWith('overlay')) delete saved[k];
    config = { ...DEFAULTS, ...saved, obs: deepMerge(OBS_DEFAULTS, saved.obs || {}) };
    cache = { steam: {}, ra: {}, profiles: {}, lastSync: 0, ...readJson(CACHE(), {}) };
    cache.profiles = cache.profiles || {};
    timeline = createTimeline({ file: TIMELINE(), config: () => config, cache: () => cache });
    obsServer = createObsServer({
      snapshot: () => hub.snapshot(),
      moduleSettings,
      mediaPath: (slot) => (MEDIA_SLOTS.includes(slot) && config.obs.media[slot] ? config.obs.media[slot].path : null),
      onClients: (counts) => {
        sendToUi('obs:status', obsStatus());
        if (Object.keys(counts).length) {
          live.kick(); // relevé immédiat, puis toutes les 20 s
          hub.refreshUserStats();
        }
      },
      onTest: (module, kind) => hub.test(module, kind),
    });
    twitch = createTwitch({
      config: () => config,
      updateConfig: (patch) => {
        config = { ...config, ...patch };
        writeJson(CONFIG(), config);
      },
      onStatus: (s) => sendToUi('twitch:status', s),
      data: {
        current: () => live.current(),
        stats: globalStats,
        last: () => timeline.last(),
        rarest: () => timeline.rarest(),
      },
    });
    live = createLive({
      config: () => config,
      cache: () => cache,
      saveCache,
      isSyncing: () => syncing,
      library: flatLibrary,
      changed,
      timeline,
      completion,
      sets,
      setChoice: (group) => (config.setChoice || {})[group] || null,
      chooseSet: (group, value) => chooseSet(group, value),
      chronoSets: (group) => (config.chronoSets || {})[group] || [],
      autoSwitchSet: () => !!config.obs.autoSwitchSet,
      obsClients: () => obsServer.clients(),
      twitchActive: () => twitch.connected(),
      sourceMode: () => config.obs.sourceMode,
      onState: () => {
        hub.schedule();
        updateTrayMenu();
      },
      onUnlock: (evt) => hub.onUnlock(evt),
    });
    hub = createObsHub({
      obs: () => config.obs,
      setObs: saveObs,
      config: () => config,
      live,
      timeline,
      library: flatLibrary,
      server: obsServer,
      onFocus: (focus) => sendToUi('focus:changed', focus),
    });
    createTray();
    createWindow(!process.argv.includes('--hidden'));
    applyLoginItem();
    startObs();
    applyFocusShortcut();
    hub.refreshUserStats(true);
    twitch.restart(true);
    live.start();
    updater = setupUpdater({ notify, onReady: updateTrayMenu });
  });
  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('window-all-closed', () => app.quit());
}
