// fmt, fmtPct, fmtPts : voir format.js ; esc, fmtDate, pct, AWARDS, applyInlineStyles, achHtml, dheadHtml, sortAchievements : voir detail.js
const $ = (id) => document.getElementById(id);

const state = {
  lib: { games: [], profiles: {}, lastSync: 0, configured: {} },
  source: 'all',
  status: 'started',
  platform: 'all',
  sort: 'recent',
  q: '',
  detail: null,
  dFilter: 'all',
  focus: null, // succès en focus (module OBS « Focus »)
  missingFirst: false, // fiche du jeu : succès manquants en haut
};

// Préférence « Manquants en haut / en bas » de la fiche du jeu
try {
  state.missingFirst = localStorage.getItem('palmares.missingFirst') === '1';
} catch {}

// ---------- Rendu ----------

function renderProfiles() {
  const p = state.lib.profiles || {};
  const out = [];
  if (p.steam) {
    out.push(`<div class="profile" data-url="${esc(p.steam.url)}">${p.steam.avatar ? `<img src="${esc(p.steam.avatar)}">` : ''}
      <div><div>${esc(p.steam.name)}</div><div class="sub"><span class="tag steam">Steam</span></div></div></div>`);
  }
  if (p.ra) {
    out.push(`<div class="profile" data-url="${esc(p.ra.url)}">${p.ra.avatar ? `<img src="${esc(p.ra.avatar)}">` : ''}
      <div><div>${esc(p.ra.name)}</div><div class="sub"><span class="tag ra">RA</span> ${fmtPts(p.ra.points)} HC · ${fmt(p.ra.softPoints)} soft</div></div></div>`);
  }
  $('profiles').innerHTML = out.join('');
  $('lastSync').textContent = state.lib.lastSync ? 'Synchro : ' + new Date(state.lib.lastSync).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '';
}

// Cartes -> un élément par set : une maîtrise de subset compte à part, comme sur RA
const flatSets = (games) => games.flatMap((g) => g.sets || [g]);

function renderStats() {
  const scope = flatSets(state.lib.games).filter((g) => !g.diag && (state.source === 'all' || g.source === state.source));
  const started = scope.filter((g) => g.unlocked > 0);
  const unlocked = scope.reduce((s, g) => s + g.unlocked, 0);
  const total = started.reduce((s, g) => s + g.total, 0);
  const perfect = scope.filter((g) => g.total && g.unlocked === g.total).length;
  const avg = started.length ? (started.reduce((s, g) => s + pct(g), 0) / started.length) * 100 : 0;
  const mastered = scope.filter((g) => g.award === 'mastered').length;
  const cards = [
    [fmt(unlocked), 'succès débloqués'],
    [fmt(started.length), 'jeux commencés'],
    [fmt(perfect), 'jeux à 100 %'],
    [fmtPct(avg), 'complétion moyenne (jeux commencés)'],
    [total ? fmtPct((unlocked / total) * 100) : '—', 'succès obtenus / dispo (jeux commencés)'],
  ];
  if (state.source !== 'steam' && state.lib.configured.ra) cards.push([fmt(mastered), 'jeux maîtrisés (RA)']);
  $('stats').innerHTML = cards.map(([v, l]) => `<div class="stat"><div class="v">${v}</div><div class="l">${l}</div></div>`).join('');
}

function renderPlatforms() {
  const sel = $('fPlatform');
  const plats = [...new Set(state.lib.games.filter((g) => !g.diag && (state.source === 'all' || g.source === state.source)).map((g) => g.platform))].sort((a, b) =>
    a === 'Steam' ? -1 : b === 'Steam' ? 1 : a.localeCompare(b)
  );
  if (!plats.includes(state.platform)) state.platform = 'all';
  sel.innerHTML = `<option value="all">Toutes les plateformes</option>` + plats.map((p) => `<option ${p === state.platform ? 'selected' : ''}>${esc(p)}</option>`).join('');
}

