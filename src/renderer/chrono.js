// Onglet « Chronologie » : tous les succès débloqués, groupés par jour, avec un calendrier façon GitHub.
// Utilise $, esc, fmt, fmtPct, fmtPts, state (bibliothèque), openDetail : voir app.js / detail.js / format.js
const CHUNK = 150; // lignes ajoutées à chaque fois qu'on arrive en bas de la liste
const FINISHED = new Set(['perfect', 'mastered', 'completed']);

const tl = {
  items: null,
  dirty: true,
  year: 'last',
  day: null,
  source: 'all',
  platform: 'all',
  q: '',
  doneOnly: false,
  list: [],
  shown: 0,
  lastDay: null,
  dayCounts: new Map(),
  doneAt: new Map(), // id du jeu -> date (ms) du succès qui l'a terminé
};

const pad = (n) => String(n).padStart(2, '0');
const dayKey = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const keyDate = (k) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const longDay = (k) => cap(keyDate(k).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }));
const shortDay = (k) => keyDate(k).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const plural = (n, one, many) => `${fmt(n)} ${n > 1 ? many : one}`;

async function showTimeline() {
  if (tl.dirty || !tl.items) {
    if (!tl.items) $('tlList').innerHTML = '<div class="loading">Chargement de la chronologie…</div>';
    const res = await window.api.timeline();
    if (!res.ok) return ($('tlList').innerHTML = `<div class="loading">Erreur : ${esc(res.error)}</div>`);
    tl.items = res.data;
    tl.dirty = false;
    computeDone();
    renderTlPlatforms();
    renderYears();
  }
  renderTimeline();
}

// Moment où chaque jeu terminé l'a été : son dernier succès
function computeDone() {
  tl.doneAt.clear();
  const finished = new Set(flatSets(state.lib.games).filter((g) => FINISHED.has(g.award)).map((g) => g.id));
  for (const x of tl.items) if (finished.has(x.gid) && !tl.doneAt.has(x.gid)) tl.doneAt.set(x.gid, x.t); // liste triée du plus récent
}

// Filtres sans le jour sélectionné (servent au calendrier et aux stats)
function baseFiltered() {
  const q = tl.q.trim().toLowerCase();
  return tl.items.filter(
    (x) =>
      (tl.source === 'all' || x.src === tl.source) &&
      (tl.platform === 'all' || x.plat === tl.platform) &&
      (!q || String(x.game).toLowerCase().includes(q))
  );
}

function renderTlPlatforms() {
  const plats = [...new Set(tl.items.filter((x) => tl.source === 'all' || x.src === tl.source).map((x) => x.plat))].sort((a, b) =>
    a === 'Steam' ? -1 : b === 'Steam' ? 1 : a.localeCompare(b)
  );
  if (!plats.includes(tl.platform)) tl.platform = 'all';
  $('tlPlatform').innerHTML =
    '<option value="all">Toutes les plateformes</option>' + plats.map((p) => `<option ${p === tl.platform ? 'selected' : ''}>${esc(p)}</option>`).join('');
}

function renderYears() {
  const years = [...new Set(tl.items.map((x) => new Date(x.t).getFullYear()))].sort((a, b) => b - a);
  if (tl.year !== 'last' && !years.includes(Number(tl.year))) tl.year = 'last';
  $('tlYear').innerHTML =
    `<option value="last">12 derniers mois</option>` + years.map((y) => `<option value="${y}" ${String(y) === String(tl.year) ? 'selected' : ''}>${y}</option>`).join('');
}

