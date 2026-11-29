// Temps pour battre / compléter / maîtriser un jeu RetroAchievements.
// Le temps de jeu RA (UserTotalPlaytime, en secondes) est figé au moment où Palmarès voit le jeu
// atteindre un niveau ; ensuite il ne bouge plus, même si on continue à y jouer.
// Données dans cache.json (cache.raTimes) : { <gameId>: { beaten?, completed?, mastered? } }

const KEY = { 'beaten-softcore': 'beaten', 'beaten-hardcore': 'beaten', completed: 'completed', mastered: 'mastered' };

// Enregistre le temps du niveau atteint s'il n'est pas déjà connu ; true si quelque chose a été écrit
function recordTime(store, gameId, award, seconds) {
  const key = KEY[award];
  if (!key || !(Number(seconds) > 0)) return false;
  const times = store[gameId] || (store[gameId] = {});
  if (times[key]) return false;
  times[key] = Number(seconds);
  return true;
}

module.exports = { recordTime };
