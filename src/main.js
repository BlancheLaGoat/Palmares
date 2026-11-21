const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('path');
const fs = require('fs');
const api = require('./api');

function setupAutoUpdate() {
  if (!app.isPackaged) return; // pas de MAJ en mode `npm start`
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('error', (e) => console.error('Mise à jour :', e && e.message));
  autoUpdater.on('update-downloaded', async (info) => {
    const { response } = await dialog.showMessageBox({
      type: 'info',
      title: 'Mise à jour disponible',
      message: `La version ${info.version} de Palmarès est prête.`,
      detail: 'Redémarrer maintenant pour l’installer ? Sinon elle s’installera à la fermeture.',
      buttons: ['Redémarrer', 'Plus tard'],
      defaultId: 0,
      cancelId: 1,
    });
    if (response === 0) autoUpdater.quitAndInstall();
  });
  autoUpdater.checkForUpdates().catch(() => {});
}

const dataDir = () => app.getPath('userData');
const CONFIG = () => path.join(dataDir(), 'config.json');
const CACHE = () => path.join(dataDir(), 'cache.json');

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

let config = {};
let cache = { steam: {}, ra: {}, profiles: {}, lastSync: 0 };
const detailCache = new Map(); // id -> { at, data }

const steamReady = () => config.steamKey && config.steamId;
const raReady = () => config.raUser && config.raKey;

function steamImage(g) {
  return `https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/${g.appid}/header.jpg`;
}
function steamIcon(g) {
  return g.iconHash ? `https://media.steampowered.com/steamcommunity/public/images/apps/${g.appid}/${g.iconHash}.jpg` : null;
}

function buildLibrary() {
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
      award: g.award,
    });
  }
  return {
    games,
    profiles: cache.profiles || {},
    lastSync: cache.lastSync || 0,
    configured: { steam: !!steamReady(), ra: !!raReady() },
  };
}

const ok = (data) => ({ ok: true, data });
const fail = (e) => ({ ok: false, error: e && e.message ? e.message : String(e) });

ipcMain.handle('config:get', () => ok(config));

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
    };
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
    config = next;
    writeJson(CONFIG(), config);
    writeJson(CACHE(), cache);
    detailCache.clear();
    return ok({ config, warning });
  } catch (e) {
    return fail(e);
  }
});

ipcMain.handle('library:get', () => ok(buildLibrary()));

let syncing = false;
ipcMain.handle('sync', async (event, full) => {
  if (syncing) return fail(new Error('Synchronisation déjà en cours'));
  syncing = true;
  const send = (p) => !event.sender.isDestroyed() && event.sender.send('sync:progress', p);
  const errors = [];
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
            cache.profiles.ra = (await api.raProfile(config)) || cache.profiles.ra;
          } catch (e) {
            errors.push('RetroAchievements : ' + e.message);
          }
          send({ source: 'ra', finished: true });
        })()
      );
    }
    await Promise.all(jobs);
    cache.lastSync = Date.now();
    writeJson(CACHE(), cache);
    detailCache.clear();
    return ok({ errors, library: buildLibrary() });
  } catch (e) {
    return fail(e);
  } finally {
    syncing = false;
  }
});

ipcMain.handle('detail', async (_e, id) => {
  try {
    const hit = detailCache.get(id);
    if (hit && Date.now() - hit.at < 10 * 60 * 1000) return ok(hit.data);
    const [source, key] = id.split(':');
    let data;
    if (source === 'steam') {
      const g = cache.steam[key];
      if (!g) throw new Error('Jeu introuvable');
      data = {
        url: `https://steamcommunity.com/profiles/${config.steamId}/stats/${g.appid}/achievements`,
        storeUrl: `https://store.steampowered.com/app/${g.appid}`,
        achievements: await api.steamDetail(config, g),
      };
    } else {
      const d = await api.raDetail(config, key);
      data = { url: `https://retroachievements.org/game/${key}`, ...d };
    }
    detailCache.set(id, { at: Date.now(), data });
    return ok(data);
  } catch (e) {
    return fail(e);
  }
});

ipcMain.handle('open', (_e, url) => {
  if (/^https:\/\//.test(url)) shell.openExternal(url);
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#0e1016',
    autoHideMenuBar: true,
    title: 'Palmarès',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  config = readJson(CONFIG(), {});
  cache = { steam: {}, ra: {}, profiles: {}, lastSync: 0, ...readJson(CACHE(), {}) };
  cache.profiles = cache.profiles || {};
  createWindow();
  setupAutoUpdate();
});

app.on('window-all-closed', () => app.quit());