function filtered() {
  const q = state.q.trim().toLowerCase();
  let list = state.lib.games.filter((g) => {
    if ((state.status === 'diag') !== !!g.diag) return false;
    if (state.source !== 'all' && g.source !== state.source) return false;
    if (state.platform !== 'all' && g.platform !== state.platform) return false;
    if (q && !g.title.toLowerCase().includes(q)) return false;
    const full = g.unlocked === g.total;
    switch (state.status) {
      case 'started': return g.unlocked > 0;
      case 'progress': return g.unlocked > 0 && !full;
      case 'perfect': return full || g.award === 'mastered' || g.award === 'completed';
      case 'none': return g.unlocked === 0;
      default: return true;
    }
  });
  const by = {
    recent: (a, b) => b.last - a.last,
    progress: (a, b) => pct(b) - pct(a) || b.unlocked - a.unlocked,
    unlocked: (a, b) => b.unlocked - a.unlocked,
    total: (a, b) => b.total - a.total,
    name: (a, b) => a.title.localeCompare(b.title, 'fr'),
  }[state.sort];
  return list.sort(by);
}

function cardHtml(g) {
  const p = pct(g) * 100;
  const award = g.award && AWARDS[g.award] ? `<span class="badge ${g.award}">${AWARDS[g.award]}</span>` : '';
  const hc = g.source === 'ra' && g.unlockedHc ? ` · ${g.unlockedHc} HC` : '';
  return `<div class="card ${g.source}" data-id="${esc(g.id)}">
    <div class="img">${g.source === 'ra' && g.image ? `<div class="blur" style="background-image:url('${esc(g.image)}')"></div>` : ''}
      ${g.image ? `<img loading="lazy" src="${esc(g.image)}" data-fallback="${esc(g.fallback || '')}">` : ''}${award}
      ${g.subsets ? `<span class="sets-badge" title="${esc(g.sets.map((s) => s.setLabel).join(' · '))}">+${g.subsets} subset${g.subsets > 1 ? 's' : ''}</span>` : ''}</div>
    <div class="body">
      <div class="title" title="${esc(g.title)}">${esc(g.title)}</div>
      <div class="meta"><span class="tag ${g.source}">${esc(g.platform)}</span><span>${fmtDate(g.last)}</span></div>
      ${g.diag ? `<div class="pnum"><span>${esc(g.reason)}</span><span>${fmt(Math.round(g.playtime / 60))} h</span></div><div class="pnum"><span>appid ${esc(g.id.split(':')[1])}</span></div>` : `
      <div class="pbar"><i class="${p >= 100 ? 'full' : ''}" style="width:${p}%"></i></div>
      <div class="pnum"><span><b>${g.unlocked}</b> / ${g.total}${hc}</span><span>${fmtPct(Math.floor(p), 0)}</span></div>`}
    </div></div>`;
}

function renderGrid() {
  const list = filtered();
  $('count').textContent = `${fmt(list.length)} jeu${list.length > 1 ? 'x' : ''}`;
  $('grid').innerHTML = list.map(cardHtml).join('');
  const empty = $('empty');
  if (!state.lib.configured.steam && !state.lib.configured.ra) {
    empty.innerHTML = 'Configure tes comptes Steam et/ou RetroAchievements dans les réglages ⚙ pour commencer.';
    empty.classList.remove('hidden');
  } else if (!state.lib.games.length) {
    empty.innerHTML = 'Aucune donnée pour l\'instant : clique sur « Synchroniser ».';
    empty.classList.remove('hidden');
  } else if (!list.length) {
    empty.textContent = 'Aucun jeu ne correspond aux filtres.';
    empty.classList.remove('hidden');
  } else empty.classList.add('hidden');
}

function renderAll() {
  renderProfiles();
  renderPlatforms();
  renderStats();
  renderGrid();
  applyInlineStyles($('grid'));
}

// ---------- Détail ----------

