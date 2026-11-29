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

  // Médiane RA d'un niveau (hc : battu en hardcore) ; medians : { beaten, beatenHc, completed, mastered } -> { median, count }
  const pickMedian = (medians, key, hc) => {
    const m = medians && medians[key === 'beaten' && hc ? 'beatenHc' : key];
    return m && m.median > 0 && m.count >= MIN_MEDIAN_PLAYERS ? m.median : null;
  };
  const medianOf = (key, times, medians) => pickMedian(medians, key, !!(times && times.beatenHc));

  // Niveau RA / Steam -> clé des temps figés (voir ratimes.js)
  const AWARD_TIME_KEY = { 'beaten-softcore': 'beaten', 'beaten-hardcore': 'beaten', completed: 'completed', mastered: 'mastered', perfect: 'perfect' };
  const MEDIAN_VERBS = { beaten: 'battre', completed: 'compléter', mastered: 'maîtriser' };

  // Jeu terminé sans temps figé : « médiane pour maîtriser : 1 h 25 »
  const awardMedianText = (award, medians) => {
    const key = AWARD_TIME_KEY[award];
    const m = MEDIAN_VERBS[key] && pickMedian(medians, key, award === 'beaten-hardcore');
    return m ? `médiane pour ${MEDIAN_VERBS[key]} : ${fmtDuration(m)}` : '';
  };

  // « Maîtrisé en 35 min (médiane : 1 h 25) » (annonces Discord) ; '' si ce temps n'est pas connu
  const timeText = (key, times, medians) => {
    if (!times || !(times[key] > 0)) return '';
    const median = medianOf(key, times, medians);
    return `${TIME_LABELS[key]} en ${fmtDuration(times[key])}${median ? ` (médiane : ${fmtDuration(median)})` : ''}`;
  };

  // ---------- Tableaux « Temps » (fiche d'un jeu et onglet Temps) ----------
  // you : secondes ou null ; approx : temps de jeu total (jeu terminé avant que Palmarès fige les temps)
  // median : médiane RA en secondes ou null

  // Lignes de l'onglet Temps d'une fiche. data : { playtime (s, RA), medians } de la fiche, ou null
  const timeRows = (g, data) => {
    const times = g.times || {};
    if (g.source === 'steam') {
      if (times.perfect > 0) return [{ label: '100 %', you: times.perfect, approx: false, median: null }];
      const you = g.award && g.playtime > 0 ? g.playtime * 60 : null;
      return [{ label: '100 %', you, approx: !!you, median: null }];
    }
    const hc = !(g.unlocked > 0 && !g.unlockedHc); // softcore seulement si on n'a que des succès softcore
    const reached = AWARD_TIME_KEY[g.award];
    const playtime = data && data.playtime > 0 ? data.playtime : null;
    return ['beaten', hc ? 'mastered' : 'completed'].map((key) => {
      const frozen = times[key] > 0 ? times[key] : null;
      const you = frozen || (key === reached && !Object.keys(times).length ? playtime : null);
      return {
        label: MEDIAN_VERBS[key].charAt(0).toUpperCase() + MEDIAN_VERBS[key].slice(1),
        you,
        approx: !frozen && !!you,
        median: pickMedian(data && data.medians, key, hc),
      };
    });
  };

  // Ligne d'un jeu terminé dans l'onglet Temps. playtime : temps de jeu total en secondes
  const summaryTime = (g, playtime, medians) => {
    const key = AWARD_TIME_KEY[g.award];
    const frozen = g.times && g.times[key] > 0 ? g.times[key] : null;
    const you = frozen || (playtime > 0 ? playtime : null);
    const median = g.source === 'ra' ? pickMedian(medians, key, g.award === 'beaten-hardcore' || !!(g.times && g.times.beatenHc)) : null;
    return { you, approx: !frozen && !!you, median };
  };

  // ---------- Chrono (source OBS) ----------
  // « 283:14:07 » (heures:minutes:secondes, façon LiveSplit)
  const fmtClock = (seconds) => {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    const two = (n) => String(n).padStart(2, '0');
    return `${Math.floor(s / 3600)}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`;
  };
  // Secondes affichées : temps de départ + temps écoulé depuis le début de la session (si en jeu)
  const clockSeconds = (c, now = Date.now()) =>
    c ? (c.base || 0) + (c.running ? Math.max(0, Math.floor((now - c.startedAt) / 1000)) : 0) : null;

  const lib = {
    fmt, fmtPct, ptsUnit, fmtPts, fmtProgress, fmtDuration, timeText,
    AWARD_TIME_KEY, awardMedianText, timeRows, summaryTime, fmtClock, clockSeconds,
  };
  if (typeof module === 'object' && module.exports) module.exports = lib;
  else Object.assign(root, lib);
})(this);
