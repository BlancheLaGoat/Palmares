// Formats français partagés : appli, capture de preuve, overlay OBS (navigateur) et messages Discord / Twitch (Node).
(function (root) {
  const NBSP = ' ';
  // 1 717 / 12 345 (espace fine insécable pour les milliers)
  const fmt = (n) => Number(n || 0).toLocaleString('fr-FR');
  // 97,6 % / 100,0 % / 67 %
  const fmtPct = (n, digits = 1) =>
    Number(n || 0).toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits }) + NBSP + '%';
  // 0 pt, 1 pt, 2 pts
  const ptsUnit = (n) => (Math.abs(Number(n) || 0) >= 2 ? 'pts' : 'pt');
  const fmtPts = (n) => fmt(n) + NBSP + ptsUnit(n);

  // Progression arrondie (4/6 -> 67 %), jamais 100 % tant que tout n'est pas débloqué
  const fmtProgress = (unlocked, total) => {
    if (!total) return fmtPct(0, 0);
    const p = Math.round((unlocked / total) * 100);
    return fmtPct(unlocked < total ? Math.min(p, 99) : 100, 0);
  };

  const lib = { fmt, fmtPct, ptsUnit, fmtPts, fmtProgress };
  if (typeof module === 'object' && module.exports) module.exports = lib;
  else Object.assign(root, lib);
})(this);
