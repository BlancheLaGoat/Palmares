// Avant le build : vide dist/. Après le build (--after) : ne garde que Palmares-<version>.exe.
// Un fichier verrouillé (ex. un ancien exe encore ouvert) est laissé en place avec un avertissement.
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'dist');
const keep = process.argv.includes('--after') ? `Palmares-${require('../package.json').version}.exe` : null;

if (fs.existsSync(dir)) {
  for (const f of fs.readdirSync(dir)) {
    if (f === keep) continue;
    try {
      fs.rmSync(path.join(dir, f), { recursive: true, force: true });
    } catch (e) {
      if (e.code !== 'EPERM' && e.code !== 'EBUSY') throw e;
      console.warn(`dist/${f} est utilisé par un programme ouvert : il n'a pas été supprimé (ferme-le puis supprime-le à la main).`);
    }
  }
}
