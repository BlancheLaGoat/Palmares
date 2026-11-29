// Capture de la page de détail d'un jeu, rendue dans une fenêtre invisible dédiée.
// On ne capture QUE cette fenêtre (webContents.capturePage), jamais l'écran ni une autre fenêtre.
const path = require('path');
const { BrowserWindow } = require('electron');

const WIDTH = 900;
const MAX_SLICE = 3200; // hauteur max d'une image
const MAX_IMAGES = 4;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nextFrames = (wc) =>
  wc.executeJavaScript('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))');

// Renvoie un tableau de NativeImage (1 à 4 morceaux de la page, de haut en bas)
async function captureProof(payload) {
  const win = new BrowserWindow({
    show: false,
    width: WIDTH,
    height: 800,
    useContentSize: true,
    frame: false,
    skipTaskbar: true,
    focusable: false,
    backgroundColor: '#161922',
    webPreferences: {
      offscreen: true, // rendu hors écran : indépendant de l'état de la fenêtre principale et de la taille de l'écran
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  const wc = win.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (e) => e.preventDefault());
  try {
    await win.loadFile(path.join(__dirname, 'renderer', 'proof.html'));
    const height = Math.ceil(await wc.executeJavaScript(`renderProof(${JSON.stringify(payload)}, ${MAX_SLICE * MAX_IMAGES})`, true));
    const count = Math.min(MAX_IMAGES, Math.max(1, Math.ceil(height / MAX_SLICE)));
    const slice = Math.ceil(height / count);
    // Fenêtre agrandie à la hauteur du contenu (ou d'un morceau si la liste est très longue)
    win.setContentSize(WIDTH, slice);
    const images = [];
    for (let i = 0; i < count; i++) {
      const top = i * slice;
      const h = Math.min(slice, height - top);
      const scrolled = await wc.executeJavaScript(`window.scrollTo(0, ${top}); window.scrollY`);
      await nextFrames(wc);
      await sleep(200);
      const img = await wc.capturePage({ x: 0, y: top - scrolled, width: WIDTH, height: h });
      if (img.isEmpty()) throw new Error('capture vide');
      images.push(img);
    }
    return images;
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}

module.exports = { captureProof };
