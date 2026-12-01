# 🏆 Palmarès

Tous tes jeux et tes succès **Steam** + **RetroAchievements** au même endroit : chronologie de tous tes succès, sources OBS en direct (alertes, focus, infos et stats du jeu…), commandes dans ton chat Twitch et annonce automatique sur **Discord** quand tu termines un jeu.

## Installation

Télécharge `Palmares-Setup-<version>.exe` dans la [dernière release](https://github.com/BlancheLaGoat/Palmares/releases/latest) et lance-le.

**Avertissement Windows SmartScreen** : l'installateur n'est pas signé, Windows affiche donc « Windows a protégé votre ordinateur ». Clique sur **Informations complémentaires → Exécuter quand même**.

**Mises à jour automatiques** : Palmarès vérifie les nouvelles versions au démarrage puis toutes les 6 h, les télécharge en arrière-plan et les installe quand tu le quittes. Pour installer tout de suite : clic droit sur l'icône de notification → **Redémarrer pour mettre à jour**.

> **Tu avais l'ancienne version portable (`Palmares-1.4.2.exe` ou avant)** : installe la nouvelle version, puis supprime l'ancien exe. Tes réglages, ton cache et tes annonces sont gardés (ils sont dans `%APPDATA%\Palmarès`). Si tu utilisais « Lancer au démarrage de Windows », ouvre les réglages et clique sur **Enregistrer** pour que Windows lance la version installée.

## Configuration (⚙ Réglages)

**Steam**
1. Clé API Web : https://steamcommunity.com/dev/apikey (domaine : `localhost`).
2. Profil : SteamID64, lien `steamcommunity.com/id/...` ou `/profiles/...`, ou juste ton pseudo personnalisé.
3. Dans Steam → Profil → Modifier le profil → Confidentialité : **Détails des jeux = Public**. Sans ça, Steam ne renvoie rien.

**RetroAchievements**
1. Ton nom d'utilisateur.
2. Ta clé API Web : https://retroachievements.org/settings

**Discord**
1. Sur ton serveur : Modifier le salon → Intégrations → Webhooks → Nouveau webhook → **Copier l'URL du webhook**.
2. Colle-la dans « URL du webhook » puis clique sur **Envoyer un test** (envoie la preuve de ton dernier jeu terminé, marquée « test »).
3. Options : annonces automatiques, annoncer aussi les jeux **battus** (RA), nom affiché dans les annonces.

**Général**
- *Fermer la fenêtre réduit Palmarès dans la zone de notification* : la détection continue en arrière-plan (clic droit sur l'icône → Quitter pour fermer vraiment).
- *Lancer au démarrage de Windows* : Palmarès démarre caché dans la zone de notification.

## Annonces Discord

Un jeu est annoncé quand il est **terminé** :
- Steam : 100 % des succès ;
- RetroAchievements : **maîtrisé** (100 % hardcore) ou **complété** (100 % softcore), et **battu** si l'option est cochée.

Détection :
- **En direct** (appli ouverte, même cachée) : toutes les 60 s, Palmarès regarde à quel jeu Steam tu joues (et ne recharge ses succès que si tu es en jeu) et vérifie tes derniers succès RA.
- **À chaque synchro** : les jeux terminés pendant que l'appli était fermée sont annoncés aussi.
- Chaque jeu n'est annoncé qu'une fois. À la première utilisation, tous les jeux déjà terminés sont marqués comme « déjà annoncés » sans rien envoyer. Pour annoncer un ancien jeu, ouvre-le et clique sur **Envoyer la preuve sur Discord**.
- Les jeux terminés pendant que les annonces sont désactivées (ou sans webhook) ne sont pas annoncés plus tard : utilise le bouton manuel.
- Si l'envoi échoue (réseau, Discord surchargé), Palmarès réessaie, puis garde l'annonce en attente et la renvoie à la synchro suivante.

**Temps pour battre / maîtriser** : quand un jeu RetroAchievements est battu, complété ou maîtrisé, Palmarès note ton temps de jeu RA à ce moment-là et ne le modifie plus ensuite. Il est comparé à la **médiane des autres joueurs RA** (même niveau, même mode, si au moins 5 joueurs comptent) :
- dans la fiche d'un jeu, onglet **Temps** : un petit tableau Toi / Médiane (battre, maîtriser ; ou battre, compléter si tu n'as que des succès softcore) ;
- dans l'onglet **Temps** à côté de Chronologie : tous tes jeux terminés, ton temps en vert si tu as été plus rapide que la médiane, en orange sinon (le premier chargement lit chaque jeu RA, environ 30 s) ;
- dans l'annonce Discord : « maîtrisé en 35 min (médiane : 1 h 25) ».

Un temps marqué d'une * est ton temps de jeu total : le jeu a été terminé avant que Palmarès note les temps.

**Temps des 100 % (Steam)** : Steam met souvent à jour le temps de jeu à la fin de la session. Palmarès relève donc le temps d'un jeu fini à 100 % 10 min après que tu as arrêté d'y jouer (ou à la synchro suivante), puis l'affiche dans les onglets Temps. L'annonce Discord automatique, envoyée tout de suite, garde le temps de jeu connu à ce moment-là.

La preuve est une capture de la page du jeu dans Palmarès (jaquette, badge, pseudo, date du dernier succès, liste des succès débloqués). Elle est rendue dans une fenêtre invisible de l'appli : **ton écran, tes autres fenêtres et ton chat ne sont jamais capturés**. À partir de 20 succès, la liste est remplacée par une grille de tous les badges débloqués (liseré doré = hardcore) : la preuve tient sur une seule image, lisible sur Discord.

## Ajouter Palmarès dans OBS

Palmarès sert 8 « sources navigateur » qui suivent automatiquement le jeu en cours (Steam ou RetroAchievements). Fond transparent, mises à jour en direct, rien à recharger.

Dans OBS : **Sources → + → Navigateur**, colle l'URL, mets la largeur et la hauteur conseillées, coche « Contrôler l'audio via OBS » pour les alertes avec son.

| Module | URL | Taille conseillée |
|---|---|---|
| Alertes (succès, maîtrise / 100 %) | `http://127.0.0.1:4545/obs/alerts` | 900 × 300 |
| Focus (succès que tu chasses) | `http://127.0.0.1:4545/obs/focus` | 800 × 160 |
| Infos du jeu | `http://127.0.0.1:4545/obs/game-info` | 700 × 400 |
| Stats joueur | `http://127.0.0.1:4545/obs/user-stats` | 600 × 300 |
| Stats du jeu | `http://127.0.0.1:4545/obs/game-stats` | 600 × 260 |
| Derniers succès | `http://127.0.0.1:4545/obs/last-five` | 700 × 500 |
| Liste des succès | `http://127.0.0.1:4545/obs/achievement-list` | 900 × 500 |
| Chrono (temps de jeu en direct) | `http://127.0.0.1:4545/obs/timer` | 600 × 160 |

`http://127.0.0.1:4545/obs` liste toutes les sources et propose des liens de test.

**Réglages** (⚙ → **Overlay OBS**) : choisis un module à gauche, règle-le au milieu, regarde l'aperçu à droite. Tout s'applique immédiatement dans OBS.
- Pour chaque module : options propres (lignes affichées et libellés, séparateurs, colonnes, nombre de succès…), police (toutes celles installées sur ton PC), taille, couleur, contour, gras pour chaque élément de texte, couleur de la ligne de séparation, fond (transparent par défaut) et bordure.
- **Alertes** : alertes succès et maîtrise activables séparément, durée, animation d'entrée et de sortie (glissement, fondu, zoom…), vitesse. Fond personnalisé séparé pour succès et maîtrise : choisis un fichier `.webm`, `.mp4`, `.png` ou `.gif` sur ton PC, avec position X/Y, échelle, fondu d'entrée et de sortie. Sans fond personnalisé : cadre doré. Son au choix (`.mp3`, `.wav`, `.ogg`) avec volume.
- **Focus** : dans la fiche d'un jeu, clique sur **Mettre en focus** à côté d'un succès verrouillé (ou définis un raccourci clavier, ex. `Ctrl+Alt+F`, pour passer au succès suivant). Quand il est débloqué : passer au suivant, au plus facile restant, ou ne plus rien afficher.
- **Chrono** : ton temps de jeu total sur le jeu en cours, qui défile en direct (façon LiveSplit). Il part du temps de jeu RA / Steam connu quand Palmarès te voit lancer le jeu (20 à 60 s de décalage possible), et ce point de départ ne bouge plus pendant la session. Quand tu arrêtes : temps figé ou rien, au choix.
  Comme un timer de speedrun, il **s'arrête quand tous les succès sont faits** et reste figé sur ton temps final (à l'heure du dernier succès), même si tu continues à jouer ou relances le jeu. Pour un jeu RA avec subsets, la run est le jeu principal ; coche dans la fiche du jeu (ligne « Chrono ») les subsets que tu veux faire, et le chrono continue jusqu'à ce qu'ils soient finis aussi.
