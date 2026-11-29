# Médianes RA et temps des 100 % Steam

Suite de `2026-11-29-temps-ra-design.md`.

## Intention
1. Comparer ton temps RA à celui des autres joueurs : « Maîtrisé en 35 min (médiane : 1 h 25) ».
2. Figer aussi le temps des 100 % Steam : « 100 % en 18 h », au lieu du temps de jeu total qui continue de monter.

## Approches (Steam)
Steam ne met souvent à jour le temps de jeu qu'à la fin de la session.
- **A. Figer quand on a arrêté de jouer** — choisie : temps juste ; l'annonce Discord part tout de suite, sans ce temps.
- B. Figer tout de suite : temps dans l'annonce, mais il peut manquer la dernière session.

## Conception
**Médianes (RA)**
- `API_GetGameProgression.php?i=<gameId>` : `MedianTimeToBeat` / `TimesUsedInBeatMedian` (softcore),
  `MedianTimeToBeatHardcore` / `TimesUsedInHardcoreBeatMedian`, `MedianTimeToComplete` / `TimesUsedInCompletionMedian`,
  `MedianTimeToMaster` / `TimesUsedInMasteryMedian` (secondes).
- Chargées avec la fiche (donc aussi pour la preuve), gardées 24 h en mémoire ; un échec n'empêche jamais la fiche.
- Comparaison au même niveau et au même mode : battu hardcore → médiane hardcore (on note `beatenHc` en figeant).
- Affichée seulement si au moins 5 joueurs comptent dans la médiane (notre choix).

**Temps Steam (A)**
- Au passage à 100 % (hors première synchro) : `cache.steamPending[appid] = date`.
- Relevé du temps : dès qu'on ne joue plus au jeu depuis 10 min (détection en direct), un appel `GetOwnedGames`
  filtré sur ce jeu donne `playtime_forever` ; ou à la synchro suivante si on n'y joue pas.
- Stockage : `cache.steamTimes[appid] = { perfect: secondes }`, jamais écrasé.
- Fiche, preuve, Discord : « 100 % en 18 h » remplace « 18 h de jeu » quand il est connu.

## Hors champ
Médianes pour Steam (Steam n'en fournit pas), OBS, Twitch.
