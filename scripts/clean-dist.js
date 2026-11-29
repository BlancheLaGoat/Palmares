// Avant le build : vide dist/. Après le build (--after) : ne garde que l'installateur de la version
// et les fichiers lus par la mise à jour automatique (latest.yml, .blockmap).
// Un fichier verrouillé (ex. un ancien exe encore ouvert) est laissé en place avec un avertissement.
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'dist');
const setup = `Palmares-Setup-${require('../package.json').version}.exe`;
const keep = process.argv.includes('--after') ? new Set([setup, setup + '.blockmap', 'latest.yml']) : new Set();

if (fs.existsSync(dir)) {
  for (const f of fs.readdirSync(dir)) {
    if (keep.has(f)) continue;
    try {
      fs.rmSync(path.join(dir, f), { recursive: true, force: true });
    } catch (e) {
      if (e.code !== 'EPERM' && e.code !== 'EBUSY') throw e;
      console.warn(`dist/${f} est utilisé par un programme ouvert : il n'a pas été supprimé (ferme-le puis supprime-le à la main).`);
    }
  }
}
