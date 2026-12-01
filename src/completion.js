// Jeux terminés : anti-doublons et annonces (Discord, chat Twitch). La détection en direct est dans live.js.
//
// Données dans cache.json (cache.announce) :
//   accounts : { steam: <steamId>, ra: <pseudo RA> } — compte pour lequel la base « déjà annoncés » est faite
//   done     : { 'steam:<appid>': rang, 'ra:<gameId>': rang } — plus haut niveau déjà enregistré pour chaque jeu
//   queue    : [{ id, at, tries }] — annonces à renvoyer (échec d'envoi)
//
// Rangs : battu = 1, complété (100 % softcore) = 2, maîtrisé / 100 % Steam = 3.
// Un jeu est annoncé quand il atteint un rang plus haut que celui enregistré, et seulement si ce rang
// est annonçable (≥ 2, ou ≥ 1 avec l'option « jeux battus »). Sinon le rang est enregistré sans rien envoyer.
// Les jeux déjà terminés lors de la première synchro d'un compte sont enregistrés sans être annoncés.

const discord = require('./discord');
const { captureProof } = require('./capture');
const { recordTime } = require('./ratimes');

const RANK = { 'beaten-softcore': 1, 'beaten-hardcore': 1, completed: 2, mastered: 3, perfect: 3 };
const MAX_TRIES = 20;

