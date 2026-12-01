# Chrono : arrêt en fin de run (design court)

## Intention
La source OBS « Chrono » doit se comporter comme un timer de speedrun : quand tous les succès de la run
sont faits, elle se fige sur le temps final. Continuer à jouer sans succès à faire n'a pas d'intérêt pour le chrono.

## Objectifs
- Run = jeu principal à 100 %. Pour un jeu RA avec subsets, on coche dans la fiche les subsets qui font partie
  de la run ; le chrono continue jusqu'à ce qu'ils soient finis aussi.
- Steam : run finie quand tous les succès sont débloqués.
- Temps final = temps au moment du dernier succès (heure du déblocage), pas au relevé suivant.
- Un jeu fini reste figé : relancé plus tard, le chrono affiche le temps final sans tourner.
- Si la run redevient incomplète (subset coché après coup, nouveaux succès ajoutés au jeu), le chrono reprend.
- Correctif : un temps figé en direct (ratimes) rafraîchit l'interface sans resynchro.

## Non-objectifs
- Pas de splits. Pas de choix « s'arrêter au jeu battu ».
- Discord : aucun code ; l'utilisatrice décoche « jeux battus » dans les réglages.

## Approches
- **A (retenue)** : cases « Compter dans le chrono » par subset dans la fiche du jeu, mémorisées par jeu.
- B : une case globale « inclure les subsets » dans la source Chrono (tout ou rien, écartée).
- C : cases par subset dans les réglages de la source Chrono (liste qui change selon le jeu, écartée).

## Ce qui est décidé
- `config.chronoSets` : `{ 'ra:<idPrincipal>': ['ra:<idSubset>', …] }` (le principal est toujours compté ; par défaut aucun subset).
- `cache.chronoFinal` : `{ <groupe>: secondes }` temps final figé d'une run.
- `live.clock()` renvoie `{ title, base, startedAt, running }` comme aujourd'hui ; si la run est finie :
  `{ title, base: final, running: false, done: true }`.
- Temps final pendant la session : `base + (heure du dernier succès − début de session)`.
  Jeu déjà fini sans temps final connu : temps du cache ratimes (maîtrisé/complété) si aucun subset coché, sinon base.

## Laissé au builder
- Rendu exact des cases dans la fiche (ligne sous le sélecteur de set).
- Indication visuelle « run finie » dans la source (facultatif).
