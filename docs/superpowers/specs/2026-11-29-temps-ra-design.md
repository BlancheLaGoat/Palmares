# Temps pour battre / maîtriser (RetroAchievements)

## Intention
Afficher, pour un jeu RA terminé, le temps qu'il a fallu pour le battre et pour le compléter / maîtriser,
comme le « Temps pour battre » du site RA — dans la fiche du jeu (et donc la preuve) et dans l'annonce Discord.

## Approches
1. **Figer le temps de jeu RA au moment où le jeu est terminé** — choisie.
   `API_GetGameInfoAndUserProgress` renvoie `UserTotalPlaytime` (secondes, temps de jeu total, HC et softcore confondus).
   Noté à l'instant où Palmarès détecte le badge, il correspond au temps pour battre / maîtriser.
2. Afficher seulement le temps de jeu total : faux dès qu'on rejoue après avoir terminé.
3. Lire la page du site RA : vrai chiffre, mais fragile et non prévu par RA.

## Conception
- **Récupération** : `raDetail` (src/api.js) lit `UserTotalPlaytime` → `summary.playtime` (secondes).
- **Stockage** : nouvelle table `cache.raTimes = { <gameId>: { beaten, completed, mastered } }` (secondes),
  séparée de `cache.ra` car la synchro remplace `cache.ra` en entier.
- **Quand figer** : dans `completion.consider()`, quand un jeu RA passe à un rang plus haut (hors première synchro du compte) :
  - via la détection en direct, le temps est déjà dans le résumé reçu ;
  - via la synchro (appli fermée entre-temps), un appel `raDetail` pour ce jeu récupère le temps
    (léger surplus possible si tu as continué à jouer après coup).
  - Battu → `beaten` ; complété → `completed` ; maîtrisé → `mastered`. Un niveau jamais vu passer
    (ex. maîtrisé d'un coup) n'est pas rempli : afficher « Battu en 2 h 10 · Maîtrisé en 2 h 10 » serait trompeur.
  - Toujours figé, même si les annonces sont désactivées. Jamais écrasé ensuite.
- **Fiche du jeu / preuve** (`dheadHtml`) : « · Battu en 34 min · Maîtrisé en 2 h 10 ».
  Jeu terminé sans temps figé (terminé avant cette version) : « · 12 h de jeu » à partir de `UserTotalPlaytime` s'il est > 0.
- **Discord** (`buildMessage`) : ajoute « maîtrisé en 2 h 10 » (le temps du niveau annoncé) ou, à défaut, « 12 h de jeu ».
- **Format** : < 1 h → « 34 min » ; sinon « 2 h 10 » (« 3 h » si minutes = 0).

## Hors champ
Twitch, OBS, Steam (inchangé), récupération après coup des temps des anciens jeux.

## Laissé au développeur
Nom exact des fonctions de formatage, placement dans `format.js`.