// Jeu RA à plusieurs sets : identifiant du jeu principal (sert au choix du set et au focus)
const detailGroup = (g) => g.group || g.id;

// Set affiché dans la fiche : un set, ou la somme de tous les sets
function currentEntry() {
  const { game: g, set } = state.detail;
  if (!g.sets) return g;
  if (set !== 'all') return g.sets.find((s) => s.id === set) || g.sets[0];
  const sum = (f) => g.sets.reduce((t, s) => t + (s[f] || 0), 0);
  return { ...g, title: g.title, unlocked: sum('unlocked'), total: sum('total'), unlockedHc: sum('unlockedHc'), award: null, times: null };
}

async function openDetail(id) {
  const g = state.lib.games.find((x) => x.id === id || (x.sets || []).some((s) => s.id === id));
  if (!g) return;
  let set = g.id;
  if (g.sets) {
    set = (state.lib.setChoice || {})[detailGroup(g)] || g.sets[0].id;
    if (set !== 'all' && !g.sets.some((s) => s.id === set)) set = g.sets[0].id;
  }
  state.detail = { game: g, set, data: null, view: 'ach' };
  state.dFilter = 'all';
  $('dFilter').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === 'all'));
  $('dView').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === 'ach'));
  applyDetailView();
  $('drawer').classList.remove('hidden');
  renderSetPicker();
  renderDetailHead();
  await loadDetail();
}

async function loadDetail() {
  const d = state.detail;
  const g = d.game;
  $('drawerList').innerHTML = '<div class="loading">Chargement des succès…</div>';
  const ids = d.set === 'all' ? g.sets.map((s) => s.id) : [d.set];
  const results = await Promise.all(ids.map((id) => window.api.detail(id)));
  if (state.detail !== d) return;
  const bad = results.find((r) => !r.ok);
  if (bad) {
    $('drawerList').innerHTML = `<div class="loading">Erreur : ${esc(bad.error)}</div>`;
    return;
  }
  if (ids.length === 1) d.data = results[0].data;
  else {
    d.data = {
      url: results[0].data.url,
      boxArt: results[0].data.boxArt,
      achievements: results.flatMap((r) => r.data.achievements),
      combined: g.sets.map((s, i) => ({ label: s.setLabel, entry: s, achievements: results[i].data.achievements })),
    };
  }
  renderDetailHead();
  renderDetailList();
  renderDetailTimes();
}

// Fiche : liste des succès ou onglet « Temps » (toi / médiane RA)
function applyDetailView() {
  const times = state.detail.view === 'times';
  $('drawerTimes').classList.toggle('hidden', !times);
  $('dTools').classList.toggle('hidden', times);
  $('drawerList').classList.toggle('hidden', times);
  renderDetailTimes();
}

function renderDetailTimes() {
  if (!state.detail || state.detail.view !== 'times') return;
  const { data } = state.detail;
  $('drawerTimes').innerHTML = data ? timesTableHtml(currentEntry(), data) : '<div class="loading">Chargement…</div>';
}

// Sélecteur « Set : Principal / Rare Drops / … / Tous les sets combinés » (mémorisé par jeu)
function renderSetPicker() {
  const g = state.detail.game;
  const el = $('dSets');
  if (!g.sets) {
    el.classList.add('hidden');
    el.innerHTML = '';
    return;
  }
  el.classList.remove('hidden');
  const opts = [...g.sets.map((s) => [s.id, `${s.setLabel} (${s.unlocked}/${s.total})`]), ['all', 'Tous les sets combinés']];
  el.innerHTML = '<span class="lbl">Set :</span>' + opts.map(([v, l]) => `<button data-set="${esc(v)}" class="${v === state.detail.set ? 'on' : ''}">${esc(l)}</button>`).join('');
  renderChronoPicker();
}

