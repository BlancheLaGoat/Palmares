// Mises à jour automatiques depuis les releases GitHub (seulement dans l'appli installée).
// La nouvelle version est téléchargée en arrière-plan, puis installée quand on quitte Palmarès,
// ou tout de suite via « Redémarrer pour mettre à jour » (menu de l'icône de notification).
const { app } = require('electron');

let autoUpdater = null;
try {
  autoUpdater = require('electron-updater').autoUpdater;
} catch {
  autoUpdater = null;
}

const CHECK_EVERY = 6 * 60 * 60 * 1000; // 6 h

// ctx : { notify(msg, err), onReady(version) }
function setupUpdater(ctx) {
  let ready = null; // version téléchargée, prête à installer
  const enabled = !!autoUpdater && app.isPackaged;

  const check = () => {
    if (enabled) autoUpdater.checkForUpdates().catch(() => {}); // hors ligne : on réessaiera plus tard
  };

  if (enabled) {
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on('update-downloaded', (info) => {
      ready = info.version;
      ctx.notify(`Palmarès ${info.version} est prêt : il s'installera quand tu quitteras l'appli (ou clic droit sur l'icône → Redémarrer pour mettre à jour)`);
      ctx.onReady(info.version);
    });
    autoUpdater.on('error', () => {}); // réseau, GitHub indisponible : silencieux, prochain essai dans 6 h
    check();
    setInterval(check, CHECK_EVERY);
  }

  return {
    ready: () => ready,
    install: () => {
      if (ready) autoUpdater.quitAndInstall(false, true);
    },
  };
}

module.exports = { setupUpdater };
