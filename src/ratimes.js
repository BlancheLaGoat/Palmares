// Temps pour battre / compléter / maîtriser un jeu RetroAchievements, ou le finir à 100 % sur Steam.
// Le temps de jeu (secondes) est figé quand le jeu atteint un niveau ; ensuite il ne bouge plus,
// même si on continue à y jouer.
// Données dans cache.json :
//   cache.raTimes    : { <gameId>: { beaten?, beatenHc?, completed?, mastered? } } (beatenHc : battu en hardcore)
//   cache.steamTimes : { <appid>: { perfect } }

const KEY = { 'beaten-softcore': 'beaten', 'beaten-hardcore': 'beaten', completed: 'completed', mastered: 'mastered', perfect: 'perfect' };

// Enregistre le temps du niveau atteint s'il n'est pas déjà connu ; true si quelque chose a été écrit
function recordTime(store, gameId, award, seconds) {
  const key = KEY[award];
  if (!key || !(Number(seconds) > 0)) return false;
  const times = store[gameId] || (store[gameId] = {});
  if (times[key]) return false;
  times[key] = Number(seconds);
  if (award === 'beaten-hardcore') times.beatenHc = true;
  return true;
}

module.exports = { recordTime };
