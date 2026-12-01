# Chrono : arrêt en fin de run — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** La source OBS Chrono se fige sur le temps final quand tous les succès de la run (principal + subsets cochés) sont faits.

**Architecture:** Logique pure dans un nouveau `src/chrono.js` (run finie ? temps final ?), branchée dans `live.clock()`. Le choix des subsets est mémorisé dans `config.chronoSets` et se règle par des cases dans la fiche. Les temps finaux sont figés dans `cache.chronoFinal`.

**Tech Stack:** Electron, Node (`node --test`), JS vanilla côté interface.

**Spec:** `docs/superpowers/specs/2026-12-01-chrono-fin-de-run-design.md`

## Global Constraints
- Le principal est toujours compté ; par défaut aucun subset (`config.chronoSets[group]` absent = `[]`).
- Temps final = `base + (heure du dernier succès − début de session)` en secondes, jamais < `base`.
- `cache.ra[id].lastUnlock` est en **ms** ; `cache.steam[appid].lastUnlock` est en **secondes**.
- Textes de l'interface en français ; commentaires de code en français comme le reste du projet.
- Fin : version 1.9.0 + release GitHub (workflow habituel).

## Review Focus
- Jeu à 0 succès (total 0) : jamais « fini » (le chrono tourne). → test `runStatus` total 0.
- Dernier succès obtenu **avant** la session (jeu déjà fini, relancé) : pas de temps négatif ; on prend le repli (ratimes / base). → test `finalTime` + `clockFor`.
- Subset coché puis décoché alors que la run est figée : le statut se recalcule à chaque appel, la valeur stockée est effacée si la run redevient incomplète. → test `clockFor` incomplet efface.
- Subset coché dont l'entrée n'est pas dans le cache : considéré non fini (le chrono tourne). → test `runStatus` avec `undefined`.
- Quitter le jeu après la fin : la source reste figée sur le temps final (pas base + durée de session).

---

### Task 1: Module pur `src/chrono.js`

**Files:**
- Create: `src/chrono.js`
- Test: `test/chrono.test.js`

**Interfaces:**
- Produces:
  - `runStatus(entries: Array<{unlocked, total, lastUnlockMs}|undefined>) -> { done: boolean, lastUnlockMs: number }` — done si toutes les entrées existent, `total > 0` et `unlocked >= total` ; lastUnlockMs = max.
  - `finalTime(session: {base, startedAt}, lastUnlockMs) -> number|null` — secondes, ou `null` si `lastUnlockMs < startedAt`.
  - `clockFor({ title, session, entries, stored, fallback }) -> { clock, stored }` où `clock = { title, base, startedAt, running: true }` (en cours) ou `{ title, base, running: false, done: true }` (fini) ; `stored` = valeur à garder (nombre) ou `null` (à effacer). Valeur figée : `stored` > `finalTime` > `fallback` > `session.base`.

- [ ] **Step 1: Write failing tests** (`test/chrono.test.js`)
  - `runStatus([{unlocked:5,total:5,lastUnlockMs:10},{unlocked:3,total:3,lastUnlockMs:20}])` → `{done:true,lastUnlockMs:20}`
  - `runStatus([{unlocked:4,total:5}])`.done === false ; `runStatus([{unlocked:0,total:0}])`.done === false ; `runStatus([{unlocked:1,total:1}, undefined])`.done === false
  - `finalTime({base:100,startedAt:1000}, 61000)` === 160 ; `finalTime({base:100,startedAt:5000}, 1000)` === null
  - `clockFor` en cours (entries incomplètes, stored 42) → `clock.running === true`, `clock.startedAt` = session.startedAt, `stored === null`
  - `clockFor` fini pendant la session (base 100, startedAt 1000, lastUnlock 61000, stored null) → `{ base:160, running:false, done:true }`, `stored === 160`
  - `clockFor` fini, stored 500 → base 500
  - `clockFor` fini avant la session (lastUnlock < startedAt), fallback 300 → base 300 ; fallback null → base = session.base

- [ ] **Step 2:** `npm test` → FAIL (module introuvable)
- [ ] **Step 3:** Implémenter `src/chrono.js` (exports `runStatus`, `finalTime`, `clockFor`)
- [ ] **Step 4:** `npm test` → PASS
- [ ] **Step 5:** Commit `feat: logique de fin de run du chrono`

### Task 2: Brancher dans `live.clock()` + persistance