// Cases « Chrono » : subsets comptés dans la run (le chrono s'arrête quand ils sont finis aussi)
function renderChronoPicker() {
  const g = state.detail.game;
  const el = $('dChrono');
  if (!g.sets || !g.subsets) {
    el.classList.add('hidden');
    el.innerHTML = '';
    return;
  }
  const group = detailGroup(g);
  const chosen = new Set((state.lib.chronoSets || {})[group] || []);
  el.classList.remove('hidden');
  el.innerHTML = '<span class="lbl">Chrono : principal +</span>' + g.sets.filter((s) => s.id !== group).map((s) => `<label><input type="checkbox" data-chrono="${esc(s.id)}" ${chosen.has(s.id) ? 'checked' : ''}> ${esc(s.setLabel)}</label>`).join('');
}

async function toggleChronoSet() {
  const group = detailGroup(state.detail.game);
  const ids = [...$('dChrono').querySelectorAll('input[data-chrono]:checked')].map((x) => x.dataset.chrono);
  const res = await window.api.chronoSets(group, ids);
  if (!res.ok) {
    renderChronoPicker(); // retour à l'état enregistré
    return toast(res.error, true);
  }
  state.lib.chronoSets = res.data;
}

async function chooseSet(value) {
  const d = state.detail;
  if (!d || d.set === value) return;
  d.set = value;
  const group = detailGroup(d.game);
  state.lib.setChoice = { ...(state.lib.setChoice || {}), [group]: value };
  window.api.chooseSet(group, value); // mémorisé, et suivi par les sources OBS
  renderSetPicker();
  renderDetailHead();
  await loadDetail();
}

function renderDetailHead() {
  const { data, set } = state.detail;
  const e = currentEntry();
  const links = [];
  if (data && data.url) links.push(`<a data-url="${esc(data.url)}">Voir en ligne ↗</a>`);
  if (data && data.storeUrl) links.push(`<a data-url="${esc(data.storeUrl)}">Magasin ↗</a>`);
  if (e.award && set !== 'all') links.push('<a data-proof>Envoyer la preuve sur Discord</a>');
  $('drawerHead').innerHTML = dheadHtml(e, data, { links });
  applyInlineStyles($('drawerHead'));
}

function achRows(achievements) {
  const g = state.detail.game;
  const f = state.focus;
  let list = sortAchievements(achievements, state.missingFirst);
  if (state.dFilter === 'done') list = list.filter((a) => a.done);
  if (state.dFilter === 'locked') list = list.filter((a) => !a.done);
  return list.map((a) => {
    if (a.done) return achHtml(a, true);
    const key = achKey(a);
    const on = f && f.gameId === detailGroup(g) && f.key === key;
    return achHtml(a, true, `<button class="focus-btn ${on ? 'on' : ''}" data-focus="${esc(key)}">${on ? '🎯 En focus' : 'Mettre en focus'}</button>`);
  });
}

function renderDetailList() {
  const { data } = state.detail;
  let html;
  if (data.combined) {
    // Tous les sets combinés : chaque set sous son propre titre
    html = data.combined
      .map((s) => {
        const rows = achRows(s.achievements);
        return `<h4 class="set-head">${esc(s.label)} · ${s.entry.unlocked} / ${s.entry.total}${s.entry.award && AWARDS[s.entry.award] ? ` <span class="badge ${s.entry.award}">${AWARDS[s.entry.award]}</span>` : ''}</h4>${rows.join('') || '<div class="loading">Rien ici.</div>'}`;
      })
      .join('');
  } else {
    html = achRows(data.achievements).join('') || '<div class="loading">Rien ici.</div>';
  }
  $('drawerList').innerHTML = html;
}

async function sendProof(a) {
  if (!state.detail || a.classList.contains('busy')) return;
  const e = currentEntry(); // un subset maîtrisé a sa propre preuve
  a.classList.add('busy');
  a.textContent = 'Envoi en cours…';
  const res = await window.api.sendProof(e.id);
  a.classList.remove('busy');
  a.textContent = 'Envoyer la preuve sur Discord';
  if (res.ok) toast(`Preuve envoyée sur Discord : ${e.title}`);
  else toast('Envoi Discord impossible : ' + res.error, true);
}

