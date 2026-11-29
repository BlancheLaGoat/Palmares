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

  // Durée en secondes -> « 34 min », « 2 h 05 », « 3 h » ; '' si vide (jamais « 0 min »)
  const fmtDuration = (seconds) => {
    const s = Number(seconds) || 0;
    if (s <= 0) return '';
    const min = Math.max(1, Math.round(s / 60));
    if (min < 60) return `${min} min`;
    const h = Math.floor(min / 60);
    const m = min % 60;
    return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
  };

  // Temps figés d'un jeu ({ beaten, beatenHc, completed, mastered } pour RA, { perfect } pour Steam ; secondes)
  const TIME_LABELS = { beaten: 'Battu', completed: 'Complété', mastered: 'Maîtrisé', perfect: '100 %' };
  const MIN_MEDIAN_PLAYERS = 5; // en dessous, la médiane RA ne veut rien dire

  // Médiane RA du même niveau et du même mode ; medians : { beaten, beatenHc, completed, mastered } -> { median, count }
  const medianOf = (key, times, medians) => {
    if (!medians) return null;
    const m = medians[key === 'beaten' && times && times.beatenHc ? 'beatenHc' : key];
    return m && m.median > 0 && m.count >= MIN_MEDIAN_PLAYERS ? m.median : null;
  };

  // « Maîtrisé en 35 min (médiane : 1 h 25) » ; '' si ce temps n'est pas connu
  const timeText = (key, times, medians) => {
    if (!times || !(times[key] > 0)) return '';
    const median = medianOf(key, times, medians);
    return `${TIME_LABELS[key]} en ${fmtDuration(times[key])}${median ? ` (médiane : ${fmtDuration(median)})` : ''}`;
  };
  const timesText = (times, medians) => Object.keys(TIME_LABELS).map((k) => timeText(k, times, medians)).filter(Boolean);

  const lib = { fmt, fmtPct, ptsUnit, fmtPts, fmtProgress, fmtDuration, timeText, timesText };
  if (typeof module === 'object' && module.exports) module.exports = lib;
  else Object.assign(root, lib);
})(this);