**Files:**
- Modify: `src/live.js` (bloc « Chrono », ~l. 317-346), `src/main.js` (config par défaut l. ~32 : `chronoSets: {}` ; ctx de createLive l. ~827 : `chronoSets: (group) => (config.chronoSets || {})[group] || []`)

**Interfaces:**
- Consumes: `clockFor` (Task 1).
- Produces: `live.clock()` renvoie le format de Task 1. `cache.chronoFinal: { [group]: secondes }`.

- [ ] **Step 1:** Dans `live.js`, `runEntries(source, state)` :
  - Steam : `[{ ...cache.steam[appid], lastUnlockMs: (lastUnlock||0)*1000 }]`
  - RA : groupe `state.group` (`'ra:<idPrincipal>'`) ; ids = principal + `ctx.chronoSets(group)` ; entrées `cache.ra[id]` avec `lastUnlockMs: lastUnlock`.
  - `fallback` : Steam `cache.steamTimes[appid].perfect` ; RA sans subset coché `raTimes[main].mastered || .completed` ; sinon `null`.
- [ ] **Step 2:** `clock()` : pour le jeu en cours, appelle `clockFor`, écrit/efface `cache.chronoFinal[group]` si changé (+ `ctx.saveCache()`), garde le résultat dans `lastSession` ; hors jeu, renvoie le dernier état figé s'il était `done`, sinon le comportement actuel.
- [ ] **Step 3:** `npm test` → PASS ; `npm start`, source Chrono sur un jeu déjà maîtrisé → temps figé.
- [ ] **Step 4:** Commit `feat: le chrono s'arrête quand la run est finie`

### Task 3: Cases « Compter dans le chrono » dans la fiche

**Files:**
- Modify: `src/main.js` (IPC `chrono:sets` à côté de `sets:choose` ; `buildLibrary` : `chronoSets: config.chronoSets || {}`), `src/preload.js` (`chronoSets: (group, ids) => ipcRenderer.invoke('chrono:sets', { group, ids })`), `src/renderer/index.html` (div `dChrono` sous `dSets`), `src/renderer/app.js` (`renderChronoPicker()` appelé avec `renderSetPicker()`), `src/renderer/styles.css`

**Interfaces:**
- Consumes: `config.chronoSets` (Task 2).
- Produces: IPC `chrono:sets` → met à jour `config.chronoSets[group]`, sauvegarde, `hub.schedule()`, renvoie la map.

- [ ] **Step 1:** IPC + preload + `buildLibrary`.
- [ ] **Step 2:** `renderChronoPicker()` : seulement si `g.subsets` ; « Chrono : » + une case par subset (`s.setLabel`), cochée si dans `state.lib.chronoSets[group]` ; `title` : « Le chrono s'arrête quand le principal et les subsets cochés sont finis ». Clic → `window.api.chronoSets(group, ids)` + mise à jour de `state.lib.chronoSets`.
- [ ] **Step 3:** `npm start` : fiche avec subsets → cases visibles, choix persistant après redémarrage.
- [ ] **Step 4:** Commit `feat: choix des subsets comptés dans le chrono`

### Task 4: Rafraîchir la fiche quand un temps est figé en direct

**Files:**
- Modify: `src/completion.js` (`freezeTime`), `src/main.js` (ctx de createCompletion : `onTimes: (id) => changed(id)`)
- Test: `test/completion.test.js`

**Interfaces:**
- Produces: `ctx.onTimes(id: 'ra:<gameId>')` optionnel, appelé quand `recordTime` a écrit.

- [ ] **Step 1:** Test `onTimes appelé quand le temps RA est figé` : après baseline, `checkGame('ra', {gameId: 7, award:'mastered', playtime: 600})` → `onTimes('ra:7')` ; un second appel identique → pas de nouvel appel.
- [ ] **Step 2:** `npm test` → FAIL
- [ ] **Step 3:** `ctx.onTimes && ctx.onTimes('ra:' + gameId)` après `saveCache()` dans `freezeTime` ; brancher dans `main.js`.
- [ ] **Step 4:** `npm test` → PASS
- [ ] **Step 5:** Commit `fix: le temps de complétion s'affiche sans resynchroniser`

### Task 5: Version, README, release
- [ ] README : section Chrono (arrêt en fin de run, cases subsets).
- [ ] `package.json` → `1.9.0` ; `npm test` PASS ; commit `feat: chrono qui s'arrête en fin de run (1.9.0)` ; push + `npm run release`.