// Identifiant stable d'un succès (Steam : nom API ; RA : identifiant)
const achKey = (a) => (a.api != null ? a.api : String(a.id));

async function toggleFocus(key) {
  const g = state.detail && state.detail.game;
  const a = g && state.detail.data && state.detail.data.achievements.find((x) => achKey(x) === key);
  if (!a) return;
  const f = state.focus;
  const off = f && f.gameId === detailGroup(g) && f.key === key;
  // Set du succès (RA à plusieurs sets) : quand il est débloqué, le focus reste dans ce set
  let entry = g;
  if (state.detail.data.combined) {
    const c = state.detail.data.combined.find((s) => s.achievements.some((x) => achKey(x) === key));
    if (c) entry = c.entry;
  } else if (g.sets) entry = g.sets.find((s) => s.id === state.detail.set) || g;
  const set = entry.setLabel && entry.setLabel !== 'Principal' ? entry.setLabel : null;
  const res = await window.api.setFocus(
    off ? null : { gameId: detailGroup(g), key, name: a.name, desc: a.desc, icon: a.icon, points: a.points ?? null, pct: a.pct ?? null, setId: entry.id, set, source: g.source }
  );
  if (!res.ok) return toast(res.error, true);
  state.focus = res.data;
  renderDetailList();
  toast(off ? 'Focus retiré' : `🎯 « ${a.name} » est en focus`);
}

function closeDetail() {
  state.detail = null;
  $('drawer').classList.add('hidden');
}

// ---------- Synchro ----------

const progress = {};
function renderProgress() {
  const el = $('progress');
  const parts = Object.entries(progress).map(([src, p]) => {
    const label = src === 'steam' ? 'Steam' : src === 'ra' ? 'RetroAchievements' : 'Chronologie';
    if (p.finished) return `<span>${label} : terminé ✓</span>`;
    if (p.label) return `<span>${label} (${p.label}) : ${p.done} / ${p.total}</span>`;
    if (!p.total) return `<span>${label} : récupération de la liste…</span>`;
    return `<span>${label} : ${p.done} / ${p.total}<span class="bar"><i style="width:${(p.done / p.total) * 100}%"></i></span></span>`;
  });
  el.innerHTML = parts.join('');
  applyInlineStyles(el);
  el.classList.toggle('hidden', !parts.length);
}
window.api.onProgress((p) => {
  progress[p.source] = p;
  renderProgress();
});

async function sync(full) {
  if (!state.lib.configured.steam && !state.lib.configured.ra) return openSettings();
  $('btnSync').disabled = $('btnFull').disabled = true;
  for (const k of Object.keys(progress)) delete progress[k];
  const res = await window.api.sync(full);
  $('btnSync').disabled = $('btnFull').disabled = false;
  setTimeout(() => {
    for (const k of Object.keys(progress)) delete progress[k];
    renderProgress();
  }, 2500);
  if (!res.ok) return toast(res.error, true);
  state.lib = res.data.library;
  renderAll();
  if (res.data.errors.length) toast(res.data.errors.join('\n'), true);
  else toast('Synchronisation terminée');
}

// ---------- Réglages ----------