// ctx : { config(), cache(), saveCache(), library(), proofPayload(id), notify(msg, err),
//         twitchAnnounce() → bool, onCompleted(id, award), raPlaytime(gameId) → Promise<secondes|null>,
//         steamPlaying() → appid du jeu Steam en cours ou null, onTimes(id) → temps figé (facultatif) }
function createCompletion(ctx) {
  const cfg = () => ctx.config();
  let chain = Promise.resolve();

  // Une seule capture / un seul envoi à la fois
  function serial(fn) {
    const run = chain.then(fn);
    chain = run.catch(() => {});
    return run;
  }

  function state() {
    const c = ctx.cache();
    if (!c.announce) c.announce = { accounts: {}, done: {}, queue: [] };
    return c.announce;
  }
  const accountKey = (source) => (source === 'steam' ? cfg().steamId || '' : (cfg().raUser || '').toLowerCase());
  const baselineDone = (source) => !!accountKey(source) && state().accounts[source] === accountKey(source);
  const discordOn = () => !!(cfg().discordWebhook && cfg().discordAuto);
  const announcing = () => discordOn() || !!ctx.twitchAnnounce();
  const qualifies = (award) => (RANK[award] || 0) >= 2 || (!!cfg().discordBeaten && RANK[award] === 1);
  const awardOf = (source, g) => (source === 'steam' ? (g.total && g.unlocked === g.total ? 'perfect' : null) : g.award || null);
  const gameId = (source, g) => (source === 'steam' ? 'steam:' + g.appid : 'ra:' + g.gameId);
  const titleOf = (id) => (ctx.library().games.find((g) => g.id === id) || {}).title || id;

  async function deliver(id, { url, name, test } = {}) {
    const p = await ctx.proofPayload(id);
    const images = await captureProof(p);
    await discord.send(url || cfg().discordWebhook, discord.buildMessage(p, { name: name || cfg().discordName, test }), images);
    return p;
  }

  function announce(id) {
    return serial(async () => {
      try {
        await deliver(id);
        ctx.notify(`Preuve envoyée sur Discord : ${titleOf(id)}`);
      } catch (e) {
        if (!e.drop) {
          state().queue.push({ id, at: Date.now(), tries: 0 });
          ctx.saveCache();
        }
        ctx.notify(`Envoi Discord impossible pour ${titleOf(id)} (${e.message}) : nouvel essai à la prochaine synchro`, true);
      }
    });
  }

  // Fige le temps de jeu RA du niveau atteint (voir ratimes.js) ; passe par la file avant toute annonce,
  // pour que la preuve et le message Discord l'aient déjà
  function freezeTime(gameId, award, playtime) {
    return serial(async () => {
      let seconds = playtime;
      if (!(seconds > 0) && ctx.raPlaytime) seconds = await ctx.raPlaytime(gameId).catch(() => null);
      const c = ctx.cache();
      if (recordTime(c.raTimes || (c.raTimes = {}), gameId, award, seconds)) {
        ctx.saveCache();
        if (ctx.onTimes) ctx.onTimes('ra:' + gameId); // la fiche affiche le temps sans attendre une synchro
      }
    });
  }

  // ---------- Temps des 100 % Steam ----------
  // Steam ne met souvent à jour le temps de jeu qu'à la fin de la session : un jeu fini à 100 % est mis
  // en attente (cache.steamPending : { <appid>: date }) et son temps est relevé quand on n'y joue plus
  // (live.js, ou synchro suivante).
  const pendingMap = () => ctx.cache().steamPending || (ctx.cache().steamPending = {});
  const steamPending = () => Object.keys(ctx.cache().steamPending || {}).map(Number);

  // minutes : playtime_forever de Steam ; true si le temps a été enregistré
  function settleSteam(appid, minutes) {
    if (!pendingMap()[appid] || !(minutes > 0)) return false;
    delete pendingMap()[appid];
    const c = ctx.cache();
    recordTime(c.steamTimes || (c.steamTimes = {}), appid, 'perfect', minutes * 60);
    ctx.saveCache();
    return true;
  }

  function settleSteamFromSync() {
    const playing = ctx.steamPlaying ? ctx.steamPlaying() : null;
    for (const appid of steamPending()) {
      const g = (ctx.cache().steam || {})[appid];
      if (appid !== playing && g) settleSteam(appid, g.playtime);
    }
  }

  // Enregistre le niveau d'un jeu et l'annonce s'il vient d'être atteint
  // baseline : première synchro du compte (rien n'est annoncé ni chronométré)
  function consider(id, award, { silent, baseline, playtime } = {}) {
    const st = state();
    const rank = RANK[award] || 0;
    if (rank <= (st.done[id] || 0)) return;
    st.done[id] = rank;
    if (!baseline && id.startsWith('ra:')) freezeTime(Number(id.slice(3)), award, playtime).catch(() => {});
    if (!baseline && id.startsWith('steam:')) pendingMap()[id.slice(6)] = Date.now();
    if (silent || !qualifies(award)) return;
    if (discordOn()) announce(id);
    ctx.onCompleted(id, award);
  }

  // Après une synchro réussie de la source : jeux devenus terminés depuis la dernière fois
  function review(source) {
    const key = accountKey(source);
    if (!key) return;
    const st = state();
    const baseline = st.accounts[source] !== key;
    if (baseline) {
      // Premier passage pour ce compte : tout ce qui est déjà fini est marqué « déjà annoncé »
      for (const id of Object.keys(st.done)) if (id.startsWith(source + ':')) delete st.done[id];
      st.queue = st.queue.filter((q) => !q.id.startsWith(source + ':'));
    }
    const silent = baseline || !announcing();
    for (const g of Object.values(ctx.cache()[source] || {})) consider(gameId(source, g), awardOf(source, g), { silent, baseline, playtime: g.playtime });
    st.accounts[source] = key;
    if (source === 'steam' && !baseline) settleSteamFromSync();
  }

  function afterSync(sources) {
    flushQueue(); // d'abord les anciens échecs, puis les nouveaux jeux terminés
    for (const s of sources) review(s);
    ctx.saveCache();
  }

  function flushQueue() {
    return serial(async () => {
      const st = state();
      if (!discordOn()) return;
      for (const item of [...st.queue]) {
        try {
          await deliver(item.id);
          st.queue = st.queue.filter((q) => q !== item);
          ctx.notify(`Preuve envoyée sur Discord : ${titleOf(item.id)}`);
        } catch (e) {
          item.tries = (item.tries || 0) + 1;
          if (e.drop || item.tries >= MAX_TRIES) {
            st.queue = st.queue.filter((q) => q !== item);
          } else {
            ctx.saveCache();
            break; // probablement Discord ou le réseau en panne : on réessaiera à la prochaine synchro
          }
        }
        ctx.saveCache();
      }
    });
  }

  // Jeu mis à jour en direct (live.js) ; rien tant que la première synchro du compte n'a pas eu lieu
  function checkGame(source, g) {
    if (!baselineDone(source)) return;
    consider(gameId(source, g), awardOf(source, g), { silent: !announcing(), playtime: g.playtime });
    ctx.saveCache();
  }

  // ---------- Envois manuels ----------

  function sendManual(id) {
    return serial(async () => {
      const p = await deliver(id);
      const rank = RANK[p.game.award] || 0;
      if (rank > (state().done[id] || 0)) state().done[id] = rank;
      ctx.saveCache();
    });
  }

  function sendTest(url, name) {
    const last = ctx
      .library()
      .games.filter((g) => RANK[g.award])
      .sort((a, b) => b.last - a.last)[0];
    if (!last) return Promise.reject(new Error('aucun jeu terminé pour l\'instant'));
    return serial(() => deliver(last.id, { url, name, test: true })).then(() => last.title);
  }

  return { afterSync, checkGame, announcing, sendManual, sendTest, steamPending, settleSteam };
}

module.exports = { createCompletion };