function renderTimeline() {
  const base = baseFiltered();
  const counts = new Map();
  for (const x of base) {
    const k = dayKey(x.t);
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  renderTlStats(base, counts);
  renderCalendar(counts);

  tl.list = base.filter((x) => {
    if (tl.day && dayKey(x.t) !== tl.day) return false;
    if (tl.doneOnly) {
      const done = tl.doneAt.get(x.gid);
      return done != null && dayKey(done) === dayKey(x.t);
    }
    return true;
  });
  tl.dayCounts = new Map();
  for (const x of tl.list) {
    const k = dayKey(x.t);
    tl.dayCounts.set(k, (tl.dayCounts.get(k) || 0) + 1);
  }
  $('tlCount').textContent = plural(tl.list.length, 'succès', 'succès');
  $('tlList').innerHTML = '';
  tl.shown = 0;
  tl.lastDay = null;
  const empty = $('tlEmpty');
  if (!tl.items.length) empty.textContent = 'Aucun succès pour l\'instant : clique sur « Synchroniser ».';
  else if (!tl.list.length) empty.textContent = 'Aucun succès ne correspond aux filtres.';
  empty.classList.toggle('hidden', !!tl.list.length);
  renderMore();
}

function rowHtml(x) {
  const right = [`<div>${new Date(x.t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</div>`];
  if (x.pts != null) right.push(`<div class="pts">${x.hc ? '<span class="hc">HC</span> ' : ''}${fmtPts(x.pts)}</div>`);
  if (x.pct != null) right.push(`<div class="${x.pct < 10 ? 'rare' : ''}">${fmtPct(x.pct)} des joueurs</div>`);
  const done = tl.doneAt.get(x.gid) === x.t ? '<span class="badge mastered">🏆 Jeu terminé</span>' : '';
  return `<div class="ach tl-row">
    ${x.icon ? `<img loading="lazy" src="${esc(x.icon)}">` : '<img>'}
    <div class="tl-main"><div class="t">${esc(x.name)} ${done}</div><div class="d">${esc(x.desc)}</div>
      <div class="tl-game"><a data-gid="${esc(x.gid)}">${esc(x.game)}</a> <span class="tag ${x.src}">${esc(x.plat)}</span></div></div>
    <div class="r">${right.join('')}</div></div>`;
}

function renderMore() {
  const end = Math.min(tl.list.length, tl.shown + CHUNK);
  let html = '';
  for (let i = tl.shown; i < end; i++) {
    const x = tl.list[i];
    const k = dayKey(x.t);
    if (k !== tl.lastDay) {
      html += `<h3 class="tl-day">${longDay(k)} · ${plural(tl.dayCounts.get(k), 'succès', 'succès')}</h3>`;
      tl.lastDay = k;
    }
    html += rowHtml(x);
  }
  $('tlList').insertAdjacentHTML('beforeend', html);
  tl.shown = end;
  $('tlMore').textContent = tl.shown < tl.list.length ? 'Chargement…' : '';
}

// ---------- Stats ----------

function renderTlStats(base, counts) {
  const now = new Date();
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7)).getTime();
  const month = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const year = new Date(now.getFullYear(), 0, 1).getTime();
  const since = (t0) => base.filter((x) => x.t >= t0).length;

  let record = null;
  for (const [k, n] of counts) if (!record || n > record[1]) record = [k, n];

  // Plus longue série de jours consécutifs avec au moins un succès
  const days = [...counts.keys()].sort();
  let best = 0;
  let bestEnd = null;
  let run = 0;
  let prev = null;
  for (const k of days) {
    const d = keyDate(k).getTime();
    run = prev != null && Math.round((d - prev) / 86400000) === 1 ? run + 1 : 1;
    if (run > best) {
      best = run;
      bestEnd = k;
    }
    prev = d;
  }
  const cards = [
    [fmt(since(monday)), 'succès cette semaine'],
    [fmt(since(month)), 'succès ce mois-ci'],
    [fmt(since(year)), `succès en ${now.getFullYear()}`],
    [record ? fmt(record[1]) : '—', record ? `jour record (${shortDay(record[0])})` : 'jour record'],
    [best ? plural(best, 'jour', 'jours') : '—', bestEnd ? `plus longue série (jusqu'au ${shortDay(bestEnd)})` : 'plus longue série'],
  ];
  $('tlStats').innerHTML = cards.map(([v, l]) => `<div class="stat"><div class="v">${v}</div><div class="l">${esc(l)}</div></div>`).join('');
}

// ---------- Calendrier ----------