async function openSettings() {
  const res = await window.api.getConfig();
  const c = (res.ok && res.data) || {};
  $('sKey').value = c.steamKey || '';
  $('sId').value = c.steamInput || c.steamId || '';
  $('rUser').value = c.raUser || '';
  $('rKey').value = c.raKey || '';
  $('sExtra').value = c.steamExtra || '';
  $('dHook').value = c.discordWebhook || '';
  $('dName').value = c.discordName || '';
  $('dAuto').checked = c.discordAuto !== false;
  $('dBeaten').checked = !!c.discordBeaten;
  $('gTray').checked = !!c.closeToTray;
  $('gLogin').checked = !!c.openAtLogin;
  $('tOn').checked = !!c.twitchEnabled;
  $('tClient').value = c.twitchClientId || '';
  $('tUseBot').checked = !!c.twitchUseBot;
  $('tCd').value = c.twitchCooldown ?? 15;
  $('tUserCd').value = c.twitchUserCooldown ?? 60;
  $('tAnnounce').checked = !!c.twitchAnnounce;
  $('tAnnounceTpl').value = c.twitchAnnounceTpl || '';
  renderCommands(c.twitchCommands || {});
  openObsEditor();
  const ts = await window.api.twitchStatus();
  if (ts.ok) renderTwitchStatus(ts.data);
  $('dTestMsg').textContent = DISCORD_HINT;
  $('dTestMsg').classList.remove('error');
  $('sErr').classList.add('hidden');
  $('settings').classList.remove('hidden');
}

async function saveSettings() {
  $('sSave').disabled = true;
  const res = await window.api.saveConfig({
    steamKey: $('sKey').value,
    steamInput: $('sId').value,
    raUser: $('rUser').value,
    raKey: $('rKey').value,
    steamExtra: $('sExtra').value,
    discordWebhook: $('dHook').value,
    discordName: $('dName').value,
    discordAuto: $('dAuto').checked,
    discordBeaten: $('dBeaten').checked,
    closeToTray: $('gTray').checked,
    openAtLogin: $('gLogin').checked,
    twitchEnabled: $('tOn').checked,
    twitchClientId: $('tClient').value,
    twitchUseBot: $('tUseBot').checked,
    twitchCooldown: Number($('tCd').value),
    twitchUserCooldown: Number($('tUserCd').value),
    twitchCommands: readCommands(),
    twitchAnnounce: $('tAnnounce').checked,
    twitchAnnounceTpl: $('tAnnounceTpl').value,
  });
  $('sSave').disabled = false;
  if (!res.ok) {
    $('sErr').textContent = res.error;
    $('sErr').classList.remove('hidden');
    document.querySelector('.modal-card').scrollTop = 0; // l'erreur est juste sous l'en-tête
    return;
  }
  $('settings').classList.add('hidden');
  if (res.data.warning) toast(res.data.warning, true);
  const lib = await window.api.getLibrary();
  if (lib.ok) state.lib = lib.data;
  renderAll();
  sync(false);
}

const DISCORD_HINT = $('dTestMsg').textContent;

async function testDiscord() {
  const btn = $('dTest');
  const msg = $('dTestMsg');
  btn.disabled = true;
  msg.textContent = 'Capture et envoi en cours…';
  const res = await window.api.testDiscord($('dHook').value, $('dName').value);
  btn.disabled = false;
  msg.textContent = res.ok ? `Test envoyé ✓ (preuve de « ${res.data} »)` : 'Échec du test : ' + res.error;
  msg.classList.toggle('error', !res.ok);
}

// ---------- Réglages : Twitch ----------

const COMMANDS = [
  ['succes', 'Progression du jeu en cours'],
  ['palmares', 'Stats globales'],
  ['dernier', 'Dernier succès débloqué'],
  ['rare', 'Succès le plus rare'],
];

function renderCommands(cmds) {
  $('tCmds').innerHTML = COMMANDS.map(([k, label]) => {
    const c = cmds[k] || {};
    return `<div class="cmd" data-k="${k}">
      <label class="check"><input type="checkbox" data-f="on" ${c.on !== false ? 'checked' : ''}> ${label}</label>
      <div class="row"><input data-f="name" class="cmd-name" value="${esc(c.name || '')}"><input data-f="tpl" value="${esc(c.tpl || '')}"></div></div>`;
  }).join('');
}

function readCommands() {
  const out = {};
  $('tCmds').querySelectorAll('.cmd').forEach((el) => {
    out[el.dataset.k] = {
      on: el.querySelector('[data-f=on]').checked,
      name: el.querySelector('[data-f=name]').value,
      tpl: el.querySelector('[data-f=tpl]').value,
    };
  });
  return out;
}

