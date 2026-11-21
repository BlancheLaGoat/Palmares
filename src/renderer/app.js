const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Number(n || 0).toLocaleString('fr-FR');
const fmtDate = (ms) => (ms ? new Date(ms).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
const pct = (g) => (g.total ? g.unlocked / g.total : 0);

const AWARDS = {
  perfect: 'PARFAIT',
  mastered: 'MAÎTRISÉ',
  completed: 'COMPLÉTÉ',
  'beaten-hardcore': 'BATTU (HC)',
  'beaten-softcore': 'BATTU',
};

const state = {
  lib: { games: [], profiles: {}, lastSync: 0, configured: {} },
  source: 'all',
  status: 'started',
  platform: 'all',
  sort: 'recent',
  q: '',
  detail: null,
  dFilter: 'all',
};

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
      <div><div>${esc(p.ra.name)}</div><div class="sub"><span class="tag ra">RA</span> ${fmt(p.ra.points)} pts HC · ${fmt(p.ra.softPoints)} soft</div></div></div>`);
  }
  $('profiles').innerHTML = out.join('');
  $('lastSync').textContent = state.lib.lastSync ? 'Synchro : ' + new Date(state.lib.lastSync).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '';
}

function renderStats() {
  const scope = state.lib.games.filter((g) => !g.diag && (state.source === 'all' || g.source === state.source));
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
    [avg.toFixed(1) + ' %', 'complétion moyenne (jeux commencés)'],
    [total ? ((unlocked / total) * 100).toFixed(1) + ' %' : '—', 'succès obtenus / dispo (jeux commencés)'],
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
      ${g.image ? `<img loading="lazy" src="${esc(g.image)}" data-fallback="${esc(g.fallback || '')}">` : ''}${award}</div>
    <div class="body">
      <div class="title" title="${esc(g.title)}">${esc(g.title)}</div>
      <div class="meta"><span class="tag ${g.source}">${esc(g.platform)}</span><span>${fmtDate(g.last)}</span></div>
      ${g.diag ? `<div class="pnum"><span>${esc(g.reason)}</span><span>${fmt(Math.round(g.playtime / 60))} h</span></div><div class="pnum"><span>appid ${esc(g.id.split(':')[1])}</span></div>` : `
      <div class="pbar"><i class="${p >= 100 ? 'full' : ''}" style="width:${p}%"></i></div>
      <div class="pnum"><span><b>${g.unlocked}</b> / ${g.total}${hc}</span><span>${Math.floor(p)} %</span></div>`}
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

// Les styles inline des cartes sont bloqués par la CSP : on les applique après coup
function applyInlineStyles(root) {
  root.querySelectorAll('[style]').forEach((el) => {
    const s = el.getAttribute('style');
    el.removeAttribute('style');
    s.split(';').forEach((rule) => {
      const i = rule.indexOf(':');
      if (i > 0) el.style.setProperty(rule.slice(0, i).trim(), rule.slice(i + 1).trim());
    });
  });
}

function renderAll() {
  renderProfiles();
  renderPlatforms();
  renderStats();
  renderGrid();
  applyInlineStyles($('grid'));
}

// ---------- Détail ----------

async function openDetail(id) {
  const g = state.lib.games.find((x) => x.id === id);
  if (!g) return;
  state.detail = { game: g, data: null };
  state.dFilter = 'all';
  $('dFilter').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === 'all'));
  $('drawer').classList.remove('hidden');
  renderDetailHead();
  $('drawerList').innerHTML = '<div class="loading">Chargement des succès…</div>';
  const res = await window.api.detail(id);
  if (!state.detail || state.detail.game.id !== id) return;
  if (!res.ok) {
    $('drawerList').innerHTML = `<div class="loading">Erreur : ${esc(res.error)}</div>`;
    return;
  }
  state.detail.data = res.data;
  renderDetailHead();
  renderDetailList();
}

function renderDetailHead() {
  const { game: g, data } = state.detail;
  const img = g.source === 'ra' ? (data && data.boxArt) || g.image : g.image;
  const p = pct(g) * 100;
  let extra = '';
  if (data && g.source === 'ra') {
    const pts = data.achievements.reduce((s, a) => s + (a.points || 0), 0);
    const got = data.achievements.filter((a) => a.done).reduce((s, a) => s + (a.points || 0), 0);
    extra = ` · ${fmt(got)} / ${fmt(pts)} pts`;
  }
  if (g.source === 'steam' && g.playtime) extra = ` · ${fmt(Math.round(g.playtime / 60))} h de jeu`;
  const links = [];
  if (data && data.url) links.push(`<a data-url="${esc(data.url)}">Voir en ligne ↗</a>`);
  if (data && data.storeUrl) links.push(`<a data-url="${esc(data.storeUrl)}">Magasin ↗</a>`);
  $('drawerHead').innerHTML = `<div class="dhead ${g.source}">
    ${img ? `<img src="${esc(img)}">` : ''}
    <div><h2>${esc(g.title)}</h2>
      <div><span class="tag ${g.source}">${esc(g.platform)}</span> ${g.award && AWARDS[g.award] ? `<span class="badge ${g.award}">${AWARDS[g.award]}</span>` : ''}</div>
      <div class="pnum"><span><b>${g.unlocked}</b> / ${g.total} succès${g.source === 'ra' && g.unlockedHc ? ` (${g.unlockedHc} hardcore)` : ''}${extra}</span><span>${p.toFixed(1)} %</span></div>
      <div class="pbar"><i class="${p >= 100 ? 'full' : ''}" style="width:${p}%"></i></div>
      <div class="links">${links.join('')}</div>
    </div></div>`;
  applyInlineStyles($('drawerHead'));
}

function renderDetailList() {
  const { game: g, data } = state.detail;
  let list = data.achievements.slice();
  if (state.dFilter === 'done') list = list.filter((a) => a.done);
  if (state.dFilter === 'locked') list = list.filter((a) => !a.done);
  // Débloqués d'abord (les plus récents en haut), puis verrouillés du plus courant au plus rare
  list.sort((a, b) => {
    if (a.done !== b.done) return a.done ? -1 : 1;
    if (a.done) return b.time - a.time;
    return (b.pct ?? -1) - (a.pct ?? -1);
  });
  if (!list.length) {
    $('drawerList').innerHTML = '<div class="loading">Rien ici.</div>';
    return;
  }
  $('drawerList').innerHTML = list
    .map((a) => {
      const icon = a.done ? a.icon : a.iconLocked;
      const rare = a.pct != null && a.pct < 10;
      const right = [];
      if (a.points != null) right.push(`<div class="pts">${a.points} pts</div>`);
      if (a.done) right.push(`<div>${a.hardcore ? '<span class="hc">HC</span> ' : ''}${fmtDate(a.time)}</div>`);
      if (a.pct != null) right.push(`<div class="${rare ? 'rare' : ''}">${a.pct.toFixed(1)} % des joueurs</div>`);
      return `<div class="ach ${a.done ? '' : 'locked'}">
        ${icon ? `<img loading="lazy" src="${esc(icon)}">` : '<img>'}
        <div><div class="t">${esc(a.name)}</div><div class="d">${esc(a.desc)}</div></div>
        <div class="r">${right.join('')}</div></div>`;
    })
    .join('');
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
    const label = src === 'steam' ? 'Steam' : 'RetroAchievements';
    if (p.finished) return `<span>${label} : terminé ✓</span>`;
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
  });
  $('sSave').disabled = false;
  if (!res.ok) {
    $('sErr').textContent = res.error;
    $('sErr').classList.remove('hidden');
    return;
  }
  $('settings').classList.add('hidden');
  if (res.data.warning) toast(res.data.warning, true);
  const lib = await window.api.getLibrary();
  if (lib.ok) state.lib = lib.data;
  renderAll();
  sync(false);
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

$('drawer').addEventListener('click', (e) => {
  if (e.target.closest('[data-close]')) closeDetail();
  const a = e.target.closest('[data-url]');
  if (a) window.api.open(a.dataset.url);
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

// ---------- Démarrage ----------

(async function init() {
  const res = await window.api.getLibrary();
  if (res.ok) state.lib = res.data;
  renderAll();
  if (!state.lib.configured.steam && !state.lib.configured.ra) openSettings();
  else sync(false); // mise à jour rapide (seulement les jeux joués depuis la dernière synchro)
})();
