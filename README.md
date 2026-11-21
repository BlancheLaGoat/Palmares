# 🏆 Palmarès

Tous tes jeux et tes succès **Steam** + **RetroAchievements** au même endroit.

## Lancer

```bash
npm install
npm start
```

Pour un `.exe` portable : `npm run dist` (il sort dans `dist/`).

## Première configuration (⚙ Réglages)

**Steam**
1. Clé API Web : https://steamcommunity.com/dev/apikey (domaine : `localhost`).
2. Profil : SteamID64, lien `steamcommunity.com/id/...` ou `/profiles/...`, ou juste ton pseudo personnalisé.
3. Dans Steam → Profil → Modifier le profil → Confidentialité : **Détails des jeux = Public**. Sans ça, Steam ne renvoie rien.

**RetroAchievements**
1. Ton nom d'utilisateur.
2. Ta clé API Web : https://retroachievements.org/settings

## Fonctionnement

- **Synchroniser** : ne revérifie que les jeux Steam dont le temps de jeu ou la date de dernière session a changé (rapide). RA est toujours mis à jour en entier (quelques requêtes seulement).
- **Tout revérifier** : refait tous les jeux Steam (la première synchro fait pareil, compte ~1 requête par jeu possédé).
- Clique sur un jeu pour voir chaque succès : icône, date d'obtention, rareté (% des joueurs), points et hardcore pour RA.
- Les jeux sans aucun succès sont masqués.

## Données

Config et cache dans `%APPDATA%\Palmarès\` (`config.json`, `cache.json`). Tes clés API restent sur ton PC.