function renderTwitchStatus(s) {
  $('tMain').textContent = s.main ? '· ' + s.main : '· non connectée';
  $('tBot').textContent = s.bot ? '· ' + s.bot : '';
  $('tMainBtn').textContent = s.main ? 'Déconnecter' : 'Se connecter à Twitch';
  $('tBotBtn').textContent = s.bot ? 'Déconnecter le bot' : 'Connecter un bot';
  const code = $('tCode');
  if (s.login) {
    code.innerHTML = `Code à saisir sur Twitch : <b>${esc(s.login.code)}</b> (la page d'activation vient de s'ouvrir) · <a data-twurl="${esc(s.login.url)}">Rouvrir la page</a>`;
    code.classList.remove('hidden');
  } else code.classList.add('hidden');
  const labels = {
    off: 'Chat Twitch : désactivé',
    connecting: 'Chat Twitch : connexion…',
    connected: `Chat Twitch : ✓ connecté à #${s.channel} (réponses avec ${s.sender})`,
    error: 'Chat Twitch : erreur',
  };
  const st = $('tStatus');
  st.textContent = (labels[s.state] || '') + (s.error ? ' · ' + s.error : '');
  st.classList.toggle('error', s.state === 'error');
}

async function twitchAccount(slot) {
  const cur = await window.api.twitchStatus();
  const connected = cur.ok && (slot === 'bot' ? cur.data.bot : cur.data.main);
  const res = connected ? await window.api.twitchLogout(slot) : await window.api.twitchLogin(slot, $('tClient').value);
  if (!res.ok) return toast('Twitch : ' + res.error, true);
  const st = await window.api.twitchStatus();
  if (st.ok) renderTwitchStatus(st.data);
}

let toastTimer;
function toast(msg, err) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.toggle('err', !!err);
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), err ? 7000 : 3000);
}

// ---------- Événements ----------

function segment(id, onChange) {
  $(id).addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    $(id).querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    onChange(b.dataset.v);
  });
}
segment('fSource', (v) => { state.source = v; renderAll(); });
segment('dFilter', (v) => { state.dFilter = v; if (state.detail && state.detail.data) renderDetailList(); });
segment('dView', (v) => { if (state.detail) { state.detail.view = v; applyDetailView(); } });
$('dMissing').querySelectorAll('button').forEach((b) => b.classList.toggle('on', (b.dataset.v === 'top') === state.missingFirst));
segment('dMissing', (v) => {
  state.missingFirst = v === 'top';
  try {
    localStorage.setItem('palmares.missingFirst', state.missingFirst ? '1' : '0');
  } catch {}
  if (state.detail && state.detail.data) renderDetailList();
});
$('fStatus').addEventListener('change', (e) => { state.status = e.target.value; renderGrid(); applyInlineStyles($('grid')); });
$('fPlatform').addEventListener('change', (e) => { state.platform = e.target.value; renderGrid(); applyInlineStyles($('grid')); });
$('fSort').addEventListener('change', (e) => { state.sort = e.target.value; renderGrid(); applyInlineStyles($('grid')); });
let qTimer;
$('q').addEventListener('input', (e) => {
  clearTimeout(qTimer);
  qTimer = setTimeout(() => { state.q = e.target.value; renderGrid(); applyInlineStyles($('grid')); }, 120);
});

$('grid').addEventListener('click', (e) => {
  const c = e.target.closest('.card');
  if (c) openDetail(c.dataset.id);
});
// Image Steam absente => icône du jeu
$('grid').addEventListener('error', (e) => {
  const img = e.target;
  if (img.tagName !== 'IMG') return;
  const fb = img.dataset.fallback;
  if (fb && img.src !== fb) {
    img.src = fb;
    img.style.objectFit = 'contain';
  } else img.remove();
}, true);