- **Jeu suivi** : Auto (le jeu lancé le plus récemment si tu joues sur Steam et RA en même temps), Steam seulement ou RA seulement.
- Boutons **Tester** : fausse alerte succès, fausse alerte maîtrise, ou données d'exemple pendant 30 s pour placer les autres modules.
- **Exporter / Importer** : sauvegarde tes réglages OBS (ton « thème ») dans un fichier `.json`.
- **Fichiers texte** : option pour écrire aussi les infos dans des `.txt` (dossiers `alerts`, `focus`, `game-info`, `last-five`, `user-info`, comme Retro Achievement Tracker). Choisis le dossier `stream-labels` de l'ancien outil pour réutiliser tes scènes OBS telles quelles.

Le serveur n'écoute que sur ton PC (127.0.0.1) et ne transmet aucune clé, aucun jeton, aucun webhook. Tant qu'une source est connectée, la détection passe de 60 s à 20 s. Si le port 4545 est pris, change-le dans les réglages (et dans les URL d'OBS).

## Jeux avec plusieurs sets (RetroAchievements)

Sur RetroAchievements, un jeu peut avoir un set principal et des **subsets** (ex. « Yu-Gi-Oh! Duel Monsters II: Dark Duel Stories » et « … [Subset - Rare Card Drops] »). Avec le multiset de RA, l'émulateur charge tous les sets en même temps : Palmarès les suit tous.

- **Un seul jeu** : dans la grille, le jeu principal et ses subsets n'ont qu'une carte, avec un badge « +1 subset ». Le lien vient de RA (champ `ParentGameID` de chaque subset), avec un repli sur le titre (même console, même titre avant « [Subset - »). Un subset dont tu n'as jamais lancé le jeu principal reste une carte à part.
- **Fiche du jeu** : sélecteur « Set : Principal / Rare Card Drops / … / Tous les sets combinés », mémorisé pour chaque jeu. En mode combiné, chaque set a son titre et sa progression, et les totaux s'additionnent.
- **Maîtrises séparées** : comme sur RA, une maîtrise (ou complétion) de subset compte à part dans les stats et déclenche sa propre preuve Discord, avec le nom du subset dans le titre.
- **Sources OBS** : le set choisi pilote aussi la liste des succès, les stats du jeu, les infos du jeu (ligne « Set »), le focus et les derniers succès du jeu. En mode combiné, la liste des succès sépare chaque set par un petit titre.
- **En direct** : que tu lances le jeu principal ou directement un subset, Palmarès suit le jeu entier, y compris les subsets auxquels tu n'as jamais joué (liste de la console RA, mise à jour une fois par semaine). Un succès débloqué dans n'importe quel set déclenche l'alerte OBS (avec le nom du subset), met à jour les derniers succès et la chronologie, même si le set affiché est un autre.
- **Changer de set pendant le stream** : clic droit sur l'icône de Palmarès dans la zone de notification → « Set affiché ».
- **Option** (⚙ → Overlay OBS) : « basculer automatiquement sur le set où je viens de débloquer un succès » (désactivée par défaut ; sans effet en mode « Tous les sets combinés »).

## Commandes dans le chat Twitch

Palmarès se connecte lui-même à ton chat (Nightbot ne peut pas joindre ton PC) et répond aux viewers :

| Commande | Réponse (modifiable) |
|---|---|
| `!succes` | progression du jeu en cours, ou tes stats globales si tu ne joues pas |
| `!palmares` | stats globales |
| `!dernier` | ton dernier succès (nom, jeu, rareté) |
| `!rare` | ton succès le plus rare |

Mise en place :
1. Sur https://dev.twitch.tv/console/apps → **Enregistrer votre application** : nom au choix, URL de redirection `http://localhost`, catégorie « Chat Bot », **type de client : Public**. Copie le **Client ID**.
2. ⚙ Réglages → **Twitch** : colle le Client ID, clique sur **Se connecter à Twitch**. Palmarès affiche un code et ouvre la page d'activation Twitch : vérifie le code et autorise.
3. Facultatif : **Connecter un bot**. Ouvre le lien d'activation dans une fenêtre de navigation privée, connecte-toi avec le compte du bot, puis coche « Répondre avec le compte bot ».
4. Coche **Répondre aux commandes**, enregistre. Le statut doit afficher « ✓ connecté ».

Noms des commandes, activation, modèles de réponse et cooldowns (15 s par commande, 60 s par viewer par défaut) sont modifiables. Variables : `{jeu}`, `{plateforme}`, `{debloques}`, `{total}`, `{pourcent}`, `{points}`, `{hc}`, `{badge}`, `{succes_steam}`, `{succes_ra}`, `{succes_total}`, `{jeux_termines}`, `{points_ra}`, `{succes}`, `{description}`, `{rarete}`, `{date}`… Un passage entre crochets, ex. `[ · {points}]`, n'apparaît que si ses variables ont une valeur. Option : annoncer aussi dans le chat les jeux terminés. Les jetons Twitch se renouvellent tout seuls et la connexion se rétablit automatiquement.

## Chronologie

L'onglet **Chronologie** liste tous tes succès du plus récent au plus ancien, groupés par jour, avec un calendrier façon GitHub sur 12 mois (ou par année ; clique sur un jour pour filtrer), des stats (semaine, mois, année, jour record, plus longue série) et des filtres (Steam / RA, plateforme, jeu, « seulement les jeux terminés ce jour-là »). Clique sur le nom d'un jeu pour ouvrir sa fiche.

La première synchro après la mise à jour récupère tout l'historique RA et les icônes Steam (une fois pour toutes, environ une minute) ; ensuite, seuls les nouveaux succès sont téléchargés.

## Synchronisation

- **Synchroniser** : ne revérifie que les jeux Steam dont le temps de jeu ou la date de dernière session a changé (rapide). RA est toujours mis à jour en entier (quelques requêtes seulement).
- **Tout revérifier** : refait tous les jeux Steam (la première synchro fait pareil, compte ~1 requête par jeu possédé).
- Clique sur un jeu pour voir chaque succès : icône, date d'obtention, rareté (% des joueurs), points et hardcore pour RA.

## Données

Config, cache et chronologie dans `%APPDATA%\Palmarès\` (`config.json`, `cache.json`, `timeline.json`). Tes clés API, l'URL du webhook et les jetons Twitch restent uniquement dans `config.json` sur ton PC : jamais dans des logs, jamais dans les sources OBS ni dans les fichiers texte. Palmarès ne contacte que Steam, RetroAchievements, Discord et Twitch.

## Développement

```bash
npm install
npm start       # lancer depuis les sources
npm test        # tests
npm run dist    # construit dist/Palmares-Setup-<version>.exe (+ latest.yml) sans publier
npm run release # construit et publie la release GitHub (GH_TOKEN requis) : les applis installées se mettent à jour
```