function renderCalendar(counts) {
  let start;
  let end;
  if (tl.year === 'last') {
    end = new Date();
    end.setHours(0, 0, 0, 0);
    start = new Date(end.getFullYear() - 1, end.getMonth(), end.getDate() + 1);
  } else {
    start = new Date(Number(tl.year), 0, 1);
    end = new Date(Number(tl.year), 11, 31);
  }
  // Colonnes = semaines (lundi → dimanche)
  const first = new Date(start.getFullYear(), start.getMonth(), start.getDate() - ((start.getDay() + 6) % 7));
  const level = (n) => (!n ? 0 : n <= 2 ? 1 : n <= 5 ? 2 : n <= 10 ? 3 : 4);
  const cells = [];
  const months = [];
  let total = 0;
  let lastMonth = -1;
  for (let d = new Date(first), i = 0; d <= end; d.setDate(d.getDate() + 1), i++) {
    const week = Math.floor(i / 7);
    if (d.getDay() === 1 && d.getMonth() !== lastMonth) {
      const label = d.toLocaleDateString('fr-FR', { month: 'short' });
      months.push(`<span style="grid-column:${week + 1}">${label}</span>`);
      lastMonth = d.getMonth();
    }
    if (d < start) {
      cells.push('<i class="out"></i>');
      continue;
    }
    const k = dayKey(d.getTime());
    const n = counts.get(k) || 0;
    total += n;
    cells.push(`<i class="l${level(n)}${tl.day === k ? ' sel' : ''}" data-d="${k}" title="${shortDay(k)} · ${plural(n, 'succès', 'succès')}"></i>`);
  }
  $('tlCal').innerHTML = `<div class="cal-months">${months.join('')}</div>
    <div class="cal-days"><span>lun.</span><span></span><span>mer.</span><span></span><span>ven.</span><span></span><span></span></div>
    <div class="cal-grid">${cells.join('')}</div>`;
  applyInlineStyles($('tlCal'));
  $('tlDayInfo').innerHTML = tl.day
    ? `${longDay(tl.day)} · ${plural(counts.get(tl.day) || 0, 'succès', 'succès')} <a data-clear>(tout afficher)</a>`
    : `${plural(total, 'succès', 'succès')} sur la période`;
}

// ---------- Événements ----------

segment('tlSource', (v) => {
  tl.source = v;
  renderTlPlatforms();
  renderTimeline();
});
$('tlPlatform').addEventListener('change', (e) => {
  tl.platform = e.target.value;
  renderTimeline();
});
$('tlYear').addEventListener('change', (e) => {
  tl.year = e.target.value;
  tl.day = null;
  renderTimeline();
});
$('tlDone').addEventListener('change', (e) => {
  tl.doneOnly = e.target.checked;
  renderTimeline();
});
let tlTimer;
$('tlQ').addEventListener('input', (e) => {
  clearTimeout(tlTimer);
  tlTimer = setTimeout(() => {
    tl.q = e.target.value;
    renderTimeline();
  }, 150);
});
$('tlCal').addEventListener('click', (e) => {
  const c = e.target.closest('[data-d]');
  if (!c) return;
  tl.day = tl.day === c.dataset.d ? null : c.dataset.d; // second clic : on enlève le filtre
  renderTimeline();
});
$('tlDayInfo').addEventListener('click', (e) => {
  if (!e.target.closest('[data-clear]')) return;
  tl.day = null;
  renderTimeline();
});
$('tlList').addEventListener('click', (e) => {
  const a = e.target.closest('[data-gid]');
  if (!a) return;
  if (flatSets(state.lib.games).some((g) => g.id === a.dataset.gid)) openDetail(a.dataset.gid);
  else toast('Ce jeu n\'est plus dans ta bibliothèque', true);
});
new IntersectionObserver((entries) => {
  if (entries[0].isIntersecting && tl.items && tl.shown < tl.list.length) renderMore();
}, { rootMargin: '600px' }).observe($('tlMore'));

window.api.onTimeline(() => {
  tl.dirty = true;
  if (!$('viewTimeline').classList.contains('hidden')) showTimeline();
});