// Icône de succès introuvable (certaines n'existent plus chez Steam) : case vide plutôt qu'une image cassée
document.addEventListener('error', (e) => {
  if (e.target.tagName === 'IMG' && e.target.closest('.ach')) e.target.style.visibility = 'hidden';
}, true);

$('drawer').addEventListener('change', (e) => {
  if (e.target.closest('[data-chrono]')) toggleChronoSet();
});
$('drawer').addEventListener('click', (e) => {
  if (e.target.closest('[data-close]')) closeDetail();
  const a = e.target.closest('[data-url]');
  if (a) window.api.open(a.dataset.url);
  const proof = e.target.closest('[data-proof]');
  if (proof) sendProof(proof);
  const setBtn = e.target.closest('[data-set]');
  if (setBtn) chooseSet(setBtn.dataset.set);
  const fb = e.target.closest('[data-focus]');
  if (fb) toggleFocus(fb.dataset.focus);
});
$('profiles').addEventListener('click', (e) => {
  const p = e.target.closest('[data-url]');
  if (p) window.api.open(p.dataset.url);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeDetail();
    $('settings').classList.add('hidden');
  }
});

$('btnSync').addEventListener('click', () => sync(false));
$('btnFull').addEventListener('click', () => sync(true));
$('btnSettings').addEventListener('click', openSettings);
$('sCancel').addEventListener('click', () => $('settings').classList.add('hidden'));
$('sSave').addEventListener('click', saveSettings);
$('dTest').addEventListener('click', testDiscord);
segment('sTabs', (v) => {
  document.querySelectorAll('.spane').forEach((el) => el.classList.toggle('hidden', el.dataset.pane !== v));
  if (v === 'obs' && ob.schema) requestAnimationFrame(sizePreview);
});
segment('tabs', (v) => {
  $('viewGames').classList.toggle('hidden', v !== 'games');
  $('viewTimeline').classList.toggle('hidden', v !== 'timeline');
  $('viewTimes').classList.toggle('hidden', v !== 'times');
  if (v === 'timeline') showTimeline();
  if (v === 'times') showTimes();
});
$('tMainBtn').addEventListener('click', () => twitchAccount('main'));
$('tBotBtn').addEventListener('click', () => twitchAccount('bot'));
$('tCode').addEventListener('click', (e) => {
  const a = e.target.closest('[data-twurl]');
  if (a) window.api.open(a.dataset.twurl);
});
window.api.onTwitchStatus(renderTwitchStatus);
// Set changé ailleurs (zone de notification, bascule auto) : la fiche ouverte suit
window.api.onSetChoice((choice) => {
  state.lib.setChoice = choice || {};
  const d = state.detail;
  if (!d || !d.game.sets) return;
  const value = state.lib.setChoice[detailGroup(d.game)];
  if (value && value !== d.set && (value === 'all' || d.game.sets.some((s) => s.id === value))) {
    d.set = value;
    renderSetPicker();
    renderDetailHead();
    loadDetail();
  }
});
window.api.onFocus((f) => {
  state.focus = f;
  if (state.detail && state.detail.data) renderDetailList();
});

window.api.onNotice((n) => toast(n.msg, n.err));
window.api.onSyncRequest(() => sync(false));
// Succès détectés en direct : on rafraîchit la bibliothèque sans toucher aux filtres
window.api.onLibrary((lib) => {
  state.lib = lib;
  renderAll();
  if (state.detail) {
    const g = lib.games.find((x) => x.id === state.detail.game.id);
    if (g) {
      state.detail.game = g;
      renderDetailHead();
      renderDetailTimes();
    }
  }
});

// ---------- Démarrage ----------

(async function init() {
  const res = await window.api.getLibrary();
  if (res.ok) state.lib = res.data;
  const obs = await window.api.obsGet();
  if (obs.ok) state.focus = obs.data.obs.focus;
  renderAll();
  if (!state.lib.configured.steam && !state.lib.configured.ra) openSettings();
  else sync(false); // mise à jour rapide (seulement les jeux joués depuis la dernière synchro)
})();
