// Jeux RetroAchievements à plusieurs sets : jeu principal + subsets (« Titre [Subset - Nom] »).
//
// Sur RA, chaque subset est un jeu à part (son propre identifiant) dont le champ ParentGameID
// donne le jeu principal. Le jeu principal, lui, ne liste pas ses subsets : on les retrouve dans la
// liste des jeux de la console (API_GetGameList), par le titre.
//
// Données dans cache.json (cache.raSets) :
//   parents  : { <gameId>: <parentId> | 0 } — lien lu une fois par subset (0 = pas de jeu principal connu)
//   consoles : { <consoleId>: { at, subsets: [{ id, title, total }] } } — subsets d'une console (7 jours)
const api = require('./api');

const SUBSET = /^(.*?)\s*\[Subset - (.+?)\]\s*$/;
const CONSOLE_TTL = 7 * 24 * 60 * 60 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// « Titre [Subset - Rare Drops] » -> { base: 'Titre', label: 'Rare Drops' } ; jeu principal : label = null
function parseTitle(title) {
  const m = SUBSET.exec(String(title || ''));
  return m ? { base: m[1].trim(), label: m[2].trim() } : { base: String(title || '').trim(), label: null };
}

// ctx : { config(), cache(), saveCache() }
function createSets(ctx) {
  const cfg = () => ctx.config();
  const state = () => {
    const c = ctx.cache();
    if (!c.raSets) c.raSets = { parents: {}, consoles: {} };
    return c.raSets;
  };
  const ra = () => ctx.cache().ra || {};

  // Repli : jeu de la même console dont le titre est le titre de base du subset
  function parentByTitle(id) {
    const g = ra()[id];
    if (!g) return null;
    const { base, label } = parseTitle(g.title);
    if (!label) return null;
    const hit = Object.values(ra()).find((x) => x.gameId !== g.gameId && x.title === base && (!g.consoleId || !x.consoleId || x.consoleId === g.consoleId));
    return hit ? hit.gameId : null;
  }

  // Identifiant du jeu principal d'un set (lui-même s'il n'est pas un subset)
  function groupOf(id) {
    id = Number(id);
    const known = state().parents[id];
    if (known) return known;
    if (known === 0) return parentByTitle(id) || id;
    const g = ra()[id];
    if (g && g.parentId) return g.parentId;
    return parentByTitle(id) || id;
  }

  // Lien ParentGameID de chaque subset de la bibliothèque (une seule requête par subset, jamais refaite)
  async function link() {
    const st = state();
    const todo = Object.values(ra()).filter((g) => parseTitle(g.title).label && st.parents[g.gameId] === undefined);
    let changed = false;
    for (const g of todo) {
      if (g.parentId) {
        st.parents[g.gameId] = g.parentId;
        changed = true;
        continue;
      }
      try {
        const d = await api.raDetail(cfg(), g.gameId);
        st.parents[g.gameId] = d.summary.parentId || 0;
        g.consoleId = d.summary.consoleId || g.consoleId;
        changed = true;
      } catch {
        // réseau ou limite RA : nouvel essai à la prochaine synchro, repli sur le titre en attendant
      }
      await sleep(400); // RA limite le nombre de requêtes rapprochées
    }
    if (changed) ctx.saveCache();
  }

  // Sets de la bibliothèque, regroupés : Map(idPrincipal -> [ids], principal en premier)
  function groups() {
    const out = new Map();
    for (const g of Object.values(ra())) {
      const k = groupOf(g.gameId);
      if (!out.has(k)) out.set(k, []);
      out.get(k).push(g.gameId);
    }
    for (const [k, ids] of out) ids.sort((a, b) => (a === k ? -1 : b === k ? 1 : labelOf(a).localeCompare(labelOf(b), 'fr')));
    return out;
  }

  function findListed(id) {
    for (const c of Object.values(state().consoles)) {
      const hit = c.subsets.find((x) => x.id === Number(id));
      if (hit) return hit;
    }
    return null;
  }
  const titleOf = (id) => (ra()[id] || {}).title || (findListed(id) || {}).title || '';

  // « Principal » ou le nom du subset
  const labelOf = (id) => parseTitle(titleOf(id)).label || 'Principal';

  // Subsets d'une console (pour suivre aussi ceux auxquels on n'a jamais joué)
  async function consoleSubsets(consoleId) {
    const st = state();
    const hit = st.consoles[consoleId];
    if (hit && Date.now() - hit.at < CONSOLE_TTL) return hit.subsets;
    try {
      const list = await api.raConsoleGames(cfg(), consoleId);
      st.consoles[consoleId] = { at: Date.now(), subsets: list.filter((g) => parseTitle(g.title).label && g.total > 0) };
      ctx.saveCache();
    } catch {
      if (!hit) return [];
    }
    return st.consoles[consoleId].subsets;
  }

  // Tous les sets d'un jeu (principal d'abord), y compris les subsets jamais joués.
  // hint : { title, consoleId } du jeu principal s'il n'est pas dans la bibliothèque
  async function setsOf(groupId, hint = {}) {
    groupId = Number(groupId);
    const own = groups().get(groupId) || [groupId];
    const main = ra()[groupId] || hint;
    const consoleId = main.consoleId || (ra()[own[0]] || {}).consoleId;
    const base = parseTitle(main.title || titleOf(own[0])).base;
    const ids = new Set([groupId, ...own]);
    if (consoleId && base) {
      for (const s of await consoleSubsets(consoleId)) if (parseTitle(s.title).base === base) ids.add(s.id);
    }
    return [...ids].sort((a, b) => (a === groupId ? -1 : b === groupId ? 1 : labelOf(a).localeCompare(labelOf(b), 'fr')));
  }

  return { groupOf, groups, link, labelOf, titleOf, setsOf };
}

module.exports = { createSets, parseTitle };
